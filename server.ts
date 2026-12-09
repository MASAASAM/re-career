import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  createSqliteBackup,
  deleteCompanySubmittedFile,
  deleteSqliteBackup,
  getCompanySubmittedFile,
  getDatabase,
  getSqliteBackupFileForDownload,
  getSqliteStatus,
  importSqliteBackupBuffer,
  listSqliteBackups,
  loadCareerState,
  restoreSqliteBackupByFilename,
  sanitizePersistedState,
  saveCareerState,
  saveCompanySubmittedFile,
  updateSqliteBackupMeta,
} from './db.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const PRIMARY_FIRST_CHUNK_TIMEOUT_MS = 20_000;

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
  targetCompanies?: Array<{
    name: string;
    desiredRole?: string;
    status: string;
    conditions?: string;
    appealPoints?: string;
  }>;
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

function classifyGeminiError(error: unknown): {
  status: number;
  message: string;
  isRetryable: boolean;
} {
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const lower = rawMessage.toLowerCase();
  const statusCode =
    typeof (error as { status?: unknown })?.status === 'number'
      ? (error as { status: number }).status
      : 0;

  if (
    statusCode === 503 ||
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return {
      status: 503,
      message:
        '現在AIサーバーが大変混み合っています。少し時間をおいてからもう一度お試しください。',
      isRetryable: true,
    };
  }

  if (
    statusCode === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota')
  ) {
    return {
      status: 429,
      message:
        '利用上限に達しました。しばらく時間をおいてから再度お試しください。',
      isRetryable: true,
    };
  }

  if (
    statusCode === 403 ||
    statusCode === 401 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return {
      status: 403,
      message:
        'Gemini APIキーが無効か権限が不足しています。設定したAPIキーをご確認ください。',
      isRetryable: false,
    };
  }

  if (
    error instanceof Error &&
    (error.name === 'AbortError' || lower.includes('aborted') || lower.includes('timeout'))
  ) {
    return {
      status: 504,
      message:
        'AIからの応答に時間がかかっています。もう一度お試しください。',
      isRetryable: true,
    };
  }

  if (rawMessage.includes('GEMINI_API_KEY')) {
    return {
      status: 500,
      message: rawMessage,
      isRetryable: false,
    };
  }

  return {
    status: 500,
    message:
      'Geminiとの通信中にエラーが発生しました。しばらくしてからもう一度お試しください。',
    isRetryable: statusCode >= 500,
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
    if (
      Array.isArray(context.targetCompanies) &&
      context.targetCompanies.length > 0
    ) {
      const companySummary = context.targetCompanies
        .slice(0, 8)
        .map((company) => {
          const parts = [company.name];
          if (company.desiredRole) parts.push(`職種:${company.desiredRole}`);
          parts.push(`状態:${company.status}`);
          if (company.appealPoints) {
            parts.push(`アピール:${company.appealPoints.slice(0, 80)}`);
          }
          return parts.join(' / ');
        })
        .join('；');
      contextLines.push(`・応募予定・準備中の企業: ${companySummary}`);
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
    targetCompanies: Array.isArray(obj.targetCompanies)
      ? obj.targetCompanies
          .filter(
            (c): c is Record<string, unknown> =>
              typeof c === 'object' &&
              c !== null &&
              typeof (c as Record<string, unknown>).name === 'string' &&
              (c as Record<string, unknown>).name !== ''
          )
          .map((c) => ({
            name: String(c.name).slice(0, 80),
            desiredRole:
              typeof c.desiredRole === 'string'
                ? c.desiredRole.slice(0, 60)
                : undefined,
            status:
              typeof c.status === 'string' ? c.status.slice(0, 30) : '企業研究',
            conditions:
              typeof c.conditions === 'string'
                ? c.conditions.slice(0, 160)
                : undefined,
            appealPoints:
              typeof c.appealPoints === 'string'
                ? c.appealPoints.slice(0, 160)
                : undefined,
          }))
          .slice(0, 10)
      : undefined,
  };
}

function isHostedCloudEnvironment(): boolean {
  if (
    process.env.K_SERVICE ||
    process.env.K_REVISION ||
    process.env.K_CONFIGURATION ||
    process.env.CLOUD_RUN_JOB
  ) {
    return true;
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      const parsed = new URL(appUrl);
      const host = parsed.hostname.toLowerCase();
      if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
        return true;
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }
  return false;
}

function isLocalOnlyMode(): boolean {
  if (process.env.ALLOW_REMOTE_ACCESS === 'true') {
    return false;
  }
  if (process.env.LOCAL_ONLY === 'true') {
    return true;
  }
  return !isHostedCloudEnvironment();
}

function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const normalized = address.trim().toLowerCase();
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1'
  );
}

function isLocalHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const trimmed = hostHeader.trim().toLowerCase();
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(trimmed);
}

function isAllowedLocalOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return true;
  try {
    const parsed = new URL(originHeader);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '[::1]' ||
      hostname === '::1'
    );
  } catch {
    return false;
  }
}

function localOnlyAccessMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const remoteIp = req.socket.remoteAddress;
  const hostHeader = req.headers.host;
  const originHeader =
    typeof req.headers.origin === 'string' ? req.headers.origin : undefined;

  if (
    !isLoopbackAddress(remoteIp) ||
    !isLocalHostHeader(hostHeader) ||
    !isAllowedLocalOrigin(originHeader)
  ) {
    if (req.path.startsWith('/api/')) {
      res
        .status(403)
        .json({ error: 'ローカル環境からのアクセスのみ許可されています。' });
      return;
    }
    res
      .status(403)
      .type('text/plain; charset=utf-8')
      .send('Forbidden: ローカル環境からのアクセスのみ許可されています。');
    return;
  }

  next();
}

async function startServer() {
  // Ensure local SQLite file & tables exist on startup if missing
  getDatabase();

  const localOnly = isLocalOnlyMode();
  const bindHost = localOnly ? '127.0.0.1' : '0.0.0.0';

  const app = express();
  app.disable('x-powered-by');

  if (localOnly) {
    app.use(localOnlyAccessMiddleware);
  }

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/chat/status', (_req: Request, res: Response) => {
    res.json({ configured: hasConfiguredApiKey() });
  });

  app.get('/api/state', (_req: Request, res: Response) => {
    try {
      const status = getSqliteStatus();
      const state = status.enabled ? loadCareerState() : null;
      res.json({
        sqliteEnabled: status.enabled,
        state,
      });
    } catch {
      res
        .status(500)
        .json({ error: 'ローカルデータベースの読み込みに失敗しました。' });
    }
  });

  app.put('/api/state', (req: Request, res: Response) => {
    let sanitized;
    try {
      sanitized = sanitizePersistedState(req.body);
    } catch (error) {
      res.status(400).json({
        error:
          error instanceof Error
            ? error.message
            : '保存データの形式が正しくありません。',
      });
      return;
    }

    try {
      const status = getSqliteStatus();
      if (!status.enabled) {
        res.json({ saved: false, sqliteEnabled: false });
        return;
      }
      const result = saveCareerState(sanitized);
      res.json({
        saved: result.saved,
        sqliteEnabled: true,
        updatedAt: result.updatedAt,
      });
    } catch {
      res
        .status(500)
        .json({ error: 'ローカルデータベースへの保存に失敗しました。' });
    }
  });

  app.get('/api/backups', (_req: Request, res: Response) => {
    try {
      const status = getSqliteStatus();
      const backups = status.enabled ? listSqliteBackups() : [];
      res.json({
        sqliteEnabled: status.enabled,
        backups,
      });
    } catch {
      res
        .status(500)
        .json({ error: 'バックアップ一覧の取得に失敗しました。' });
    }
  });

  app.post('/api/backups', async (req: Request, res: Response) => {
    try {
      const status = getSqliteStatus();
      if (!status.enabled) {
        res.status(503).json({
          error: 'ローカルSQLiteデータベースが利用できない環境です。',
        });
        return;
      }
      const label =
        typeof req.body?.label === 'string' ? req.body.label : undefined;
      const pinned =
        typeof req.body?.pinned === 'boolean' ? req.body.pinned : false;
      const backup = await createSqliteBackup({
        label,
        source: 'manual',
        pinned,
      });
      const backups = listSqliteBackups();
      res.status(201).json({
        backup,
        backups,
      });
    } catch (error) {
      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : 'SQLiteバックアップの作成に失敗しました。',
      });
    }
  });

  app.patch('/api/backups/:filename', (req: Request, res: Response) => {
    const rawFilename =
      typeof req.params.filename === 'string' ? req.params.filename : '';
    const patch: { label?: string; pinned?: boolean } = {};
    if (typeof req.body?.label === 'string') {
      patch.label = req.body.label;
    }
    if (typeof req.body?.pinned === 'boolean') {
      patch.pinned = req.body.pinned;
    }
    const updated = updateSqliteBackupMeta(rawFilename, patch);
    if (!updated) {
      res.status(404).json({ error: '指定されたバックアップが見つかりません。' });
      return;
    }
    res.json({
      backup: updated,
      backups: listSqliteBackups(),
    });
  });

  app.get('/api/backups/:filename/download', (req: Request, res: Response) => {
    const rawFilename =
      typeof req.params.filename === 'string' ? req.params.filename : '';
    const file = getSqliteBackupFileForDownload(rawFilename);
    if (!file) {
      res.status(404).json({ error: '指定されたバックアップが見つかりません。' });
      return;
    }

    res.setHeader('Content-Type', 'application/x-sqlite3');
    res.setHeader('Content-Length', String(file.sizeBytes));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.filename}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    const stream = fs.createReadStream(file.filePath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res
          .status(500)
          .json({ error: 'バックアップファイルの読み込みに失敗しました。' });
      } else {
        res.end();
      }
    });
    stream.pipe(res);
  });

  app.delete('/api/backups/:filename', (req: Request, res: Response) => {
    const rawFilename =
      typeof req.params.filename === 'string' ? req.params.filename : '';
    const result = deleteSqliteBackup(rawFilename);
    if (!result.deleted) {
      if (result.reason === 'pinned') {
        res.status(409).json({
          error:
            '保護されたバックアップは削除できません。先に保護を解除してください。',
        });
        return;
      }
      res.status(404).json({ error: '指定されたバックアップが見つかりません。' });
      return;
    }
    res.json({
      deleted: true,
      backups: listSqliteBackups(),
    });
  });

  app.post('/api/backups/:filename/restore', async (req: Request, res: Response) => {
    const rawFilename =
      typeof req.params.filename === 'string' ? req.params.filename : '';
    try {
      const status = getSqliteStatus();
      if (!status.enabled) {
        res.status(503).json({
          error: 'ローカルSQLiteデータベースが利用できない環境です。',
        });
        return;
      }
      const result = await restoreSqliteBackupByFilename(rawFilename);
      res.json({
        restored: true,
        state: result.state,
        safetyBackup: result.safetyBackup,
        backups: result.backups,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'バックアップからの復元に失敗しました。';
      const statusCode = message.includes('見つかりません') ? 404 : 400;
      res.status(statusCode).json({ error: message });
    }
  });

  app.post(
    '/api/backups/import',
    express.raw({
      type: [
        'application/octet-stream',
        'application/x-sqlite3',
        'application/vnd.sqlite3',
      ],
      limit: '25mb',
    }),
    async (req: Request, res: Response) => {
      try {
        const status = getSqliteStatus();
        if (!status.enabled) {
          res.status(503).json({
            error: 'ローカルSQLiteデータベースが利用できない環境です。',
          });
          return;
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({
            error: 'インポートするSQLiteファイルを選択してください。',
          });
          return;
        }
        const result = await importSqliteBackupBuffer(req.body);
        res.json({
          restored: true,
          state: result.state,
          safetyBackup: result.safetyBackup,
          backups: result.backups,
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'SQLiteファイルのインポートに失敗しました。';
        res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/companies/:companyId/files',
    express.raw({
      type: '*/*',
      limit: '11mb',
    }),
    (req: Request, res: Response) => {
      try {
        const status = getSqliteStatus();
        if (!status.enabled) {
          res.status(503).json({
            error: 'ローカルSQLiteデータベースが利用できない環境です。',
          });
          return;
        }

        const companyId =
          typeof req.params.companyId === 'string' ? req.params.companyId : '';
        const rawEncodedName =
          typeof req.headers['x-file-name'] === 'string'
            ? req.headers['x-file-name']
            : '';
        let decodedName = rawEncodedName;
        try {
          decodedName = decodeURIComponent(rawEncodedName);
        } catch {
          decodedName = rawEncodedName;
        }

        const rawMime =
          typeof req.headers['x-file-type'] === 'string'
            ? req.headers['x-file-type']
            : typeof req.headers['content-type'] === 'string'
              ? req.headers['content-type']
              : 'application/octet-stream';

        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({
            error: '添付するファイルの内容が空です。',
          });
          return;
        }

        const file = saveCompanySubmittedFile({
          companyId,
          filename: decodedName,
          mimeType: rawMime,
          buffer: req.body,
        });

        res.status(201).json({ file });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : '添付ファイルの保存に失敗しました。';
        res.status(400).json({ error: message });
      }
    }
  );

  app.get(
    '/api/companies/:companyId/files/:fileId/download',
    (req: Request, res: Response) => {
      const companyId =
        typeof req.params.companyId === 'string' ? req.params.companyId : '';
      const fileId =
        typeof req.params.fileId === 'string' ? req.params.fileId : '';
      const file = getCompanySubmittedFile(companyId, fileId);
      if (!file) {
        res.status(404).json({ error: '指定された添付ファイルが見つかりません。' });
        return;
      }

      const asciiFallback =
        file.filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\;]/g, '_') ||
        'attachment';
      const encodedFilename = encodeURIComponent(file.filename);

      res.setHeader(
        'Content-Type',
        file.mimeType || 'application/octet-stream'
      );
      res.setHeader('Content-Length', String(file.sizeBytes));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedFilename}`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('Cache-Control', 'no-store');
      res.send(file.buffer);
    }
  );

  app.delete(
    '/api/companies/:companyId/files/:fileId',
    (req: Request, res: Response) => {
      const companyId =
        typeof req.params.companyId === 'string' ? req.params.companyId : '';
      const fileId =
        typeof req.params.fileId === 'string' ? req.params.fileId : '';
      const deleted = deleteCompanySubmittedFile(companyId, fileId);
      res.json({ deleted });
    }
  );

  app.post('/api/chat', async (req: Request, res: Response) => {
    const messages = sanitizeMessages(req.body?.messages);
    if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
      res.status(400).json({ error: 'メッセージを入力してください。' });
      return;
    }

    const context = sanitizeContext(req.body?.context);

    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch (error) {
      const classified = classifyGeminiError(error);
      res.status(classified.status).json({ error: classified.message });
      return;
    }

    const contents = messages.map((msg) => ({
      role: msg.role,
      parts: [{ text: msg.text }],
    }));
    const systemInstruction = buildSystemInstruction(context);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
      }
    });

    // Periodic SSE keepalive prevents proxy idle timeout while model is thinking
    const keepaliveTimer = setInterval(() => {
      if (!clientDisconnected && !res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 8000);

    const streamModel = async (
      model: string,
      useLowThinking: boolean,
      firstChunkTimeoutMs?: number
    ): Promise<boolean> => {
      const controller = new AbortController();
      let receivedFirstText = false;
      const timeoutId = firstChunkTimeoutMs
        ? setTimeout(() => {
            if (!receivedFirstText) {
              controller.abort();
            }
          }, firstChunkTimeoutMs)
        : null;

      try {
        const stream = await ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction,
            ...(useLowThinking
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            abortSignal: controller.signal,
          },
        });

        for await (const chunk of stream) {
          if (clientDisconnected) {
            controller.abort();
            return receivedFirstText;
          }
          const text = chunk.text;
          if (text) {
            if (!receivedFirstText) {
              receivedFirstText = true;
              if (timeoutId) clearTimeout(timeoutId);
            }
            res.write(`data: ${JSON.stringify({ text })}\n\n`);
          }
        }
        return receivedFirstText;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    };

    try {
      let streamedText = false;
      let lastError: unknown = null;

      try {
        streamedText = await streamModel(
          PRIMARY_MODEL,
          true,
          PRIMARY_FIRST_CHUNK_TIMEOUT_MS
        );
      } catch (error) {
        lastError = error;
        const classified = classifyGeminiError(error);
        if (!classified.isRetryable || clientDisconnected) {
          throw error;
        }
      }

      // If primary model returned empty text or hit a transient error/timeout, fall back seamlessly
      if (!streamedText && !clientDisconnected) {
        if (lastError) {
          await delay(600);
        }
        streamedText = await streamModel(FALLBACK_MODEL, false);
      }

      if (!clientDisconnected && !res.writableEnded) {
        if (!streamedText) {
          res.write(
            `data: ${JSON.stringify({
              error:
                '回答を生成できませんでした。質問の表現を少し変えてもう一度お試しください。',
            })}\n\n`
          );
        } else {
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        }
        res.end();
      }
    } catch (error) {
      if (!clientDisconnected && !res.writableEnded) {
        const classified = classifyGeminiError(error);
        res.write(`data: ${JSON.stringify({ error: classified.message })}\n\n`);
        res.end();
      }
    } finally {
      clearInterval(keepaliveTimer);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(localOnly ? { host: '127.0.0.1' } : {}),
      },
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

  app.listen(PORT, bindHost, () => {
    if (localOnly) {
      console.log(
        `Server running locally on http://127.0.0.1:${PORT} (local access only)`
      );
    } else {
      console.log(`Server running on http://0.0.0.0:${PORT}`);
    }
  });
}

startServer();
