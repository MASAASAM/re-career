import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export type StoredScreenId = 'weights' | 'selection' | 'companies';
export type StoredCompanyStatus =
  | 'researching'
  | 'preparing'
  | 'applied'
  | 'interview';

export interface StoredCustomCriterion {
  id: string;
  label: string;
  description: string;
  sortOrder: number;
}

export interface StoredCompanyCustomField {
  id: string;
  label: string;
  value: string;
  sortOrder: number;
}

export interface StoredCompanySubmittedFile {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  sortOrder: number;
}

export interface StoredTargetCompany {
  id: string;
  name: string;
  url: string;
  desiredRole: string;
  status: StoredCompanyStatus;
  conditions: string;
  appealPoints: string;
  questionsToAsk: string;
  submittedFiles: StoredCompanySubmittedFile[];
  submittedFilesNote: string;
  customFields: StoredCompanyCustomField[];
  sortOrder: number;
}

export interface PersistedCareerState {
  activeScreen: StoredScreenId;
  themeColor: string;
  selectedIndustryId: string;
  selectedRoles: string[];
  customRolesByIndustry: Record<string, string[]>;
  isSelectionConfirmed: boolean;
  customCriteria: StoredCustomCriterion[];
  weights: Record<string, number>;
  requiredCriteriaIds: string[];
  unneededCriteriaIds: string[];
  comments: Record<string, string>;
  companies: StoredTargetCompany[];
  updatedAt?: string;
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

interface BackupMetaRecord {
  label: string;
  source: SqliteBackupSource;
  pinned: boolean;
  companyCount: number;
}

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const DEFAULT_DB_RELATIVE_PATH = path.join('data', 'career-step.sqlite');
const BACKUP_FILENAME_RE =
  /^career-step-backup-\d{8}-\d{6}(?:-\d{3})?\.sqlite$/;
const BACKUP_MANIFEST_FILENAME = 'backup-history.json';
const MAX_BACKUP_FILES = 30;
const SQLITE_MAGIC_HEADER = Buffer.from('SQLite format 3\0', 'utf8');
const MAX_IMPORT_SQLITE_BYTES = 25 * 1024 * 1024;
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_SUBMITTED_FILE_BYTES = 10 * 1024 * 1024;
const MAX_SUBMITTED_FILES_PER_COMPANY = 20;
const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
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
]);

function sanitizeSubmittedFilename(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\\/]/g, '_')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  if (cleaned.length <= 120) return cleaned;
  const ext = path.extname(cleaned);
  const base = path.basename(cleaned, ext).slice(0, Math.max(1, 120 - ext.length));
  return `${base}${ext}`;
}

function hasAllowedAttachmentExtension(filename: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  return ALLOWED_ATTACHMENT_EXTENSIONS.has(ext);
}

function sanitizeAttachmentMimeType(raw: unknown): string {
  if (typeof raw !== 'string') return 'application/octet-stream';
  const base = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(base)) {
    return base.slice(0, 100);
  }
  return 'application/octet-stream';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSortOrder(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.min(100000, Math.round(value)));
  }
  return fallback;
}

function resolveSafeDbPath(): string {
  const baseDir = path.resolve(__dirname);
  const rawEnv = process.env.SQLITE_DB_PATH?.trim();
  const candidate = rawEnv
    ? path.resolve(baseDir, rawEnv)
    : path.resolve(baseDir, DEFAULT_DB_RELATIVE_PATH);

  // Enforce strict confinement inside the workspace root and valid SQLite extension
  const isInsideBase = candidate.startsWith(baseDir + path.sep);
  const hasValidExt =
    candidate.endsWith('.sqlite') ||
    candidate.endsWith('.sqlite3') ||
    candidate.endsWith('.db');

  if (!isInsideBase || !hasValidExt) {
    return path.resolve(baseDir, DEFAULT_DB_RELATIVE_PATH);
  }
  return candidate;
}

