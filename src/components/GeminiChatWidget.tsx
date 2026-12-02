import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertCircle,
  GripHorizontal,
  Loader2,
  MessageCircle,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';

export interface ChatContextSummary {
  activeScreen: string;
  selectedIndustryName?: string;
  selectedRoles: string[];
  requiredCriteria: Array<{ label: string; comment?: string }>;
  unneededCriteria: Array<{ label: string; comment?: string }>;
  topCategories: Array<{ label: string; averageScore: number }>;
  topCriteria: Array<{ label: string; score: number; comment?: string }>;
  targetCompanies?: Array<{
    name: string;
    desiredRole?: string;
    status: string;
    conditions?: string;
    appealPoints?: string;
  }>;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
}

interface WidgetPosition {
  x: number;
  y: number;
}

interface PanelSize {
  width: number;
  height: number;
}

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

interface GeminiChatWidgetProps {
  context: ChatContextSummary;
}

const VIEWPORT_MARGIN = 12;
const LAUNCHER_HEIGHT_AND_GAP = 60;
const DRAG_THRESHOLD_PX = 5;
const DEFAULT_WIDTH = 390;
const DEFAULT_HEIGHT = 560;
const MIN_WIDTH = 300;
const MIN_HEIGHT = 340;

const QUICK_PROMPTS = [
  '今の重みづけから、向いている働き方を整理して',
  '選んだ業界・職種に向けて意識すべき点は？',
  '応募企業へのアピールポイントや逆質問を一緒に考えて',
];

function clampPosition(
  x: number,
  y: number,
  width: number,
  height: number
): WidgetPosition {
  const maxX = Math.max(
    VIEWPORT_MARGIN,
    window.innerWidth - width - VIEWPORT_MARGIN
  );
  const maxY = Math.max(
    VIEWPORT_MARGIN,
    window.innerHeight - height - VIEWPORT_MARGIN
  );
  return {
    x: Math.min(Math.max(VIEWPORT_MARGIN, x), maxX),
    y: Math.min(Math.max(VIEWPORT_MARGIN, y), maxY),
  };
}

function clampPanelSize(width: number, height: number): PanelSize {
  const maxWidth = Math.max(
    MIN_WIDTH,
    window.innerWidth - VIEWPORT_MARGIN * 2
  );
  const maxHeight = Math.max(
    MIN_HEIGHT,
    window.innerHeight - VIEWPORT_MARGIN * 2 - LAUNCHER_HEIGHT_AND_GAP
  );
  return {
    width: Math.round(Math.min(Math.max(MIN_WIDTH, width), maxWidth)),
    height: Math.round(Math.min(Math.max(MIN_HEIGHT, height), maxHeight)),
  };
}

