import { useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  GripVertical,
  Loader2,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  COMPANY_STATUS_OPTIONS,
  MAX_SUBMITTED_FILES_PER_COMPANY,
  SUBMITTED_FILE_ACCEPT_ATTR,
  SUGGESTED_COMPANY_FIELD_LABELS,
  formatAttachmentBytes,
  getSafeExternalUrl,
  type CompanyStatus,
  type CompanySubmittedFile,
  type TargetCompany,
} from '../data/companies';

interface CompanyPrepStepProps {
  companies: TargetCompany[];
  selectedRoles: string[];
  requiredCriteriaLabels: string[];
  onAddCompany: () => void;
  onUpdateCompany: (
    companyId: string,
    patch: Partial<Omit<TargetCompany, 'id' | 'customFields'>>
  ) => void;
  onRemoveCompany: (companyId: string) => void;
  onMoveCompany: (
    companyId: string,
    direction: 'up' | 'down',
    visibleIds?: string[]
  ) => void;
  onReorderCompany: (sourceId: string, targetId: string) => void;
  onUploadSubmittedFiles: (
    companyId: string,
    files: File[]
  ) => Promise<{ uploaded: CompanySubmittedFile[]; errors: string[] }>;
  onDownloadSubmittedFile: (
    companyId: string,
    file: CompanySubmittedFile
  ) => Promise<void>;
  onRemoveSubmittedFile: (companyId: string, fileId: string) => Promise<void>;
  onAddCustomField: (companyId: string, label: string) => void;
  onUpdateCustomField: (
    companyId: string,
    fieldId: string,
    patch: { label?: string; value?: string }
  ) => void;
  onRemoveCustomField: (companyId: string, fieldId: string) => void;
  onMoveCustomField: (
    companyId: string,
    fieldId: string,
    direction: 'up' | 'down'
  ) => void;
  onReorderCustomField: (
    companyId: string,
    sourceFieldId: string,
    targetFieldId: string
  ) => void;
}

type StatusFilter = 'all' | CompanyStatus;

function formatUploadedTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${month}/${day} ${hh}:${mm}`;
}

export function CompanyPrepStep({
  companies,
  selectedRoles,
  requiredCriteriaLabels,
  onAddCompany,
  onUpdateCompany,
  onRemoveCompany,
  onMoveCompany,
  onReorderCompany,
  onUploadSubmittedFiles,
  onDownloadSubmittedFile,
  onRemoveSubmittedFile,
  onAddCustomField,
  onUpdateCustomField,
  onRemoveCustomField,
  onMoveCustomField,
  onReorderCustomField,
}: CompanyPrepStepProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [addingFieldCompanyId, setAddingFieldCompanyId] = useState<
    string | null
  >(null);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [armedCompanyDragId, setArmedCompanyDragId] = useState<string | null>(
    null
  );
  const [draggedCompanyId, setDraggedCompanyId] = useState<string | null>(null);
  const [dragOverCompanyId, setDragOverCompanyId] = useState<string | null>(
    null
  );
  const [armedFieldDragKey, setArmedFieldDragKey] = useState<string | null>(
    null
  );
  const [draggedField, setDraggedField] = useState<{
    companyId: string;
    fieldId: string;
  } | null>(null);
  const [dragOverField, setDragOverField] = useState<{
    companyId: string;
    fieldId: string;
  } | null>(null);

  const [uploadingCompanyId, setUploadingCompanyId] = useState<string | null>(
    null
  );
  const [fileDropHoverCompanyId, setFileDropHoverCompanyId] = useState<
    string | null
  >(null);
  const [fileErrorsByCompany, setFileErrorsByCompany] = useState<
    Record<string, string>
  >({});
  const [downloadingFileKey, setDownloadingFileKey] = useState<string | null>(
    null
  );
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredCompanies = useMemo(() => {
    return companies.filter((company) => {
      if (statusFilter !== 'all' && company.status !== statusFilter) {
        return false;
      }
      if (!normalizedQuery) return true;
      const customText = company.customFields
        .map((field) => `${field.label} ${field.value}`)
        .join(' ')
        .toLowerCase();
      const filesText = company.submittedFiles
        .map((file) => file.filename)
        .join(' ')
        .toLowerCase();
      return (
        company.name.toLowerCase().includes(normalizedQuery) ||
        company.desiredRole.toLowerCase().includes(normalizedQuery) ||
        company.conditions.toLowerCase().includes(normalizedQuery) ||
        company.appealPoints.toLowerCase().includes(normalizedQuery) ||
        company.questionsToAsk.toLowerCase().includes(normalizedQuery) ||
        company.submittedFilesNote.toLowerCase().includes(normalizedQuery) ||
        filesText.includes(normalizedQuery) ||
        customText.includes(normalizedQuery)
      );
    });
  }, [companies, statusFilter, normalizedQuery]);

  const statusCounts = useMemo(() => {
    const counts: Record<CompanyStatus, number> = {
      researching: 0,
      preparing: 0,
      applied: 0,
      interview: 0,
    };
    for (const company of companies) {
      counts[company.status] += 1;
    }
    return counts;
  }, [companies]);

  const toggleCollapse = (companyId: string) => {
    setCollapsedIds((prev) => ({ ...prev, [companyId]: !prev[companyId] }));
  };

  const handleOpenAddField = (companyId: string) => {
    setAddingFieldCompanyId(companyId);
    setNewFieldLabel('');
  };

  const handleSubmitNewField = (
    e: FormEvent<HTMLFormElement>,
    companyId: string
  ) => {
    e.preventDefault();
    const trimmed = newFieldLabel.trim();
    if (!trimmed) return;
    onAddCustomField(companyId, trimmed);
    setNewFieldLabel('');
    setAddingFieldCompanyId(null);
  };

  const visibleCompanyIds = useMemo(
    () => filteredCompanies.map((item) => item.id),
    [filteredCompanies]
  );

  const resetCompanyDrag = () => {
    setArmedCompanyDragId(null);
    setDraggedCompanyId(null);
    setDragOverCompanyId(null);
  };

  const handleCompanyDragStart = (
    e: DragEvent<HTMLElement>,
    companyId: string
  ) => {
    if (armedCompanyDragId !== companyId) {
      e.preventDefault();
      return;
    }
    setDraggedCompanyId(companyId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', companyId);
  };

  const handleCompanyDragOver = (
    e: DragEvent<HTMLElement>,
    targetCompanyId: string
  ) => {
    if (!draggedCompanyId || draggedCompanyId === targetCompanyId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverCompanyId !== targetCompanyId) {
      setDragOverCompanyId(targetCompanyId);
    }
  };

  const handleCompanyDrop = (
    e: DragEvent<HTMLElement>,
    targetCompanyId: string
  ) => {
    if (!draggedCompanyId) return;
    e.preventDefault();
    if (draggedCompanyId !== targetCompanyId) {
      onReorderCompany(draggedCompanyId, targetCompanyId);
    }
    resetCompanyDrag();
  };

  const resetFieldDrag = () => {
    setArmedFieldDragKey(null);
    setDraggedField(null);
    setDragOverField(null);
  };

  const handleFieldDragStart = (
    e: DragEvent<HTMLDivElement>,
    companyId: string,
    fieldId: string
  ) => {
    const key = `${companyId}:${fieldId}`;
    if (armedFieldDragKey !== key) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    setDraggedField({ companyId, fieldId });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', key);
  };

  const handleFieldDragOver = (
    e: DragEvent<HTMLDivElement>,
    companyId: string,
    targetFieldId: string
  ) => {
    if (
      !draggedField ||
      draggedField.companyId !== companyId ||
      draggedField.fieldId === targetFieldId
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (
      dragOverField?.companyId !== companyId ||
      dragOverField?.fieldId !== targetFieldId
    ) {
      setDragOverField({ companyId, fieldId: targetFieldId });
    }
  };

  const handleFieldDrop = (
    e: DragEvent<HTMLDivElement>,
    companyId: string,
    targetFieldId: string
  ) => {
    if (!draggedField || draggedField.companyId !== companyId) return;
    e.preventDefault();
    e.stopPropagation();
    if (draggedField.fieldId !== targetFieldId) {
      onReorderCustomField(companyId, draggedField.fieldId, targetFieldId);
    }
    resetFieldDrag();
  };

  const handleQuickAddField = (companyId: string, label: string) => {
    onAddCustomField(companyId, label);
    setNewFieldLabel('');
    setAddingFieldCompanyId(null);
  };

  const handleAttachSelectedFiles = async (
    companyId: string,
    fileList: FileList | File[] | null
  ) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setUploadingCompanyId(companyId);
    setFileErrorsByCompany((prev) => {
      const next = { ...prev };
      delete next[companyId];
      return next;
    });

    try {
      const result = await onUploadSubmittedFiles(companyId, files);
      if (result.errors.length > 0) {
        setFileErrorsByCompany((prev) => ({
          ...prev,
          [companyId]: result.errors.join(' '),
        }));
      }
    } finally {
      setUploadingCompanyId((prev) => (prev === companyId ? null : prev));
    }
  };

  const handleAttachmentInputChange = (
    e: ChangeEvent<HTMLInputElement>,
    companyId: string
  ) => {
    const selected = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (selected.length > 0) {
      void handleAttachSelectedFiles(companyId, selected);
    }
  };

  const handleAttachmentDrop = (
    e: DragEvent<HTMLDivElement>,
    companyId: string
  ) => {
    if (!e.dataTransfer?.files || e.dataTransfer.files.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    setFileDropHoverCompanyId(null);
    void handleAttachSelectedFiles(companyId, e.dataTransfer.files);
  };

  const handleDownloadAttachment = async (
    companyId: string,
    file: CompanySubmittedFile
  ) => {
    const key = `${companyId}:${file.id}`;
    setDownloadingFileKey(key);
    try {
      await onDownloadSubmittedFile(companyId, file);
    } finally {
      setDownloadingFileKey((prev) => (prev === key ? null : prev));
    }
  };

  return (
    <section
      aria-labelledby="step-companies-heading"
      className="divide-y divide-[var(--theme-border)] rounded-xl border border-[var(--theme-border)] bg-white"
    >
      <div className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2
              id="step-companies-heading"
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              <span className="mr-2 font-semibold text-[var(--theme-ink)] tabular-nums">
                04.
              </span>
              応募する企業と面接準備
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              応募候補の企業ごとに、URL・希望職種・求人条件・アピールポイント・逆質問などを整理します。「＋」ボタンで新しい企業や自由な準備項目を追加でき、ドラッグまたは上下ボタンで順番を自由に並び替えられます。
            </p>
          </div>

          <button
            type="button"
            data-pdf-ignore="true"
            onClick={onAddCompany}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[var(--theme-primary)] px-4 text-xs font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] focus-visible:ring-offset-1"
          >
            <Plus aria-hidden="true" className="h-4 w-4 stroke-[2.5]" />
            <span>新しい企業を追加</span>
          </button>
        </div>

        {companies.length > 0 && (
          <div data-pdf-ignore="true" className="mt-5 space-y-3">
            <div className="relative">
              <label htmlFor="company-search-input" className="sr-only">
                応募企業をキーワードで絞り込む
              </label>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              />
              <input
                id="company-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="企業名・希望職種・条件・アピール内容で検索"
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
              aria-label="選考状況での絞り込み"
              className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[var(--theme-surface-tray)] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'all'}
                onClick={() => setStatusFilter('all')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                  statusFilter === 'all'
                    ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                すべて（{companies.length}）
              </button>
              {COMPANY_STATUS_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === option.id}
                  onClick={() => setStatusFilter(option.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                    statusFilter === option.id
                      ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {option.label}（{statusCounts[option.id]}）
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {companies.length === 0 ? (
        <div className="px-6 py-14 text-center sm:px-8">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--theme-surface-sub)] text-[var(--theme-ink)]">
            <Building2 aria-hidden="true" className="h-5 w-5" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-800">
            まだ応募企業が登録されていません
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
            気になる求人を見つけたら追加して、条件の照合やアピールポイント・面接準備メモをまとめておきましょう。
          </p>
          <button
            type="button"
            data-pdf-ignore="true"
            onClick={onAddCompany}
            className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-lg bg-[var(--theme-primary)] px-4 text-xs font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] focus-visible:ring-offset-1"
          >
            <Plus aria-hidden="true" className="h-4 w-4 stroke-[2.5]" />
            <span>1社目を追加する</span>
          </button>
        </div>
      ) : filteredCompanies.length === 0 ? (
        <div className="px-6 py-12 text-center sm:px-8">
          <p className="text-sm font-medium text-slate-700">
            条件に一致する企業が見つかりませんでした
          </p>
          <p className="mt-1 text-xs text-slate-500">
            検索キーワードやステータス絞り込みを変更してください。
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--theme-border)]">
          {filteredCompanies.map((company, visibleIndex) => {
            const companyIndex =
              companies.findIndex((item) => item.id === company.id) + 1;
            const isCollapsed = Boolean(collapsedIds[company.id]);
            const safeUrl = getSafeExternalUrl(company.url);
            const isAddingField = addingFieldCompanyId === company.id;
            const existingCustomLabels = new Set(
              company.customFields.map((field) => field.label)
            );
            const availableSuggestions = SUGGESTED_COMPANY_FIELD_LABELS.filter(
              (label) => !existingCustomLabels.has(label)
            );
            const canReorderCompanies = filteredCompanies.length > 1;
            const isFirstVisible = visibleIndex === 0;
            const isLastVisible = visibleIndex === filteredCompanies.length - 1;
            const isDraggingCompany = draggedCompanyId === company.id;
            const isDragOverCompany = dragOverCompanyId === company.id;
            const companyLabel =
              company.name.trim() ||
              `企業 ${String(companyIndex).padStart(2, '0')}`;

            return (
              <article
                key={company.id}
                id={`company-card-${company.id}`}
                draggable={armedCompanyDragId === company.id}
                onDragStart={(e) => handleCompanyDragStart(e, company.id)}
                onDragOver={(e) => handleCompanyDragOver(e, company.id)}
                onDrop={(e) => handleCompanyDrop(e, company.id)}
                onDragEnd={resetCompanyDrag}
                aria-label={
                  company.name.trim() ||
                  `応募企業 ${String(companyIndex).padStart(2, '0')}`
                }
                className={`transition-all ${
                  isDraggingCompany ? 'opacity-60' : ''
                } ${
                  isDragOverCompany
                    ? 'ring-2 ring-inset ring-[var(--theme-primary)]'
                    : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--theme-surface-sub)] px-6 py-3 sm:px-8">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {canReorderCompanies && (
                      <button
                        type="button"
                        data-pdf-ignore="true"
                        onPointerDown={() => setArmedCompanyDragId(company.id)}
                        onPointerUp={() => setArmedCompanyDragId(null)}
                        onPointerCancel={() => setArmedCompanyDragId(null)}
                        title="ドラッグして並び替え"
                        aria-label={`${companyLabel}をドラッグして並び替え`}
                        className="inline-flex h-7 w-6 shrink-0 cursor-grab items-center justify-center rounded text-slate-400 transition-colors hover:bg-white hover:text-slate-700 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                      >
                        <GripVertical aria-hidden="true" className="h-4 w-4" />
                      </button>
                    )}
                    <span className="text-xs font-semibold text-[var(--theme-ink)] tabular-nums shrink-0">
                      企業 {String(companyIndex).padStart(2, '0')}
                    </span>
                    <h3 className="truncate text-sm font-semibold text-slate-900">
                      {company.name.trim() || '（企業名未入力）'}
                    </h3>
                    {company.desiredRole.trim() && (
                      <span className="hidden truncate text-xs text-slate-500 sm:inline">
                        / {company.desiredRole.trim()}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {canReorderCompanies && (
                      <div
                        data-pdf-ignore="true"
                        className="inline-flex items-center overflow-hidden rounded-md border border-[var(--theme-border-control)] bg-white"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onMoveCompany(company.id, 'up', visibleCompanyIds)
                          }
                          disabled={isFirstVisible}
                          title="1つ上へ移動"
                          aria-label={`${companyLabel}を1つ上へ移動`}
                          className="inline-flex h-8 w-7 items-center justify-center text-slate-600 transition-colors hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--theme-ring)]"
                        >
                          <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                        <span
                          aria-hidden="true"
                          className="h-4 w-px bg-[var(--theme-border-subtle)]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onMoveCompany(company.id, 'down', visibleCompanyIds)
                          }
                          disabled={isLastVisible}
                          title="1つ下へ移動"
                          aria-label={`${companyLabel}を1つ下へ移動`}
                          className="inline-flex h-8 w-7 items-center justify-center text-slate-600 transition-colors hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--theme-ring)]"
                        >
                          <ArrowDown
                            aria-hidden="true"
                            className="h-3.5 w-3.5"
                          />
                        </button>
                      </div>
                    )}

                    <label
                      htmlFor={`company-status-${company.id}`}
                      className="sr-only"
                    >
                      選考・準備ステータス
                    </label>
                    <select
                      id={`company-status-${company.id}`}
                      value={company.status}
                      onChange={(e) =>
                        onUpdateCompany(company.id, {
                          status: e.target.value as CompanyStatus,
                        })
                      }
                      className="h-8 rounded-md border border-[var(--theme-border-control)] bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                    >
                      {COMPANY_STATUS_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      data-pdf-ignore="true"
                      onClick={() => toggleCollapse(company.id)}
                      aria-expanded={!isCollapsed}
                      aria-label={
                        isCollapsed ? '企業詳細を開く' : '企業詳細を折りたたむ'
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--theme-border-control)] bg-white text-slate-600 transition-colors hover:border-[var(--theme-border-hover)] hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                    >
                      {isCollapsed ? (
                        <ChevronDown aria-hidden="true" className="h-4 w-4" />
                      ) : (
                        <ChevronUp aria-hidden="true" className="h-4 w-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      data-pdf-ignore="true"
                      onClick={() => onRemoveCompany(company.id)}
                      aria-label={`${
                        company.name.trim() || `企業 ${companyIndex}`
                      }を削除`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40"
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {!isCollapsed && (
                  <div className="space-y-5 p-6 sm:px-8 sm:py-6">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`company-name-${company.id}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          企業名
                        </label>
                        <input
                          id={`company-name-${company.id}`}
                          type="text"
                          value={company.name}
                          onChange={(e) =>
                            onUpdateCompany(company.id, {
                              name: e.target.value,
                            })
                          }
                          placeholder="例：株式会社〇〇ソリューションズ"
                          maxLength={100}
                          className="mt-1.5 h-10 w-full rounded-lg border border-[var(--theme-border-control)] bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`company-url-${company.id}`}
                            className="block text-xs font-semibold text-slate-700"
                          >
                            企業・求人URL
                          </label>
                          {safeUrl && (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-pdf-ignore="true"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--theme-ink)] underline-offset-4 hover:underline whitespace-nowrap"
                            >
                              <span>ページを開く</span>
                              <ExternalLink
                                aria-hidden="true"
                                className="h-3 w-3"
                              />
                            </a>
                          )}
                        </div>
                        <input
                          id={`company-url-${company.id}`}
                          type="url"
                          value={company.url}
                          onChange={(e) =>
                            onUpdateCompany(company.id, { url: e.target.value })
                          }
                          placeholder="https://example.co.jp/careers"
                          maxLength={300}
                          className="mt-1.5 h-10 w-full rounded-lg border border-[var(--theme-border-control)] bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor={`company-role-${company.id}`}
                        className="block text-xs font-semibold text-slate-700"
                      >
                        希望職種
                      </label>
                      <input
                        id={`company-role-${company.id}`}
                        type="text"
                        value={company.desiredRole}
                        onChange={(e) =>
                          onUpdateCompany(company.id, {
                            desiredRole: e.target.value,
                          })
                        }
                        placeholder="例：法人営業、一般事務、Webディレクター など"
                        maxLength={80}
                        className="mt-1.5 h-10 w-full rounded-lg border border-[var(--theme-border-control)] bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                      />
                      {selectedRoles.length > 0 && (
                        <div
                          data-pdf-ignore="true"
                          className="mt-2 flex flex-wrap items-center gap-1.5"
                        >
                          <span className="text-[11px] text-slate-500">
                            選択中の職種から入力:
                          </span>
                          {selectedRoles.slice(0, 8).map((role) => (
                            <button
                              key={role}
                              type="button"
                              onClick={() =>
                                onUpdateCompany(company.id, {
                                  desiredRole: role,
                                })
                              }
                              className="rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-tray)] whitespace-nowrap"
                            >
                              {role}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <label
                          htmlFor={`company-conditions-${company.id}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          条件・求人メモ（給与・勤務地・働き方・休日など）
                        </label>
                        {requiredCriteriaLabels.length > 0 && (
                          <span className="text-[11px] text-rose-800">
                            必須条件：{requiredCriteriaLabels.slice(0, 3).join(' / ')}
                            {requiredCriteriaLabels.length > 3
                              ? ` ほか${requiredCriteriaLabels.length - 3}件`
                              : ''}
                          </span>
                        )}
                      </div>
                      <textarea
                        id={`company-conditions-${company.id}`}
                        rows={3}
                        value={company.conditions}
                        onChange={(e) =>
                          onUpdateCompany(company.id, {
                            conditions: e.target.value,
                          })
                        }
                        placeholder="例：想定年収450〜550万円、週2リモート可、年間休日125日、残業月15時間程度、最寄駅徒歩5分"
                        maxLength={600}
                        className="mt-1.5 w-full rounded-lg border border-[var(--theme-border-control)] bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`company-appeal-${company.id}`}
                        className="block text-xs font-semibold text-slate-700"
                      >
                        どこにアピールするか（強み・活かせる経験・志望動機の軸）
                      </label>
                      <textarea
                        id={`company-appeal-${company.id}`}
                        rows={3}
                        value={company.appealPoints}
                        onChange={(e) =>
                          onUpdateCompany(company.id, {
                            appealPoints: e.target.value,
                          })
                        }
                        placeholder="例：前職での顧客折衝と業務改善の実績を活かし、導入後の定着支援で貢献できる点を具体的に伝える。"
                        maxLength={800}
                        className="mt-1.5 w-full rounded-lg border border-[var(--theme-border-control)] bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`company-questions-${company.id}`}
                        className="block text-xs font-semibold text-slate-700"
                      >
                        面接で確認したいこと・逆質問
                      </label>
                      <textarea
                        id={`company-questions-${company.id}`}
                        rows={2}
                        value={company.questionsToAsk}
                        onChange={(e) =>
                          onUpdateCompany(company.id, {
                            questionsToAsk: e.target.value,
                          })
                        }
                        placeholder="例：入社後3ヶ月で期待される成果、チームの年齢構成やフォロー体制、評価のフィードバック頻度"
                        maxLength={600}
                        className="mt-1.5 w-full rounded-lg border border-[var(--theme-border-control)] bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                      />
                    </div>

                    <div className="border-t border-[var(--theme-border-subtle)] pt-5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Paperclip
                            aria-hidden="true"
                            className="h-3.5 w-3.5 text-[var(--theme-ink)]"
                          />
                          <span className="text-xs font-semibold text-slate-700">
                            提出したファイル・添付資料
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {company.submittedFiles.length} / {MAX_SUBMITTED_FILES_PER_COMPANY} 件 · 1ファイル最大10MB
                        </span>
                      </div>

                      <input
                        ref={(node) => {
                          fileInputRefs.current[company.id] = node;
                        }}
                        type="file"
                        multiple
                        accept={SUBMITTED_FILE_ACCEPT_ATTR}
                        onChange={(e) =>
                          handleAttachmentInputChange(e, company.id)
                        }
                        className="sr-only"
                        aria-label={`${companyLabel}の提出ファイルを添付`}
                      />

                      <div
                        data-pdf-ignore="true"
                        onDragOver={(e) => {
                          if (e.dataTransfer?.types.includes('Files')) {
                            e.preventDefault();
                            e.stopPropagation();
                            setFileDropHoverCompanyId(company.id);
                          }
                        }}
                        onDragLeave={(e) => {
                          e.stopPropagation();
                          if (fileDropHoverCompanyId === company.id) {
                            setFileDropHoverCompanyId(null);
                          }
                        }}
                        onDrop={(e) => handleAttachmentDrop(e, company.id)}
                        className={`mt-2 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed px-3.5 py-2.5 transition-colors ${
                          fileDropHoverCompanyId === company.id
                            ? 'border-[var(--theme-primary)] bg-[var(--theme-surface-tray)]'
                            : 'border-[var(--theme-border-control)] bg-[var(--theme-surface-soft)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs text-slate-700">
                            履歴書・職務経歴書・ポートフォリオ等をドラッグ＆ドロップ、またはボタンから複数添付できます
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            対応形式：PDF / Word / Excel / PowerPoint / テキスト / 画像 / ZIP
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={
                            uploadingCompanyId === company.id ||
                            company.submittedFiles.length >=
                              MAX_SUBMITTED_FILES_PER_COMPANY
                          }
                          onClick={() =>
                            fileInputRefs.current[company.id]?.click()
                          }
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--theme-border-control)] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                        >
                          {uploadingCompanyId === company.id ? (
                            <Loader2
                              aria-hidden="true"
                              className="h-3.5 w-3.5 animate-spin text-[var(--theme-ink)]"
                            />
                          ) : (
                            <Upload
                              aria-hidden="true"
                              className="h-3.5 w-3.5 text-[var(--theme-ink)]"
                            />
                          )}
                          <span>
                            {uploadingCompanyId === company.id
                              ? '保存中...'
                              : 'ファイルを追加（複数可）'}
                          </span>
                        </button>
                      </div>

                      {fileErrorsByCompany[company.id] && (
                        <div
                          role="alert"
                          data-pdf-ignore="true"
                          className="mt-2 flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                        >
                          <span>{fileErrorsByCompany[company.id]}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setFileErrorsByCompany((prev) => {
                                const next = { ...prev };
                                delete next[company.id];
                                return next;
                              })
                            }
                            aria-label="エラー表示を閉じる"
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-red-100"
                          >
                            <X aria-hidden="true" className="h-3 w-3" />
                          </button>
                        </div>
                      )}

                      {company.submittedFiles.length > 0 && (
                        <ul className="mt-2.5 divide-y divide-[var(--theme-border-subtle)] rounded-lg border border-[var(--theme-border)] bg-white">
                          {company.submittedFiles.map((file) => {
                            const fileKey = `${company.id}:${file.id}`;
                            const isDownloading =
                              downloadingFileKey === fileKey;
                            const uploadedLabel = formatUploadedTimestamp(
                              file.uploadedAt
                            );
                            return (
                              <li
                                key={file.id}
                                className="flex items-center justify-between gap-3 px-3.5 py-2"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                  <FileText
                                    aria-hidden="true"
                                    className="h-4 w-4 shrink-0 text-[var(--theme-ink)]"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-xs font-semibold text-slate-900">
                                      {file.filename}
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                      {formatAttachmentBytes(file.sizeBytes)}
                                      {uploadedLabel
                                        ? ` · ${uploadedLabel} 保存`
                                        : ''}
                                    </p>
                                  </div>
                                </div>

                                <div
                                  data-pdf-ignore="true"
                                  className="flex items-center gap-1 shrink-0"
                                >
                                  <button
                                    type="button"
                                    disabled={isDownloading}
                                    onClick={() =>
                                      void handleDownloadAttachment(
                                        company.id,
                                        file
                                      )
                                    }
                                    className="inline-flex h-7 items-center gap-1 rounded border border-[var(--theme-border-control)] bg-white px-2 text-[11px] font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 disabled:cursor-wait disabled:opacity-60 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                                  >
                                    {isDownloading ? (
                                      <Loader2
                                        aria-hidden="true"
                                        className="h-3 w-3 animate-spin"
                                      />
                                    ) : (
                                      <Download
                                        aria-hidden="true"
                                        className="h-3 w-3 text-[var(--theme-ink)]"
                                      />
                                    )}
                                    <span>保存</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void onRemoveSubmittedFile(
                                        company.id,
                                        file.id
                                      )
                                    }
                                    aria-label={`添付ファイル「${file.filename}」を削除`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40"
                                  >
                                    <Trash2
                                      aria-hidden="true"
                                      className="h-3.5 w-3.5"
                                    />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      <div className="mt-3">
                        <label
                          htmlFor={`company-files-note-${company.id}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          添付ファイルについての備考
                        </label>
                        <textarea
                          id={`company-files-note-${company.id}`}
                          rows={2}
                          value={company.submittedFilesNote}
                          onChange={(e) =>
                            onUpdateCompany(company.id, {
                              submittedFilesNote: e.target.value,
                            })
                          }
                          placeholder="例：履歴書と職務経歴書は2026/12/08にPDF化してマイページから提出。ポートフォリオはダイジェスト版を添付。"
                          maxLength={800}
                          className="mt-1.5 w-full rounded-lg border border-[var(--theme-border-control)] bg-white px-3 py-2 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                        />
                      </div>
                    </div>

                    {company.customFields.length > 0 && (
                      <div className="space-y-4 border-t border-[var(--theme-border-subtle)] pt-4">
                        {company.customFields.map((field, fieldIndex) => {
                          const canReorderFields =
                            company.customFields.length > 1;
                          const fieldDragKey = `${company.id}:${field.id}`;
                          const isDraggingField =
                            draggedField?.companyId === company.id &&
                            draggedField?.fieldId === field.id;
                          const isDragOverField =
                            dragOverField?.companyId === company.id &&
                            dragOverField?.fieldId === field.id;

                          return (
                            <div
                              key={field.id}
                              draggable={armedFieldDragKey === fieldDragKey}
                              onDragStart={(e) =>
                                handleFieldDragStart(e, company.id, field.id)
                              }
                              onDragOver={(e) =>
                                handleFieldDragOver(e, company.id, field.id)
                              }
                              onDrop={(e) =>
                                handleFieldDrop(e, company.id, field.id)
                              }
                              onDragEnd={resetFieldDrag}
                              className={`rounded-lg transition-all ${
                                isDraggingField ? 'opacity-60' : ''
                              } ${
                                isDragOverField
                                  ? '-mx-2 bg-[var(--theme-surface-soft)] p-2 ring-2 ring-[var(--theme-primary)]'
                                  : ''
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  {canReorderFields && (
                                    <button
                                      type="button"
                                      data-pdf-ignore="true"
                                      onPointerDown={() =>
                                        setArmedFieldDragKey(fieldDragKey)
                                      }
                                      onPointerUp={() =>
                                        setArmedFieldDragKey(null)
                                      }
                                      onPointerCancel={() =>
                                        setArmedFieldDragKey(null)
                                      }
                                      title="ドラッグして並び替え"
                                      aria-label={`項目「${field.label}」をドラッグして並び替え`}
                                      className="inline-flex h-6 w-5 shrink-0 cursor-grab items-center justify-center rounded text-slate-400 transition-colors hover:bg-[var(--theme-surface-sub)] hover:text-slate-700 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                                    >
                                      <GripVertical
                                        aria-hidden="true"
                                        className="h-3.5 w-3.5"
                                      />
                                    </button>
                                  )}
                                  <label
                                    htmlFor={`company-custom-${company.id}-${field.id}`}
                                    className="block truncate text-xs font-semibold text-slate-700"
                                  >
                                    {field.label}
                                  </label>
                                </div>
                                <div
                                  data-pdf-ignore="true"
                                  className="flex items-center gap-1 shrink-0"
                                >
                                  {canReorderFields && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onMoveCustomField(
                                            company.id,
                                            field.id,
                                            'up'
                                          )
                                        }
                                        disabled={fieldIndex === 0}
                                        title="1つ上へ移動"
                                        aria-label={`項目「${field.label}」を1つ上へ移動`}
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
                                          onMoveCustomField(
                                            company.id,
                                            field.id,
                                            'down'
                                          )
                                        }
                                        disabled={
                                          fieldIndex ===
                                          company.customFields.length - 1
                                        }
                                        title="1つ下へ移動"
                                        aria-label={`項目「${field.label}」を1つ下へ移動`}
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
                                      onRemoveCustomField(company.id, field.id)
                                    }
                                    aria-label={`項目「${field.label}」を削除`}
                                    className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-[var(--theme-surface-sub)] hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                                  >
                                    <X
                                      aria-hidden="true"
                                      className="h-3.5 w-3.5"
                                    />
                                  </button>
                                </div>
                              </div>
                              <textarea
                                id={`company-custom-${company.id}-${field.id}`}
                                rows={2}
                                value={field.value}
                                onChange={(e) =>
                                  onUpdateCustomField(company.id, field.id, {
                                    value: e.target.value,
                                  })
                                }
                                placeholder={`「${field.label}」についてのメモを記入...`}
                                maxLength={600}
                                className="mt-1.5 w-full rounded-lg border border-[var(--theme-border-control)] bg-white px-3 py-2 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 transition-colors hover:border-[var(--theme-border-hover)] focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div
                      data-pdf-ignore="true"
                      className="border-t border-[var(--theme-border-subtle)] pt-4"
                    >
                      {isAddingField ? (
                        <form
                          onSubmit={(e) => handleSubmitNewField(e, company.id)}
                          className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-soft)] p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor={`new-field-label-${company.id}`}
                              className="text-xs font-semibold text-slate-700"
                            >
                              追加する項目名を入力または選択
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setAddingFieldCompanyId(null);
                                setNewFieldLabel('');
                              }}
                              aria-label="項目追加をキャンセル"
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                            >
                              <X aria-hidden="true" className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                            <input
                              id={`new-field-label-${company.id}`}
                              type="text"
                              value={newFieldLabel}
                              onChange={(e) => setNewFieldLabel(e.target.value)}
                              placeholder="例：応募締切、ポートフォリオURL、一次面接の感想 など"
                              maxLength={40}
                              autoFocus
                              className="h-9 flex-1 rounded-md border border-[var(--theme-border-control)] bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                            />
                            <button
                              type="submit"
                              disabled={!newFieldLabel.trim()}
                              className="inline-flex h-9 items-center justify-center gap-1 rounded-md bg-[var(--theme-primary)] px-3.5 text-xs font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
                            >
                              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>追加</span>
                            </button>
                          </div>

                          {availableSuggestions.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] text-slate-500">
                                よく使う項目:
                              </span>
                              {availableSuggestions.map((label) => (
                                <button
                                  key={label}
                                  type="button"
                                  onClick={() =>
                                    handleQuickAddField(company.id, label)
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-[var(--theme-border-control)] bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-tray)] hover:text-slate-900 whitespace-nowrap"
                                >
                                  <Plus
                                    aria-hidden="true"
                                    className="h-3 w-3 text-[var(--theme-ink)]"
                                  />
                                  <span>{label}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenAddField(company.id)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-dashed border-[var(--theme-border-control)] bg-white px-3.5 text-xs font-medium text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                        >
                          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                          <span>項目を追加（応募締切・提出書類・想定質問など）</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {companies.length > 0 && (
        <div data-pdf-ignore="true" className="p-6 sm:px-8">
          <button
            type="button"
            onClick={onAddCompany}
            className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--theme-border-control)] bg-[var(--theme-surface-soft)] px-4 text-sm font-medium text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-tray)] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            <span>新しい企業を追加</span>
          </button>
        </div>
      )}
    </section>
  );
}
