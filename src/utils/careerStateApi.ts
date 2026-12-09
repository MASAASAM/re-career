import { INDUSTRIES } from '../data/industries';
import {
  MAX_SUBMITTED_FILE_BYTES,
  isAllowedSubmittedFilename,
  type CompanySubmittedFile,
  type TargetCompany,
} from '../data/companies';
import {
  DEFAULT_WEIGHT_CRITERIA,
  INITIAL_WEIGHTS,
  type WeightCriterion,
} from '../data/weights';
import type { SettingsScreenId } from './settingsTransfer';
import {
  DEFAULT_THEME_COLOR,
  isValidHexColor,
  normalizeHex,
} from './themeColor';
import {
  deleteCompanyAttachmentFromSandbox,
  readCompanyAttachmentFromSandbox,
  saveCompanyAttachmentToSandbox,
} from './companyAttachmentStorage';
import { normalizeSortOrders, sortBySortOrder } from './sortOrder';

export interface PersistedCustomCriterion {
  id: string;
  label: string;
  description: string;
  sortOrder: number;
}

export interface PersistedCareerStatePayload {
  activeScreen: SettingsScreenId;
  themeColor: string;
  selectedIndustryId: string;
  selectedRoles: string[];
  customRolesByIndustry: Record<string, string[]>;
  isSelectionConfirmed: boolean;
  customCriteria: PersistedCustomCriterion[];
  weights: Record<string, number>;
  requiredCriteriaIds: string[];
  unneededCriteriaIds: string[];
  comments: Record<string, string>;
  companies: TargetCompany[];
  updatedAt?: string;
}

export interface BuildPersistedStateInput {
  activeScreen: SettingsScreenId;
  themeColor: string;
  selectedIndustryId: string;
  selectedRoles: string[];
  customRolesByIndustry: Record<string, string[]>;
  isSelectionConfirmed: boolean;
  criteria: WeightCriterion[];
  weights: Record<string, number>;
  requiredCriteriaIds: string[];
  unneededCriteriaIds: string[];
  comments: Record<string, string>;
  companies: TargetCompany[];
}

export interface HydratedCareerState {
  activeScreen: SettingsScreenId;
  themeColor: string;
  selectedIndustryId: string;
  selectedRoles: string[];
  customRolesByIndustry: Record<string, string[]>;
  isSelectionConfirmed: boolean;
  criteria: WeightCriterion[];
  weights: Record<string, number>;
  requiredCriteriaIds: string[];
  unneededCriteriaIds: string[];
  comments: Record<string, string>;
  companies: TargetCompany[];
}

export function buildPersistedCareerState(
  input: BuildPersistedStateInput
): PersistedCareerStatePayload {
  const customCriteria: PersistedCustomCriterion[] = sortBySortOrder(
    input.criteria.filter((item) => item.isCustom)
  ).map((item, index) => ({
    id: item.id,
    label: item.label,
    description: item.description,
    sortOrder: index,
  }));

  const normalizedCompanies: TargetCompany[] = sortBySortOrder(
    input.companies
  ).map((company, companyIndex) => ({
    ...company,
    sortOrder: companyIndex,
    submittedFiles: sortBySortOrder(company.submittedFiles ?? []),
    submittedFilesNote: company.submittedFilesNote ?? '',
    customFields: sortBySortOrder(company.customFields),
  }));

  const cleanedComments: Record<string, string> = {};
  for (const [id, text] of Object.entries(input.comments)) {
    if (text.trim().length > 0) {
      cleanedComments[id] = text.slice(0, 100);
    }
  }

  return {
    activeScreen: input.activeScreen,
    themeColor: isValidHexColor(input.themeColor)
      ? normalizeHex(input.themeColor)
      : DEFAULT_THEME_COLOR,
    selectedIndustryId: input.selectedIndustryId,
    selectedRoles: input.selectedRoles,
    customRolesByIndustry: input.customRolesByIndustry,
    isSelectionConfirmed: input.isSelectionConfirmed,
    customCriteria,
    weights: input.weights,
    requiredCriteriaIds: input.requiredCriteriaIds,
    unneededCriteriaIds: input.unneededCriteriaIds,
    comments: cleanedComments,
    companies: normalizedCompanies,
  };
}

