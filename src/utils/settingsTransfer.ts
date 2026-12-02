import { INDUSTRIES } from '../data/industries';
import {
  DEFAULT_WEIGHT_CRITERIA,
  INITIAL_WEIGHTS,
  type WeightCriterion,
} from '../data/weights';

import { isValidHexColor, normalizeHex } from './themeColor';

export type SettingsScreenId = 'weights' | 'selection';

export function getSettingsScreenName(screenId: SettingsScreenId): string {
  return screenId === 'weights' ? '条件の重みづけ' : '業界・職種';
}

export interface ExportedCustomCriterion {
  id: string;
  label: string;
  description: string;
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
}): string {
  const screenName = getSettingsScreenName(params.activeScreen);
  const customCriteria: ExportedCustomCriterion[] = params.criteria
    .filter((item) => item.isCustom)
    .map((item) => ({
      id: item.id,
      label: item.label,
      description: item.description,
    }));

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
    'selectedIndustryId' in parsed;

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
    for (const rawItem of parsed.customCriteria) {
      if (!isPlainObject(rawItem)) continue;
      const rawId =
        typeof rawItem.id === 'string' && rawItem.id.trim().length > 0
          ? rawItem.id.trim().slice(0, 60)
          : `custom-${criteria.length}`;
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

      criteria.push({
        id: rawId,
        categoryId: 'custom',
        label: rawLabel,
        description: rawDescription,
        commentPlaceholder: '例：重視する理由や希望条件を一言で記入',
        isCustom: true,
      });
      existingIds.add(rawId);
      existingLabels.add(rawLabel);
    }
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
  if (parsed.screenId === 'weights' || parsed.screenId === 'selection') {
    screenId = parsed.screenId;
  } else if (parsed.screenName === '条件の重みづけ') {
    screenId = 'weights';
  } else if (parsed.screenName === '業界・職種') {
    screenId = 'selection';
  }
  const screenName = screenId ? getSettingsScreenName(screenId) : undefined;

  const themeColor =
    typeof parsed.themeColor === 'string' && isValidHexColor(parsed.themeColor)
      ? normalizeHex(parsed.themeColor)
      : undefined;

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
  };
}