export function GeminiChatWidget({ context }: GeminiChatWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [apiKeyConfigured, setApiKeyConfigured] = useState<boolean | null>(null);
  const [position, setPosition] = useState<WidgetPosition | null>(null);
  const [panelSize, setPanelSize] = useState<PanelSize>({
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const suppressNextToggleRef = useRef(false);
  const prevOpenRef = useRef<boolean>(false);
  const prevSizeRef = useRef<{ width: number; height: number } | null>(null);

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
    moved: boolean;
  } | null>(null);

  const resizeStateRef = useRef<{
    pointerId: number;
    direction: ResizeDirection;
    startClientX: number;
    startClientY: number;
    startWidth: number;
    startHeight: number;
    originX: number;
    originY: number;
    hasExplicitPosition: boolean;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, isStreaming]);

  const checkApiStatus = useCallback(async () => {
    try {
      const response = await fetch('/api/chat/status');
      if (!response.ok) return;
      const data = (await response.json()) as { configured?: boolean };
      if (typeof data.configured === 'boolean') {
        setApiKeyConfigured(data.configured);
      }
    } catch {
      // Ignore transient status fetch failure; chat request will still report errors cleanly
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void checkApiStatus();
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 80);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, checkApiStatus]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Keep the widget anchored cleanly within the viewport when toggling open/close
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const openChanged = prevOpenRef.current !== isOpen;
    prevOpenRef.current = isOpen;

    const rect = el.getBoundingClientRect();

    if (openChanged && position !== null) {
      const prevSize = prevSizeRef.current;
      let nextX = position.x;
      let nextY = position.y;

      if (prevSize) {
        nextX = position.x + (prevSize.width - rect.width);
        nextY = position.y + (prevSize.height - rect.height);
      }

      const clamped = clampPosition(nextX, nextY, rect.width, rect.height);
      if (clamped.x !== position.x || clamped.y !== position.y) {
        setPosition(clamped);
      }
    }

    prevSizeRef.current = { width: rect.width, height: rect.height };
  }, [isOpen, position]);

  // Clamp both size and position on window resize
  useEffect(() => {
    const handleResize = () => {
      setPanelSize((prev) => clampPanelSize(prev.width, prev.height));
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setPosition((prev) => {
        if (!prev) return null;
        return clampPosition(prev.x, prev.y, rect.width, rect.height);
      });
      prevSizeRef.current = { width: rect.width, height: rect.height };
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleDragPointerMove = useCallback((e: PointerEvent) => {
    const drag = dragStateRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;

    const deltaX = e.clientX - drag.startClientX;
    const deltaY = e.clientY - drag.startClientY;

    if (!drag.moved && Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD_PX) {
      return;
    }

    if (!drag.moved) {
      drag.moved = true;
      setIsDragging(true);
    }

    const next = clampPosition(
      drag.originX + deltaX,
      drag.originY + deltaY,
      drag.width,
      drag.height
    );
    setPosition(next);
  }, []);

  const handleDragPointerUp = useCallback(
    (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;

      if (drag.moved) {
        suppressNextToggleRef.current = true;
        window.setTimeout(() => {
          suppressNextToggleRef.current = false;
        }, 0);
      }

      dragStateRef.current = null;
      setIsDragging(false);
      window.removeEventListener('pointermove', handleDragPointerMove);
      window.removeEventListener('pointerup', handleDragPointerUp);
      window.removeEventListener('pointercancel', handleDragPointerUp);
    },
    [handleDragPointerMove]
  );

  const handleResizePointerMove = useCallback((e: PointerEvent) => {
    const resize = resizeStateRef.current;
    if (!resize || e.pointerId !== resize.pointerId) return;

    const dx = e.clientX - resize.startClientX;
    const dy = e.clientY - resize.startClientY;
    const dir = resize.direction;

    const maxViewportW = Math.max(
      MIN_WIDTH,
      window.innerWidth - VIEWPORT_MARGIN * 2
    );
    const maxViewportH = Math.max(
      MIN_HEIGHT,
      window.innerHeight - VIEWPORT_MARGIN * 2 - LAUNCHER_HEIGHT_AND_GAP
    );

    let nextWidth = resize.startWidth;
    let nextHeight = resize.startHeight;
    let nextX = resize.originX;
    let nextY = resize.originY;

    if (dir.includes('e')) {
      const maxRightW = Math.min(
        maxViewportW,
        window.innerWidth - VIEWPORT_MARGIN - resize.originX
      );
      nextWidth = Math.min(
        Math.max(MIN_WIDTH, resize.startWidth + dx),
        Math.max(MIN_WIDTH, maxRightW)
      );
    } else if (dir.includes('w')) {
      const rightEdge = resize.originX + resize.startWidth;
      const maxLeftW = Math.min(maxViewportW, rightEdge - VIEWPORT_MARGIN);
      nextWidth = Math.min(
        Math.max(MIN_WIDTH, resize.startWidth - dx),
        Math.max(MIN_WIDTH, maxLeftW)
      );
      nextX = rightEdge - nextWidth;
    }

    if (dir.includes('s')) {
      const maxBottomH = Math.min(
        maxViewportH,
        window.innerHeight -
          VIEWPORT_MARGIN -
          LAUNCHER_HEIGHT_AND_GAP -
          resize.originY
      );
      nextHeight = Math.min(
        Math.max(MIN_HEIGHT, resize.startHeight + dy),
        Math.max(MIN_HEIGHT, maxBottomH)
      );
    } else if (dir.includes('n')) {
      const bottomEdge = resize.originY + resize.startHeight;
      const maxTopH = Math.min(maxViewportH, bottomEdge - VIEWPORT_MARGIN);
      nextHeight = Math.min(
        Math.max(MIN_HEIGHT, resize.startHeight - dy),
        Math.max(MIN_HEIGHT, maxTopH)
      );
      nextY = bottomEdge - nextHeight;
    }

    const roundedWidth = Math.round(nextWidth);
    const roundedHeight = Math.round(nextHeight);
    setPanelSize({ width: roundedWidth, height: roundedHeight });

    if (resize.hasExplicitPosition) {
      setPosition({
        x: Math.round(Math.max(VIEWPORT_MARGIN, nextX)),
        y: Math.round(Math.max(VIEWPORT_MARGIN, nextY)),
      });
    }
  }, []);

  const handleResizePointerUp = useCallback(
    (e: PointerEvent) => {
      const resize = resizeStateRef.current;
      if (!resize || e.pointerId !== resize.pointerId) return;

      resizeStateRef.current = null;
      setIsResizing(false);

      const el = containerRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        prevSizeRef.current = { width: rect.width, height: rect.height };
      }

      window.removeEventListener('pointermove', handleResizePointerMove);
      window.removeEventListener('pointerup', handleResizePointerUp);
      window.removeEventListener('pointercancel', handleResizePointerUp);
    },
    [handleResizePointerMove]
  );

  useEffect(() => {
    return () => {
      window.removeEventListener('pointermove', handleDragPointerMove);
      window.removeEventListener('pointerup', handleDragPointerUp);
      window.removeEventListener('pointercancel', handleDragPointerUp);
      window.removeEventListener('pointermove', handleResizePointerMove);
      window.removeEventListener('pointerup', handleResizePointerUp);
      window.removeEventListener('pointercancel', handleResizePointerUp);
    };
  }, [
    handleDragPointerMove,
    handleDragPointerUp,
    handleResizePointerMove,
    handleResizePointerUp,
  ]);

  const startDrag = (
    e: ReactPointerEvent<HTMLElement>,
    allowInteractiveButton = false
  ) => {
    if (e.button !== 0) return;
    if (
      !allowInteractiveButton &&
      (e.target as HTMLElement).closest('button')
    ) {
      return;
    }

    const el = containerRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    prevSizeRef.current = { width: rect.width, height: rect.height };

    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
    };

    window.addEventListener('pointermove', handleDragPointerMove);
    window.addEventListener('pointerup', handleDragPointerUp);
    window.addEventListener('pointercancel', handleDragPointerUp);
  };

  const startResize = (
    e: ReactPointerEvent<HTMLDivElement>,
    direction: ResizeDirection
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const containerEl = containerRef.current;
    const panelEl = panelRef.current;
    if (!containerEl || !panelEl) return;

    const containerRect = containerEl.getBoundingClientRect();
    const panelRect = panelEl.getBoundingClientRect();

    // Anchor explicit position when resizing rightward/downward from the default bottom-right state
    const needsExplicitPosition =
      position !== null || direction.includes('e') || direction.includes('s');

    if (needsExplicitPosition && position === null) {
      setPosition({
        x: Math.round(containerRect.left),
        y: Math.round(containerRect.top),
      });
    }

    resizeStateRef.current = {
      pointerId: e.pointerId,
      direction,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startWidth: panelRect.width,
      startHeight: panelRect.height,
      originX: containerRect.left,
      originY: containerRect.top,
      hasExplicitPosition: needsExplicitPosition,
    };

    setIsResizing(true);
    window.addEventListener('pointermove', handleResizePointerMove);
    window.addEventListener('pointerup', handleResizePointerUp);
    window.addEventListener('pointercancel', handleResizePointerUp);
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isStreaming || apiKeyConfigured === false) return;

    setErrorMessage(null);
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const assistantMsgId = `model-${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: 'model',
      text: '',
    };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, assistantPlaceholder]);
    setInputValue('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map(({ role, text }) => ({ role, text })),
          context,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let serverError =
          '応答の取得に失敗しました。しばらくしてからお試しください。';
        try {
          const data = (await response.json()) as { error?: string };
          if (data.error) serverError = data.error;
        } catch {
          // ignore non-JSON error body
        }
        throw new Error(serverError);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('ストリームの読み込みに対応していません。');
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedText = '';

      const processEventBlock = (eventBlock: string) => {
        const lines = eventBlock.split(/\r?\n/);
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line || line.startsWith(':') || !line.startsWith('data:')) {
            continue;
          }
          const jsonText = line.slice(5).trim();
          if (!jsonText) continue;

          const parsed = JSON.parse(jsonText) as {
            text?: string;
            error?: string;
            done?: boolean;
          };

          if (parsed.error) {
            throw new Error(parsed.error);
          }

          if (parsed.text) {
            accumulatedText += parsed.text;
            const snapshot = accumulatedText;
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMsgId ? { ...msg, text: snapshot } : msg
              )
            );
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          if (buffer.trim()) {
            processEventBlock(buffer);
          }
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? '';

        for (const event of events) {
          processEventBlock(event);
        }
      }

      if (!accumulatedText.trim()) {
        setMessages((prev) => prev.filter((msg) => msg.id !== assistantMsgId));
        setErrorMessage('応答が空でした。もう一度お試しください。');
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      setMessages((prev) =>
        prev.filter((msg) => !(msg.id === assistantMsgId && !msg.text.trim()))
      );
      setErrorMessage(
        error instanceof Error
          ? error.message
          : '通信中にエラーが発生しました。'
      );
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void sendMessage(inputValue);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void sendMessage(inputValue);
    }
  };

  const handleClearChat = () => {
    abortControllerRef.current?.abort();
    setMessages([]);
    setErrorMessage(null);
    setIsStreaming(false);
  };

  const handleToggleOpen = () => {
    if (suppressNextToggleRef.current) return;
    setIsOpen((prev) => !prev);
  };

  const isCustomSize =
    panelSize.width !== DEFAULT_WIDTH || panelSize.height !== DEFAULT_HEIGHT;
  const canResetLayout = position !== null || isCustomSize;

  const handleResetLayout = () => {
    setPosition(null);
    setPanelSize(clampPanelSize(DEFAULT_WIDTH, DEFAULT_HEIGHT));
    prevSizeRef.current = null;
  };

  return (
    <div
      ref={containerRef}
      data-pdf-ignore="true"
      style={
        position
          ? {
              left: `${position.x}px`,
              top: `${position.y}px`,
              right: 'auto',
              bottom: 'auto',
            }
          : undefined
      }
      className={`fixed z-40 flex flex-col items-end ${
        position ? '' : 'bottom-5 right-5'
      }`}
    >
      {isOpen && (
        <section
          ref={panelRef}
          aria-label="Gemini チャットサポート"
          style={{
            width: `${panelSize.width}px`,
            height: `${panelSize.height}px`,
          }}
          className={`relative mb-3 flex max-h-[calc(100vh-5.5rem)] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl border border-[var(--theme-border)] bg-white ${
            isDragging || isResizing
              ? 'shadow-2xl ring-2 ring-[var(--theme-ring)] select-none'
              : 'shadow-xl'
          }`}
        >
          {/* Edge resize handles */}
          <div
            onPointerDown={(e) => startResize(e, 'n')}
            aria-hidden="true"
            className="absolute inset-x-3 top-0 z-20 h-2 cursor-ns-resize touch-none"
          />
          <div
            onPointerDown={(e) => startResize(e, 's')}
            aria-hidden="true"
            className="absolute inset-x-3 bottom-0 z-20 h-2 cursor-ns-resize touch-none"
          />
          <div
            onPointerDown={(e) => startResize(e, 'w')}
            aria-hidden="true"
            className="absolute inset-y-3 left-0 z-20 w-2 cursor-ew-resize touch-none"
          />
          <div
            onPointerDown={(e) => startResize(e, 'e')}
            aria-hidden="true"
            className="absolute inset-y-3 right-0 z-20 w-2 cursor-ew-resize touch-none"
          />

          {/* Corner resize handles */}
          <div
            onPointerDown={(e) => startResize(e, 'nw')}
            title="ドラッグしてサイズ変更"
            aria-hidden="true"
            className="group absolute left-0 top-0 z-30 flex h-4 w-4 cursor-nwse-resize items-start justify-start p-1 touch-none"
          >
            <span className="h-1.5 w-1.5 rounded-tl border-l-2 border-t-2 border-white/50 transition-colors group-hover:border-white" />
          </div>
          <div
            onPointerDown={(e) => startResize(e, 'ne')}
            title="ドラッグしてサイズ変更"
            aria-hidden="true"
            className="absolute right-0 top-0 z-30 h-4 w-4 cursor-nesw-resize touch-none"
          />
          <div
            onPointerDown={(e) => startResize(e, 'sw')}
            title="ドラッグしてサイズ変更"
            aria-hidden="true"
            className="absolute bottom-0 left-0 z-30 h-4 w-4 cursor-nesw-resize touch-none"
          />
          <div
            onPointerDown={(e) => startResize(e, 'se')}
            title="ドラッグしてサイズ変更"
            aria-hidden="true"
            className="group absolute bottom-0 right-0 z-30 flex h-4 w-4 cursor-nwse-resize items-end justify-end p-1 touch-none"
          >
            <span className="h-2 w-2 rounded-br border-b-2 border-r-2 border-slate-300 transition-colors group-hover:border-[var(--theme-primary)]" />
          </div>

          <div
            onPointerDown={(e) => startDrag(e, false)}
            title="ドラッグして位置を移動"
            className={`flex items-center justify-between gap-2 border-b border-black/10 bg-[var(--theme-primary)] px-4 py-3 text-[var(--theme-on-primary)] select-none touch-none ${
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <GripHorizontal
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[var(--theme-on-primary-muted)]"
              />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold tracking-tight whitespace-nowrap">
                  Gemini キャリア相談
                </h2>
                <p className="truncate text-[11px] text-[var(--theme-on-primary-muted)]">
                  ドラッグで移動・枠や角からサイズ変更
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {canResetLayout && (
                <button
                  type="button"
                  onClick={handleResetLayout}
                  className="rounded-md px-2 py-1 text-[11px] font-medium text-[var(--theme-on-primary-muted)] transition-colors hover:bg-black/10 hover:text-[var(--theme-on-primary)] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                >
                  元に戻す
                </button>
              )}
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearChat}
                  aria-label="会話履歴をクリア"
                  title="会話をクリア"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--theme-on-primary-muted)] transition-colors hover:bg-black/10 hover:text-[var(--theme-on-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                >
                  <RotateCcw aria-hidden="true" className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="チャットを閉じる"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--theme-on-primary-muted)] transition-colors hover:bg-black/10 hover:text-[var(--theme-on-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto bg-[var(--theme-surface-soft)] px-4 py-4">
            {apiKeyConfigured === false ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-4 text-xs leading-relaxed text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertCircle
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                  />
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <p className="font-semibold text-amber-950">
                      Gemini APIキーが未設定です
                    </p>
                    <p className="text-amber-900">
                      ローカル環境で「Geminiに相談」を利用するには、プロジェクト直下に{' '}
                      <code className="rounded bg-amber-100/90 px-1 py-0.5 font-mono text-[11px] font-semibold text-amber-950">
                        .env
                      </code>{' '}
                      ファイルを作成し、APIキーを設定する必要があります。
                    </p>
                    <div className="rounded-md border border-amber-200/80 bg-white p-2.5 text-[11px] text-slate-800">
                      <p className="font-medium text-slate-600">
                        1. プロジェクト直下の{' '}
                        <code className="font-mono font-semibold text-slate-900">
                          .env
                        </code>{' '}
                        に以下を記入（.env.example をコピー可）
                      </p>
                      <pre className="mt-1.5 overflow-x-auto rounded bg-slate-900 px-2.5 py-2 font-mono text-[11px] text-slate-100">
                        GEMINI_API_KEY=&quot;取得したAPIキー&quot;
                      </pre>
                      <p className="mt-2 font-medium text-slate-600">
                        2. 保存後、開発サーバー（
                        <code className="font-mono font-semibold text-slate-900">
                          npm run dev
                        </code>
                        ）を再起動してください。
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void checkApiStatus()}
                      className="inline-flex h-8 items-center justify-center rounded-md border border-amber-300 bg-white px-3 text-[11px] font-medium text-amber-950 transition-colors hover:bg-amber-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/30"
                    >
                      設定を再確認
                    </button>
                  </div>
                </div>
              </div>
            ) : messages.length === 0 ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-[var(--theme-border)] bg-white p-3.5 text-xs leading-relaxed text-slate-700">
                  こんにちは。再就職に向けた自己分析や条件の重みづけ、業界・職種選びについて何でもご相談ください。画面で設定している内容を踏まえてアドバイスします。
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-medium text-slate-500">
                    よくある相談例
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {QUICK_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendMessage(prompt)}
                        className="rounded-lg border border-[var(--theme-border)] bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {messages.map((message) => {
                  const isUser = message.role === 'user';
                  const isPendingResponse =
                    !isUser && !message.text && isStreaming;
                  return (
                    <div
                      key={message.id}
                      className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                          isUser
                            ? 'bg-[var(--theme-primary)] text-[var(--theme-on-primary)]'
                            : 'border border-[var(--theme-border)] bg-white text-slate-800'
                        }`}
                      >
                        {isPendingResponse ? (
                          <span className="inline-flex items-center gap-1.5 text-slate-500">
                            <Loader2
                              aria-hidden="true"
                              className="h-3.5 w-3.5 animate-spin"
                            />
                            <span>回答を作成中...</span>
                          </span>
                        ) : (
                          message.text
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                {errorMessage}
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-[var(--theme-border)] bg-white p-3"
          >
            <div className="flex items-end gap-2">
              <label htmlFor="gemini-chat-input" className="sr-only">
                Geminiへのメッセージを入力
              </label>
              <textarea
                ref={inputRef}
                id="gemini-chat-input"
                rows={1}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  apiKeyConfigured === false
                    ? '.env に GEMINI_API_KEY を設定すると利用できます'
                    : '質問や相談内容を入力...'
                }
                maxLength={2000}
                disabled={isStreaming || apiKeyConfigured === false}
                className="max-h-28 min-h-[40px] flex-1 resize-none rounded-lg border border-[var(--theme-border-control)] bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] disabled:bg-slate-50"
              />
              <button
                type="submit"
                disabled={
                  isStreaming ||
                  apiKeyConfigured === false ||
                  !inputValue.trim()
                }
                aria-label="送信"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--theme-primary)] text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
              >
                {isStreaming ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  <Send aria-hidden="true" className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="mt-1.5 text-[10px] text-slate-400">
              Enterで送信 · Shift + Enterで改行
            </p>
          </form>
        </section>
      )}

      <button
        type="button"
        onPointerDown={(e) => startDrag(e, true)}
        onClick={handleToggleOpen}
        aria-expanded={isOpen}
        aria-label={
          isOpen ? 'Geminiチャットを閉じる' : 'Geminiにチャットで相談する'
        }
        title="クリックで開閉・ドラッグで位置を移動"
        className={`inline-flex h-12 items-center gap-2 rounded-full bg-[var(--theme-primary)] px-5 text-sm font-semibold text-[var(--theme-on-primary)] shadow-md transition-shadow duration-150 select-none touch-none hover:bg-[var(--theme-primary-hover)] hover:shadow-lg whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] focus-visible:ring-offset-2 ${
          isDragging ? 'cursor-grabbing shadow-xl' : 'cursor-grab'
        }`}
      >
        {isOpen ? (
          <>
            <X aria-hidden="true" className="h-4 w-4" />
            <span>閉じる</span>
          </>
        ) : (
          <>
            <MessageCircle aria-hidden="true" className="h-4 w-4" />
            <span>Geminiに相談</span>
          </>
        )}
      </button>
    </div>
  );
}