export function sanitizePersistedState(raw: unknown): PersistedCareerState {
  if (!isPlainObject(raw)) {
    throw new Error('保存データの形式が正しくありません。');
  }

  const activeScreen: StoredScreenId =
    raw.activeScreen === 'selection' || raw.activeScreen === 'companies'
      ? raw.activeScreen
      : 'weights';

  const themeColor =
    typeof raw.themeColor === 'string' && HEX_COLOR_RE.test(raw.themeColor.trim())
      ? raw.themeColor.trim().toUpperCase()
      : '#2E6F56';

  const selectedIndustryId =
    typeof raw.selectedIndustryId === 'string'
      ? raw.selectedIndustryId.trim().slice(0, 60)
      : '';

  const isSelectionConfirmed = Boolean(raw.isSelectionConfirmed);

  const selectedRoles: string[] = [];
  if (Array.isArray(raw.selectedRoles)) {
    const seen = new Set<string>();
    for (const item of raw.selectedRoles) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim().slice(0, 60);
      if (trimmed && !seen.has(trimmed) && selectedRoles.length < 100) {
        seen.add(trimmed);
        selectedRoles.push(trimmed);
      }
    }
  }

  const customRolesByIndustry: Record<string, string[]> = {};
  if (isPlainObject(raw.customRolesByIndustry)) {
    let industryEntries = 0;
    for (const [industryId, roles] of Object.entries(raw.customRolesByIndustry)) {
      if (industryEntries >= 50) break;
      const cleanIndustryId = industryId.trim().slice(0, 60);
      if (!cleanIndustryId || !Array.isArray(roles)) continue;
      const cleaned = Array.from(
        new Set(
          roles
            .filter((r): r is string => typeof r === 'string')
            .map((r) => r.trim().slice(0, 60))
            .filter((r) => r.length > 0)
        )
      ).slice(0, 50);
      if (cleaned.length > 0) {
        customRolesByIndustry[cleanIndustryId] = cleaned;
        industryEntries += 1;
      }
    }
  }

  const rawCustomCriteria: Array<{
    item: StoredCustomCriterion;
    rawIndex: number;
  }> = [];
  if (Array.isArray(raw.customCriteria)) {
    const seenIds = new Set<string>();
    for (
      let i = 0;
      i < raw.customCriteria.length && rawCustomCriteria.length < 100;
      i += 1
    ) {
      const item = raw.customCriteria[i];
      if (!isPlainObject(item)) continue;
      const id =
        typeof item.id === 'string' ? item.id.trim().slice(0, 60) : '';
      const label =
        typeof item.label === 'string' ? item.label.trim().slice(0, 60) : '';
      if (!id || !label || seenIds.has(id)) continue;
      seenIds.add(id);
      const description =
        typeof item.description === 'string' && item.description.trim()
          ? item.description.trim().slice(0, 120)
          : '追加した独自条件';
      const sortOrder = parseSortOrder(item.sortOrder, i);
      rawCustomCriteria.push({
        item: { id, label, description, sortOrder },
        rawIndex: i,
      });
    }
  }
  const customCriteria: StoredCustomCriterion[] = rawCustomCriteria
    .sort((a, b) =>
      a.item.sortOrder !== b.item.sortOrder
        ? a.item.sortOrder - b.item.sortOrder
        : a.rawIndex - b.rawIndex
    )
    .map(({ item }, index) => ({ ...item, sortOrder: index }));

  const weights: Record<string, number> = {};
  if (isPlainObject(raw.weights)) {
    let count = 0;
    for (const [criterionId, score] of Object.entries(raw.weights)) {
      if (count >= 250) break;
      const cleanId = criterionId.trim().slice(0, 60);
      if (!cleanId || typeof score !== 'number' || !Number.isFinite(score)) {
        continue;
      }
      weights[cleanId] = Math.max(0, Math.min(10, Math.round(score)));
      count += 1;
    }
  }

  const requiredCriteriaIds: string[] = [];
  if (Array.isArray(raw.requiredCriteriaIds)) {
    const seen = new Set<string>();
    for (const id of raw.requiredCriteriaIds) {
      if (typeof id !== 'string') continue;
      const cleanId = id.trim().slice(0, 60);
      if (cleanId && !seen.has(cleanId) && requiredCriteriaIds.length < 250) {
        seen.add(cleanId);
        requiredCriteriaIds.push(cleanId);
        weights[cleanId] = 10;
      }
    }
  }

  const requiredSet = new Set(requiredCriteriaIds);
  const unneededCriteriaIds: string[] = [];
  if (Array.isArray(raw.unneededCriteriaIds)) {
    const seen = new Set<string>();
    for (const id of raw.unneededCriteriaIds) {
      if (typeof id !== 'string') continue;
      const cleanId = id.trim().slice(0, 60);
      if (
        cleanId &&
        !requiredSet.has(cleanId) &&
        !seen.has(cleanId) &&
        unneededCriteriaIds.length < 250
      ) {
        seen.add(cleanId);
        unneededCriteriaIds.push(cleanId);
        weights[cleanId] = 0;
      }
    }
  }

  const comments: Record<string, string> = {};
  if (isPlainObject(raw.comments)) {
    let count = 0;
    for (const [criterionId, comment] of Object.entries(raw.comments)) {
      if (count >= 250) break;
      const cleanId = criterionId.trim().slice(0, 60);
      if (!cleanId || typeof comment !== 'string') continue;
      const trimmed = comment.slice(0, 100);
      if (trimmed.length > 0) {
        comments[cleanId] = trimmed;
        count += 1;
      }
    }
  }

  const rawCompanies: Array<{
    company: StoredTargetCompany;
    rawIndex: number;
  }> = [];
  if (Array.isArray(raw.companies)) {
    const seenCompanyIds = new Set<string>();
    for (
      let i = 0;
      i < raw.companies.length && rawCompanies.length < 80;
      i += 1
    ) {
      const item = raw.companies[i];
      if (!isPlainObject(item)) continue;
      const rawId =
        typeof item.id === 'string' && item.id.trim().length > 0
          ? item.id.trim().slice(0, 60)
          : `company-${i + 1}`;
      const id = seenCompanyIds.has(rawId) ? `${rawId}-${i + 1}` : rawId;
      seenCompanyIds.add(id);

      const status: StoredCompanyStatus =
        item.status === 'preparing' ||
        item.status === 'applied' ||
        item.status === 'interview'
          ? item.status
          : 'researching';

      const rawCustomFields: Array<{
        field: StoredCompanyCustomField;
        rawIndex: number;
      }> = [];
      if (Array.isArray(item.customFields)) {
        const seenFieldIds = new Set<string>();
        for (
          let j = 0;
          j < item.customFields.length && rawCustomFields.length < 30;
          j += 1
        ) {
          const field = item.customFields[j];
          if (!isPlainObject(field)) continue;
          const label =
            typeof field.label === 'string'
              ? field.label.trim().slice(0, 60)
              : '';
          if (!label) continue;
          const rawFieldId =
            typeof field.id === 'string' && field.id.trim().length > 0
              ? field.id.trim().slice(0, 60)
              : `field-${i + 1}-${j + 1}`;
          const fieldId = seenFieldIds.has(rawFieldId)
            ? `${rawFieldId}-${j + 1}`
            : rawFieldId;
          seenFieldIds.add(fieldId);
          const value =
            typeof field.value === 'string' ? field.value.slice(0, 800) : '';
          const fieldSortOrder = parseSortOrder(field.sortOrder, j);
          rawCustomFields.push({
            field: { id: fieldId, label, value, sortOrder: fieldSortOrder },
            rawIndex: j,
          });
        }
      }
      const customFields: StoredCompanyCustomField[] = rawCustomFields
        .sort((a, b) =>
          a.field.sortOrder !== b.field.sortOrder
            ? a.field.sortOrder - b.field.sortOrder
            : a.rawIndex - b.rawIndex
        )
        .map(({ field }, index) => ({ ...field, sortOrder: index }));

      const rawSubmittedFiles: Array<{
        file: StoredCompanySubmittedFile;
        rawIndex: number;
      }> = [];
      if (Array.isArray(item.submittedFiles)) {
        const seenFileIds = new Set<string>();
        for (
          let j = 0;
          j < item.submittedFiles.length &&
          rawSubmittedFiles.length < MAX_SUBMITTED_FILES_PER_COMPANY;
          j += 1
        ) {
          const rawFile = item.submittedFiles[j];
          if (!isPlainObject(rawFile)) continue;
          const fileId =
            typeof rawFile.id === 'string' && SAFE_ID_RE.test(rawFile.id.trim())
              ? rawFile.id.trim()
              : `file-${i + 1}-${j + 1}`;
          if (seenFileIds.has(fileId)) continue;
          const filename = sanitizeSubmittedFilename(rawFile.filename);
          if (!filename || !hasAllowedAttachmentExtension(filename)) continue;
          seenFileIds.add(fileId);
          const sizeBytes =
            typeof rawFile.sizeBytes === 'number' &&
            Number.isFinite(rawFile.sizeBytes)
              ? Math.max(0, Math.min(MAX_SUBMITTED_FILE_BYTES, Math.round(rawFile.sizeBytes)))
              : 0;
          const uploadedAt =
            typeof rawFile.uploadedAt === 'string' &&
            !Number.isNaN(Date.parse(rawFile.uploadedAt))
              ? rawFile.uploadedAt
              : new Date().toISOString();
          const fileSortOrder = parseSortOrder(rawFile.sortOrder, j);
          rawSubmittedFiles.push({
            file: {
              id: fileId,
              filename,
              mimeType: sanitizeAttachmentMimeType(rawFile.mimeType),
              sizeBytes,
              uploadedAt,
              sortOrder: fileSortOrder,
            },
            rawIndex: j,
          });
        }
      }
      const submittedFiles: StoredCompanySubmittedFile[] = rawSubmittedFiles
        .sort((a, b) =>
          a.file.sortOrder !== b.file.sortOrder
            ? a.file.sortOrder - b.file.sortOrder
            : a.rawIndex - b.rawIndex
        )
        .map(({ file }, index) => ({ ...file, sortOrder: index }));

      const companySortOrder = parseSortOrder(item.sortOrder, i);
      rawCompanies.push({
        company: {
          id,
          name: typeof item.name === 'string' ? item.name.slice(0, 120) : '',
          url: typeof item.url === 'string' ? item.url.slice(0, 400) : '',
          desiredRole:
            typeof item.desiredRole === 'string'
              ? item.desiredRole.slice(0, 100)
              : '',
          status,
          conditions:
            typeof item.conditions === 'string'
              ? item.conditions.slice(0, 800)
              : '',
          appealPoints:
            typeof item.appealPoints === 'string'
              ? item.appealPoints.slice(0, 1000)
              : '',
          questionsToAsk:
            typeof item.questionsToAsk === 'string'
              ? item.questionsToAsk.slice(0, 800)
              : '',
          submittedFiles,
          submittedFilesNote:
            typeof item.submittedFilesNote === 'string'
              ? item.submittedFilesNote.slice(0, 1000)
              : '',
          customFields,
          sortOrder: companySortOrder,
        },
        rawIndex: i,
      });
    }
  }
  const companies: StoredTargetCompany[] = rawCompanies
    .sort((a, b) =>
      a.company.sortOrder !== b.company.sortOrder
        ? a.company.sortOrder - b.company.sortOrder
        : a.rawIndex - b.rawIndex
    )
    .map(({ company }, index) => ({ ...company, sortOrder: index }));

  return {
    activeScreen,
    themeColor,
    selectedIndustryId,
    selectedRoles,
    customRolesByIndustry,
    isSelectionConfirmed,
    customCriteria,
    weights,
    requiredCriteriaIds,
    unneededCriteriaIds,
    comments,
    companies,
  };
}

