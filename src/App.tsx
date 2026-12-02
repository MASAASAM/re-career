import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FileDown,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { INDUSTRIES } from './data/industries';
import {
  DEFAULT_WEIGHT_CRITERIA,
  INITIAL_WEIGHTS,
  WEIGHT_CATEGORIES,
  type WeightCriterion,
} from './data/weights';
import { IndustrySelectStep } from './components/IndustrySelectStep';
import { RoleTagStep } from './components/RoleTagStep';
import { SelectionSummary } from './components/SelectionSummary';
import { WeightingStep } from './components/WeightingStep';
import { WeightingSummary } from './components/WeightingSummary';
import { ThemeColorPicker } from './components/ThemeColorPicker';
import {
  GeminiChatWidget,
  type ChatContextSummary,
} from './components/GeminiChatWidget';
import { exportElementToA4Pdf } from './utils/exportPdf';
import {
  exportSettingsAsJson,
  parseImportedSettingsJson,
} from './utils/settingsTransfer';
import {
  DEFAULT_THEME_COLOR,
  applyThemeTokensToDocument,
  isValidHexColor,
  normalizeHex,
} from './utils/themeColor';

type ActiveScreen = 'weights' | 'selection';

interface FeedbackBanner {
  type: 'success' | 'error';
  message: string;
}

const THEME_STORAGE_KEY = 'career-step-theme-color';
const RECENT_COLORS_STORAGE_KEY = 'career-step-recent-theme-colors';
const MAX_RECENT_COLORS = 6;

function loadStoredThemeColor(): string {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && isValidHexColor(saved)) {
      return normalizeHex(saved);
    }
  } catch {
    // Ignore storage access restrictions
  }
  return DEFAULT_THEME_COLOR;
}

