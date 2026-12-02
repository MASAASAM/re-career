import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  X,
} from 'lucide-react';
import type { IndustryOption } from '../data/industries';
import { WEIGHT_CATEGORIES, type WeightCriterion } from '../data/weights';

interface WeightingSummaryProps {
  selectedIndustry: IndustryOption | undefined;
  selectedRoles: string[];
  criteria: WeightCriterion[];
  weights: Record<string, number>;
  requiredCriteriaIds: string[];
  unneededCriteriaIds: string[];
  comments: Record<string, string>;
  totalScore: number;
  onToggleRequired: (criterionId: string) => void;
  onToggleUnneeded: (criterionId: string) => void;
  onProceedToSelection: () => void;
  onResetWeights: () => void;
}

const DEFAULT_VISIBLE_RANKING_COUNT = 10;

export function WeightingSummary({
  selectedIndustry,
  selectedRoles,
  criteria,
  weights,
  requiredCriteriaIds,
  unneededCriteriaIds,
  comments,
  totalScore,
  onToggleRequired,
  onToggleUnneeded,
  onProceedToSelection,
  onResetWeights,
}: WeightingSummaryProps) {
  const [showAllRankings, setShowAllRankings] = useState(false);

  const requiredSet = useMemo(
    () => new Set(requiredCriteriaIds),
    [requiredCriteriaIds]
  );

  const unneededSet = useMemo(
    () => new Set(unneededCriteriaIds),
    [unneededCriteriaIds]
  );

  const rankedCriteria = useMemo(
    () =>
      [...criteria]
        .map((criterion) => {
          const isRequired = requiredSet.has(criterion.id);
          const isUnneeded = unneededSet.has(criterion.id);
          const score = weights[criterion.id] ?? 0;
          const percentage =
            totalScore > 0 ? Math.round((score / totalScore) * 1000) / 10 : 0;
          const comment = (comments[criterion.id] ?? '').trim();
          return {
            ...criterion,
            isRequired,
            isUnneeded,
            score,
            percentage,
            comment,
          };
        })
        .sort((a, b) => {
          if (a.isRequired !== b.isRequired) return a.isRequired ? -1 : 1;
          if (a.isUnneeded !== b.isUnneeded) return a.isUnneeded ? 1 : -1;
          return b.score - a.score;
        }),
    [criteria, requiredSet, unneededSet, weights, comments, totalScore]
  );

  const requiredItems = useMemo(
    () => rankedCriteria.filter((item) => item.isRequired),
    [rankedCriteria]
  );

  const unneededItems = useMemo(
    () => rankedCriteria.filter((item) => item.isUnneeded),
    [rankedCriteria]
  );

  const categoryBreakdown = useMemo(() => {
    return WEIGHT_CATEGORIES.map((category) => {
      const items = criteria.filter((item) => item.categoryId === category.id);
      if (items.length === 0) return null;
      const scoreSum = items.reduce(
        (sum, item) => sum + (weights[item.id] ?? 0),
        0
      );
      const averageScore = scoreSum / items.length;
      const percentage =
        totalScore > 0 ? Math.round((scoreSum / totalScore) * 1000) / 10 : 0;
      return {
        id: category.id,
        label: category.label,
        averageScore,
        percentage,
      };
    })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .sort((a, b) => b.averageScore - a.averageScore);
  }, [criteria, weights, totalScore]);

  const activeCriteria = rankedCriteria.filter((item) => item.score > 0);
  const commentedCount = rankedCriteria.filter(
    (item) => item.comment.length > 0
  ).length;
  const displayedRankings = showAllRankings
    ? rankedCriteria
    : rankedCriteria.slice(0, DEFAULT_VISIBLE_RANKING_COUNT);
  const hasMoreRankings = rankedCriteria.length > DEFAULT_VISIBLE_RANKING_COUNT;
  const canProceed = totalScore > 0;

  return (
    <aside
      aria-labelledby="weighting-summary-heading"
      className="rounded-xl border border-[var(--theme-border)] bg-white p-6 lg:sticky lg:top-8"
    >
      <div className="flex items-baseline justify-between gap-2 border-b border-[var(--theme-border)] pb-4">
        <h2
          id="weighting-summary-heading"
          className="text-base font-semibold tracking-tight text-slate-900"
        >
          自己分析サマリー
        </h2>
        <span className="text-xs text-slate-500 tabular-nums">
          合計 {totalScore > 0 ? '100%' : '0%'}
        </span>
      </div>

      <div className="mt-5 border-b border-[var(--theme-border-subtle)] pb-5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold text-rose-800">
            必須条件（絶対に外せない項目）
          </h3>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {requiredItems.length} 件
          </span>
        </div>

        {requiredItems.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">
            未設定（譲れない条件に「必須」をチェックするとここに集約されます）
          </p>
        ) : (
          <ul className="mt-2.5 space-y-2">
            {requiredItems.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-2 rounded-md border border-rose-200/80 bg-rose-50/50 px-2.5 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-rose-950">
                    {item.label}
                  </p>
                  {item.comment && (
                    <p className="mt-0.5 truncate text-[11px] text-rose-900/75">
                      {item.comment}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  data-pdf-ignore="true"
                  onClick={() => onToggleRequired(item.id)}
                  aria-label={`${item.label}の必須を解除`}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-rose-400 hover:bg-rose-100 hover:text-rose-800"
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {unneededItems.length > 0 && (
        <div className="mt-5 border-b border-[var(--theme-border-subtle)] pb-5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-600">
              不要条件（必要としない項目）
            </h3>
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              {unneededItems.length} 件
            </span>
          </div>

          <ul className="mt-2.5 space-y-1.5">
            {unneededItems.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-slate-700">
                    {item.label}
                  </p>
                  {item.comment && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {item.comment}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  data-pdf-ignore="true"
                  onClick={() => onToggleUnneeded(item.id)}
                  aria-label={`${item.label}の不要を解除`}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 border-b border-[var(--theme-border-subtle)] pb-5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-medium text-slate-500">
            カテゴリ別の重視傾向
          </h3>
          <span className="text-xs text-slate-500">平均スコア順</span>
        </div>

        {totalScore === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            各項目に重みをつけると、価値観の傾向が表示されます。
          </p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {categoryBreakdown.map((category) => (
              <li key={category.id}>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-slate-800">
                    {category.label}
                  </span>
                  <span className="text-slate-600 tabular-nums shrink-0">
                    平均{' '}
                    <span className="font-semibold text-slate-900">
                      {category.averageScore.toFixed(1)}
                    </span>
                    <span className="mx-1 text-slate-300">·</span>
                    <span>{category.percentage.toFixed(1)}%</span>
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--theme-surface-tray)]">
                  <div
                    className="h-full rounded-full bg-[var(--theme-primary)] transition-all duration-150"
                    style={{
                      width: `${Math.min(100, (category.averageScore / 10) * 100)}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-medium text-slate-500">
            個別項目の優先度ランキング
          </h3>
          <span className="text-xs text-slate-500 tabular-nums">
            有効 {activeCriteria.length} / {criteria.length} · コメント{' '}
            {commentedCount} 件
          </span>
        </div>

        {totalScore === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            いずれかの項目を 1 以上に設定すると、優先順位が表示されます。
          </p>
        ) : (
          <>
            <ol className="mt-3 space-y-2.5">
              {displayedRankings.map((item, index) => (
                <li key={item.id}>
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span
                      className={`truncate font-medium ${
                        item.isUnneeded ? 'text-slate-400' : 'text-slate-800'
                      }`}
                    >
                      <span className="mr-1.5 text-slate-400 tabular-nums">
                        {index + 1}.
                      </span>
                      {item.label}
                    </span>
                    <span className="text-slate-600 tabular-nums shrink-0">
                      {item.isRequired ? (
                        <span className="font-semibold text-rose-800">必須</span>
                      ) : item.isUnneeded ? (
                        <span className="font-semibold text-slate-500">不要</span>
                      ) : (
                        <>
                          <span className="font-semibold text-slate-900">
                            {item.score}
                          </span>
                          <span className="text-[11px] text-slate-400">/10</span>
                        </>
                      )}
                      <span className="mx-1 text-slate-300">·</span>
                      <span>{item.percentage.toFixed(1)}%</span>
                    </span>
                  </div>
                  {item.comment && (
                    <p className="mt-0.5 truncate pl-4 text-[11px] text-slate-500">
                      {item.comment}
                    </p>
                  )}
                </li>
              ))}
            </ol>

            {hasMoreRankings && (
              <button
                type="button"
                data-pdf-ignore="true"
                onClick={() => setShowAllRankings((prev) => !prev)}
                className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-[var(--theme-ink)] underline-offset-4 hover:underline whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] rounded"
              >
                {showAllRankings ? (
                  <>
                    <span>上位 {DEFAULT_VISIBLE_RANKING_COUNT} 件のみ表示</span>
                    <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    <span>全 {rankedCriteria.length} 項目を表示</span>
                    <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            )}
          </>
        )}
      </div>

      {selectedIndustry && (
        <div className="mt-5 border-t border-[var(--theme-border-subtle)] pt-5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              02–03. 選択中の業界・職種
            </span>
            <button
              type="button"
              data-pdf-ignore="true"
              onClick={onProceedToSelection}
              className="text-xs font-medium text-[var(--theme-ink)] underline-offset-4 hover:underline whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] rounded"
            >
              編集する
            </button>
          </div>
          <p className="mt-1.5 text-sm font-semibold text-slate-900">
            {selectedIndustry.name}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            {selectedRoles.length > 0
              ? selectedRoles.join(' · ')
              : '職種は未選択です'}
          </p>
        </div>
      )}

      <div
        data-pdf-ignore="true"
        className="mt-6 space-y-2.5 border-t border-[var(--theme-border)] pt-5"
      >
        <button
          type="button"
          onClick={onProceedToSelection}
          disabled={!canProceed}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--theme-primary)] px-5 text-sm font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] focus-visible:ring-offset-1"
        >
          <span>次へ：業界・職種の選択</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onResetWeights}
          className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-border-control)] bg-white px-4 text-xs font-medium text-slate-600 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
        >
          <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
          <span>重み・必須/不要・コメントを初期化</span>
        </button>
      </div>
    </aside>
  );
}
