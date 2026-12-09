import { ArrowLeft, Plus } from 'lucide-react';
import {
  COMPANY_STATUS_OPTIONS,
  getCompanyCompletionCount,
  getCompanyStatusLabel,
  type CompanyStatus,
  type TargetCompany,
} from '../data/companies';
import type { IndustryOption } from '../data/industries';

interface CompanyPrepSummaryProps {
  companies: TargetCompany[];
  selectedIndustry: IndustryOption | undefined;
  selectedRoles: string[];
  requiredCriteriaLabels: string[];
  onAddCompany: () => void;
  onJumpToCompany: (companyId: string) => void;
  onBackToSelection: () => void;
  onBackToWeights: () => void;
}

export function CompanyPrepSummary({
  companies,
  selectedIndustry,
  selectedRoles,
  requiredCriteriaLabels,
  onAddCompany,
  onJumpToCompany,
  onBackToSelection,
  onBackToWeights,
}: CompanyPrepSummaryProps) {
  const statusCounts: Record<CompanyStatus, number> = {
    researching: 0,
    preparing: 0,
    applied: 0,
    interview: 0,
  };

  for (const company of companies) {
    statusCounts[company.status] += 1;
  }

  return (
    <aside
      aria-labelledby="company-summary-heading"
      className="rounded-xl border border-[var(--theme-border)] bg-white p-6 lg:sticky lg:top-8"
    >
      <div className="flex items-baseline justify-between gap-2 border-b border-[var(--theme-border)] pb-4">
        <h2
          id="company-summary-heading"
          className="text-base font-semibold tracking-tight text-slate-900"
        >
          応募準備サマリー
        </h2>
        <span className="text-xs font-medium text-slate-500 tabular-nums">
          登録 {companies.length} 社
        </span>
      </div>

      <div className="mt-5 border-b border-[var(--theme-border-subtle)] pb-5">
        <h3 className="text-xs font-medium text-slate-500">進捗状況</h3>
        <dl className="mt-2.5 grid grid-cols-2 gap-2.5">
          {COMPANY_STATUS_OPTIONS.map((option) => (
            <div
              key={option.id}
              className="rounded-lg border border-[var(--theme-border-subtle)] bg-[var(--theme-surface-soft)] px-3 py-2"
            >
              <dt className="text-[11px] text-slate-500">{option.label}</dt>
              <dd className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                {statusCounts[option.id]}
                <span className="ml-0.5 text-[11px] font-normal text-slate-500">
                  社
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="mt-5 border-b border-[var(--theme-border-subtle)] pb-5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-medium text-slate-500">登録企業リスト</h3>
          <span className="text-[11px] text-slate-400">クリックで移動</span>
        </div>

        {companies.length === 0 ? (
          <p className="mt-2.5 text-xs text-slate-400">
            企業を追加すると、記入進捗と一覧がここに表示されます。
          </p>
        ) : (
          <ul className="mt-2.5 space-y-2">
            {companies.map((company, index) => {
              const { filled, total } = getCompanyCompletionCount(company);
              const label =
                company.name.trim() ||
                `企業 ${String(index + 1).padStart(2, '0')}（未入力）`;
              return (
                <li key={company.id}>
                  <button
                    type="button"
                    onClick={() => onJumpToCompany(company.id)}
                    className="flex w-full items-start justify-between gap-2 rounded-lg border border-[var(--theme-border-subtle)] bg-white px-3 py-2 text-left transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {label}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                        {getCompanyStatusLabel(company.status)}
                        {company.desiredRole.trim()
                          ? ` · ${company.desiredRole.trim()}`
                          : ''}
                        {company.submittedFiles.length > 0
                          ? ` · 添付 ${company.submittedFiles.length}件`
                          : ''}
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-[var(--theme-ink)] tabular-nums shrink-0">
                      {filled}/{total}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mt-5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-medium text-slate-500">
            あなたの自己分析の軸
          </h3>
          <button
            type="button"
            data-pdf-ignore="true"
            onClick={onBackToWeights}
            className="text-[11px] font-medium text-[var(--theme-ink)] underline-offset-4 hover:underline whitespace-nowrap shrink-0"
          >
            確認する
          </button>
        </div>

        <dl className="mt-2.5 space-y-2 text-xs">
          <div>
            <dt className="text-[11px] text-slate-400">必須条件</dt>
            <dd className="mt-0.5 leading-relaxed text-slate-700">
              {requiredCriteriaLabels.length > 0 ? (
                <span className="font-medium text-rose-800">
                  {requiredCriteriaLabels.join(' · ')}
                </span>
              ) : (
                <span className="text-slate-400">未設定</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-slate-400">目指す業界・職種</dt>
            <dd className="mt-0.5 leading-relaxed text-slate-700">
              {selectedIndustry ? (
                <>
                  <span className="font-semibold text-slate-900">
                    {selectedIndustry.name}
                  </span>
                  {selectedRoles.length > 0 && (
                    <span className="text-slate-600">
                      {' '}
                      / {selectedRoles.join(' · ')}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-slate-400">未選択</span>
              )}
            </dd>
          </div>
        </dl>
      </div>

      <div
        data-pdf-ignore="true"
        className="mt-6 space-y-2.5 border-t border-[var(--theme-border)] pt-5"
      >
        <button
          type="button"
          onClick={onAddCompany}
          className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--theme-primary)] px-5 text-sm font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] focus-visible:ring-offset-1"
        >
          <Plus aria-hidden="true" className="h-4 w-4 stroke-[2.5]" />
          <span>新しい企業を追加</span>
        </button>

        <button
          type="button"
          onClick={onBackToSelection}
          className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-border-control)] bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
        >
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          <span>02–03. 業界・職種へ戻る</span>
        </button>
      </div>
    </aside>
  );
}