export function hydrateCareerState(
  saved: PersistedCareerStatePayload
): HydratedCareerState {
  const activeScreen: SettingsScreenId =
    saved.activeScreen === 'selection' || saved.activeScreen === 'companies'
      ? saved.activeScreen
      : 'weights';

  const themeColor = isValidHexColor(saved.themeColor)
    ? normalizeHex(saved.themeColor)
    : DEFAULT_THEME_COLOR;

  const defaultIds = new Set(DEFAULT_WEIGHT_CRITERIA.map((item) => item.id));
  const customCriteria: WeightCriterion[] = [];
  const seenCustomIds = new Set<string>();
  const sortedSavedCustomCriteria = sortBySortOrder(saved.customCriteria ?? []);
  for (const item of sortedSavedCustomCriteria) {
    if (!item || !item.id || !item.label) continue;
    if (defaultIds.has(item.id) || seenCustomIds.has(item.id)) continue;
    seenCustomIds.add(item.id);
    customCriteria.push({
      id: item.id,
      categoryId: 'custom',
      label: item.label,
      description: item.description || '追加した独自条件',
      commentPlaceholder: '例：重視する理由や希望条件を一言で記入',
      isCustom: true,
      sortOrder: customCriteria.length,
    });
  }

  const criteria: WeightCriterion[] = [
    ...DEFAULT_WEIGHT_CRITERIA,
    ...customCriteria,
  ];
  const validCriterionIds = new Set(criteria.map((item) => item.id));

  const weights: Record<string, number> = { ...INITIAL_WEIGHTS };
  for (const item of customCriteria) {
    weights[item.id] = 5;
  }
  for (const [id, score] of Object.entries(saved.weights ?? {})) {
    if (validCriterionIds.has(id) && typeof score === 'number') {
      weights[id] = Math.max(0, Math.min(10, Math.round(score)));
    }
  }

  const requiredCriteriaIds = Array.from(
    new Set(
      (saved.requiredCriteriaIds ?? []).filter((id) => validCriterionIds.has(id))
    )
  );
  const requiredSet = new Set(requiredCriteriaIds);
  for (const id of requiredCriteriaIds) {
    weights[id] = 10;
  }

  const unneededCriteriaIds = Array.from(
    new Set(
      (saved.unneededCriteriaIds ?? []).filter(
        (id) => validCriterionIds.has(id) && !requiredSet.has(id)
      )
    )
  );
  for (const id of unneededCriteriaIds) {
    weights[id] = 0;
  }

  const comments: Record<string, string> = {};
  for (const [id, text] of Object.entries(saved.comments ?? {})) {
    if (validCriterionIds.has(id) && typeof text === 'string' && text.length > 0) {
      comments[id] = text.slice(0, 100);
    }
  }

  const validIndustryIds = new Set(INDUSTRIES.map((item) => item.id));
  const selectedIndustryId = validIndustryIds.has(saved.selectedIndustryId)
    ? saved.selectedIndustryId
    : '';

  const customRolesByIndustry: Record<string, string[]> = {};
  for (const [industryId, roles] of Object.entries(
    saved.customRolesByIndustry ?? {}
  )) {
    if (!validIndustryIds.has(industryId) || !Array.isArray(roles)) continue;
    const baseRoles = new Set(
      INDUSTRIES.find((item) => item.id === industryId)?.roles ?? []
    );
    const cleaned = Array.from(
      new Set(
        roles
          .filter((r): r is string => typeof r === 'string')
          .map((r) => r.trim())
          .filter((r) => r.length > 0 && !baseRoles.has(r))
      )
    );
    if (cleaned.length > 0) {
      customRolesByIndustry[industryId] = cleaned;
    }
  }

  let selectedRoles: string[] = [];
  if (selectedIndustryId) {
    const industry = INDUSTRIES.find((item) => item.id === selectedIndustryId);
    const allowedRoles = new Set([
      ...(industry?.roles ?? []),
      ...(customRolesByIndustry[selectedIndustryId] ?? []),
    ]);
    selectedRoles = Array.from(
      new Set(
        (saved.selectedRoles ?? []).filter((role) => allowedRoles.has(role))
      )
    );
  }

  const isSelectionConfirmed = Boolean(
    saved.isSelectionConfirmed && selectedIndustryId && selectedRoles.length > 0
  );

  const companies: TargetCompany[] = Array.isArray(saved.companies)
    ? normalizeSortOrders(sortBySortOrder(saved.companies)).map((company) => ({
        ...company,
        submittedFiles: normalizeSortOrders(
          sortBySortOrder(
            Array.isArray(company.submittedFiles) ? company.submittedFiles : []
          )
        ),
        submittedFilesNote:
          typeof company.submittedFilesNote === 'string'
            ? company.submittedFilesNote
            : '',
        customFields: normalizeSortOrders(
          sortBySortOrder(
            Array.isArray(company.customFields) ? company.customFields : []
          )
        ),
      }))
    : [];

  return {
    activeScreen,
    themeColor,
    selectedIndustryId,
    selectedRoles,
    customRolesByIndustry,
    isSelectionConfirmed,
    criteria,
    weights,
    requiredCriteriaIds,
    unneededCriteriaIds,
    comments,
    companies,
  };
}

