export type CompanyStatus =
  | 'researching'
  | 'preparing'
  | 'applied'
  | 'interview';

export interface CustomCompanyField {
  id: string;
  label: string;
  value: string;
  sortOrder: number;
}

export interface CompanySubmittedFile {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  sortOrder: number;
}

export interface TargetCompany {
  id: string;
  name: string;
  url: string;
  desiredRole: string;
  status: CompanyStatus;
  conditions: string;
  appealPoints: string;
  questionsToAsk: string;
  submittedFiles: CompanySubmittedFile[];
  submittedFilesNote: string;
  customFields: CustomCompanyField[];
  sortOrder: number;
}

export interface CompanyStatusOption {
  id: CompanyStatus;
  label: string;
}

export const COMPANY_STATUS_OPTIONS: CompanyStatusOption[] = [
  { id: 'researching', label: '企業研究' },
  { id: 'preparing', label: '応募準備中' },
  { id: 'applied', label: '応募済' },
  { id: 'interview', label: '面接・選考中' },
];

export const SUGGESTED_COMPANY_FIELD_LABELS: string[] = [
  '応募締切',
  '応募経路・媒体',
  '提出書類（履歴書・職務経歴書）',
  '想定質問と回答メモ',
  '企業理念・事業への共感点',
  '気になる点・懸念事項',
  '選考日程・担当者メモ',
];

export const ALLOWED_SUBMITTED_FILE_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
  '.csv',
  '.md',
  '.rtf',
  '.odt',
  '.ods',
  '.odp',
  '.pages',
  '.numbers',
  '.key',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.zip',
] as const;

export const SUBMITTED_FILE_ACCEPT_ATTR =
  ALLOWED_SUBMITTED_FILE_EXTENSIONS.join(',');

export const MAX_SUBMITTED_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file
export const MAX_SUBMITTED_FILES_PER_COMPANY = 20;

export function isAllowedSubmittedFilename(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  return ALLOWED_SUBMITTED_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function formatAttachmentBytes(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) return '0 B';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  }
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getCompanyStatusLabel(status: CompanyStatus): string {
  return (
    COMPANY_STATUS_OPTIONS.find((item) => item.id === status)?.label ??
    '企業研究'
  );
}

export function isValidCompanyStatus(value: unknown): value is CompanyStatus {
  return (
    value === 'researching' ||
    value === 'preparing' ||
    value === 'applied' ||
    value === 'interview'
  );
}

export function createEmptyCompany(
  defaultRole = '',
  idSuffix?: string,
  sortOrder = 0
): TargetCompany {
  const unique =
    idSuffix ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    id: `company-${unique}`,
    name: '',
    url: '',
    desiredRole: defaultRole,
    status: 'researching',
    conditions: '',
    appealPoints: '',
    questionsToAsk: '',
    submittedFiles: [],
    submittedFilesNote: '',
    customFields: [],
    sortOrder,
  };
}

export function getSafeExternalUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function getCompanyCompletionCount(company: TargetCompany): {
  filled: number;
  total: number;
} {
  const coreValues = [
    company.name,
    company.url,
    company.desiredRole,
    company.conditions,
    company.appealPoints,
  ];
  const filled = coreValues.filter((value) => value.trim().length > 0).length;
  return { filled, total: coreValues.length };
}
