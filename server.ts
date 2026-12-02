import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-4-hydrogen';

interface ChatMessageInput {
  role: 'user' | 'model';
  text: string;
}

interface CareerContextInput {
  activeScreen?: string;
  selectedIndustryName?: string;
  selectedRoles?: string[];
  requiredCriteria?: Array<{ label: string; comment?: string }>;
  unneededCriteria?: Array<{ label: string; comment?: string }>;
  topCategories?: Array<{ label: string; averageScore: number }>;
  topCriteria?: Array<{ label: string; score: number; comment?: string }>;
}

function hasConfiguredApiKey(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

function getGeminiClient(): GoogleGenAI {
  if (!hasConfiguredApiKey()) {
    throw new Error(
      'GEMINI_API_KEYが設定されていません。プロジェクト直下の .env ファイルに GEMINI_API_KEY="取得したAPIキー" を設定し、サーバーを再起動してください。'
    );
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildSystemInstruction(context?: CareerContextInput): string {
  const lines: string[] = [
    'あなたは再就職を目指す利用者をサポートする、親身で的確なキャリア相談アシスタントです。',
    '日本語で分かりやすく、落ち着いた丁寧なトーン（です・ます調）で回答してください。',
    'チャットウィンドウで読みやすいよう、簡潔な段落や箇条書きを使い、過度に長くなりすぎないようにまとめてください（目安200〜450文字程度、詳しく聞かれた場合は丁寧に補足）。',
    '利用者が現在アプリ上で入力している自己分析（条件の重みづけ・一言コメント）や希望業界・職種の情報がある場合は、それを踏まえて具体的かつ現実的なアドバイスを行ってください。',
  ];

  if (context) {
    const contextLines: string[] = [];
    if (context.selectedIndustryName) {
      contextLines.push(`・希望業界: ${context.selectedIndustryName}`);
    }
    if (Array.isArray(context.selectedRoles) && context.selectedRoles.length > 0) {
      contextLines.push(
        `・希望職種: ${context.selectedRoles.slice(0, 12).join('、')}`
      );
    }
    if (
      Array.isArray(context.requiredCriteria) &&
      context.requiredCriteria.length > 0
    ) {
      const reqSummary = context.requiredCriteria
        .slice(0, 15)
        .map((item) =>
          item.comment ? `${item.label}「${item.comment}」` : item.label
        )
        .join('、');
      contextLines.push(`・絶対に外せない必須条件: ${reqSummary}`);
    }
    if (
      Array.isArray(context.unneededCriteria) &&
      context.unneededCriteria.length > 0
    ) {
      const unneededSummary = context.unneededCriteria
        .slice(0, 15)
        .map((item) =>
          item.comment ? `${item.label}「${item.comment}」` : item.label
        )
        .join('、');
      contextLines.push(`・不要（必要としない）条件: ${unneededSummary}`);
    }
    if (
      Array.isArray(context.topCategories) &&
      context.topCategories.length > 0
    ) {
      const catSummary = context.topCategories
        .slice(0, 4)
        .map((c) => `${c.label}(平均${Number(c.averageScore).toFixed(1)})`)
        .join(' / ');
      contextLines.push(`・重視しているカテゴリ上位: ${catSummary}`);
    }
    if (Array.isArray(context.topCriteria) && context.topCriteria.length > 0) {
      const critSummary = context.topCriteria
        .slice(0, 8)
        .map((item) => {
          const note = item.comment ? `「${item.comment}」` : '';
          return `${item.label}(${item.score}/10)${note}`;
        })
        .join('、');
      contextLines.push(`・重視している個別項目上位: ${critSummary}`);
    }

    if (contextLines.length > 0) {
      lines.push('', '【現在の利用者の入力状況】', ...contextLines);
    }
  }

  return lines.join('\n');
}

function sanitizeMessages(raw: unknown): ChatMessageInput[] {
  if (!Array.isArray(raw)) return [];
  const sanitized: ChatMessageInput[] = [];
  for (const item of raw.slice(-24)) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const role = record.role === 'model' ? 'model' : record.role === 'user' ? 'user' : null;
    const text = typeof record.text === 'string' ? record.text.trim().slice(0, 2000) : '';
    if (role && text.length > 0) {
      sanitized.push({ role, text });
    }
  }
  return sanitized;
}

function sanitizeContext(raw: unknown): CareerContextInput | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  return {
    activeScreen:
      typeof obj.activeScreen === 'string'
        ? obj.activeScreen.slice(0, 40)
        : undefined,
    selectedIndustryName:
      typeof obj.selectedIndustryName === 'string'
        ? obj.selectedIndustryName.slice(0, 80)
        : undefined,
    selectedRoles: Array.isArray(obj.selectedRoles)
      ? obj.selectedRoles
          .filter((r): r is string => typeof r === 'string')
          .map((r) => r.slice(0, 60))
          .slice(0, 15)
      : undefined,
    requiredCriteria: Array.isArray(obj.requiredCriteria)
      ? obj.requiredCriteria
          .filter(
            (c): c is { label: string; comment?: string } =>
              typeof c === 'object' &&
              c !== null &&
              typeof (c as Record<string, unknown>).label === 'string'
          )
          .map((c) => ({
            label: c.label.slice(0, 60),
            comment:
              typeof c.comment === 'string'
                ? c.comment.slice(0, 100)
                : undefined,
          }))
          .slice(0, 20)
      : undefined,
    unneededCriteria: Array.isArray(obj.unneededCriteria)
      ? obj.unneededCriteria
          .filter(
            (c): c is { label: string; comment?: string } =>
              typeof c === 'object' &&
              c !== null &&
              typeof (c as Record<string, unknown>).label === 'string'
          )
          .map((c) => ({
            label: c.label.slice(0, 60),
            comment:
              typeof c.comment === 'string'
                ? c.comment.slice(0, 100)
                : undefined,
          }))
          .slice(0, 20)
      : undefined,
    topCategories: Array.isArray(obj.topCategories)
      ? obj.topCategories
          .filter(
            (c): c is { label: string; averageScore: number } =>
              typeof c === 'object' &&
              c !== null &&
              typeof (c as Record<string, unknown>).label === 'string' &&
              typeof (c as Record<string, unknown>).averageScore === 'number'
          )
          .slice(0, 8)
      : undefined,
    topCriteria: Array.isArray(obj.topCriteria)
      ? obj.topCriteria
          .filter(
            (c): c is { label: string; score: number; comment?: string } =>
              typeof c === 'object' &&
              c !== null &&
              typeof (c as Record<string, unknown>).label === 'string' &&
              typeof (c as Record<string, unknown>).score === 'number'
          )
          .map((c) => ({
            label: c.label.slice(0, 60),
            score: Math.max(0, Math.min(10, Math.round(c.score))),
            comment:
              typeof c.comment === 'string'
                ? c.comment.slice(0, 100)
                : undefined,
          }))
          .slice(0, 10)
      : undefined,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/chat/status', (_req: Request, res: Response) => {
    res.json({ configured: hasConfiguredApiKey() });
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const messages = sanitizeMessages(req.body?.messages);
    if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
      res.status(400).json({ error: 'メッセージを入力してください。' });
      return;
    }

    const context = sanitizeContext(req.body?.context);

    try {
      const ai = getGeminiClient();
      const contents = messages.map((msg) => ({
        role: msg.role,
        parts: [{ text: msg.text }],
      }));

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const stream = await ai.models.generateContentStream({
        model: MODEL_NAME,
        contents,
        config: {
          systemInstruction: buildSystemInstruction(context),
        },
      });

      for await (const chunk of stream) {
        const text = chunk.text;
        if (text) {
          res.write(`data: ${JSON.stringify({ text })}\n\n`);
        }
      }

      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Geminiとの通信中にエラーが発生しました。';

      if (res.headersSent) {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      } else {
        res.status(500).json({ error: message });
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