export async function fetchCareerStateFromServer(): Promise<{
  sqliteEnabled: boolean;
  state: PersistedCareerStatePayload | null;
}> {
  const response = await fetch('/api/state', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    return { sqliteEnabled: false, state: null };
  }
  const data = (await response.json()) as {
    sqliteEnabled?: boolean;
    state?: PersistedCareerStatePayload | null;
  };
  return {
    sqliteEnabled: Boolean(data.sqliteEnabled),
    state: data.state ?? null,
  };
}

export async function saveCareerStateToServer(
  payload: PersistedCareerStatePayload,
  options?: { keepalive?: boolean }
): Promise<{ saved: boolean; sqliteEnabled: boolean }> {
  const response = await fetch('/api/state', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: options?.keepalive,
  });

  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(
      errBody?.error || 'ローカルデータベースへの保存に失敗しました。'
    );
  }

  const data = (await response.json()) as {
    saved?: boolean;
    sqliteEnabled?: boolean;
  };
  return {
    saved: Boolean(data.saved),
    sqliteEnabled: Boolean(data.sqliteEnabled),
  };
}

export type SqliteBackupSource = 'manual' | 'pre-restore';

export interface SqliteBackupEntry {
  filename: string;
  relativePath: string;
  sizeBytes: number;
  createdAt: string;
  label: string;
  source: SqliteBackupSource;
  pinned: boolean;
  companyCount: number;
}

export async function fetchSqliteBackups(): Promise<{
  sqliteEnabled: boolean;
  backups: SqliteBackupEntry[];
}> {
  const response = await fetch('/api/backups', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error('バックアップ一覧の取得に失敗しました。');
  }
  const data = (await response.json()) as {
    sqliteEnabled?: boolean;
    backups?: SqliteBackupEntry[];
  };
  return {
    sqliteEnabled: Boolean(data.sqliteEnabled),
    backups: Array.isArray(data.backups) ? data.backups : [],
  };
}

export async function createSqliteBackupOnServer(options?: {
  label?: string;
  pinned?: boolean;
}): Promise<{
  backup: SqliteBackupEntry;
  backups: SqliteBackupEntry[];
}> {
  const response = await fetch('/api/backups', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      label: options?.label ?? '',
      pinned: Boolean(options?.pinned),
    }),
  });
  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(
      errBody?.error || 'SQLiteバックアップの作成に失敗しました。'
    );
  }
  const data = (await response.json()) as {
    backup: SqliteBackupEntry;
    backups?: SqliteBackupEntry[];
  };
  return {
    backup: data.backup,
    backups: Array.isArray(data.backups) ? data.backups : [data.backup],
  };
}