let dbInstance: Database.Database | null = null;
let dbUnavailableReason: string | null = null;
let initializedPath: string | null = null;

function initSchema(db: Database.Database): void {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      active_screen TEXT NOT NULL DEFAULT 'weights',
      theme_color TEXT NOT NULL DEFAULT '#2E6F56',
      selected_industry_id TEXT NOT NULL DEFAULT '',
      is_selection_confirmed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS custom_criteria (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS criterion_weights (
      criterion_id TEXT PRIMARY KEY,
      score INTEGER NOT NULL DEFAULT 5,
      is_required INTEGER NOT NULL DEFAULT 0,
      is_unneeded INTEGER NOT NULL DEFAULT 0,
      comment TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS selected_roles (
      role_name TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS custom_roles (
      industry_id TEXT NOT NULL,
      role_name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (industry_id, role_name)
    );

    CREATE TABLE IF NOT EXISTS target_companies (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      desired_role TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'researching',
      conditions TEXT NOT NULL DEFAULT '',
      appeal_points TEXT NOT NULL DEFAULT '',
      questions_to_ask TEXT NOT NULL DEFAULT '',
      submitted_files_note TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS company_custom_fields (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      label TEXT NOT NULL,
      value TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (company_id) REFERENCES target_companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS company_submitted_files (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      uploaded_at TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      file_data BLOB NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_company_submitted_files_company
      ON company_submitted_files (company_id, sort_order);
  `);

  // Safe migration for existing target_companies tables lacking submitted_files_note
  const companyColumns = db
    .prepare(`PRAGMA table_info(target_companies)`)
    .all() as Array<{ name: string }>;
  if (!companyColumns.some((col) => col.name === 'submitted_files_note')) {
    db.exec(
      `ALTER TABLE target_companies ADD COLUMN submitted_files_note TEXT NOT NULL DEFAULT ''`
    );
  }
}

export function getDatabase(): Database.Database | null {
  if (process.env.DISABLE_SQLITE === 'true') {
    dbUnavailableReason = 'SQLite is disabled via environment configuration.';
    return null;
  }

  if (dbInstance) return dbInstance;
  if (dbUnavailableReason) return null;

  try {
    const dbPath = resolveSafeDbPath();
    const dirPath = path.dirname(dbPath);
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }

    const db = new Database(dbPath);
    initSchema(db);
    dbInstance = db;
    initializedPath = path.relative(path.resolve(__dirname), dbPath);
    return dbInstance;
  } catch (error) {
    dbUnavailableReason =
      error instanceof Error ? error.message : 'Failed to initialize SQLite.';
    return null;
  }
}

export function getSqliteStatus(): {
  enabled: boolean;
  dbRelativePath: string | null;
} {
  const db = getDatabase();
  return {
    enabled: Boolean(db),
    dbRelativePath: db ? initializedPath : null,
  };
}

function tableExists(db: Database.Database, tableName: string): boolean {
  const row = db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`
    )
    .get(tableName) as { name: string } | undefined;
  return Boolean(row);
}

function readCareerStateFromDatabase(
  db: Database.Database
): PersistedCareerState | null {
  if (!tableExists(db, 'app_settings')) {
    return null;
  }

  const settingsRow = db
    .prepare(
      `SELECT active_screen, theme_color, selected_industry_id, is_selection_confirmed, updated_at
       FROM app_settings
       WHERE id = 1`
    )
    .get() as
    | {
        active_screen: string;
        theme_color: string;
        selected_industry_id: string;
        is_selection_confirmed: number;
        updated_at: string;
      }
    | undefined;

  if (!settingsRow) {
    return null;
  }

  const customCriteriaRows = db
    .prepare(
      `SELECT id, label, description, sort_order
       FROM custom_criteria
       ORDER BY sort_order ASC`
    )
    .all() as Array<{
    id: string;
    label: string;
    description: string;
    sort_order: number;
  }>;

  const customCriteria: StoredCustomCriterion[] = customCriteriaRows.map(
    (row, index) => ({
      id: row.id,
      label: row.label,
      description: row.description,
      sortOrder:
        typeof row.sort_order === 'number' && Number.isFinite(row.sort_order)
          ? row.sort_order
          : index,
    })
  );

  const weightRows = db
    .prepare(
      `SELECT criterion_id, score, is_required, is_unneeded, comment
       FROM criterion_weights`
    )
    .all() as Array<{
    criterion_id: string;
    score: number;
    is_required: number;
    is_unneeded: number;
    comment: string;
  }>;

  const weights: Record<string, number> = {};
  const requiredCriteriaIds: string[] = [];
  const unneededCriteriaIds: string[] = [];
  const comments: Record<string, string> = {};

  for (const row of weightRows) {
    weights[row.criterion_id] = row.score;
    if (row.is_required === 1) {
      requiredCriteriaIds.push(row.criterion_id);
    } else if (row.is_unneeded === 1) {
      unneededCriteriaIds.push(row.criterion_id);
    }
    if (row.comment) {
      comments[row.criterion_id] = row.comment;
    }
  }

  const selectedRoleRows = db
    .prepare(
      `SELECT role_name
       FROM selected_roles
       ORDER BY sort_order ASC`
    )
    .all() as Array<{ role_name: string }>;

  const customRoleRows = db
    .prepare(
      `SELECT industry_id, role_name
       FROM custom_roles
       ORDER BY sort_order ASC`
    )
    .all() as Array<{ industry_id: string; role_name: string }>;

  const customRolesByIndustry: Record<string, string[]> = {};
  for (const row of customRoleRows) {
    if (!customRolesByIndustry[row.industry_id]) {
      customRolesByIndustry[row.industry_id] = [];
    }
    customRolesByIndustry[row.industry_id].push(row.role_name);
  }

  const companyColumns = db
    .prepare(`PRAGMA table_info(target_companies)`)
    .all() as Array<{ name: string }>;
  const hasSubmittedFilesNoteCol = companyColumns.some(
    (col) => col.name === 'submitted_files_note'
  );

  const companyRows = db
    .prepare(
      hasSubmittedFilesNoteCol
        ? `SELECT id, name, url, desired_role, status, conditions, appeal_points, questions_to_ask, submitted_files_note, sort_order
           FROM target_companies
           ORDER BY sort_order ASC`
        : `SELECT id, name, url, desired_role, status, conditions, appeal_points, questions_to_ask, '' AS submitted_files_note, sort_order
           FROM target_companies
           ORDER BY sort_order ASC`
    )
    .all() as Array<{
    id: string;
    name: string;
    url: string;
    desired_role: string;
    status: string;
    conditions: string;
    appeal_points: string;
    questions_to_ask: string;
    submitted_files_note: string;
    sort_order: number;
  }>;

  const customFieldRows = db
    .prepare(
      `SELECT id, company_id, label, value, sort_order
       FROM company_custom_fields
       ORDER BY sort_order ASC`
    )
    .all() as Array<{
    id: string;
    company_id: string;
    label: string;
    value: string;
    sort_order: number;
  }>;

  const fieldsByCompany = new Map<string, StoredCompanyCustomField[]>();
  for (const row of customFieldRows) {
    const list = fieldsByCompany.get(row.company_id) ?? [];
    list.push({
      id: row.id,
      label: row.label,
      value: row.value,
      sortOrder:
        typeof row.sort_order === 'number' && Number.isFinite(row.sort_order)
          ? row.sort_order
          : list.length,
    });
    fieldsByCompany.set(row.company_id, list);
  }

  const filesByCompany = new Map<string, StoredCompanySubmittedFile[]>();
  if (tableExists(db, 'company_submitted_files')) {
    const fileRows = db
      .prepare(
        `SELECT id, company_id, filename, mime_type, size_bytes, uploaded_at, sort_order
         FROM company_submitted_files
         ORDER BY sort_order ASC, uploaded_at ASC`
      )
      .all() as Array<{
      id: string;
      company_id: string;
      filename: string;
      mime_type: string;
      size_bytes: number;
      uploaded_at: string;
      sort_order: number;
    }>;

    for (const row of fileRows) {
      const list = filesByCompany.get(row.company_id) ?? [];
      list.push({
        id: row.id,
        filename: row.filename,
        mimeType: row.mime_type,
        sizeBytes: row.size_bytes,
        uploadedAt: row.uploaded_at,
        sortOrder:
          typeof row.sort_order === 'number' && Number.isFinite(row.sort_order)
            ? row.sort_order
            : list.length,
      });
      filesByCompany.set(row.company_id, list);
    }
  }

  const companies: StoredTargetCompany[] = companyRows.map((row, index) => ({
    id: row.id,
    name: row.name,
    url: row.url,
    desiredRole: row.desired_role,
    status:
      row.status === 'preparing' ||
      row.status === 'applied' ||
      row.status === 'interview'
        ? row.status
        : 'researching',
    conditions: row.conditions,
    appealPoints: row.appeal_points,
    questionsToAsk: row.questions_to_ask,
    submittedFiles: filesByCompany.get(row.id) ?? [],
    submittedFilesNote: row.submitted_files_note ?? '',
    customFields: fieldsByCompany.get(row.id) ?? [],
    sortOrder:
      typeof row.sort_order === 'number' && Number.isFinite(row.sort_order)
        ? row.sort_order
        : index,
  }));

  const activeScreen: StoredScreenId =
    settingsRow.active_screen === 'selection' ||
    settingsRow.active_screen === 'companies'
      ? settingsRow.active_screen
      : 'weights';

  return {
    activeScreen,
    themeColor: settingsRow.theme_color,
    selectedIndustryId: settingsRow.selected_industry_id,
    selectedRoles: selectedRoleRows.map((row) => row.role_name),
    customRolesByIndustry,
    isSelectionConfirmed: settingsRow.is_selection_confirmed === 1,
    customCriteria,
    weights,
    requiredCriteriaIds,
    unneededCriteriaIds,
    comments,
    companies,
    updatedAt: settingsRow.updated_at,
  };
}

export function loadCareerState(): PersistedCareerState | null {
  const db = getDatabase();
  if (!db) return null;
  return readCareerStateFromDatabase(db);
}

export function saveCareerState(state: PersistedCareerState): {
  saved: boolean;
  updatedAt: string;
} {
  const db = getDatabase();
  const updatedAt = new Date().toISOString();
  if (!db) {
    return { saved: false, updatedAt };
  }

  const upsertSettings = db.prepare(`
    INSERT INTO app_settings (
      id, active_screen, theme_color, selected_industry_id, is_selection_confirmed, updated_at
    ) VALUES (1, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      active_screen = excluded.active_screen,
      theme_color = excluded.theme_color,
      selected_industry_id = excluded.selected_industry_id,
      is_selection_confirmed = excluded.is_selection_confirmed,
      updated_at = excluded.updated_at
  `);

  const clearCustomCriteria = db.prepare('DELETE FROM custom_criteria');
  const insertCustomCriterion = db.prepare(`
    INSERT INTO custom_criteria (id, label, description, sort_order)
    VALUES (?, ?, ?, ?)
  `);

  const clearWeights = db.prepare('DELETE FROM criterion_weights');
  const insertWeight = db.prepare(`
    INSERT INTO criterion_weights (criterion_id, score, is_required, is_unneeded, comment)
    VALUES (?, ?, ?, ?, ?)
  `);

  const clearSelectedRoles = db.prepare('DELETE FROM selected_roles');
  const insertSelectedRole = db.prepare(`
    INSERT INTO selected_roles (role_name, sort_order)
    VALUES (?, ?)
  `);

  const clearCustomRoles = db.prepare('DELETE FROM custom_roles');
  const insertCustomRole = db.prepare(`
    INSERT INTO custom_roles (industry_id, role_name, sort_order)
    VALUES (?, ?, ?)
  `);

  const clearCompanies = db.prepare('DELETE FROM target_companies');
  const insertCompany = db.prepare(`
    INSERT INTO target_companies (
      id, name, url, desired_role, status, conditions, appeal_points, questions_to_ask, submitted_files_note, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertCompanyField = db.prepare(`
    INSERT INTO company_custom_fields (id, company_id, label, value, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `);

  const updateSubmittedFileOrder = db.prepare(`
    UPDATE company_submitted_files
    SET sort_order = ?
    WHERE id = ? AND company_id = ?
  `);

  const persistAll = db.transaction((payload: PersistedCareerState) => {
    upsertSettings.run(
      payload.activeScreen,
      payload.themeColor,
      payload.selectedIndustryId,
      payload.isSelectionConfirmed ? 1 : 0,
      updatedAt
    );

    clearCustomCriteria.run();
    const sortedCriteria = [...payload.customCriteria].sort(
      (a, b) => a.sortOrder - b.sortOrder
    );
    sortedCriteria.forEach((item, index) => {
      insertCustomCriterion.run(item.id, item.label, item.description, index);
    });

    clearWeights.run();
    const requiredSet = new Set(payload.requiredCriteriaIds);
    const unneededSet = new Set(payload.unneededCriteriaIds);
    const allCriterionIds = new Set<string>([
      ...Object.keys(payload.weights),
      ...Object.keys(payload.comments),
      ...payload.requiredCriteriaIds,
      ...payload.unneededCriteriaIds,
    ]);
    for (const criterionId of allCriterionIds) {
      const score = payload.weights[criterionId] ?? 5;
      const isRequired = requiredSet.has(criterionId) ? 1 : 0;
      const isUnneeded = !isRequired && unneededSet.has(criterionId) ? 1 : 0;
      const comment = payload.comments[criterionId] ?? '';
      insertWeight.run(criterionId, score, isRequired, isUnneeded, comment);
    }

    clearSelectedRoles.run();
    payload.selectedRoles.forEach((role, index) => {
      insertSelectedRole.run(role, index);
    });

    clearCustomRoles.run();
    for (const [industryId, roles] of Object.entries(
      payload.customRolesByIndustry
    )) {
      roles.forEach((role, index) => {
        insertCustomRole.run(industryId, role, index);
      });
    }

    // Deleting target_companies cascades to company_custom_fields via FK.
    // company_submitted_files stays intact unless a company itself is removed.
    clearCompanies.run();
    const sortedCompanies = [...payload.companies].sort(
      (a, b) => a.sortOrder - b.sortOrder
    );
    sortedCompanies.forEach((company, companyIndex) => {
      insertCompany.run(
        company.id,
        company.name,
        company.url,
        company.desiredRole,
        company.status,
        company.conditions,
        company.appealPoints,
        company.questionsToAsk,
        company.submittedFilesNote,
        companyIndex
      );
      const sortedFields = [...company.customFields].sort(
        (a, b) => a.sortOrder - b.sortOrder
      );
      sortedFields.forEach((field, fieldIndex) => {
        insertCompanyField.run(
          field.id,
          company.id,
          field.label,
          field.value,
          fieldIndex
        );
      });
      const sortedFiles = [...company.submittedFiles].sort(
        (a, b) => a.sortOrder - b.sortOrder
      );
      sortedFiles.forEach((file, fileIndex) => {
        updateSubmittedFileOrder.run(fileIndex, file.id, company.id);
      });
    });

    // Clean up attachments belonging to companies that no longer exist
    db.prepare(
      `DELETE FROM company_submitted_files
       WHERE company_id NOT IN (SELECT id FROM target_companies)`
    ).run();
  });

  persistAll(state);
  return { saved: true, updatedAt };
}

function resolveSafeBackupDir(): string {
  const baseDir = path.resolve(__dirname);
  const dbPath = resolveSafeDbPath();
  const backupDir = path.resolve(path.dirname(dbPath), 'backups');
  if (!backupDir.startsWith(baseDir + path.sep)) {
    return path.resolve(baseDir, 'data', 'backups');
  }
  return backupDir;
}

function resolveSafeBackupFilePath(filename: string): string | null {
  if (typeof filename !== 'string' || !BACKUP_FILENAME_RE.test(filename)) {
    return null;
  }
  const backupDir = resolveSafeBackupDir();
  const resolved = path.resolve(backupDir, filename);
  if (!resolved.startsWith(backupDir + path.sep)) {
    return null;
  }
  return resolved;
}

function formatBackupTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${y}${m}${d}-${hh}${mm}${ss}`;
}

function sanitizeBackupLabel(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 60);
}

function resolveSafeManifestPath(backupDir: string): string | null {
  const resolved = path.resolve(backupDir, BACKUP_MANIFEST_FILENAME);
  if (!resolved.startsWith(backupDir + path.sep)) {
    return null;
  }
  return resolved;
}

function readBackupManifest(backupDir: string): Record<string, BackupMetaRecord> {
  const manifestPath = resolveSafeManifestPath(backupDir);
  if (!manifestPath || !fs.existsSync(manifestPath)) {
    return {};
  }
  try {
    const stat = fs.lstatSync(manifestPath);
    if (!stat.isFile()) return {};
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as unknown;
    if (!isPlainObject(parsed)) return {};
    const result: Record<string, BackupMetaRecord> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!BACKUP_FILENAME_RE.test(key) || !isPlainObject(value)) continue;
      result[key] = {
        label: sanitizeBackupLabel(value.label),
        source: value.source === 'pre-restore' ? 'pre-restore' : 'manual',
        pinned: Boolean(value.pinned),
        companyCount:
          typeof value.companyCount === 'number' &&
          Number.isFinite(value.companyCount)
            ? Math.max(0, Math.min(1000, Math.round(value.companyCount)))
            : 0,
      };
    }
    return result;
  } catch {
    return {};
  }
}

function writeBackupManifest(
  backupDir: string,
  manifest: Record<string, BackupMetaRecord>
): void {
  const manifestPath = resolveSafeManifestPath(backupDir);
  if (!manifestPath) return;
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const cleaned: Record<string, BackupMetaRecord> = {};
  for (const [key, value] of Object.entries(manifest)) {
    if (!BACKUP_FILENAME_RE.test(key)) continue;
    cleaned[key] = {
      label: sanitizeBackupLabel(value.label),
      source: value.source === 'pre-restore' ? 'pre-restore' : 'manual',
      pinned: Boolean(value.pinned),
      companyCount:
        typeof value.companyCount === 'number' &&
        Number.isFinite(value.companyCount)
          ? Math.max(0, Math.min(1000, Math.round(value.companyCount)))
          : 0,
    };
  }
  fs.writeFileSync(manifestPath, JSON.stringify(cleaned, null, 2), 'utf8');
}

function pruneExcessBackups(
  backupDir: string,
  manifest: Record<string, BackupMetaRecord>
): void {
  if (!fs.existsSync(backupDir)) return;
  const entries = fs
    .readdirSync(backupDir)
    .filter((name) => BACKUP_FILENAME_RE.test(name))
    .map((name) => {
      const fullPath = path.resolve(backupDir, name);
      if (!fullPath.startsWith(backupDir + path.sep)) return null;
      try {
        const stat = fs.lstatSync(fullPath);
        if (!stat.isFile()) return null;
        return {
          name,
          fullPath,
          mtimeMs: stat.mtimeMs,
          pinned: Boolean(manifest[name]?.pinned),
        };
      } catch {
        return null;
      }
    })
    .filter(
      (
        entry
      ): entry is {
        name: string;
        fullPath: string;
        mtimeMs: number;
        pinned: boolean;
      } => Boolean(entry)
    )
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  // Never auto-prune pinned backups; only prune excess unpinned snapshots
  const unpinnedEntries = entries.filter((entry) => !entry.pinned);
  let manifestChanged = false;

  for (const stale of unpinnedEntries.slice(MAX_BACKUP_FILES)) {
    try {
      fs.unlinkSync(stale.fullPath);
      if (stale.name in manifest) {
        delete manifest[stale.name];
        manifestChanged = true;
      }
    } catch {
      // Ignore cleanup failures for stale backup files
    }
  }

  const existingNames = new Set(entries.map((entry) => entry.name));
  for (const key of Object.keys(manifest)) {
    if (!existingNames.has(key)) {
      delete manifest[key];
      manifestChanged = true;
    }
  }

  if (manifestChanged) {
    writeBackupManifest(backupDir, manifest);
  }
}

export function listSqliteBackups(): SqliteBackupEntry[] {
  const db = getDatabase();
  if (!db) return [];

  const backupDir = resolveSafeBackupDir();
  if (!fs.existsSync(backupDir)) {
    return [];
  }

  const manifest = readBackupManifest(backupDir);
  const baseDir = path.resolve(__dirname);
  const items: Array<SqliteBackupEntry & { mtimeMs: number }> = [];

  for (const name of fs.readdirSync(backupDir)) {
    if (!BACKUP_FILENAME_RE.test(name)) continue;
    const fullPath = path.resolve(backupDir, name);
    if (!fullPath.startsWith(backupDir + path.sep)) continue;
    try {
      const stat = fs.lstatSync(fullPath);
      if (!stat.isFile()) continue;
      const meta = manifest[name];
      items.push({
        filename: name,
        relativePath: path.relative(baseDir, fullPath).replace(/\\/g, '/'),
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        label: meta?.label ?? '',
        source: meta?.source ?? 'manual',
        pinned: Boolean(meta?.pinned),
        companyCount: meta?.companyCount ?? 0,
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      // Skip unreadable entries
    }
  }

  return items
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.mtimeMs - a.mtimeMs;
    })
    .map(({ mtimeMs: _mtimeMs, ...entry }) => entry);
}

export async function createSqliteBackup(options?: {
  label?: string;
  source?: SqliteBackupSource;
  pinned?: boolean;
}): Promise<SqliteBackupEntry> {
  const db = getDatabase();
  if (!db) {
    throw new Error('ローカルSQLiteデータベースが利用できない環境です。');
  }

  const backupDir = resolveSafeBackupDir();
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const baseStamp = formatBackupTimestamp(new Date());
  let filename = `career-step-backup-${baseStamp}.sqlite`;
  let targetPath = path.resolve(backupDir, filename);

  let suffix = 1;
  while (fs.existsSync(targetPath) && suffix < 1000) {
    filename = `career-step-backup-${baseStamp}-${String(suffix).padStart(
      3,
      '0'
    )}.sqlite`;
    targetPath = path.resolve(backupDir, filename);
    suffix += 1;
  }

  if (!targetPath.startsWith(backupDir + path.sep)) {
    throw new Error('バックアップ保存先の解決に失敗しました。');
  }

  const currentState = readCareerStateFromDatabase(db);
  const companyCount = currentState?.companies.length ?? 0;

  // Use SQLite Online Backup API for a consistent, WAL-safe snapshot
  await db.backup(targetPath);

  const label = sanitizeBackupLabel(options?.label);
  const source: SqliteBackupSource =
    options?.source === 'pre-restore' ? 'pre-restore' : 'manual';
  const pinned = Boolean(options?.pinned);

  const manifest = readBackupManifest(backupDir);
  manifest[filename] = {
    label,
    source,
    pinned,
    companyCount,
  };
  writeBackupManifest(backupDir, manifest);
  pruneExcessBackups(backupDir, manifest);

  const stat = fs.lstatSync(targetPath);
  const baseDir = path.resolve(__dirname);
  return {
    filename,
    relativePath: path.relative(baseDir, targetPath).replace(/\\/g, '/'),
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
    label,
    source,
    pinned,
    companyCount,
  };
}

export function updateSqliteBackupMeta(
  filename: string,
  patch: { label?: string; pinned?: boolean }
): SqliteBackupEntry | null {
  const filePath = resolveSafeBackupFilePath(filename);
  if (!filePath || !fs.existsSync(filePath)) {
    return null;
  }
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile()) return null;
  } catch {
    return null;
  }

  const backupDir = resolveSafeBackupDir();
  const manifest = readBackupManifest(backupDir);
  const current: BackupMetaRecord = manifest[filename] ?? {
    label: '',
    source: 'manual',
    pinned: false,
    companyCount: 0,
  };

  manifest[filename] = {
    ...current,
    ...(typeof patch.label === 'string'
      ? { label: sanitizeBackupLabel(patch.label) }
      : {}),
    ...(typeof patch.pinned === 'boolean' ? { pinned: patch.pinned } : {}),
  };
  writeBackupManifest(backupDir, manifest);

  const stat = fs.lstatSync(filePath);
  const baseDir = path.resolve(__dirname);
  return {
    filename,
    relativePath: path.relative(baseDir, filePath).replace(/\\/g, '/'),
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
    ...manifest[filename],
  };
}

export function getSqliteBackupFileForDownload(filename: string): {
  filePath: string;
  filename: string;
  sizeBytes: number;
} | null {
  const filePath = resolveSafeBackupFilePath(filename);
  if (!filePath || !fs.existsSync(filePath)) {
    return null;
  }
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile()) {
      return null;
    }
    return {
      filePath,
      filename,
      sizeBytes: stat.size,
    };
  } catch {
    return null;
  }
}

