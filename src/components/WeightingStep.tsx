import { useMemo, useState, type DragEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  MessageSquare,
  Minus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  WEIGHT_CATEGORIES,
  WEIGHT_PRESETS,
  getWeightLabel,
  type WeightCategoryId,
  type WeightCriterion,
} from '../data/weights';

interface WeightingStepProps {
  criteria: WeightCriterion[];
  weights: Record<string, number>;
  requiredCriteriaIds: string[];
  unneededCriteriaIds: string[];
  comments: Record<string, string>;
  totalScore: number;
  onChangeWeight: (criterionId: string, value: number) => void;
  onToggleRequired: (criterionId: string) => void;
  onToggleUnneeded: (criterionId: string) => void;
  onChangeComment: (criterionId: string, comment: string) => void;
  onApplyPreset: (presetWeights: Record<string, number>) => void;
  onAddCriterion: (label: string) => void;
  onRemoveCriterion: (criterionId: string) => void;
  onMoveCustomCriterion: (
    criterionId: string,
    direction: 'up' | 'down',
    visibleIds?: string[]
  ) => void;
  onReorderCustomCriterion: (sourceId: string, targetId: string) => void;
}

type CategoryFilter = 'all' | 'required' | 'unneeded' | WeightCategoryId;

export function WeightingStep({
  criteria,
  weights,
  requiredCriteriaIds,
  unneededCriteriaIds,
  comments,
  totalScore,
  onChangeWeight,
  onToggleRequired,
  onToggleUnneeded,
  onChangeComment,
  onApplyPreset,
  onAddCriterion,
  onRemoveCriterion,
  onMoveCustomCriterion,
  onReorderCustomCriterion,
}: WeightingStepProps) {
  const [selectedCategory, setSelectedCategory] =
    useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [armedCriterionDragId, setArmedCriterionDragId] = useState<
    string | null
  >(null);
  const [draggedCriterionId, setDraggedCriterionId] = useState<string | null>(
    null
  );
  const [dragOverCriterionId, setDragOverCriterionId] = useState<string | null>(
    null
  );

  const requiredSet = useMemo(
    () => new Set(requiredCriteriaIds),
    [requiredCriteriaIds]
  );

  const unneededSet = useMemo(
    () => new Set(unneededCriteriaIds),
    [unneededCriteriaIds]
  );

  const visibleCategories = useMemo(() => {
    const activeCategoryIds = new Set(criteria.map((item) => item.categoryId));
    return WEIGHT_CATEGORIES.filter((category) =>
      activeCategoryIds.has(category.id)
    );
  }, [criteria]);

  const effectiveCategory = useMemo<CategoryFilter>(() => {
    if (selectedCategory === 'all') return 'all';
    if (selectedCategory === 'required') {
      return requiredCriteriaIds.length > 0 ? 'required' : 'all';
    }
    if (selectedCategory === 'unneeded') {
      return unneededCriteriaIds.length > 0 ? 'unneeded' : 'all';
    }
    const exists = visibleCategories.some((cat) => cat.id === selectedCategory);
    return exists ? selectedCategory : 'all';
  }, [
    selectedCategory,
    visibleCategories,
    requiredCriteriaIds.length,
    unneededCriteriaIds.length,
  ]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const groupedCriteria = useMemo(() => {
    const categoriesToShow =
      effectiveCategory === 'all' ||
      effectiveCategory === 'required' ||
      effectiveCategory === 'unneeded'
        ? visibleCategories
        : visibleCategories.filter((cat) => cat.id === effectiveCategory);

    return categoriesToShow
      .map((category) => {
        const items = criteria.filter((item) => {
          if (item.categoryId !== category.id) return false;
          if (effectiveCategory === 'required' && !requiredSet.has(item.id)) {
            return false;
          }
          if (effectiveCategory === 'unneeded' && !unneededSet.has(item.id)) {
            return false;
          }
          if (!normalizedQuery) return true;
          const comment = (comments[item.id] ?? '').toLowerCase();
          return (
            item.label.toLowerCase().includes(normalizedQuery) ||
            item.description.toLowerCase().includes(normalizedQuery) ||
            comment.includes(normalizedQuery)
          );
        });
        const categoryScore = items.reduce(
          (sum, item) => sum + (weights[item.id] ?? 0),
          0
        );
        const categoryPercentage =
          totalScore > 0
            ? Math.round((categoryScore / totalScore) * 1000) / 10
            : 0;
        return { category, items, categoryPercentage };
      })
      .filter((group) => group.items.length > 0);
  }, [
    criteria,
    comments,
    effectiveCategory,
    normalizedQuery,
    requiredSet,
    unneededSet,
    totalScore,
    visibleCategories,
    weights,
  ]);

  const matchedCount = useMemo(
    () => groupedCriteria.reduce((sum, group) => sum + group.items.length, 0),
    [groupedCriteria]
  );

  const handleAddSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = customLabel.trim();
    if (!trimmed) return;
    onAddCriterion(trimmed);
    setCustomLabel('');
  };

  const resetCriterionDrag = () => {
    setArmedCriterionDragId(null);
    setDraggedCriterionId(null);
    setDragOverCriterionId(null);
  };

  const handleCriterionDragStart = (
    e: DragEvent<HTMLDivElement>,
    criterionId: string
  ) => {
    if (armedCriterionDragId !== criterionId) {
      e.preventDefault();
      return;
    }
    setDraggedCriterionId(criterionId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', criterionId);
  };

  const handleCriterionDragOver = (
    e: DragEvent<HTMLDivElement>,
    targetId: string
  ) => {
    if (!draggedCriterionId || draggedCriterionId === targetId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverCriterionId !== targetId) {
      setDragOverCriterionId(targetId);
    }
  };

  const handleCriterionDrop = (
    e: DragEvent<HTMLDivElement>,
    targetId: string
  ) => {
    if (!draggedCriterionId) return;
    e.preventDefault();
    if (draggedCriterionId !== targetId) {
      onReorderCustomCriterion(draggedCriterionId, targetId);
    }
    resetCriterionDrag();
  };

  return (
    <section
      aria-labelledby="step-weights-heading"
      className="divide-y divide-[var(--theme-border)] rounded-xl border border-[var(--theme-border)] bg-white"
    >
      <div className="p-6 sm:p-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="step-weights-heading"
            className="text-lg font-semibold tracking-tight text-slate-900"
          >
            <span className="mr-2 font-semibold text-[var(--theme-ink)] tabular-nums">01.</span>
            自己分析・条件の重みづけ
          </h2>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            全 {criteria.length} 項目 · 不要 ＋ 0〜10段階 ＋ 必須
          </span>
        </div>

        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          細分化された各項目を 0〜10 段階で調整し、絶対に外せない条件には「必須」（10固定）、必要としない条件には「不要」（0固定）にチェックを入れてください。
        </p>

        <div
          data-pdf-ignore="true"
          className="mt-5 flex flex-wrap items-center gap-2"
        >
          <span className="mr-1 text-xs font-medium text-slate-500">
            テンプレート:
          </span>
          {WEIGHT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApplyPreset(preset.weights)}
              className="inline-flex min-h-[34px] items-center rounded-lg border border-[var(--theme-border-control)] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div data-pdf-ignore="true" className="mt-5 space-y-3">
          <div className="relative">
            <label htmlFor="criteria-search-input" className="sr-only">
              項目をキーワードで絞り込む
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
            <input
              id="criteria-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="キーワードで項目を絞り込む（例：残業、手当、評価、リモート）"
              className="h-10 w-full rounded-lg border border-[var(--theme-border-control)] bg-white pl-10 pr-9 text-xs text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="検索キーワードをクリア"
                className="absolute right-2.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-[var(--theme-surface-sub)] hover:text-slate-700"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="カテゴリ絞り込み"
            className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[var(--theme-surface-tray)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveCategory === 'all'}
              onClick={() => setSelectedCategory('all')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                effectiveCategory === 'all'
                  ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              すべて（{criteria.length}）
            </button>

            {requiredCriteriaIds.length > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveCategory === 'required'}
                onClick={() => setSelectedCategory('required')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700/30 ${
                  effectiveCategory === 'required'
                    ? 'bg-white text-rose-800 shadow-xs'
                    : 'text-rose-800/80 hover:text-rose-900'
                }`}
              >
                必須のみ（{requiredCriteriaIds.length}）
              </button>
            )}

            {unneededCriteriaIds.length > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveCategory === 'unneeded'}
                onClick={() => setSelectedCategory('unneeded')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500/30 ${
                  effectiveCategory === 'unneeded'
                    ? 'bg-white text-slate-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                不要のみ（{unneededCriteriaIds.length}）
              </button>
            )}

            {visibleCategories.map((category) => {
              const count = criteria.filter(
                (item) => item.categoryId === category.id
              ).length;
              const isActive = effectiveCategory === category.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setSelectedCategory(category.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                    isActive
                      ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {category.label}（{count}）
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {matchedCount === 0 ? (
        <div className="px-6 py-12 text-center sm:px-8">
          <p className="text-sm font-medium text-slate-700">
            「{searchQuery}」に一致する項目が見つかりませんでした
          </p>
          <p className="mt-1 text-xs text-slate-500">
            キーワードを変更するか、下のフォームから独自の重視項目として追加できます。
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--theme-border)]">
          {groupedCriteria.map(({ category, items, categoryPercentage }) => (
            <div key={category.id}>
              <div className="flex items-baseline justify-between bg-[var(--theme-surface-sub)] px-6 py-2.5 sm:px-8">
                <h3 className="text-xs font-semibold text-[var(--theme-ink)]">
                  {category.label}
                </h3>
                <span className="text-xs text-slate-500 tabular-nums">
                  {items.length} 項目 · 構成比 {categoryPercentage.toFixed(1)}%
                </span>
              </div>

              <div className="divide-y divide-[var(--theme-border-subtle)]">
                {items.map((criterion, itemIndex) => {
                  const isRequired = requiredSet.has(criterion.id);
                  const isUnneeded = unneededSet.has(criterion.id);
                  const score = weights[criterion.id] ?? 0;
                  const comment = comments[criterion.id] ?? '';
                  const percentage =
                    totalScore > 0
                      ? Math.round((score / totalScore) * 1000) / 10
                      : 0;
                  const fillPercent = (score / 10) * 100;
                  const levelText = isRequired
                    ? '必須'
                    : isUnneeded
                      ? '不要'
                      : getWeightLabel(score);
                  const isCustomGroup = category.id === 'custom';
                  const canReorderCustom =
                    Boolean(criterion.isCustom) &&
                    isCustomGroup &&
                    items.length > 1;
                  const visibleCustomIds = isCustomGroup
                    ? items.map((item) => item.id)
                    : [];
                  const isDraggingCriterion =
                    draggedCriterionId === criterion.id;
                  const isDragOverCriterion =
                    dragOverCriterionId === criterion.id;

                  return (
                    <div
                      key={criterion.id}
                      draggable={
                        canReorderCustom &&
                        armedCriterionDragId === criterion.id
                      }
                      onDragStart={
                        canReorderCustom
                          ? (e) => handleCriterionDragStart(e, criterion.id)
                          : undefined
                      }
                      onDragOver={
                        canReorderCustom
                          ? (e) => handleCriterionDragOver(e, criterion.id)
                          : undefined
                      }
                      onDrop={
                        canReorderCustom
                          ? (e) => handleCriterionDrop(e, criterion.id)
                          : undefined
                      }
                      onDragEnd={
                        canReorderCustom ? resetCriterionDrag : undefined
                      }
                      className={`px-6 py-4 transition-colors sm:px-8 ${
                        isRequired
                          ? 'bg-rose-50/40'
                          : isUnneeded
                            ? 'bg-slate-100/70'
                            : ''
                      } ${isDraggingCriterion ? 'opacity-60' : ''} ${
                        isDragOverCriterion
                          ? 'ring-2 ring-inset ring-[var(--theme-primary)]'
                          : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {canReorderCustom && (
                              <button
                                type="button"
                                data-pdf-ignore="true"
                                onPointerDown={() =>
                                  setArmedCriterionDragId(criterion.id)
                                }
                                onPointerUp={() =>
                                  setArmedCriterionDragId(null)
                                }
                                onPointerCancel={() =>
                                  setArmedCriterionDragId(null)
                                }
                                title="ドラッグして並び替え"
                                aria-label={`${criterion.label}をドラッグして並び替え`}
                                className="inline-flex h-6 w-5 shrink-0 cursor-grab items-center justify-center rounded text-slate-400 transition-colors hover:bg-[var(--theme-surface-sub)] hover:text-slate-700 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                              >
                                <GripVertical
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5"
                                />
                              </button>
                            )}
                            <label
                              htmlFor={`weight-slider-${criterion.id}`}
                              className={`text-sm font-semibold ${
                                isUnneeded ? 'text-slate-500' : 'text-slate-900'
                              }`}
                            >
                              {criterion.label}
                            </label>
                            {criterion.isCustom && (
                              <div
                                data-pdf-ignore="true"
                                className="ml-0.5 inline-flex items-center gap-0.5"
                              >
                                {canReorderCustom && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onMoveCustomCriterion(
                                          criterion.id,
                                          'up',
                                          visibleCustomIds
                                        )
                                      }
                                      disabled={itemIndex === 0}
                                      title="1つ上へ移動"
                                      aria-label={`${criterion.label}を1つ上へ移動`}
                                      className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-[var(--theme-surface-sub)] hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                                    >
                                      <ArrowUp
                                        aria-hidden="true"
                                        className="h-3.5 w-3.5"
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onMoveCustomCriterion(
                                          criterion.id,
                                          'down',
                                          visibleCustomIds
                                        )
                                      }
                                      disabled={itemIndex === items.length - 1}
                                      title="1つ下へ移動"
                                      aria-label={`${criterion.label}を1つ下へ移動`}
                                      className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-[var(--theme-surface-sub)] hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                                    >
                                      <ArrowDown
                                        aria-hidden="true"
                                        className="h-3.5 w-3.5"
                                      />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    onRemoveCriterion(criterion.id)
                                  }
                                  aria-label={`${criterion.label}を削除`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-[var(--theme-surface-sub)] hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                                >
                                  <Trash2
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5"
                                  />
                                </button>
                              </div>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {criterion.description}
                          </p>
                        </div>

                        <div className="flex items-baseline gap-3 text-right shrink-0">
                          <span
                            className={`text-xs ${
                              isRequired
                                ? 'font-semibold text-rose-800'
                                : isUnneeded
                                  ? 'font-semibold text-slate-600'
                                  : 'font-medium text-slate-500'
                            }`}
                          >
                            {levelText}
                          </span>
                          <span
                            className={`w-12 text-sm font-semibold tabular-nums ${
                              isUnneeded ? 'text-slate-400' : 'text-[var(--theme-ink)]'
                            }`}
                          >
                            {percentage.toFixed(1)}%
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2 sm:flex-nowrap">
                        <label
                          htmlFor={`weight-unneeded-${criterion.id}`}
                          className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors select-none whitespace-nowrap shrink-0 ${
                            isUnneeded
                              ? 'border-slate-400 bg-slate-200/80 text-slate-800'
                              : 'border-[var(--theme-border-control)] bg-white text-slate-600 hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900'
                          }`}
                        >
                          <input
                            id={`weight-unneeded-${criterion.id}`}
                            type="checkbox"
                            checked={isUnneeded}
                            onChange={() => onToggleUnneeded(criterion.id)}
                            className="h-3.5 w-3.5 cursor-pointer accent-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500/30"
                          />
                          <span>不要</span>
                        </label>

                        <button
                          type="button"
                          data-pdf-ignore="true"
                          onClick={() =>
                            onChangeWeight(criterion.id, Math.max(0, score - 1))
                          }
                          disabled={score <= 0}
                          aria-label={`${criterion.label}の重みを1下げる`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--theme-border-control)] bg-white text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                        >
                          <Minus aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>

                        <div className="min-w-[110px] flex-1 py-1">
                          <input
                            id={`weight-slider-${criterion.id}`}
                            type="range"
                            min={0}
                            max={10}
                            step={1}
                            value={score}
                            onChange={(e) =>
                              onChangeWeight(criterion.id, Number(e.target.value))
                            }
                            aria-valuetext={`${
                              isRequired ? '必須・' : isUnneeded ? '不要・' : ''
                            }${score}点（${levelText}・構成比${percentage.toFixed(1)}%）`}
                            style={{
                              background: `linear-gradient(to right, ${
                                isRequired ? '#9F1239' : 'var(--theme-primary)'
                              } 0%, ${
                                isRequired ? '#9F1239' : 'var(--theme-primary)'
                              } ${fillPercent}%, var(--theme-slider-track) ${fillPercent}%, var(--theme-slider-track) 100%)`,
                            }}
                            className="weight-slider w-full"
                          />
                        </div>

                        <button
                          type="button"
                          data-pdf-ignore="true"
                          onClick={() =>
                            onChangeWeight(criterion.id, Math.min(10, score + 1))
                          }
                          disabled={score >= 10}
                          aria-label={`${criterion.label}の重みを1上げる`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--theme-border-control)] bg-white text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                        >
                          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>

                        <span className="w-11 text-right text-sm font-semibold text-slate-900 tabular-nums shrink-0">
                          {score}
                          <span className="text-xs font-normal text-slate-400">
                            {' '}
                            / 10
                          </span>
                        </span>

                        <label
                          htmlFor={`weight-required-${criterion.id}`}
                          className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors select-none whitespace-nowrap shrink-0 ${
                            isRequired
                              ? 'border-rose-300 bg-rose-100/80 text-rose-900'
                              : 'border-[var(--theme-border-control)] bg-white text-slate-600 hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900'
                          }`}
                        >
                          <input
                            id={`weight-required-${criterion.id}`}
                            type="checkbox"
                            checked={isRequired}
                            onChange={() => onToggleRequired(criterion.id)}
                            className="h-3.5 w-3.5 cursor-pointer accent-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700/30"
                          />
                          <span>必須</span>
                        </label>
                      </div>

                      <div className="mt-2.5 flex items-center gap-2">
                        <label
                          htmlFor={`weight-comment-${criterion.id}`}
                          className="sr-only"
                        >
                          {criterion.label}の一言コメント
                        </label>
                        <div className="relative flex-1">
                          <MessageSquare
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                          />
                          <input
                            id={`weight-comment-${criterion.id}`}
                            type="text"
                            value={comment}
                            onChange={(e) =>
                              onChangeComment(criterion.id, e.target.value)
                            }
                            placeholder={criterion.commentPlaceholder}
                            maxLength={80}
                            className={`h-9 w-full rounded-md border pl-8 pr-8 text-xs transition-colors placeholder:text-slate-400 focus:border-[var(--theme-primary)] focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                              comment
                                ? 'border-[var(--theme-border-control)] bg-white text-slate-800'
                                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-surface-soft)] text-slate-700 hover:border-[var(--theme-border-control)]'
                            }`}
                          />
                          {comment && (
                            <button
                              type="button"
                              data-pdf-ignore="true"
                              onClick={() => onChangeComment(criterion.id, '')}
                              aria-label={`${criterion.label}のコメントをクリア`}
                              className="absolute right-2 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-[var(--theme-surface-sub)] hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                            >
                              <X aria-hidden="true" className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <form
        data-pdf-ignore="true"
        onSubmit={handleAddSubmit}
        className="p-6 sm:px-8"
      >
        <label
          htmlFor="custom-criterion-input"
          className="block text-xs font-medium text-slate-600"
        >
          独自の重視項目を追加
        </label>
        <div className="mt-2 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <input
            id="custom-criterion-input"
            type="text"
            value={customLabel}
            onChange={(e) => setCustomLabel(e.target.value)}
            placeholder="例：社員食堂の有無、英語を活かせる環境、ペット可オフィス など"
            maxLength={40}
            className="h-11 flex-1 rounded-lg border border-[var(--theme-border-control)] bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
          />
          <button
            type="submit"
            disabled={!customLabel.trim()}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-border-control)] bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            <span>項目を追加</span>
          </button>
        </div>
      </form>
    </section>
  );
}