function loadStoredRecentColors(initialColor: string): string[] {
  const base = normalizeHex(initialColor);
  try {
    const raw = window.localStorage.getItem(RECENT_COLORS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .filter((item): item is string => typeof item === 'string' && isValidHexColor(item))
          .map((item) => normalizeHex(item));
        const unique = Array.from(new Set([base, ...cleaned])).slice(
          0,
          MAX_RECENT_COLORS
        );
        if (unique.length > 0) return unique;
      }
    }
  } catch {
    // Ignore storage parse or access failures
  }
  return [base];
}

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('weights');
  const [themeColor, setThemeColor] = useState<string>(() =>
    loadStoredThemeColor()
  );
  const [recentColors, setRecentColors] = useState<string[]>(() =>
    loadStoredRecentColors(loadStoredThemeColor())
  );
  const printableAreaRef = useRef<HTMLElement | null>(null);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  useEffect(() => {
    applyThemeTokensToDocument(themeColor);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeColor);
    } catch {
      // Ignore storage write restrictions
    }
  }, [themeColor]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        RECENT_COLORS_STORAGE_KEY,
        JSON.stringify(recentColors)
      );
    } catch {
      // Ignore storage write restrictions
    }
  }, [recentColors]);

  const handleSelectThemeColor = (hex: string) => {
    const normalized = normalizeHex(hex);
    setThemeColor(normalized);
    setRecentColors((prev) =>
      [normalized, ...prev.filter((item) => item !== normalized)].slice(
        0,
        MAX_RECENT_COLORS
      )
    );
  };

  const handleResetThemeColor = () => {
    handleSelectThemeColor(DEFAULT_THEME_COLOR);
  };

  // Step 1 state: priority weights, must-have flags & comments
  const [criteria, setCriteria] = useState<WeightCriterion[]>(
    DEFAULT_WEIGHT_CRITERIA
  );
  const [weights, setWeights] = useState<Record<string, number>>(INITIAL_WEIGHTS);
  const [requiredCriteriaIds, setRequiredCriteriaIds] = useState<string[]>([]);
  const [unneededCriteriaIds, setUnneededCriteriaIds] = useState<string[]>([]);
  const [comments, setComments] = useState<Record<string, string>>({});

  // Step 2 & 3 state: industry & roles
  const [selectedIndustryId, setSelectedIndustryId] = useState<string>('');
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [customRolesByIndustry, setCustomRolesByIndustry] = useState<
    Record<string, string[]>
  >({});
  const [isSelectionConfirmed, setIsSelectionConfirmed] =
    useState<boolean>(false);

  const selectedIndustry = useMemo(
    () => INDUSTRIES.find((industry) => industry.id === selectedIndustryId),
    [selectedIndustryId]
  );

  const availableRoles = useMemo(() => {
    if (!selectedIndustry) return [];
    const customRoles = customRolesByIndustry[selectedIndustry.id] ?? [];
    return [...selectedIndustry.roles, ...customRoles];
  }, [selectedIndustry, customRolesByIndustry]);

  const totalWeightScore = useMemo(
    () =>
      criteria.reduce((sum, criterion) => sum + (weights[criterion.id] ?? 0), 0),
    [criteria, weights]
  );

  const activeWeightCount = useMemo(
    () => criteria.filter((criterion) => (weights[criterion.id] ?? 0) > 0).length,
    [criteria, weights]
  );

  const scoredCategories = useMemo(() => {
    return WEIGHT_CATEGORIES.map((category) => {
      const items = criteria.filter((item) => item.categoryId === category.id);
      if (items.length === 0) return null;
      const averageScore =
        items.reduce((sum, item) => sum + (weights[item.id] ?? 0), 0) /
        items.length;
      return { label: category.label, averageScore };
    })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .sort((a, b) => b.averageScore - a.averageScore);
  }, [criteria, weights]);

  const topCategoryLabel = scoredCategories[0]?.label;

  const chatContext = useMemo<ChatContextSummary>(() => {
    const requiredSet = new Set(requiredCriteriaIds);
    const unneededSet = new Set(unneededCriteriaIds);

    const requiredCriteria = criteria
      .filter((item) => requiredSet.has(item.id))
      .map((item) => ({
        label: item.label,
        comment: (comments[item.id] ?? '').trim() || undefined,
      }));

    const unneededCriteria = criteria
      .filter((item) => unneededSet.has(item.id))
      .map((item) => ({
        label: item.label,
        comment: (comments[item.id] ?? '').trim() || undefined,
      }));

    const topCriteria = [...criteria]
      .map((item) => ({
        label: item.label,
        score: weights[item.id] ?? 0,
        comment: (comments[item.id] ?? '').trim() || undefined,
      }))
      .filter((item) => item.score > 0 || Boolean(item.comment))
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);

    return {
      activeScreen,
      selectedIndustryName: selectedIndustry?.name,
      selectedRoles,
      requiredCriteria,
      unneededCriteria,
      topCategories: scoredCategories.slice(0, 4),
      topCriteria,
    };
  }, [
    activeScreen,
    comments,
    criteria,
    requiredCriteriaIds,
    unneededCriteriaIds,
    scoredCategories,
    selectedIndustry,
    selectedRoles,
    weights,
  ]);

  const handleSelectIndustry = (industryId: string) => {
    setSelectedIndustryId(industryId);
    setSelectedRoles([]);
    setIsSelectionConfirmed(false);
  };

  const handleToggleRole = (role: string) => {
    setSelectedRoles((prev) =>
      prev.includes(role) ? prev.filter((item) => item !== role) : [...prev, role]
    );
    setIsSelectionConfirmed(false);
  };

  const handleSelectAllRoles = () => {
    setSelectedRoles(availableRoles);
    setIsSelectionConfirmed(false);
  };

  const handleClearRoles = () => {
    setSelectedRoles([]);
    setIsSelectionConfirmed(false);
  };

  const handleAddCustomRole = (role: string) => {
    if (!selectedIndustry) return;

    const alreadyExists = availableRoles.includes(role);
    if (!alreadyExists) {
      setCustomRolesByIndustry((prev) => ({
        ...prev,
        [selectedIndustry.id]: [...(prev[selectedIndustry.id] ?? []), role],
      }));
    }

    setSelectedRoles((prev) => (prev.includes(role) ? prev : [...prev, role]));
    setIsSelectionConfirmed(false);
  };

  const handleRemoveRole = (role: string) => {
    setSelectedRoles((prev) => prev.filter((item) => item !== role));
    setIsSelectionConfirmed(false);
  };

  const handleResetSelection = () => {
    setSelectedIndustryId('');
    setSelectedRoles([]);
    setIsSelectionConfirmed(false);
  };

  const handleChangeWeight = (criterionId: string, value: number) => {
    const clamped = Math.max(0, Math.min(10, Math.round(value)));
    setWeights((prev) => ({ ...prev, [criterionId]: clamped }));
    if (clamped < 10) {
      setRequiredCriteriaIds((prev) =>
        prev.includes(criterionId)
          ? prev.filter((id) => id !== criterionId)
          : prev
      );
    }
    if (clamped > 0) {
      setUnneededCriteriaIds((prev) =>
        prev.includes(criterionId)
          ? prev.filter((id) => id !== criterionId)
          : prev
      );
    }
  };

  const handleToggleRequired = (criterionId: string) => {
    const isCurrentlyRequired = requiredCriteriaIds.includes(criterionId);
    if (isCurrentlyRequired) {
      setRequiredCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
    } else {
      setRequiredCriteriaIds((prev) =>
        prev.includes(criterionId) ? prev : [...prev, criterionId]
      );
      setUnneededCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
      setWeights((prevWeights) => ({ ...prevWeights, [criterionId]: 10 }));
    }
  };

  const handleToggleUnneeded = (criterionId: string) => {
    const isCurrentlyUnneeded = unneededCriteriaIds.includes(criterionId);
    if (isCurrentlyUnneeded) {
      setUnneededCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
    } else {
      setUnneededCriteriaIds((prev) =>
        prev.includes(criterionId) ? prev : [...prev, criterionId]
      );
      setRequiredCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
      setWeights((prevWeights) => ({ ...prevWeights, [criterionId]: 0 }));
    }
  };

  const handleChangeComment = (criterionId: string, comment: string) => {
    setComments((prev) => ({ ...prev, [criterionId]: comment }));
  };

  const handleApplyPreset = (presetWeights: Record<string, number>) => {
    setWeights((prev) => {
      const next: Record<string, number> = { ...prev };
      for (const criterion of criteria) {
        if (criterion.id in presetWeights) {
          next[criterion.id] = presetWeights[criterion.id];
        }
      }
      return next;
    });
    setRequiredCriteriaIds([]);
    setUnneededCriteriaIds([]);
  };

  const handleAddCriterion = (label: string) => {
    const alreadyExists = criteria.some((item) => item.label === label);
    if (alreadyExists) return;

    const newId = `custom-${Date.now()}`;
    setCriteria((prev) => [
      ...prev,
      {
        id: newId,
        categoryId: 'custom',
        label,
        description: '追加した独自条件',
        commentPlaceholder: '例：重視する理由や希望条件を一言で記入',
        isCustom: true,
      },
    ]);
    setWeights((prev) => ({ ...prev, [newId]: 5 }));
  };

  const handleRemoveCriterion = (criterionId: string) => {
    setCriteria((prev) => prev.filter((item) => item.id !== criterionId));
    setWeights((prev) => {
      const next = { ...prev };
      delete next[criterionId];
      return next;
    });
    setRequiredCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
    setUnneededCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
    setComments((prev) => {
      const next = { ...prev };
      delete next[criterionId];
      return next;
    });
  };

  const handleResetWeights = () => {
    const resetMap: Record<string, number> = {};
    for (const criterion of criteria) {
      resetMap[criterion.id] = 5;
    }
    setWeights(resetMap);
    setRequiredCriteriaIds([]);
    setUnneededCriteriaIds([]);
    setComments({});
  };

  const handleExportSettings = () => {
    try {
      const filename = exportSettingsAsJson({
        activeScreen,
        themeColor,
        selectedIndustryId,
        selectedRoles,
        customRolesByIndustry,
        criteria,
        weights,
        requiredCriteriaIds,
        unneededCriteriaIds,
        comments,
      });
      setFeedback({
        type: 'success',
        message: `設定ファイル（${filename}）をエクスポートしました。`,
      });
    } catch {
      setFeedback({
        type: 'error',
        message: '設定のエクスポートに失敗しました。もう一度お試しください。',
      });
    }
  };

  const handleTriggerImport = () => {
    importFileInputRef.current?.click();
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const imported = parseImportedSettingsJson(text);

      if (imported.screenId) {
        setActiveScreen(imported.screenId);
      }
      if (imported.themeColor) {
        handleSelectThemeColor(imported.themeColor);
      }
      setCriteria(imported.criteria);
      setWeights(imported.weights);
      setRequiredCriteriaIds(imported.requiredCriteriaIds);
      setUnneededCriteriaIds(imported.unneededCriteriaIds);
      setComments(imported.comments);
      setSelectedIndustryId(imported.selectedIndustryId);
      setCustomRolesByIndustry(imported.customRolesByIndustry);
      setSelectedRoles(imported.selectedRoles);
      setIsSelectionConfirmed(false);

      const importedIndustry = INDUSTRIES.find(
        (item) => item.id === imported.selectedIndustryId
      );
      const summaryDetail = importedIndustry
        ? `（業界：${importedIndustry.name}・職種 ${imported.selectedRoles.length} 件）`
        : '（重みづけ・コメントを反映）';

      setFeedback({
        type: 'success',
        message: `設定ファイルをインポートしました${summaryDetail}。`,
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : '設定ファイルの読み込みに失敗しました。',
      });
    }
  };

  const handleDownloadPdf = async () => {
    const target = printableAreaRef.current;
    if (!target || isExportingPdf) return;

    setIsExportingPdf(true);
    setFeedback(null);

    try {
      const prefix =
        activeScreen === 'weights'
          ? '再就職_01_条件の重みづけ'
          : '再就職_02-03_業界・職種選択';
      await exportElementToA4Pdf(target, prefix);
    } catch {
      setFeedback({
        type: 'error',
        message: 'PDFの作成に失敗しました。もう一度お試しください。',
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--theme-canvas)] text-slate-900">
      <header className="border-b border-[var(--theme-border)] bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-8 px-6 py-4">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            再就職キャリアステップ
          </span>

          <nav
            aria-label="ステップ切り替え"
            className="hidden sm:flex items-center gap-6 text-sm"
          >
            <button
              type="button"
              onClick={() => {
                setActiveScreen('weights');
                setFeedback(null);
              }}
              aria-current={activeScreen === 'weights' ? 'page' : undefined}
              className={`border-b-2 py-1 font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                activeScreen === 'weights'
                  ? 'border-[var(--theme-primary)] text-[var(--theme-ink)]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              01. 条件の重みづけ
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveScreen('selection');
                setFeedback(null);
              }}
              aria-current={activeScreen === 'selection' ? 'page' : undefined}
              className={`border-b-2 py-1 font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                activeScreen === 'selection'
                  ? 'border-[var(--theme-primary)] text-[var(--theme-ink)]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              02–03. 業界・職種
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--theme-primary)] px-4 py-2 text-xs font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] disabled:cursor-wait disabled:opacity-70 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] focus-visible:ring-offset-1"
            >
              {isExportingPdf ? (
                <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              <span>{isExportingPdf ? 'PDF作成中...' : 'A4 PDFダウンロード'}</span>
            </button>
          </div>
        </div>

        <nav
          aria-label="モバイル用ステップ切り替え"
          className="flex border-t border-[var(--theme-border-subtle)] px-6 sm:hidden"
        >
          <button
            type="button"
            onClick={() => {
              setActiveScreen('weights');
              setFeedback(null);
            }}
            aria-current={activeScreen === 'weights' ? 'page' : undefined}
            className={`flex-1 border-b-2 py-2.5 text-center text-xs font-medium whitespace-nowrap ${
              activeScreen === 'weights'
                ? 'border-[var(--theme-primary)] text-[var(--theme-ink)]'
                : 'border-transparent text-slate-500'
            }`}
          >
            01. 条件の重みづけ
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveScreen('selection');
              setFeedback(null);
            }}
            aria-current={activeScreen === 'selection' ? 'page' : undefined}
            className={`flex-1 border-b-2 py-2.5 text-center text-xs font-medium whitespace-nowrap ${
              activeScreen === 'selection'
                ? 'border-[var(--theme-primary)] text-[var(--theme-ink)]'
                : 'border-transparent text-slate-500'
            }`}
          >
            02–03. 業界・職種
          </button>
        </nav>
      </header>

      <div className="border-b border-[var(--theme-border)] bg-[var(--theme-surface-sub)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-2.5">
          <span className="text-xs text-slate-600">
            設定データの保存・復元とテーマカラー調整
          </span>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <ThemeColorPicker
              selectedColor={themeColor}
              recentColors={recentColors}
              onSelectColor={handleSelectThemeColor}
              onResetDefault={handleResetThemeColor}
            />
            <span
              aria-hidden="true"
              className="hidden h-4 w-px bg-[var(--theme-border-control)] sm:inline-block"
            />
            <input
              ref={importFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFileChange}
              className="sr-only"
              aria-label="設定JSONファイルをインポート"
            />
            <button
              type="button"
              onClick={handleTriggerImport}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--theme-border-control)] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
            >
              <Upload aria-hidden="true" className="h-3.5 w-3.5 text-[var(--theme-ink)]" />
              <span>設定をインポート</span>
            </button>
            <button
              type="button"
              onClick={handleExportSettings}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--theme-border-control)] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
            >
              <Download aria-hidden="true" className="h-3.5 w-3.5 text-[var(--theme-ink)]" />
              <span>設定をエクスポート</span>
            </button>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className="mx-auto mt-4 max-w-5xl px-6"
        >
          <div
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs font-medium ${
              feedback.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' && (
                <CheckCircle2
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-emerald-700"
                />
              )}
              <span>{feedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="通知を閉じる"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded opacity-70 hover:opacity-100"
            >
              <X aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <main
        ref={printableAreaRef}
        className="mx-auto max-w-5xl bg-[var(--theme-canvas)] px-6 pt-8 pb-24 sm:pt-10"
      >
        {activeScreen === 'weights' ? (
          <>
            <div className="max-w-2xl">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
                自己分析・就職条件の重みづけ
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-slate-600">
                まずは8カテゴリ・{criteria.length}項目の細かな軸から自分の価値観を整理します。重みづけと一言コメントをまとめたうえで、次の業界・職種選択へ進みましょう。
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <WeightingStep
                  criteria={criteria}
                  weights={weights}
                  requiredCriteriaIds={requiredCriteriaIds}
                  unneededCriteriaIds={unneededCriteriaIds}
                  comments={comments}
                  totalScore={totalWeightScore}
                  onChangeWeight={handleChangeWeight}
                  onToggleRequired={handleToggleRequired}
                  onToggleUnneeded={handleToggleUnneeded}
                  onChangeComment={handleChangeComment}
                  onApplyPreset={handleApplyPreset}
                  onAddCriterion={handleAddCriterion}
                  onRemoveCriterion={handleRemoveCriterion}
                />
              </div>

              <div className="lg:col-span-4">
                <WeightingSummary
                  selectedIndustry={selectedIndustry}
                  selectedRoles={selectedRoles}
                  criteria={criteria}
                  weights={weights}
                  requiredCriteriaIds={requiredCriteriaIds}
                  unneededCriteriaIds={unneededCriteriaIds}
                  comments={comments}
                  totalScore={totalWeightScore}
                  onToggleRequired={handleToggleRequired}
                  onToggleUnneeded={handleToggleUnneeded}
                  onProceedToSelection={() => {
                    setActiveScreen('selection');
                    setFeedback(null);
                  }}
                  onResetWeights={handleResetWeights}
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="max-w-2xl">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
                希望する業界と職種を選択
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-slate-600">
                自己分析で整理した重みづけを踏まえて、目指す業界と希望する職種を設定します。職種はタグ形式で複数選択できます。
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
              <div className="divide-y divide-[var(--theme-border)] rounded-xl border border-[var(--theme-border)] bg-white lg:col-span-8">
                <IndustrySelectStep
                  industries={INDUSTRIES}
                  selectedIndustryId={selectedIndustryId}
                  onSelectIndustry={handleSelectIndustry}
                />

                <RoleTagStep
                  selectedIndustry={selectedIndustry}
                  availableRoles={availableRoles}
                  selectedRoles={selectedRoles}
                  onToggleRole={handleToggleRole}
                  onSelectAllRoles={handleSelectAllRoles}
                  onClearRoles={handleClearRoles}
                  onAddCustomRole={handleAddCustomRole}
                />
              </div>

              <div className="lg:col-span-4">
                <SelectionSummary
                  topCategoryLabel={topCategoryLabel}
                  activeWeightCount={activeWeightCount}
                  requiredCount={requiredCriteriaIds.length}
                  unneededCount={unneededCriteriaIds.length}
                  selectedIndustry={selectedIndustry}
                  selectedRoles={selectedRoles}
                  isConfirmed={isSelectionConfirmed}
                  onRemoveRole={handleRemoveRole}
                  onBackToWeights={() => {
                    setActiveScreen('weights');
                    setFeedback(null);
                  }}
                  onConfirm={() => {
                    if (!selectedIndustry || selectedRoles.length === 0) return;
                    setIsSelectionConfirmed(true);
                  }}
                  onEditAgain={() => setIsSelectionConfirmed(false)}
                  onReset={handleResetSelection}
                />
              </div>
            </div>
          </>
        )}
      </main>

      <GeminiChatWidget context={chatContext} />
    </div>
  );
}