export function deleteSqliteBackup(filename: string): {
  deleted: boolean;
  reason?: 'not-found' | 'pinned';
} {
  const filePath = resolveSafeBackupFilePath(filename);
  if (!filePath || !fs.existsSync(filePath)) {
    return { deleted: false, reason: 'not-found' };
  }
  const backupDir = resolveSafeBackupDir();
  const manifest = readBackupManifest(backupDir);
  if (manifest[filename]?.pinned) {
    return { deleted: false, reason: 'pinned' };
  }
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile()) {
      return { deleted: false, reason: 'not-found' };
    }
    fs.unlinkSync(filePath);
    if (filename in manifest) {
      delete manifest[filename];
      writeBackupManifest(backupDir, manifest);
    }
    return { deleted: true };
  } catch {
    return { deleted: false, reason: 'not-found' };
  }
}

interface RestorableSubmittedFileRow {
  id: string;
  companyId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  sortOrder: number;
  fileData: Buffer;
}

function readValidatedStateFromSqliteFile(filePath: string): {
  state: PersistedCareerState;
  fileBlobs: RestorableSubmittedFileRow[];
} {
  let sourceDb: Database.Database | null = null;
  try {
    sourceDb = new Database(filePath, {
      readonly: true,
      fileMustExist: true,
    });
    const extracted = readCareerStateFromDatabase(sourceDb);
    if (!extracted) {
      throw new Error(
        'このアプリのSQLiteバックアップファイルではないか、保存データが含まれていません。'
      );
    }
    const state = sanitizePersistedState(extracted);

    const fileBlobs: RestorableSubmittedFileRow[] = [];
    if (tableExists(sourceDb, 'company_submitted_files')) {
      const validCompanyIds = new Set(state.companies.map((c) => c.id));
      const rows = sourceDb
        .prepare(
          `SELECT id, company_id, filename, mime_type, size_bytes, uploaded_at, sort_order, file_data
           FROM company_submitted_files
           ORDER BY sort_order ASC`
        )
        .all() as Array<{
        id: string;
        company_id: string;
        filename: string;
        mime_type: string;
        size_bytes: number;
        uploaded_at: string;
        sort_order: number;
        file_data: Buffer;
      }>;

      const countPerCompany = new Map<string, number>();
      for (const row of rows) {
        if (!SAFE_ID_RE.test(row.id) || !validCompanyIds.has(row.company_id)) {
          continue;
        }
        const count = countPerCompany.get(row.company_id) ?? 0;
        if (count >= MAX_SUBMITTED_FILES_PER_COMPANY) continue;
        const filename = sanitizeSubmittedFilename(row.filename);
        if (!filename || !hasAllowedAttachmentExtension(filename)) continue;
        if (
          !Buffer.isBuffer(row.file_data) ||
          row.file_data.length === 0 ||
          row.file_data.length > MAX_SUBMITTED_FILE_BYTES
        ) {
          continue;
        }
        countPerCompany.set(row.company_id, count + 1);
        fileBlobs.push({
          id: row.id,
          companyId: row.company_id,
          filename,
          mimeType: sanitizeAttachmentMimeType(row.mime_type),
          sizeBytes: row.file_data.length,
          uploadedAt:
            typeof row.uploaded_at === 'string' &&
            !Number.isNaN(Date.parse(row.uploaded_at))
              ? row.uploaded_at
              : new Date().toISOString(),
          sortOrder: count,
          fileData: row.file_data,
        });
      }
    }

    return { state, fileBlobs };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('このアプリのSQLiteバックアップファイル') ||
        error.message.includes('保存データの形式'))
    ) {
      throw error;
    }
    throw new Error(
      'SQLiteファイルの読み込みに失敗しました。破損していないバックアップファイル（.sqlite / .db）を選択してください。'
    );
  } finally {
    if (sourceDb) {
      try {
        sourceDb.close();
      } catch {
        // Ignore close errors
      }
    }
  }
}

