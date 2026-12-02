import { ChevronDown } from 'lucide-react';
import type { IndustryOption } from '../data/industries';

interface IndustrySelectStepProps {
  industries: IndustryOption[];
  selectedIndustryId: string;
  onSelectIndustry: (industryId: string) => void;
}

export function IndustrySelectStep({
  industries,
  selectedIndustryId,
  onSelectIndustry,
}: IndustrySelectStepProps) {
  const selectedIndustry = industries.find((item) => item.id === selectedIndustryId);

  return (
    <section aria-labelledby="step-industry-heading" className="p-6 sm:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="step-industry-heading"
          className="text-lg font-semibold tracking-tight text-slate-900"
        >
          <span className="mr-2 font-semibold text-[var(--theme-ink)] tabular-nums">02.</span>
          就職を目指す業界を選択
        </h2>
        <span className="text-xs font-medium text-slate-500">必須 · 1つ選択</span>
      </div>

      <p className="mt-2 text-sm leading-relaxed text-slate-600">
        再就職先の軸となる業界をリストから選択してください。業界を選ぶと、次のステップで該当する職種が表示されます。
      </p>

      <div className="mt-5 max-w-xl">
        <label
          htmlFor="industry-select"
          className="block text-sm font-medium text-slate-700"
        >
          希望する業界
        </label>
        <div className="relative mt-2">
          <select
            id="industry-select"
            value={selectedIndustryId}
            onChange={(e) => onSelectIndustry(e.target.value)}
            className="h-12 w-full appearance-none rounded-lg border border-[var(--theme-border-control)] bg-white pl-4 pr-11 text-[15px] font-medium text-slate-900 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
          >
            <option value="">業界を選択してください</option>
            {industries.map((industry) => (
              <option key={industry.id} value={industry.id}>
                {industry.name}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500"
          />
        </div>

        {selectedIndustry ? (
          <p className="mt-3 text-sm text-slate-600">
            <span className="font-medium text-slate-800">{selectedIndustry.name}</span>
            <span aria-hidden="true" className="mx-2 text-slate-300">/</span>
            <span>{selectedIndustry.description}</span>
          </p>
        ) : (
          <p className="mt-3 text-xs text-slate-500">
            全 <span className="tabular-nums">{industries.length}</span> 業界から選択できます。
          </p>
        )}
      </div>
    </section>
  );
}
