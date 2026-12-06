import { INDUSTRIES } from '../data/industries';
import type { TargetCompany } from '../data/companies';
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
        customFields: normalizeSortOrders(
          sortBySortOrder(Array.isArray(company.customFields) ? company.customFields : [])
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
