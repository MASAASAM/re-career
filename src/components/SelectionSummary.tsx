import { ArrowLeft, ArrowRight, CheckCircle2, RotateCcw, X } from 'lucide-react';
import type { IndustryOption } from '../data/industries';

interface SelectionSummaryProps {
  topCategoryLabel: string | undefined;
  activeWeightCount: number;
  requiredCount: number;
  unneededCount: number;
  selectedIndustry: IndustryOption | undefined;
  selectedRoles: string[];
  isConfirmed: boolean;
  onRemoveRole: (role: string) => void;
  onBackToWeights: () => void;
  onProceedToCompanies: () => void;
  onConfirm: () => void;
  onEditAgain: () => void;
  onReset: () => void;
}

export function SelectionSummary({
  topCategoryLabel,
  activeWeightCount,
  requiredCount,
  unneededCount,
  selectedIndustry,
  selectedRoles,
  isConfirmed,
  onRemoveRole,
  onBackToWeights,
  onProceedToCompanies,
  onConfirm,
  onEditAgain,
  onReset,
}: SelectionSummaryProps) {
  const canConfirm = Boolean(selectedIndustry) && selectedRoles.length > 0;
  const hasAnySelection = Boolean(selectedIndustry) || selectedRoles.length > 0;

  return (
    <aside
      aria-labelledby="summary-heading"
      className="rounded-xl border border-[var(--theme-border)] bg-white p-6 lg:sticky lg:top-8"
    >
      <div className="flex items-baseline justify-between gap-2 border-b border-[var(--theme-border)] pb-4">
        <h2
          id="summary-heading"
          className="text-base font-semibold tracking-tight text-slate-900"
        >
          選択内容の確認
        </h2>
        <span className="text-xs text-slate-500 tabular-nums">
          {selectedIndustry
            ? selectedRoles.length > 0
              ? '3 / 3 入力済'
              : '2 / 3 入力済'
            : '1 / 3 入力済'}
        </span>
      </div>

      <dl className="mt-5 space-y-5">
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-xs font-medium text-slate-500">
              01. 条件の重みづけ
            </dt>
            <button
              type="button"
              data-pdf-ignore="true"
              onClick={onBackToWeights}
              className="text-xs font-medium text-[var(--theme-ink)] underline-offset-4 hover:underline whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] rounded"
            >
              編集する
            </button>
          </div>
          <dd className="mt-1.5 text-xs leading-relaxed text-slate-700">
            {activeWeightCount > 0 ? (
              <>
                {requiredCount > 0 && (
                  <>
                    <span className="font-semibold text-rose-800 tabular-nums">
                      必須 {requiredCount} 件
                    </span>
                    <span className="mx-1.5 text-slate-300">·</span>
                  </>
                )}
                {unneededCount > 0 && (
                  <>
                    <span className="font-semibold text-slate-600 tabular-nums">
                      不要 {unneededCount} 件
                    </span>
                    <span className="mx-1.5 text-slate-300">·</span>
                  </>
                )}
                最重視：
                <span className="font-semibold text-slate-900">
                  {topCategoryLabel}
                </span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="tabular-nums">有効 {activeWeightCount} 項目</span>
              </>
            ) : (
              <span className="text-slate-400">未設定</span>
            )}
          </dd>
        </div>

        <div className="border-t border-[var(--theme-border-subtle)] pt-5">
          <dt className="text-xs font-medium text-slate-500">02. 目指す業界</dt>
          <dd className="mt-1.5 text-sm font-semibold text-slate-900">
            {selectedIndustry ? (
              selectedIndustry.name
            ) : (
              <span className="font-normal text-slate-400">未選択</span>
            )}
          </dd>
        </div>

        <div className="border-t border-[var(--theme-border-subtle)] pt-5">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-xs font-medium text-slate-500">
              03. 希望する職種
            </dt>
            <span className="text-xs text-slate-500 tabular-nums">
              {selectedRoles.length} 件
            </span>
          </div>

          {selectedRoles.length === 0 ? (
            <dd className="mt-1.5 text-sm text-slate-400">
              {selectedIndustry
                ? '職種タグを1つ以上選択してください'
                : '業界を選択すると職種を選べます'}
            </dd>
          ) : (
            <dd className="mt-2.5 flex flex-wrap gap-2">
              {selectedRoles.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => onRemoveRole(role)}
                  aria-label={`${role}を選択解除`}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface-soft)] px-2.5 py-1 text-xs font-medium text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-tray)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                >
                  <span>{role}</span>
                  <X
                    aria-hidden="true"
                    data-pdf-ignore="true"
                    className="h-3.5 w-3.5 text-slate-400"
                  />
                </button>
              ))}
            </dd>
          )}
        </div>
      </dl>

      {isConfirmed ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              aria-hidden="true"
              className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
            />
            <div>
              <p className="text-sm font-semibold text-emerald-950">
                希望条件を設定しました
              </p>
              <p className="mt-1 text-xs leading-relaxed text-emerald-900/80">
                「{selectedIndustry?.name}」の職種{' '}
                <span className="font-semibold tabular-nums">
                  {selectedRoles.length}
                </span>{' '}
                件が設定されています。
              </p>
            </div>
          </div>
          <div data-pdf-ignore="true" className="mt-3.5 space-y-2">
            <button
              type="button"
              onClick={onProceedToCompanies}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--theme-primary)] px-4 text-xs font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
            >
              <span>次へ：応募企業の準備</span>
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onEditAgain}
              className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-emerald-300 bg-white px-4 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30"
            >
              条件を変更する
            </button>
          </div>
        </div>
      ) : (
        <div
          data-pdf-ignore="true"
          className="mt-6 space-y-2.5 border-t border-[var(--theme-border)] pt-5"
        >
          <button
            type="button"
            onClick={onConfirm}
            disabled={!canConfirm}
            className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-[var(--theme-primary)] px-5 text-sm font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] focus-visible:ring-offset-1"
          >
            この条件で設定を完了する
          </button>

          <button
            type="button"
            onClick={onProceedToCompanies}
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-border-control)] bg-[var(--theme-surface-soft)] px-4 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-tray)] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
          >
            <span>次へ：応募企業の準備</span>
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onBackToWeights}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-border-control)] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
            >
              <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
              <span>重みづけへ</span>
            </button>
            <button
              type="button"
              onClick={onReset}
              disabled={!hasAnySelection}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-border-control)] bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
            >
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              <span>選択を解除</span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
