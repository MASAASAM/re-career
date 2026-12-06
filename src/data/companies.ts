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

export interface TargetCompany {
  id: string;
  name: string;
  url: string;
  desiredRole: string;
  status: CompanyStatus;
  conditions: string;
  appealPoints: string;
  questionsToAsk: string;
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