function replaceRestoredFileBlobs(
  db: Database.Database,
  fileBlobs: RestorableSubmittedFileRow[]
): void {
  const clearFiles = db.prepare('DELETE FROM company_submitted_files');
  const insertFile = db.prepare(`
    INSERT INTO company_submitted_files (
      id, company_id, filename, mime_type, size_bytes, uploaded_at, sort_order, file_data
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.transaction((rows: RestorableSubmittedFileRow[]) => {
    clearFiles.run();
    for (const row of rows) {
      insertFile.run(
        row.id,
        row.companyId,
        row.filename,
        row.mimeType,
        row.sizeBytes,
        row.uploadedAt,
        row.sortOrder,
        row.fileData
      );
    }
  })(fileBlobs);
}

export async function restoreSqliteBackupByFilename(filename: string): Promise<{
  state: PersistedCareerState;
  safetyBackup: SqliteBackupEntry | null;
  backups: SqliteBackupEntry[];
}> {
  const liveDb = getDatabase();
  if (!liveDb) {
    throw new Error('ローカルSQLiteデータベースが利用できない環境です。');
  }

  const file = getSqliteBackupFileForDownload(filename);
  if (!file) {
    throw new Error('指定されたバックアップが見つかりません。');
  }

  const { state: validatedState, fileBlobs } = readValidatedStateFromSqliteFile(
    file.filePath
  );

  let safetyBackup: SqliteBackupEntry | null = null;
  if (loadCareerState() !== null) {
    safetyBackup = await createSqliteBackup({
      label: '復元前の自動退避',
      source: 'pre-restore',
    });
  }

  replaceRestoredFileBlobs(liveDb, fileBlobs);
  saveCareerState(validatedState);
  const restoredState = loadCareerState() ?? validatedState;

  return {
    state: restoredState,
    safetyBackup,
    backups: listSqliteBackups(),
  };
}

export async function importSqliteBackupBuffer(buffer: Buffer): Promise<{
  state: PersistedCareerState;
  safetyBackup: SqliteBackupEntry | null;
  backups: SqliteBackupEntry[];
}> {
  const liveDb = getDatabase();
  if (!liveDb) {
    throw new Error('ローカルSQLiteデータベースが利用できない環境です。');
  }

  if (
    !Buffer.isBuffer(buffer) ||
    buffer.length < 100 ||
    buffer.length > MAX_IMPORT_SQLITE_BYTES
  ) {
    throw new Error(
      'SQLiteファイルサイズが不正です（25MB以下の .sqlite / .db ファイルを選択してください）。'
    );
  }

  if (!buffer.subarray(0, 16).equals(SQLITE_MAGIC_HEADER)) {
    throw new Error(
      '有効なSQLiteデータベースファイルではありません（.sqlite / .db ファイルを選択してください）。'
    );
  }

  const backupDir = resolveSafeBackupDir();
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const tempFilename = `.import-tmp-${crypto.randomUUID()}.sqlite`;
  const tempPath = path.resolve(backupDir, tempFilename);
  if (!tempPath.startsWith(backupDir + path.sep)) {
    throw new Error('一時ファイルの保存先解決に失敗しました。');
  }

  let validatedState: PersistedCareerState;
  let fileBlobs: RestorableSubmittedFileRow[] = [];
  try {
    fs.writeFileSync(tempPath, buffer, { mode: 0o600 });
    const extracted = readValidatedStateFromSqliteFile(tempPath);
    validatedState = extracted.state;
    fileBlobs = extracted.fileBlobs;
  } finally {
    try {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
    } catch {
      // Ignore temp file cleanup errors
    }
  }

  let safetyBackup: SqliteBackupEntry | null = null;
  if (loadCareerState() !== null) {
    safetyBackup = await createSqliteBackup({
      label: '復元前の自動退避',
      source: 'pre-restore',
    });
  }

  replaceRestoredFileBlobs(liveDb, fileBlobs);
  saveCareerState(validatedState);
  const restoredState = loadCareerState() ?? validatedState;

  return {
    state: restoredState,
    safetyBackup,
    backups: listSqliteBackups(),
  };
}

export function saveCompanySubmittedFile(params: {
  companyId: string;
  filename: string;
  mimeType: string;
  buffer: Buffer;
}): StoredCompanySubmittedFile {
  const db = getDatabase();
  if (!db) {
    throw new Error('ローカルSQLiteデータベースが利用できない環境です。');
  }

  const companyId = params.companyId.trim();
  if (!SAFE_ID_RE.test(companyId)) {
    throw new Error('応募企業IDが不正です。');
  }

  const filename = sanitizeSubmittedFilename(params.filename);
  if (!filename || !hasAllowedAttachmentExtension(filename)) {
    throw new Error(
      '対応していないファイル形式です（PDF・Word・Excel・PowerPoint・テキスト・画像・ZIP形式を選択してください）。'
    );
  }

  if (
    !Buffer.isBuffer(params.buffer) ||
    params.buffer.length === 0 ||
    params.buffer.length > MAX_SUBMITTED_FILE_BYTES
  ) {
    throw new Error(
      'ファイルサイズは 1B〜10MB の範囲で添付してください。'
    );
  }

  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS count, COALESCE(MAX(sort_order), -1) AS max_order
       FROM company_submitted_files
       WHERE company_id = ?`
    )
    .get(companyId) as { count: number; max_order: number };

  if (countRow.count >= MAX_SUBMITTED_FILES_PER_COMPANY) {
    throw new Error(
      `1社あたりに添付できるファイルは最大 ${MAX_SUBMITTED_FILES_PER_COMPANY} 件までです。`
    );
  }

  const id = `file-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const mimeType = sanitizeAttachmentMimeType(params.mimeType);
  const sizeBytes = params.buffer.length;
  const uploadedAt = new Date().toISOString();
  const sortOrder = countRow.max_order + 1;

  db.prepare(
    `INSERT INTO company_submitted_files (
      id, company_id, filename, mime_type, size_bytes, uploaded_at, sort_order, file_data
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    companyId,
    filename,
    mimeType,
    sizeBytes,
    uploadedAt,
    sortOrder,
    params.buffer
  );

  return {
    id,
    filename,
    mimeType,
    sizeBytes,
    uploadedAt,
    sortOrder,
  };
}

