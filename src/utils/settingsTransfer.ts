import { INDUSTRIES } from '../data/industries';
import {
  DEFAULT_WEIGHT_CRITERIA,
  INITIAL_WEIGHTS,
  type WeightCriterion,
} from '../data/weights';

import {
  isAllowedSubmittedFilename,
  isValidCompanyStatus,
  MAX_SUBMITTED_FILE_BYTES,
  MAX_SUBMITTED_FILES_PER_COMPANY,
  type CompanySubmittedFile,
  type CustomCompanyField,
  type TargetCompany,
} from '../data/companies';
import { isValidHexColor, normalizeHex } from './themeColor';
import { sortBySortOrder } from './sortOrder';

export type SettingsScreenId = 'weights' | 'selection' | 'companies';

export function getSettingsScreenName(screenId: SettingsScreenId): string {
  if (screenId === 'weights') return '条件の重みづけ';
  if (screenId === 'selection') return '業界・職種';
  return '応募企業の準備';
}

export interface ExportedCustomCriterion {
  id: string;
  label: string;
  description: string;
  sortOrder: number;
}

export interface CareerSettingsPayload {
  app: 'reemployment-career-step';
  version: 1;
  exportedAt: string;
  screenId?: SettingsScreenId;
  screenName?: string;
  themeColor?: string;
  selectedIndustryId: string;
  selectedRoles: string[];
  customRolesByIndustry: Record<string, string[]>;
  customCriteria: ExportedCustomCriterion[];
  weights: Record<string, number>;
  requiredCriteriaIds: string[];
  unneededCriteriaIds: string[];
  comments: Record<string, string>;
  companies?: TargetCompany[];
}

export interface ImportedCareerSettings {
  screenId?: SettingsScreenId;
  screenName?: string;
  themeColor?: string;
  selectedIndustryId: string;
  selectedRoles: string[];
  customRolesByIndustry: Record<string, string[]>;
  criteria: WeightCriterion[];
  weights: Record<string, number>;
  requiredCriteriaIds: string[];
  unneededCriteriaIds: string[];
  comments: Record<string, string>;
  companies?: TargetCompany[];
}

function formatDateStamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

