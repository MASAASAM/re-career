import { useState, type FormEvent } from 'react';
import { Check, Plus } from 'lucide-react';
import type { IndustryOption } from '../data/industries';

interface RoleTagStepProps {
  selectedIndustry: IndustryOption | undefined;
  availableRoles: string[];
  selectedRoles: string[];
  onToggleRole: (role: string) => void;
  onSelectAllRoles: () => void;
  onClearRoles: () => void;
  onAddCustomRole: (role: string) => void;
}

export function RoleTagStep({
  selectedIndustry,
  availableRoles,
  selectedRoles,
  onToggleRole,
  onSelectAllRoles,
  onClearRoles,
  onAddCustomRole,
}: RoleTagStepProps) {
  const [customRoleInput, setCustomRoleInput] = useState('');

  const handleAddSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = customRoleInput.trim();
    if (!trimmed) return;
    onAddCustomRole(trimmed);
    setCustomRoleInput('');
  };

  const allSelected =
    availableRoles.length > 0 && selectedRoles.length === availableRoles.length;

  return (
    <section aria-labelledby="step-roles-heading" className="p-6 sm:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2
          id="step-roles-heading"
          className="text-lg font-semibold tracking-tight text-slate-900"
        >
          <span className="mr-2 font-semibold text-[var(--theme-ink)] tabular-nums">03.</span>
          希望する職種を選択
        </h2>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span>複数選択可</span>
          {selectedIndustry && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-700 tabular-nums">
                {selectedRoles.length} / {availableRoles.length} 件選択中
              </span>
            </>
          )}
        </div>
      </div>

      {!selectedIndustry ? (
        <div className="mt-5 rounded-lg border border-dashed border-[var(--theme-border-control)] bg-[var(--theme-surface-soft)] px-6 py-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            先にステップ 02 で業界を選択してください
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            業界を選択すると、その業界に関連する職種タグがここに表示されます。
          </p>
        </div>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm leading-relaxed text-slate-600">
              「{selectedIndustry.name}」で目指したい職種タグをクリックして選んでください。いくつでも選択できます。
            </p>
            <div className="flex items-center gap-4 text-xs font-medium shrink-0">
              <button
                type="button"
                onClick={onSelectAllRoles}
                disabled={allSelected}
                className="text-[var(--theme-ink)] underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] rounded"
              >
                すべて選択
              </button>
              <span aria-hidden="true" className="text-slate-300">/</span>
              <button
                type="button"
                onClick={onClearRoles}
                disabled={selectedRoles.length === 0}
                className="text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] rounded"
              >
                選択を解除
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label={`${selectedIndustry.name}の職種タグ`}
            className="mt-5 flex flex-wrap gap-2.5"
          >
            {availableRoles.map((role) => {
              const isSelected = selectedRoles.includes(role);
              return (
                <button
                  key={role}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onToggleRole(role)}
                  className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] focus-visible:ring-offset-1 ${
                    isSelected
                      ? 'border-[var(--theme-primary)] bg-[var(--theme-primary)] text-[var(--theme-on-primary)] hover:bg-[var(--theme-primary-hover)]'
                      : 'border-[var(--theme-border-control)] bg-white text-slate-700 hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900'
                  }`}
                >
                  {isSelected ? (
                    <Check aria-hidden="true" className="h-4 w-4 shrink-0 stroke-[2.5]" />
                  ) : (
                    <Plus aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span>{role}</span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleAddSubmit}
            className="mt-6 border-t border-[var(--theme-border-subtle)] pt-5"
          >
            <label
              htmlFor="custom-role-input"
              className="block text-xs font-medium text-slate-600"
            >
              リストにない職種をタグとして追加
            </label>
            <div className="mt-2 flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <input
                id="custom-role-input"
                type="text"
                value={customRoleInput}
                onChange={(e) => setCustomRoleInput(e.target.value)}
                placeholder="例：データ入力、営業企画 など"
                maxLength={40}
                className="h-11 flex-1 rounded-lg border border-[var(--theme-border-control)] bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
              />
              <button
                type="submit"
                disabled={!customRoleInput.trim()}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-border-control)] bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
              >
                <Plus aria-hidden="true" className="h-4 w-4" />
                <span>タグを追加</span>
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