export function getCompanySubmittedFile(
  companyId: string,
  fileId: string
): (StoredCompanySubmittedFile & { companyId: string; buffer: Buffer }) | null {
  const db = getDatabase();
  if (!db) return null;

  const cleanCompanyId = companyId.trim();
  const cleanFileId = fileId.trim();
  if (!SAFE_ID_RE.test(cleanCompanyId) || !SAFE_ID_RE.test(cleanFileId)) {
    return null;
  }

  const row = db
    .prepare(
      `SELECT id, company_id, filename, mime_type, size_bytes, uploaded_at, sort_order, file_data
       FROM company_submitted_files
       WHERE id = ? AND company_id = ?`
    )
    .get(cleanFileId, cleanCompanyId) as
    | {
        id: string;
        company_id: string;
        filename: string;
        mime_type: string;
        size_bytes: number;
        uploaded_at: string;
        sort_order: number;
        file_data: Buffer;
      }
    | undefined;

  if (!row || !Buffer.isBuffer(row.file_data)) {
    return null;
  }

  return {
    id: row.id,
    companyId: row.company_id,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    uploadedAt: row.uploaded_at,
    sortOrder: row.sort_order,
    buffer: row.file_data,
  };
}

export function deleteCompanySubmittedFile(
  companyId: string,
  fileId: string
): boolean {
  const db = getDatabase();
  if (!db) return false;

  const cleanCompanyId = companyId.trim();
  const cleanFileId = fileId.trim();
  if (!SAFE_ID_RE.test(cleanCompanyId) || !SAFE_ID_RE.test(cleanFileId)) {
    return false;
  }

  const result = db
    .prepare(
      `DELETE FROM company_submitted_files
       WHERE id = ? AND company_id = ?`
    )
    .run(cleanFileId, cleanCompanyId);

  return result.changes > 0;
}

