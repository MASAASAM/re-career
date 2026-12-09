import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { INDUSTRIES } from './data/industries';
import {
  MAX_SUBMITTED_FILES_PER_COMPANY,
  createEmptyCompany,
  getCompanyStatusLabel,
  type CompanySubmittedFile,
  type TargetCompany,
} from './data/companies';
import {
  DEFAULT_WEIGHT_CRITERIA,
  INITIAL_WEIGHTS,
  WEIGHT_CATEGORIES,
  type WeightCriterion,
} from './data/weights';
import { IndustrySelectStep } from './components/IndustrySelectStep';
import { RoleTagStep } from './components/RoleTagStep';
import { SelectionSummary } from './components/SelectionSummary';
import { WeightingStep } from './components/WeightingStep';
import { WeightingSummary } from './components/WeightingSummary';
import { CompanyPrepStep } from './components/CompanyPrepStep';
import { CompanyPrepSummary } from './components/CompanyPrepSummary';
import { ThemeColorPicker } from './components/ThemeColorPicker';
import { SqliteBackupMenu } from './components/SqliteBackupMenu';
import {
  GeminiChatWidget,
  type ChatContextSummary,
} from './components/GeminiChatWidget';
import {
  exportCareerDataToA4Pdf,
  type PdfExportScope,
} from './utils/exportPdf';
import { exportCareerDataToWord } from './utils/exportWord';
import { exportCareerDataToExcel } from './utils/exportExcel';
import {
  exportSettingsAsJson,
  parseImportedSettingsJson,
  type SettingsScreenId,
} from './utils/settingsTransfer';
import {
  DEFAULT_THEME_COLOR,
  applyThemeTokensToDocument,
  isValidHexColor,
  normalizeHex,
} from './utils/themeColor';
import {
  buildPersistedCareerState,
  deleteCompanySubmittedFileOnServer,
  downloadCompanySubmittedFile,
  fetchCareerStateFromServer,
  hydrateCareerState,
  saveCareerStateToServer,
  uploadCompanySubmittedFile,
  type PersistedCareerStatePayload,
} from './utils/careerStateApi';
import {
  moveItemByDirection,
  moveStringByDirection,
  normalizeSortOrders,
  reorderItemsById,
  reorderStringList,
} from './utils/sortOrder';

type ActiveScreen = SettingsScreenId;

interface FeedbackBanner {
  type: 'success' | 'error';
  message: string;
}

const THEME_STORAGE_KEY = 'career-step-theme-color';
const RECENT_COLORS_STORAGE_KEY = 'career-step-recent-theme-colors';
const MAX_RECENT_COLORS = 6;

function loadStoredThemeColor(): string {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && isValidHexColor(saved)) {
      return normalizeHex(saved);
    }
  } catch {
    // Ignore storage access restrictions
  }
  return DEFAULT_THEME_COLOR;
}