export function exportSettingsAsJson(params: {
  activeScreen: SettingsScreenId;
  themeColor?: string;
  selectedIndustryId: string;
  selectedRoles: string[];
  customRolesByIndustry: Record<string, string[]>;
  criteria: WeightCriterion[];
  weights: Record<string, number>;
  requiredCriteriaIds: string[];
  unneededCriteriaIds: string[];
  comments: Record<string, string>;
  companies?: TargetCompany[];
}): string {
  const screenName = getSettingsScreenName(params.activeScreen);
  const customCriteria: ExportedCustomCriterion[] = sortBySortOrder(
    params.criteria.filter((item) => item.isCustom)
  ).map((item, index) => ({
    id: item.id,
    label: item.label,
    description: item.description,
    sortOrder: index,
  }));

  const normalizedCompanies = params.companies
    ? sortBySortOrder(params.companies).map((company, index) => ({
        ...company,
        sortOrder: index,
        submittedFiles: sortBySortOrder(company.submittedFiles),
        customFields: sortBySortOrder(company.customFields),
      }))
    : undefined;

  const payload: CareerSettingsPayload = {
    app: 'reemployment-career-step',
    version: 1,
    exportedAt: new Date().toISOString(),
    screenId: params.activeScreen,
    screenName,
    themeColor: params.themeColor ? normalizeHex(params.themeColor) : undefined,
    selectedIndustryId: params.selectedIndustryId,
    selectedRoles: params.selectedRoles,
    customRolesByIndustry: params.customRolesByIndustry,
    customCriteria,
    weights: params.weights,
    requiredCriteriaIds: params.requiredCriteriaIds,
    unneededCriteriaIds: params.unneededCriteriaIds,
    comments: params.comments,
    companies: normalizedCompanies,
  };

  const jsonString = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonString], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const filename = `再就職キャリア設定_${screenName}_${formatDateStamp(new Date())}.json`;

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return filename;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseImportedSettingsJson(
  rawText: string
): ImportedCareerSettings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(
      'JSONの解析に失敗しました。正しい形式のファイルを選択してください。'
    );
  }

  if (!isPlainObject(parsed)) {
    throw new Error('設定ファイルの形式が正しくありません。');
  }

  const hasExpectedShape =
    parsed.app === 'reemployment-career-step' ||
    'weights' in parsed ||
    'selectedIndustryId' in parsed ||
    'companies' in parsed;

  if (!hasExpectedShape) {
    throw new Error(
      'このアプリの設定ファイルではありません。エクスポートしたJSONファイルを選択してください。'
    );
  }

  const validIndustryIds = new Set(INDUSTRIES.map((industry) => industry.id));
  const rawIndustryId =
    typeof parsed.selectedIndustryId === 'string'
      ? parsed.selectedIndustryId
      : '';
  const selectedIndustryId = validIndustryIds.has(rawIndustryId)
    ? rawIndustryId
    : '';

  const customRolesByIndustry: Record<string, string[]> = {};
  if (isPlainObject(parsed.customRolesByIndustry)) {
    for (const [industryId, roles] of Object.entries(
      parsed.customRolesByIndustry
    )) {
      if (!validIndustryIds.has(industryId) || !Array.isArray(roles)) continue;
      const cleanedRoles = Array.from(
        new Set(
          roles
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim().slice(0, 40))
            .filter((item) => item.length > 0)
        )
      );
      if (cleanedRoles.length > 0) {
        customRolesByIndustry[industryId] = cleanedRoles;
      }
    }
  }

  const selectedIndustry = INDUSTRIES.find(
    (industry) => industry.id === selectedIndustryId
  );
  const selectedRoles: string[] = [];
  if (selectedIndustry && Array.isArray(parsed.selectedRoles)) {
    const presetRoleSet = new Set(selectedIndustry.roles);
    const industryCustomRoles = customRolesByIndustry[selectedIndustryId] ?? [];
    const customRoleSet = new Set(industryCustomRoles);

    for (const role of parsed.selectedRoles) {
      if (typeof role !== 'string') continue;
      const trimmed = role.trim().slice(0, 40);
      if (!trimmed || selectedRoles.includes(trimmed)) continue;
      if (!presetRoleSet.has(trimmed) && !customRoleSet.has(trimmed)) {
        industryCustomRoles.push(trimmed);
        customRoleSet.add(trimmed);
        customRolesByIndustry[selectedIndustryId] = industryCustomRoles;
      }
      selectedRoles.push(trimmed);
    }
  }

  const criteria: WeightCriterion[] = [...DEFAULT_WEIGHT_CRITERIA];
  const existingIds = new Set(criteria.map((item) => item.id));
  const existingLabels = new Set(criteria.map((item) => item.label));

  if (Array.isArray(parsed.customCriteria)) {
    const importedCustomCriteria: Array<{
      criterion: WeightCriterion;
      sortOrder: number;
      rawIndex: number;
    }> = [];
    for (let i = 0; i < parsed.customCriteria.length; i += 1) {
      const rawItem = parsed.customCriteria[i];
      if (!isPlainObject(rawItem)) continue;
      const rawId =
        typeof rawItem.id === 'string' && rawItem.id.trim().length > 0
          ? rawItem.id.trim().slice(0, 60)
          : `custom-${criteria.length + importedCustomCriteria.length}`;
      const rawLabel =
        typeof rawItem.label === 'string'
          ? rawItem.label.trim().slice(0, 40)
          : '';
      if (!rawLabel || existingIds.has(rawId) || existingLabels.has(rawLabel)) {
        continue;
      }
      const rawDescription =
        typeof rawItem.description === 'string' && rawItem.description.trim()
          ? rawItem.description.trim().slice(0, 100)
          : '追加した独自条件';
      const sortOrder =
        typeof rawItem.sortOrder === 'number' && Number.isFinite(rawItem.sortOrder)
          ? Math.max(0, Math.round(rawItem.sortOrder))
          : i;

      importedCustomCriteria.push({
        criterion: {
          id: rawId,
          categoryId: 'custom',
          label: rawLabel,
          description: rawDescription,
          commentPlaceholder: '例：重視する理由や希望条件を一言で記入',
          isCustom: true,
          sortOrder,
        },
        sortOrder,
        rawIndex: i,
      });
      existingIds.add(rawId);
      existingLabels.add(rawLabel);
    }

    importedCustomCriteria
      .sort((a, b) =>
        a.sortOrder !== b.sortOrder
          ? a.sortOrder - b.sortOrder
          : a.rawIndex - b.rawIndex
      )
      .forEach(({ criterion }, index) => {
        criteria.push({ ...criterion, sortOrder: index });
      });
  }

  const weights: Record<string, number> = { ...INITIAL_WEIGHTS };
  for (const criterion of criteria) {
    weights[criterion.id] = weights[criterion.id] ?? 5;
  }

  if (isPlainObject(parsed.weights)) {
    for (const criterion of criteria) {
      const candidate = parsed.weights[criterion.id];
      if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        weights[criterion.id] = Math.max(0, Math.min(10, Math.round(candidate)));
      }
    }
  }

  const validCriterionIds = new Set(criteria.map((item) => item.id));
  const requiredCriteriaIds: string[] = [];
  if (Array.isArray(parsed.requiredCriteriaIds)) {
    for (const id of parsed.requiredCriteriaIds) {
      if (
        typeof id === 'string' &&
        validCriterionIds.has(id) &&
        !requiredCriteriaIds.includes(id)
      ) {
        requiredCriteriaIds.push(id);
        weights[id] = 10;
      }
    }
  }

  const requiredIdSet = new Set(requiredCriteriaIds);
  const unneededCriteriaIds: string[] = [];
  if (Array.isArray(parsed.unneededCriteriaIds)) {
    for (const id of parsed.unneededCriteriaIds) {
      if (
        typeof id === 'string' &&
        validCriterionIds.has(id) &&
        !requiredIdSet.has(id) &&
        !unneededCriteriaIds.includes(id)
      ) {
        unneededCriteriaIds.push(id);
        weights[id] = 0;
      }
    }
  }

  const comments: Record<string, string> = {};
  if (isPlainObject(parsed.comments)) {
    for (const criterion of criteria) {
      const candidate = parsed.comments[criterion.id];
      if (typeof candidate === 'string') {
        const trimmed = candidate.slice(0, 80);
        if (trimmed.length > 0) {
          comments[criterion.id] = trimmed;
        }
      }
    }
  }

  let screenId: SettingsScreenId | undefined;
  if (
    parsed.screenId === 'weights' ||
    parsed.screenId === 'selection' ||
    parsed.screenId === 'companies'
  ) {
    screenId = parsed.screenId;
  } else if (parsed.screenName === '条件の重みづけ') {
    screenId = 'weights';
  } else if (parsed.screenName === '業界・職種') {
    screenId = 'selection';
  } else if (parsed.screenName === '応募企業の準備') {
    screenId = 'companies';
  }
  const screenName = screenId ? getSettingsScreenName(screenId) : undefined;

  const themeColor =
    typeof parsed.themeColor === 'string' && isValidHexColor(parsed.themeColor)
      ? normalizeHex(parsed.themeColor)
      : undefined;

  let companies: TargetCompany[] | undefined;
  if (Array.isArray(parsed.companies)) {
    const rawImportedCompanies: Array<{
      company: TargetCompany;
      sortOrder: number;
      rawIndex: number;
    }> = [];
    const seenCompanyIds = new Set<string>();
    for (
      let i = 0;
      i < parsed.companies.length && rawImportedCompanies.length < 50;
      i += 1
    ) {
      const rawCompany = parsed.companies[i];
      if (!isPlainObject(rawCompany)) continue;

      const rawId =
        typeof rawCompany.id === 'string' && rawCompany.id.trim().length > 0
          ? rawCompany.id.trim().slice(0, 60)
          : `company-import-${i + 1}`;
      const id = seenCompanyIds.has(rawId) ? `${rawId}-${i + 1}` : rawId;
      seenCompanyIds.add(id);

      const rawCustomFields: Array<{
        field: CustomCompanyField;
        sortOrder: number;
        rawIndex: number;
      }> = [];
      if (Array.isArray(rawCompany.customFields)) {
        const seenFieldIds = new Set<string>();
        for (
          let j = 0;
          j < rawCompany.customFields.length && rawCustomFields.length < 25;
          j += 1
        ) {
          const rawField = rawCompany.customFields[j];
          if (!isPlainObject(rawField)) continue;
          const label =
            typeof rawField.label === 'string'
              ? rawField.label.trim().slice(0, 40)
              : '';
          if (!label) continue;
          const fieldRawId =
            typeof rawField.id === 'string' && rawField.id.trim().length > 0
              ? rawField.id.trim().slice(0, 60)
              : `field-${i + 1}-${j + 1}`;
          const fieldId = seenFieldIds.has(fieldRawId)
            ? `${fieldRawId}-${j + 1}`
            : fieldRawId;
          seenFieldIds.add(fieldId);
          const value =
            typeof rawField.value === 'string'
              ? rawField.value.slice(0, 600)
              : '';
          const fieldSortOrder =
            typeof rawField.sortOrder === 'number' &&
            Number.isFinite(rawField.sortOrder)
              ? Math.max(0, Math.round(rawField.sortOrder))
              : j;
          rawCustomFields.push({
            field: { id: fieldId, label, value, sortOrder: fieldSortOrder },
            sortOrder: fieldSortOrder,
            rawIndex: j,
          });
        }
      }
      const customFields: CustomCompanyField[] = rawCustomFields
        .sort((a, b) =>
          a.sortOrder !== b.sortOrder
            ? a.sortOrder - b.sortOrder
            : a.rawIndex - b.rawIndex
        )
        .map(({ field }, index) => ({ ...field, sortOrder: index }));

      const rawSubmittedFiles: Array<{
        file: CompanySubmittedFile;
        sortOrder: number;
        rawIndex: number;
      }> = [];
      if (Array.isArray(rawCompany.submittedFiles)) {
        const seenFileIds = new Set<string>();
        for (
          let j = 0;
          j < rawCompany.submittedFiles.length &&
          rawSubmittedFiles.length < MAX_SUBMITTED_FILES_PER_COMPANY;
          j += 1
        ) {
          const rawFile = rawCompany.submittedFiles[j];
          if (!isPlainObject(rawFile)) continue;
          const rawFilename =
            typeof rawFile.filename === 'string'
              ? rawFile.filename
                  .replace(/[\u0000-\u001F\u007F]/g, '')
                  .replace(/[\\/]/g, '_')
                  .trim()
                  .slice(0, 120)
              : '';
          if (!rawFilename || !isAllowedSubmittedFilename(rawFilename)) {
            continue;
          }
          const rawFileId =
            typeof rawFile.id === 'string' &&
            /^[A-Za-z0-9_-]{1,64}$/.test(rawFile.id.trim())
              ? rawFile.id.trim()
              : `file-${i + 1}-${j + 1}`;
          const fileId = seenFileIds.has(rawFileId)
            ? `${rawFileId}-${j + 1}`
            : rawFileId;
          seenFileIds.add(fileId);
          const sizeBytes =
            typeof rawFile.sizeBytes === 'number' &&
            Number.isFinite(rawFile.sizeBytes)
              ? Math.max(
                  0,
                  Math.min(MAX_SUBMITTED_FILE_BYTES, Math.round(rawFile.sizeBytes))
                )
              : 0;
          const uploadedAt =
            typeof rawFile.uploadedAt === 'string' &&
            !Number.isNaN(Date.parse(rawFile.uploadedAt))
              ? rawFile.uploadedAt
              : new Date().toISOString();
          const mimeType =
            typeof rawFile.mimeType === 'string' && rawFile.mimeType.trim()
              ? rawFile.mimeType.trim().slice(0, 100)
              : 'application/octet-stream';
          const fileSortOrder =
            typeof rawFile.sortOrder === 'number' &&
            Number.isFinite(rawFile.sortOrder)
              ? Math.max(0, Math.round(rawFile.sortOrder))
              : j;
          rawSubmittedFiles.push({
            file: {
              id: fileId,
              filename: rawFilename,
              mimeType,
              sizeBytes,
              uploadedAt,
              sortOrder: fileSortOrder,
            },
            sortOrder: fileSortOrder,
            rawIndex: j,
          });
        }
      }
      const submittedFiles: CompanySubmittedFile[] = rawSubmittedFiles
        .sort((a, b) =>
          a.sortOrder !== b.sortOrder
            ? a.sortOrder - b.sortOrder
            : a.rawIndex - b.rawIndex
        )
        .map(({ file }, index) => ({ ...file, sortOrder: index }));

      const companySortOrder =
        typeof rawCompany.sortOrder === 'number' &&
        Number.isFinite(rawCompany.sortOrder)
          ? Math.max(0, Math.round(rawCompany.sortOrder))
          : i;

      rawImportedCompanies.push({
        company: {
          id,
          name:
            typeof rawCompany.name === 'string'
              ? rawCompany.name.slice(0, 100)
              : '',
          url:
            typeof rawCompany.url === 'string'
              ? rawCompany.url.slice(0, 300)
              : '',
          desiredRole:
            typeof rawCompany.desiredRole === 'string'
              ? rawCompany.desiredRole.slice(0, 80)
              : '',
          status: isValidCompanyStatus(rawCompany.status)
            ? rawCompany.status
            : 'researching',
          conditions:
            typeof rawCompany.conditions === 'string'
              ? rawCompany.conditions.slice(0, 600)
              : '',
          appealPoints:
            typeof rawCompany.appealPoints === 'string'
              ? rawCompany.appealPoints.slice(0, 800)
              : '',
          questionsToAsk:
            typeof rawCompany.questionsToAsk === 'string'
              ? rawCompany.questionsToAsk.slice(0, 600)
              : '',
          submittedFiles,
          submittedFilesNote:
            typeof rawCompany.submittedFilesNote === 'string'
              ? rawCompany.submittedFilesNote.slice(0, 1000)
              : '',
          customFields,
          sortOrder: companySortOrder,
        },
        sortOrder: companySortOrder,
        rawIndex: i,
      });
    }

    companies = rawImportedCompanies
      .sort((a, b) =>
        a.sortOrder !== b.sortOrder
          ? a.sortOrder - b.sortOrder
          : a.rawIndex - b.rawIndex
      )
      .map(({ company }, index) => ({ ...company, sortOrder: index }));
  }

  return {
    screenId,
    screenName,
    themeColor,
    selectedIndustryId,
    selectedRoles,
    customRolesByIndustry,
    criteria,
    weights,
    requiredCriteriaIds,
    unneededCriteriaIds,
    comments,
    companies,
  };
}