export async function updateSqliteBackupMetaOnServer(
  filename: string,
  patch: { label?: string; pinned?: boolean }
): Promise<{
  backup: SqliteBackupEntry;
  backups: SqliteBackupEntry[];
}> {
  const response = await fetch(
    `/api/backups/${encodeURIComponent(filename)}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(patch),
    }
  );
  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(
      errBody?.error || 'バックアップ情報の更新に失敗しました。'
    );
  }
  const data = (await response.json()) as {
    backup: SqliteBackupEntry;
    backups?: SqliteBackupEntry[];
  };
  return {
    backup: data.backup,
    backups: Array.isArray(data.backups) ? data.backups : [],
  };
}

export async function fetchSqliteBackupBytes(
  filename: string
): Promise<ArrayBuffer> {
  const response = await fetch(
    `/api/backups/${encodeURIComponent(filename)}/download`,
    {
      method: 'GET',
    }
  );
  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(
      errBody?.error || 'バックアップファイルの取得に失敗しました。'
    );
  }
  return await response.arrayBuffer();
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadSqliteBackupFile(
  filename: string
): Promise<void> {
  const bytes = await fetchSqliteBackupBytes(filename);
  triggerBlobDownload(
    new Blob([bytes], { type: 'application/x-sqlite3' }),
    filename
  );
}

export async function deleteSqliteBackupOnServer(
  filename: string
): Promise<SqliteBackupEntry[]> {
  const response = await fetch(
    `/api/backups/${encodeURIComponent(filename)}`,
    {
      method: 'DELETE',
      headers: { Accept: 'application/json' },
    }
  );
  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(
      errBody?.error || 'バックアップの削除に失敗しました。'
    );
  }
  const data = (await response.json()) as {
    backups?: SqliteBackupEntry[];
  };
  return Array.isArray(data.backups) ? data.backups : [];
}

export interface SqliteRestoreResult {
  state: PersistedCareerStatePayload;
  safetyBackup: SqliteBackupEntry | null;
  backups: SqliteBackupEntry[];
}

export async function restoreSqliteBackupOnServer(
  filename: string
): Promise<SqliteRestoreResult> {
  const response = await fetch(
    `/api/backups/${encodeURIComponent(filename)}/restore`,
    {
      method: 'POST',
      headers: { Accept: 'application/json' },
    }
  );
  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(
      errBody?.error || 'バックアップからの復元に失敗しました。'
    );
  }
  const data = (await response.json()) as {
    state: PersistedCareerStatePayload;
    safetyBackup?: SqliteBackupEntry | null;
    backups?: SqliteBackupEntry[];
  };
  return {
    state: data.state,
    safetyBackup: data.safetyBackup ?? null,
    backups: Array.isArray(data.backups) ? data.backups : [],
  };
}

export async function importSqliteBackupFile(
  file: File
): Promise<SqliteRestoreResult> {
  const buffer = await file.arrayBuffer();
  const response = await fetch('/api/backups/import', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      Accept: 'application/json',
    },
    body: buffer,
  });
  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(
      errBody?.error || 'SQLiteファイルのインポートに失敗しました。'
    );
  }
  const data = (await response.json()) as {
    state: PersistedCareerStatePayload;
    safetyBackup?: SqliteBackupEntry | null;
    backups?: SqliteBackupEntry[];
  };
  return {
    state: data.state,
    safetyBackup: data.safetyBackup ?? null,
    backups: Array.isArray(data.backups) ? data.backups : [],
  };
}

export async function uploadCompanySubmittedFile(
  companyId: string,
  file: File,
  nextSortOrder = 0
): Promise<CompanySubmittedFile> {
  if (!file || !file.name) {
    throw new Error('添付するファイルを選択してください。');
  }
  if (!isAllowedSubmittedFilename(file.name)) {
    throw new Error(
      `「${file.name}」は対応していないファイル形式です（PDF・Word・Excel・PowerPoint・テキスト・画像・ZIP形式を選択してください）。`
    );
  }
  if (file.size <= 0 || file.size > MAX_SUBMITTED_FILE_BYTES) {
    throw new Error(
      `「${file.name}」のファイルサイズが不正です（10MB以下のファイルを選択してください）。`
    );
  }

  const buffer = await file.arrayBuffer();
  const response = await fetch(
    `/api/companies/${encodeURIComponent(companyId)}/files`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
        'X-File-Type': file.type || 'application/octet-stream',
        Accept: 'application/json',
      },
      body: buffer,
    }
  );

  if (response.status === 503) {
    // Fallback to browser OPFS sandbox if server SQLite is disabled
    const localId = `file-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const savedLocal = await saveCompanyAttachmentToSandbox(
      companyId,
      localId,
      buffer
    );
    if (!savedLocal) {
      throw new Error('添付ファイルの保存に失敗しました。');
    }
    return {
      id: localId,
      filename: file.name.slice(0, 120),
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      uploadedAt: new Date().toISOString(),
      sortOrder: nextSortOrder,
    };
  }

  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(
      errBody?.error || `「${file.name}」の保存に失敗しました。`
    );
  }

  const data = (await response.json()) as { file: CompanySubmittedFile };
  await saveCompanyAttachmentToSandbox(companyId, data.file.id, buffer);
  return data.file;
}

export async function downloadCompanySubmittedFile(
  companyId: string,
  fileMeta: CompanySubmittedFile
): Promise<void> {
  const response = await fetch(
    `/api/companies/${encodeURIComponent(companyId)}/files/${encodeURIComponent(
      fileMeta.id
    )}/download`,
    { method: 'GET' }
  );

  if (response.ok) {
    const blob = await response.blob();
    triggerBlobDownload(blob, fileMeta.filename);
    return;
  }

  const sandboxBytes = await readCompanyAttachmentFromSandbox(
    companyId,
    fileMeta.id
  );
  if (sandboxBytes) {
    triggerBlobDownload(
      new Blob([sandboxBytes], {
        type: fileMeta.mimeType || 'application/octet-stream',
      }),
      fileMeta.filename
    );
    return;
  }

  throw new Error(
    `「${fileMeta.filename}」の読み込みに失敗しました。ファイルが見つかりません。`
  );
}

export async function deleteCompanySubmittedFileOnServer(
  companyId: string,
  fileId: string
): Promise<void> {
  try {
    await fetch(
      `/api/companies/${encodeURIComponent(companyId)}/files/${encodeURIComponent(
        fileId
      )}`,
      { method: 'DELETE', headers: { Accept: 'application/json' } }
    );
  } catch {
    // Continue local sandbox cleanup even if server is unreachable
  }
  await deleteCompanyAttachmentFromSandbox(companyId, fileId);
}