function loadStoredRecentColors(initialColor: string): string[] {
  const base = normalizeHex(initialColor);
  try {
    const raw = window.localStorage.getItem(RECENT_COLORS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .filter((item): item is string => typeof item === 'string' && isValidHexColor(item))
          .map((item) => normalizeHex(item));
        const unique = Array.from(new Set([base, ...cleaned])).slice(
          0,
          MAX_RECENT_COLORS
        );
        if (unique.length > 0) return unique;
      }
    }
  } catch {
    // Ignore storage parse or access failures
  }
  return [base];
}

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('weights');
  const [themeColor, setThemeColor] = useState<string>(() =>
    loadStoredThemeColor()
  );
  const [recentColors, setRecentColors] = useState<string[]>(() =>
    loadStoredRecentColors(loadStoredThemeColor())
  );
  const printableAreaRef = useRef<HTMLElement | null>(null);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [exportingFormat, setExportingFormat] = useState<
    'pdf' | 'word' | 'excel' | null
  >(null);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState<boolean>(false);
  const [exportScopeChoice, setExportScopeChoice] = useState<
    'current' | 'weights-summary' | 'all'
  >('current');
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  useEffect(() => {
    if (!isExportMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(event.target as Node)
      ) {
        setIsExportMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isExportMenuOpen]);

  useEffect(() => {
    applyThemeTokensToDocument(themeColor);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeColor);
    } catch {
      // Ignore storage write restrictions
    }
  }, [themeColor]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        RECENT_COLORS_STORAGE_KEY,
        JSON.stringify(recentColors)
      );
    } catch {
      // Ignore storage write restrictions
    }
  }, [recentColors]);

  const handleSelectThemeColor = (hex: string) => {
    const normalized = normalizeHex(hex);
    setThemeColor(normalized);
    setRecentColors((prev) =>
      [normalized, ...prev.filter((item) => item !== normalized)].slice(
        0,
        MAX_RECENT_COLORS
      )
    );
  };

  const handleResetThemeColor = () => {
    handleSelectThemeColor(DEFAULT_THEME_COLOR);
  };

  // Step 1 state: priority weights, must-have flags & comments
  const [criteria, setCriteria] = useState<WeightCriterion[]>(
    DEFAULT_WEIGHT_CRITERIA
  );
  const [weights, setWeights] = useState<Record<string, number>>(INITIAL_WEIGHTS);
  const [requiredCriteriaIds, setRequiredCriteriaIds] = useState<string[]>([]);
  const [unneededCriteriaIds, setUnneededCriteriaIds] = useState<string[]>([]);
  const [comments, setComments] = useState<Record<string, string>>({});

  // Step 2 & 3 state: industry & roles
  const [selectedIndustryId, setSelectedIndustryId] = useState<string>('');
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [customRolesByIndustry, setCustomRolesByIndustry] = useState<
    Record<string, string[]>
  >({});
  const [isSelectionConfirmed, setIsSelectionConfirmed] =
    useState<boolean>(false);

  // Step 4 state: target companies & interview preparation
  const [companies, setCompanies] = useState<TargetCompany[]>(() => [
    createEmptyCompany('', 'initial-1', 0),
  ]);

  // Local SQLite persistence refs
  const hasHydratedRef = useRef<boolean>(false);
  const sqliteEnabledRef = useRef<boolean>(false);
  const skipNextAutoSaveRef = useRef<boolean>(false);
  const autoSaveTimerRef = useRef<number | null>(null);
  const latestPayloadRef = useRef<PersistedCareerStatePayload | null>(null);

  const persistedPayload = useMemo(
    () =>
      buildPersistedCareerState({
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
      }),
    [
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
    ]
  );

  latestPayloadRef.current = persistedPayload;

  // Hydrate saved state from local SQLite database on startup
  useEffect(() => {
    let isMounted = true;

    const loadInitialState = async () => {
      try {
        const result = await fetchCareerStateFromServer();
        if (!isMounted) return;
        sqliteEnabledRef.current = result.sqliteEnabled;

        if (result.sqliteEnabled && result.state) {
          const hydrated = hydrateCareerState(result.state);
          skipNextAutoSaveRef.current = true;
          setActiveScreen(hydrated.activeScreen);
          setThemeColor(hydrated.themeColor);
          setRecentColors((prev) =>
            [
              hydrated.themeColor,
              ...prev.filter((item) => item !== hydrated.themeColor),
            ].slice(0, MAX_RECENT_COLORS)
          );
          setCriteria(hydrated.criteria);
          setWeights(hydrated.weights);
          setRequiredCriteriaIds(hydrated.requiredCriteriaIds);
          setUnneededCriteriaIds(hydrated.unneededCriteriaIds);
          setComments(hydrated.comments);
          setSelectedIndustryId(hydrated.selectedIndustryId);
          setCustomRolesByIndustry(hydrated.customRolesByIndustry);
          setSelectedRoles(hydrated.selectedRoles);
          setIsSelectionConfirmed(hydrated.isSelectionConfirmed);
          setCompanies(hydrated.companies);
        }
      } catch {
        // Fallback silently to in-memory state if backend DB is unreachable
      } finally {
        if (isMounted) {
          hasHydratedRef.current = true;
        }
      }
    };

    void loadInitialState();

    return () => {
      isMounted = false;
    };
  }, []);

  // Debounced auto-save to local SQLite on edits
  useEffect(() => {
    if (!hasHydratedRef.current || !sqliteEnabledRef.current) {
      return;
    }

    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }

    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      void saveCareerStateToServer(persistedPayload).catch(() => {
        // Keep editing uninterrupted if transient save fails
      });
    }, 500);

    return () => {
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [persistedPayload]);

  // Flush any pending debounced save when closing or switching away from the tab
  useEffect(() => {
    const flushPendingSave = () => {
      if (
        autoSaveTimerRef.current !== null &&
        sqliteEnabledRef.current &&
        latestPayloadRef.current
      ) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
        void saveCareerStateToServer(latestPayloadRef.current, {
          keepalive: true,
        }).catch(() => {
          // Ignore flush errors on page unload
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSave();
      }
    };

    window.addEventListener('beforeunload', flushPendingSave);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', flushPendingSave);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const selectedIndustry = useMemo(
    () => INDUSTRIES.find((industry) => industry.id === selectedIndustryId),
    [selectedIndustryId]
  );

  const availableRoles = useMemo(() => {
    if (!selectedIndustry) return [];
    const customRoles = customRolesByIndustry[selectedIndustry.id] ?? [];
    return [...selectedIndustry.roles, ...customRoles];
  }, [selectedIndustry, customRolesByIndustry]);

  const totalWeightScore = useMemo(
    () =>
      criteria.reduce((sum, criterion) => sum + (weights[criterion.id] ?? 0), 0),
    [criteria, weights]
  );

  const activeWeightCount = useMemo(
    () => criteria.filter((criterion) => (weights[criterion.id] ?? 0) > 0).length,
    [criteria, weights]
  );

  const scoredCategories = useMemo(() => {
    return WEIGHT_CATEGORIES.map((category) => {
      const items = criteria.filter((item) => item.categoryId === category.id);
      if (items.length === 0) return null;
      const averageScore =
        items.reduce((sum, item) => sum + (weights[item.id] ?? 0), 0) /
        items.length;
      return { label: category.label, averageScore };
    })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .sort((a, b) => b.averageScore - a.averageScore);
  }, [criteria, weights]);

  const topCategoryLabel = scoredCategories[0]?.label;

  const requiredCriteriaLabels = useMemo(() => {
    const requiredSet = new Set(requiredCriteriaIds);
    return criteria
      .filter((item) => requiredSet.has(item.id))
      .map((item) => item.label);
  }, [criteria, requiredCriteriaIds]);

  const chatContext = useMemo<ChatContextSummary>(() => {
    const requiredSet = new Set(requiredCriteriaIds);
    const unneededSet = new Set(unneededCriteriaIds);

    const requiredCriteria = criteria
      .filter((item) => requiredSet.has(item.id))
      .map((item) => ({
        label: item.label,
        comment: (comments[item.id] ?? '').trim() || undefined,
      }));

    const unneededCriteria = criteria
      .filter((item) => unneededSet.has(item.id))
      .map((item) => ({
        label: item.label,
        comment: (comments[item.id] ?? '').trim() || undefined,
      }));

    const topCriteria = [...criteria]
      .map((item) => ({
        label: item.label,
        score: weights[item.id] ?? 0,
        comment: (comments[item.id] ?? '').trim() || undefined,
      }))
      .filter((item) => item.score > 0 || Boolean(item.comment))
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);

    const targetCompanies = companies
      .filter((company) => company.name.trim().length > 0)
      .slice(0, 8)
      .map((company) => ({
        name: company.name.trim(),
        desiredRole: company.desiredRole.trim() || undefined,
        status: getCompanyStatusLabel(company.status),
        conditions: company.conditions.trim() || undefined,
        appealPoints: company.appealPoints.trim() || undefined,
      }));

    return {
      activeScreen,
      selectedIndustryName: selectedIndustry?.name,
      selectedRoles,
      requiredCriteria,
      unneededCriteria,
      topCategories: scoredCategories.slice(0, 4),
      topCriteria,
      targetCompanies,
    };
  }, [
    activeScreen,
    comments,
    companies,
    criteria,
    requiredCriteriaIds,
    unneededCriteriaIds,
    scoredCategories,
    selectedIndustry,
    selectedRoles,
    weights,
  ]);

  const handleSelectIndustry = (industryId: string) => {
    setSelectedIndustryId(industryId);
    setSelectedRoles([]);
    setIsSelectionConfirmed(false);
  };

  const handleToggleRole = (role: string) => {
    setSelectedRoles((prev) =>
      prev.includes(role) ? prev.filter((item) => item !== role) : [...prev, role]
    );
    setIsSelectionConfirmed(false);
  };

  const handleSelectAllRoles = () => {
    setSelectedRoles(availableRoles);
    setIsSelectionConfirmed(false);
  };

  const handleClearRoles = () => {
    setSelectedRoles([]);
    setIsSelectionConfirmed(false);
  };

  const handleAddCustomRole = (role: string) => {
    if (!selectedIndustry) return;

    const alreadyExists = availableRoles.includes(role);
    if (!alreadyExists) {
      setCustomRolesByIndustry((prev) => ({
        ...prev,
        [selectedIndustry.id]: [...(prev[selectedIndustry.id] ?? []), role],
      }));
    }

    setSelectedRoles((prev) => (prev.includes(role) ? prev : [...prev, role]));
    setIsSelectionConfirmed(false);
  };

  const handleRemoveRole = (role: string) => {
    setSelectedRoles((prev) => prev.filter((item) => item !== role));
    setIsSelectionConfirmed(false);
  };

  const handleMoveSelectedRole = (role: string, direction: 'up' | 'down') => {
    setSelectedRoles((prev) => moveStringByDirection(prev, role, direction));
  };

  const handleReorderSelectedRole = (
    sourceRole: string,
    targetRole: string
  ) => {
    setSelectedRoles((prev) =>
      reorderStringList(prev, sourceRole, targetRole)
    );
  };

  const handleResetSelection = () => {
    setSelectedIndustryId('');
    setSelectedRoles([]);
    setIsSelectionConfirmed(false);
  };

  const handleChangeWeight = (criterionId: string, value: number) => {
    const clamped = Math.max(0, Math.min(10, Math.round(value)));
    setWeights((prev) => ({ ...prev, [criterionId]: clamped }));
    if (clamped < 10) {
      setRequiredCriteriaIds((prev) =>
        prev.includes(criterionId)
          ? prev.filter((id) => id !== criterionId)
          : prev
      );
    }
    if (clamped > 0) {
      setUnneededCriteriaIds((prev) =>
        prev.includes(criterionId)
          ? prev.filter((id) => id !== criterionId)
          : prev
      );
    }
  };

  const handleToggleRequired = (criterionId: string) => {
    const isCurrentlyRequired = requiredCriteriaIds.includes(criterionId);
    if (isCurrentlyRequired) {
      setRequiredCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
    } else {
      setRequiredCriteriaIds((prev) =>
        prev.includes(criterionId) ? prev : [...prev, criterionId]
      );
      setUnneededCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
      setWeights((prevWeights) => ({ ...prevWeights, [criterionId]: 10 }));
    }
  };

  const handleToggleUnneeded = (criterionId: string) => {
    const isCurrentlyUnneeded = unneededCriteriaIds.includes(criterionId);
    if (isCurrentlyUnneeded) {
      setUnneededCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
    } else {
      setUnneededCriteriaIds((prev) =>
        prev.includes(criterionId) ? prev : [...prev, criterionId]
      );
      setRequiredCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
      setWeights((prevWeights) => ({ ...prevWeights, [criterionId]: 0 }));
    }
  };

  const handleChangeComment = (criterionId: string, comment: string) => {
    setComments((prev) => ({ ...prev, [criterionId]: comment }));
  };

  const handleApplyPreset = (presetWeights: Record<string, number>) => {
    setWeights((prev) => {
      const next: Record<string, number> = { ...prev };
      for (const criterion of criteria) {
        if (criterion.id in presetWeights) {
          next[criterion.id] = presetWeights[criterion.id];
        }
      }
      return next;
    });
    setRequiredCriteriaIds([]);
    setUnneededCriteriaIds([]);
  };

  const handleAddCriterion = (label: string) => {
    const alreadyExists = criteria.some((item) => item.label === label);
    if (alreadyExists) return;

    const newId = `custom-${Date.now()}`;
    setCriteria((prev) => {
      const defaults = prev.filter((item) => !item.isCustom);
      const customs = prev.filter((item) => item.isCustom);
      const nextCustoms = normalizeSortOrders([
        ...customs,
        {
          id: newId,
          categoryId: 'custom' as const,
          label,
          description: '追加した独自条件',
          commentPlaceholder: '例：重視する理由や希望条件を一言で記入',
          isCustom: true,
          sortOrder: customs.length,
        },
      ]);
      return [...defaults, ...nextCustoms];
    });
    setWeights((prev) => ({ ...prev, [newId]: 5 }));
  };

  const handleRemoveCriterion = (criterionId: string) => {
    setCriteria((prev) => {
      const remaining = prev.filter((item) => item.id !== criterionId);
      const defaults = remaining.filter((item) => !item.isCustom);
      const customs = normalizeSortOrders(
        remaining.filter((item) => item.isCustom)
      );
      return [...defaults, ...customs];
    });
    setWeights((prev) => {
      const next = { ...prev };
      delete next[criterionId];
      return next;
    });
    setRequiredCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
    setUnneededCriteriaIds((prev) => prev.filter((id) => id !== criterionId));
    setComments((prev) => {
      const next = { ...prev };
      delete next[criterionId];
      return next;
    });
  };

  const handleMoveCustomCriterion = (
    criterionId: string,
    direction: 'up' | 'down',
    visibleIds?: string[]
  ) => {
    setCriteria((prev) => {
      const defaults = prev.filter((item) => !item.isCustom);
      const customs = prev.filter((item) => item.isCustom);
      const reorderedCustoms = moveItemByDirection(
        customs,
        criterionId,
        direction,
        visibleIds
      );
      return [...defaults, ...reorderedCustoms];
    });
  };

  const handleReorderCustomCriterion = (sourceId: string, targetId: string) => {
    setCriteria((prev) => {
      const defaults = prev.filter((item) => !item.isCustom);
      const customs = prev.filter((item) => item.isCustom);
      const reorderedCustoms = reorderItemsById(customs, sourceId, targetId);
      return [...defaults, ...reorderedCustoms];
    });
  };

  const handleResetWeights = () => {
    const resetMap: Record<string, number> = {};
    for (const criterion of criteria) {
      resetMap[criterion.id] = 5;
    }
    setWeights(resetMap);
    setRequiredCriteriaIds([]);
    setUnneededCriteriaIds([]);
    setComments({});
  };

  const handleAddCompany = () => {
    const defaultRole = selectedRoles[0] ?? '';
    const newCompany = createEmptyCompany(defaultRole);
    setCompanies((prev) =>
      normalizeSortOrders([...prev, { ...newCompany, sortOrder: prev.length }])
    );
    window.setTimeout(() => {
      document
        .getElementById(`company-card-${newCompany.id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleUpdateCompany = (
    companyId: string,
    patch: Partial<Omit<TargetCompany, 'id' | 'customFields'>>
  ) => {
    setCompanies((prev) =>
      prev.map((company) =>
        company.id === companyId ? { ...company, ...patch } : company
      )
    );
  };

  const handleRemoveCompany = (companyId: string) => {
    const target = companies.find((company) => company.id === companyId);
    if (target) {
      for (const file of target.submittedFiles) {
        void deleteCompanySubmittedFileOnServer(companyId, file.id);
      }
    }
    setCompanies((prev) =>
      normalizeSortOrders(prev.filter((company) => company.id !== companyId))
    );
  };

  const handleUploadCompanyFiles = async (
    companyId: string,
    selectedFiles: File[]
  ): Promise<{ uploaded: CompanySubmittedFile[]; errors: string[] }> => {
    await handleFlushStateBeforeBackup();

    const currentCompany = companies.find((c) => c.id === companyId);
    const existingCount = currentCompany?.submittedFiles.length ?? 0;
    const remainingSlots = Math.max(
      0,
      MAX_SUBMITTED_FILES_PER_COMPANY - existingCount
    );

    const uploaded: CompanySubmittedFile[] = [];
    const errors: string[] = [];

    if (remainingSlots === 0) {
      errors.push(
        `1社あたり添付できるファイルは最大 ${MAX_SUBMITTED_FILES_PER_COMPANY} 件までです。`
      );
      return { uploaded, errors };
    }

    const targets = selectedFiles.slice(0, remainingSlots);
    if (selectedFiles.length > remainingSlots) {
      errors.push(
        `上限（${MAX_SUBMITTED_FILES_PER_COMPANY} 件）を超えるため、先頭 ${remainingSlots} 件のみ処理しました。`
      );
    }

    for (let i = 0; i < targets.length; i += 1) {
      try {
        const savedMeta = await uploadCompanySubmittedFile(
          companyId,
          targets[i],
          existingCount + uploaded.length
        );
        uploaded.push(savedMeta);
      } catch (error) {
        errors.push(
          error instanceof Error
            ? error.message
            : `「${targets[i].name}」の保存に失敗しました。`
        );
      }
    }

    if (uploaded.length > 0) {
      setCompanies((prev) =>
        prev.map((company) =>
          company.id === companyId
            ? {
                ...company,
                submittedFiles: normalizeSortOrders([
                  ...company.submittedFiles,
                  ...uploaded,
                ]),
              }
            : company
        )
      );
    }

    return { uploaded, errors };
  };

  const handleDownloadCompanyFile = async (
    companyId: string,
    file: CompanySubmittedFile
  ) => {
    try {
      await downloadCompanySubmittedFile(companyId, file);
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : `「${file.filename}」のダウンロードに失敗しました。`,
      });
    }
  };

  const handleRemoveCompanyFile = async (companyId: string, fileId: string) => {
    await deleteCompanySubmittedFileOnServer(companyId, fileId);
    setCompanies((prev) =>
      prev.map((company) =>
        company.id === companyId
          ? {
              ...company,
              submittedFiles: normalizeSortOrders(
                company.submittedFiles.filter((file) => file.id !== fileId)
              ),
            }
          : company
      )
    );
  };

  const handleMoveCompany = (
    companyId: string,
    direction: 'up' | 'down',
    visibleIds?: string[]
  ) => {
    setCompanies((prev) =>
      moveItemByDirection(prev, companyId, direction, visibleIds)
    );
  };

  const handleReorderCompany = (sourceId: string, targetId: string) => {
    setCompanies((prev) => reorderItemsById(prev, sourceId, targetId));
  };

  const handleAddCompanyCustomField = (companyId: string, label: string) => {
    const trimmed = label.trim().slice(0, 40);
    if (!trimmed) return;
    const fieldId = `field-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setCompanies((prev) =>
      prev.map((company) =>
        company.id === companyId
          ? {
              ...company,
              customFields: normalizeSortOrders([
                ...company.customFields,
                {
                  id: fieldId,
                  label: trimmed,
                  value: '',
                  sortOrder: company.customFields.length,
                },
              ]),
            }
          : company
      )
    );
  };

  const handleUpdateCompanyCustomField = (
    companyId: string,
    fieldId: string,
    patch: { label?: string; value?: string }
  ) => {
    setCompanies((prev) =>
      prev.map((company) =>
        company.id === companyId
          ? {
              ...company,
              customFields: company.customFields.map((field) =>
                field.id === fieldId ? { ...field, ...patch } : field
              ),
            }
          : company
      )
    );
  };

  const handleRemoveCompanyCustomField = (
    companyId: string,
    fieldId: string
  ) => {
    setCompanies((prev) =>
      prev.map((company) =>
        company.id === companyId
          ? {
              ...company,
              customFields: normalizeSortOrders(
                company.customFields.filter((field) => field.id !== fieldId)
              ),
            }
          : company
      )
    );
  };

  const handleMoveCompanyCustomField = (
    companyId: string,
    fieldId: string,
    direction: 'up' | 'down'
  ) => {
    setCompanies((prev) =>
      prev.map((company) =>
        company.id === companyId
          ? {
              ...company,
              customFields: moveItemByDirection(
                company.customFields,
                fieldId,
                direction
              ),
            }
          : company
      )
    );
  };

  const handleReorderCompanyCustomField = (
    companyId: string,
    sourceFieldId: string,
    targetFieldId: string
  ) => {
    setCompanies((prev) =>
      prev.map((company) =>
        company.id === companyId
          ? {
              ...company,
              customFields: reorderItemsById(
                company.customFields,
                sourceFieldId,
                targetFieldId
              ),
            }
          : company
      )
    );
  };

  const handleJumpToCompany = (companyId: string) => {
    document
      .getElementById(`company-card-${companyId}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleFlushStateBeforeBackup = async () => {
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (sqliteEnabledRef.current && latestPayloadRef.current) {
      await saveCareerStateToServer(latestPayloadRef.current);
    }
  };

  const handleApplyRestoredSqliteState = (
    restoredPayload: PersistedCareerStatePayload
  ) => {
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const hydrated = hydrateCareerState(restoredPayload);
    skipNextAutoSaveRef.current = true;
    sqliteEnabledRef.current = true;
    setActiveScreen(hydrated.activeScreen);
    setThemeColor(hydrated.themeColor);
    setRecentColors((prev) =>
      [
        hydrated.themeColor,
        ...prev.filter((item) => item !== hydrated.themeColor),
      ].slice(0, MAX_RECENT_COLORS)
    );
    setCriteria(hydrated.criteria);
    setWeights(hydrated.weights);
    setRequiredCriteriaIds(hydrated.requiredCriteriaIds);
    setUnneededCriteriaIds(hydrated.unneededCriteriaIds);
    setComments(hydrated.comments);
    setSelectedIndustryId(hydrated.selectedIndustryId);
    setCustomRolesByIndustry(hydrated.customRolesByIndustry);
    setSelectedRoles(hydrated.selectedRoles);
    setIsSelectionConfirmed(hydrated.isSelectionConfirmed);
    setCompanies(hydrated.companies);
  };

  const handleExportSettings = () => {
    try {
      const filename = exportSettingsAsJson({
        activeScreen,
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
      });
      setFeedback({
        type: 'success',
        message: `設定ファイル（${filename}）をエクスポートしました。`,
      });
    } catch {
      setFeedback({
        type: 'error',
        message: '設定のエクスポートに失敗しました。もう一度お試しください。',
      });
    }
  };

  const handleTriggerImport = () => {
    importFileInputRef.current?.click();
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const imported = parseImportedSettingsJson(text);

      const nextActiveScreen = imported.screenId ?? activeScreen;
      const nextThemeColor = imported.themeColor
        ? normalizeHex(imported.themeColor)
        : themeColor;
      const nextCompanies = imported.companies ?? companies;

      // Cancel any queued debounced save and skip the post-render auto-save
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      skipNextAutoSaveRef.current = true;

      if (imported.screenId) {
        setActiveScreen(nextActiveScreen);
      }
      if (imported.themeColor) {
        handleSelectThemeColor(nextThemeColor);
      }
      setCriteria(imported.criteria);
      setWeights(imported.weights);
      setRequiredCriteriaIds(imported.requiredCriteriaIds);
      setUnneededCriteriaIds(imported.unneededCriteriaIds);
      setComments(imported.comments);
      setSelectedIndustryId(imported.selectedIndustryId);
      setCustomRolesByIndustry(imported.customRolesByIndustry);
      setSelectedRoles(imported.selectedRoles);
      if (imported.companies) {
        setCompanies(nextCompanies);
      }
      setIsSelectionConfirmed(false);

      const nextPayload = buildPersistedCareerState({
        activeScreen: nextActiveScreen,
        themeColor: nextThemeColor,
        selectedIndustryId: imported.selectedIndustryId,
        selectedRoles: imported.selectedRoles,
        customRolesByIndustry: imported.customRolesByIndustry,
        isSelectionConfirmed: false,
        criteria: imported.criteria,
        weights: imported.weights,
        requiredCriteriaIds: imported.requiredCriteriaIds,
        unneededCriteriaIds: imported.unneededCriteriaIds,
        comments: imported.comments,
        companies: nextCompanies,
      });

      let savedToDb = false;
      let dbSaveError: string | null = null;
      try {
        const result = await saveCareerStateToServer(nextPayload);
        sqliteEnabledRef.current = result.sqliteEnabled;
        savedToDb = result.sqliteEnabled && result.saved;
      } catch (err) {
        dbSaveError =
          err instanceof Error
            ? err.message
            : 'ローカルデータベースへの即時反映に失敗しました。';
      }

      const importedIndustry = INDUSTRIES.find(
        (item) => item.id === imported.selectedIndustryId
      );
      const companyCount = imported.companies?.length ?? 0;
      const summaryParts: string[] = [];
      if (importedIndustry) {
        summaryParts.push(
          `業界：${importedIndustry.name}・職種 ${imported.selectedRoles.length} 件`
        );
      }
      if (companyCount > 0) {
        summaryParts.push(`応募企業 ${companyCount} 社`);
      }
      const summaryDetail =
        summaryParts.length > 0
          ? `（${summaryParts.join(' / ')}）`
          : '（重みづけ・コメントを反映）';

      if (dbSaveError) {
        setFeedback({
          type: 'error',
          message: `設定ファイルを画面に読み込みましたが、データベースへの保存に失敗しました（${dbSaveError}）。`,
        });
      } else if (savedToDb) {
        setFeedback({
          type: 'success',
          message: `設定ファイルをインポートし、ローカルデータベースに即時反映しました${summaryDetail}。`,
        });
      } else {
        setFeedback({
          type: 'success',
          message: `設定ファイルをインポートしました${summaryDetail}。`,
        });
      }
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : '設定ファイルの読み込みに失敗しました。',
      });
    }
  };

  const handleExportDocument = async (
    format: 'pdf' | 'word' | 'excel',
    scopeChoice: 'current' | 'weights-summary' | 'all' = exportScopeChoice
  ) => {
    if (exportingFormat !== null) return;

    const resolvedScope: PdfExportScope =
      scopeChoice === 'current' ? activeScreen : scopeChoice;

    setIsExportMenuOpen(false);
    setExportingFormat(format);
    setFeedback(null);

    const exportPayload = {
      scope: resolvedScope,
      themeColor,
      criteria,
      weights,
      requiredCriteriaIds,
      unneededCriteriaIds,
      comments,
      selectedIndustry,
      selectedRoles,
      isSelectionConfirmed,
      companies,
    };

    try {
      if (format === 'pdf') {
        const filename = await exportCareerDataToA4Pdf(exportPayload);
        setFeedback({
          type: 'success',
          message: `A4 PDF（${filename}）を出力しました。`,
        });
      } else if (format === 'word') {
        const filename = await exportCareerDataToWord(exportPayload);
        setFeedback({
          type: 'success',
          message: `MS Word（${filename}）を出力しました。`,
        });
      } else {
        const filename = exportCareerDataToExcel(exportPayload);
        setFeedback({
          type: 'success',
          message: `MS Excel（${filename}）を出力しました。`,
        });
      }
    } catch {
      const label =
        format === 'pdf'
          ? 'PDF'
          : format === 'word'
            ? 'MS Word'
            : 'MS Excel';
      setFeedback({
        type: 'error',
        message: `${label}の作成に失敗しました。もう一度お試しください。`,
      });
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--theme-canvas)] text-slate-900">
      <header className="border-b border-[var(--theme-border)] bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-8 px-6 py-4">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            再就職キャリアステップ
          </span>

          <nav
            aria-label="ステップ切り替え"
            className="hidden sm:flex items-center gap-6 text-sm"
          >
            <button
              type="button"
              onClick={() => {
                setActiveScreen('weights');
                setFeedback(null);
              }}
              aria-current={activeScreen === 'weights' ? 'page' : undefined}
              className={`border-b-2 py-1 font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                activeScreen === 'weights'
                  ? 'border-[var(--theme-primary)] text-[var(--theme-ink)]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              01. 条件の重みづけ
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveScreen('selection');
                setFeedback(null);
              }}
              aria-current={activeScreen === 'selection' ? 'page' : undefined}
              className={`border-b-2 py-1 font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                activeScreen === 'selection'
                  ? 'border-[var(--theme-primary)] text-[var(--theme-ink)]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              02–03. 業界・職種
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveScreen('companies');
                setFeedback(null);
              }}
              aria-current={activeScreen === 'companies' ? 'page' : undefined}
              className={`border-b-2 py-1 font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                activeScreen === 'companies'
                  ? 'border-[var(--theme-primary)] text-[var(--theme-ink)]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              04. 応募企業の準備
            </button>
          </nav>

          <div ref={exportMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsExportMenuOpen((prev) => !prev)}
              disabled={exportingFormat !== null}
              aria-expanded={isExportMenuOpen}
              aria-haspopup="menu"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--theme-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] disabled:cursor-wait disabled:opacity-70 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] focus-visible:ring-offset-1"
            >
              {exportingFormat !== null ? (
                <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              <span>
                {exportingFormat === 'pdf'
                  ? 'PDF作成中...'
                  : exportingFormat === 'word'
                    ? 'Word作成中...'
                    : exportingFormat === 'excel'
                      ? 'Excel作成中...'
                      : 'PDF・Word・Excel'}
              </span>
              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 opacity-90" />
            </button>

            {isExportMenuOpen && (
              <div
                role="menu"
                aria-label="ドキュメント出力メニュー"
                className="absolute right-0 z-30 mt-2 w-80 rounded-lg border border-[var(--theme-border)] bg-white p-2.5 shadow-lg"
              >
                <div className="mb-2">
                  <div className="px-1 text-[11px] font-semibold text-slate-500">
                    出力範囲を選択
                  </div>
                  <div
                    role="group"
                    aria-label="出力範囲"
                    className="mt-1.5 grid grid-cols-3 gap-1 rounded-md bg-[var(--theme-surface-sub)] p-1"
                  >
                    {(
                      [
                        { id: 'current', label: '表示中の画面' },
                        { id: 'weights-summary', label: '自己分析のみ' },
                        { id: 'all', label: '全ステップ' },
                      ] as const
                    ).map((option) => {
                      const active = exportScopeChoice === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => setExportScopeChoice(option.id)}
                          aria-pressed={active}
                          className={`rounded px-2 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                            active
                              ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="border-t border-[var(--theme-border-subtle)] pt-2">
                  <div className="px-1 pb-1 text-[11px] font-semibold text-slate-500">
                    ファイル形式を選んで出力
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExportDocument('pdf')}
                    className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-[var(--theme-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                  >
                    <FileDown
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--theme-ink)]"
                    />
                    <span className="flex flex-col">
                      <span className="text-xs font-semibold text-slate-900">
                        A4 PDF で出力（.pdf）
                      </span>
                      <span className="mt-0.5 text-[11px] text-slate-500">
                        印刷・共有向けに項目が見切れないA4整形
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExportDocument('word')}
                    className="mt-0.5 flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-[var(--theme-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                  >
                    <FileText
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-sky-700"
                    />
                    <span className="flex flex-col">
                      <span className="text-xs font-semibold text-slate-900">
                        MS Word で出力（.docx）
                      </span>
                      <span className="mt-0.5 text-[11px] text-slate-500">
                        見出し・表付きで後から編集できるA4文書
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExportDocument('excel')}
                    className="mt-0.5 flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-[var(--theme-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                  >
                    <FileSpreadsheet
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                    />
                    <span className="flex flex-col">
                      <span className="text-xs font-semibold text-slate-900">
                        MS Excel で出力（.xlsx）
                      </span>
                      <span className="mt-0.5 text-[11px] text-slate-500">
                        集計・フィルターできる複数シート形式
                      </span>
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <nav
          aria-label="モバイル用ステップ切り替え"
          className="flex border-t border-[var(--theme-border-subtle)] px-4 sm:hidden"
        >
          <button
            type="button"
            onClick={() => {
              setActiveScreen('weights');
              setFeedback(null);
            }}
            aria-current={activeScreen === 'weights' ? 'page' : undefined}
            className={`flex-1 border-b-2 py-2.5 text-center text-xs font-medium whitespace-nowrap ${
              activeScreen === 'weights'
                ? 'border-[var(--theme-primary)] text-[var(--theme-ink)]'
                : 'border-transparent text-slate-500'
            }`}
          >
            01. 重みづけ
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveScreen('selection');
              setFeedback(null);
            }}
            aria-current={activeScreen === 'selection' ? 'page' : undefined}
            className={`flex-1 border-b-2 py-2.5 text-center text-xs font-medium whitespace-nowrap ${
              activeScreen === 'selection'
                ? 'border-[var(--theme-primary)] text-[var(--theme-ink)]'
                : 'border-transparent text-slate-500'
            }`}
          >
            02–03. 業界・職種
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveScreen('companies');
              setFeedback(null);
            }}
            aria-current={activeScreen === 'companies' ? 'page' : undefined}
            className={`flex-1 border-b-2 py-2.5 text-center text-xs font-medium whitespace-nowrap ${
              activeScreen === 'companies'
                ? 'border-[var(--theme-primary)] text-[var(--theme-ink)]'
                : 'border-transparent text-slate-500'
            }`}
          >
            04. 応募企業
          </button>
        </nav>
      </header>

      <div className="border-b border-[var(--theme-border)] bg-[var(--theme-surface-sub)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-2.5">
          <span className="text-xs text-slate-600">
            設定データの保存・復元とテーマカラー調整
          </span>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <ThemeColorPicker
              selectedColor={themeColor}
              recentColors={recentColors}
              onSelectColor={handleSelectThemeColor}
              onResetDefault={handleResetThemeColor}
            />
            <span
              aria-hidden="true"
              className="hidden h-4 w-px bg-[var(--theme-border-control)] sm:inline-block"
            />
            <input
              ref={importFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFileChange}
              className="sr-only"
              aria-label="設定JSONファイルをインポート"
            />
            <button
              type="button"
              onClick={handleTriggerImport}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--theme-border-control)] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
            >
              <Upload aria-hidden="true" className="h-3.5 w-3.5 text-[var(--theme-ink)]" />
              <span>設定をインポート</span>
            </button>
            <button
              type="button"
              onClick={handleExportSettings}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--theme-border-control)] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
            >
              <Download aria-hidden="true" className="h-3.5 w-3.5 text-[var(--theme-ink)]" />
              <span>設定をエクスポート</span>
            </button>
            <SqliteBackupMenu
              onFlushBeforeBackup={handleFlushStateBeforeBackup}
              onRestoredState={handleApplyRestoredSqliteState}
              onFeedback={setFeedback}
            />
          </div>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className="mx-auto mt-4 max-w-5xl px-6"
        >
          <div
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs font-medium ${
              feedback.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' && (
                <CheckCircle2
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-emerald-700"
                />
              )}
              <span>{feedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="通知を閉じる"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded opacity-70 hover:opacity-100"
            >
              <X aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <main
        ref={printableAreaRef}
        className="mx-auto max-w-5xl bg-[var(--theme-canvas)] px-6 pt-8 pb-24 sm:pt-10"
      >
        {activeScreen === 'weights' ? (
          <>
            <div className="max-w-2xl">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
                自己分析・就職条件の重みづけ
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-slate-600">
                まずは8カテゴリ・{criteria.length}項目の細かな軸から自分の価値観を整理します。重みづけと一言コメントをまとめたうえで、次の業界・職種選択へ進みましょう。
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <WeightingStep
                  criteria={criteria}
                  weights={weights}
                  requiredCriteriaIds={requiredCriteriaIds}
                  unneededCriteriaIds={unneededCriteriaIds}
                  comments={comments}
                  totalScore={totalWeightScore}
                  onChangeWeight={handleChangeWeight}
                  onToggleRequired={handleToggleRequired}
                  onToggleUnneeded={handleToggleUnneeded}
                  onChangeComment={handleChangeComment}
                  onApplyPreset={handleApplyPreset}
                  onAddCriterion={handleAddCriterion}
                  onRemoveCriterion={handleRemoveCriterion}
                  onMoveCustomCriterion={handleMoveCustomCriterion}
                  onReorderCustomCriterion={handleReorderCustomCriterion}
                />
              </div>

              <div className="lg:col-span-4">
                <WeightingSummary
                  selectedIndustry={selectedIndustry}
                  selectedRoles={selectedRoles}
                  criteria={criteria}
                  weights={weights}
                  requiredCriteriaIds={requiredCriteriaIds}
                  unneededCriteriaIds={unneededCriteriaIds}
                  comments={comments}
                  totalScore={totalWeightScore}
                  onToggleRequired={handleToggleRequired}
                  onToggleUnneeded={handleToggleUnneeded}
                  onProceedToSelection={() => {
                    setActiveScreen('selection');
                    setFeedback(null);
                  }}
                  onResetWeights={handleResetWeights}
                />
              </div>
            </div>
          </>
        ) : activeScreen === 'selection' ? (
          <>
            <div className="max-w-2xl">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
                希望する業界と職種を選択
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-slate-600">
                自己分析で整理した重みづけを踏まえて、目指す業界と希望する職種を設定します。職種はタグ形式で複数選択できます。
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
              <div className="divide-y divide-[var(--theme-border)] rounded-xl border border-[var(--theme-border)] bg-white lg:col-span-8">
                <IndustrySelectStep
                  industries={INDUSTRIES}
                  selectedIndustryId={selectedIndustryId}
                  onSelectIndustry={handleSelectIndustry}
                />

                <RoleTagStep
                  selectedIndustry={selectedIndustry}
                  availableRoles={availableRoles}
                  selectedRoles={selectedRoles}
                  onToggleRole={handleToggleRole}
                  onSelectAllRoles={handleSelectAllRoles}
                  onClearRoles={handleClearRoles}
                  onAddCustomRole={handleAddCustomRole}
                />
              </div>

              <div className="lg:col-span-4">
                <SelectionSummary
                  topCategoryLabel={topCategoryLabel}
                  activeWeightCount={activeWeightCount}
                  requiredCount={requiredCriteriaIds.length}
                  unneededCount={unneededCriteriaIds.length}
                  selectedIndustry={selectedIndustry}
                  selectedRoles={selectedRoles}
                  isConfirmed={isSelectionConfirmed}
                  onRemoveRole={handleRemoveRole}
                  onMoveRole={handleMoveSelectedRole}
                  onReorderRole={handleReorderSelectedRole}
                  onBackToWeights={() => {
                    setActiveScreen('weights');
                    setFeedback(null);
                  }}
                  onProceedToCompanies={() => {
                    setActiveScreen('companies');
                    setFeedback(null);
                  }}
                  onConfirm={() => {
                    if (!selectedIndustry || selectedRoles.length === 0) return;
                    setIsSelectionConfirmed(true);
                  }}
                  onEditAgain={() => setIsSelectionConfirmed(false)}
                  onReset={handleResetSelection}
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="max-w-2xl">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
                応募する企業の整理と面接準備
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-slate-600">
                応募候補の企業ごとに、URL・希望職種・条件・どこにアピールするかなどを整理し、書類応募や面接に向けた準備を進めましょう。
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <CompanyPrepStep
                  companies={companies}
                  selectedRoles={selectedRoles}
                  requiredCriteriaLabels={requiredCriteriaLabels}
                  onAddCompany={handleAddCompany}
                  onUpdateCompany={handleUpdateCompany}
                  onRemoveCompany={handleRemoveCompany}
                  onMoveCompany={handleMoveCompany}
                  onReorderCompany={handleReorderCompany}
                  onUploadSubmittedFiles={handleUploadCompanyFiles}
                  onDownloadSubmittedFile={handleDownloadCompanyFile}
                  onRemoveSubmittedFile={handleRemoveCompanyFile}
                  onAddCustomField={handleAddCompanyCustomField}
                  onUpdateCustomField={handleUpdateCompanyCustomField}
                  onRemoveCustomField={handleRemoveCompanyCustomField}
                  onMoveCustomField={handleMoveCompanyCustomField}
                  onReorderCustomField={handleReorderCompanyCustomField}
                />
              </div>

              <div className="lg:col-span-4">
                <CompanyPrepSummary
                  companies={companies}
                  selectedIndustry={selectedIndustry}
                  selectedRoles={selectedRoles}
                  requiredCriteriaLabels={requiredCriteriaLabels}
                  onAddCompany={handleAddCompany}
                  onJumpToCompany={handleJumpToCompany}
                  onBackToSelection={() => {
                    setActiveScreen('selection');
                    setFeedback(null);
                  }}
                  onBackToWeights={() => {
                    setActiveScreen('weights');
                    setFeedback(null);
                  }}
                />
              </div>
            </div>
          </>
        )}
      </main>

      <GeminiChatWidget context={chatContext} />
    </div>
  );
}
