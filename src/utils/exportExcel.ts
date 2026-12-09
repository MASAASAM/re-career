import * as XLSX from 'xlsx';
import {
  COMPANY_STATUS_OPTIONS,
  formatAttachmentBytes,
  getCompanyCompletionCount,
  getCompanyStatusLabel,
  getSafeExternalUrl,
} from '../data/companies';
import {
  WEIGHT_CATEGORIES,
  getWeightLabel,
} from '../data/weights';
import { triggerBlobDownload } from './careerStateApi';
import type { CareerPdfExportData, PdfExportScope } from './exportPdf';

type ExcelCellValue = string | number;

function formatDateStamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

function formatDisplayDate(date: Date): string {
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

function getExcelScopeMeta(scope: PdfExportScope): {
  title: string;
  scopeLabel: string;
  filePrefix: string;
} {
  switch (scope) {
    case 'weights':
      return {
        title: '01. 自己分析・就職条件の重みづけ',
        scopeLabel: '条件の重みづけ（サマリー＋全項目）',
        filePrefix: '再就職_01_条件の重みづけ',
      };
    case 'weights-summary':
      return {
        title: '自己分析サマリー',
        scopeLabel: '自己分析サマリーのみ',
        filePrefix: '再就職_自己分析サマリー',
      };
    case 'selection':
      return {
        title: '02–03. 希望する業界と職種',
        scopeLabel: '希望業界・職種',
        filePrefix: '再就職_02-03_業界・職種選択',
      };
    case 'companies':
      return {
        title: '04. 応募する企業の整理と面接準備',
        scopeLabel: '応募企業の準備',
        filePrefix: '再就職_04_応募企業の準備',
      };
    case 'all':
      return {
        title: '再就職キャリア整理シート（全ステップ）',
        scopeLabel: '全ステップ統合（01〜04）',
        filePrefix: '再就職_キャリア整理シート_全体',
      };
  }
}

/**
 * Neutralize spreadsheet formula prefixes (=, +, -, @, tab, CR) on untrusted user text
 * so opening exported .xlsx files in MS Excel cannot trigger formula evaluation.
 */
function sanitizeExcelText(value: string): string {
  const normalized = value.replace(/\r\n/g, '\n');
  if (/^[=+\-@\t\r]/.test(normalized)) {
    return `'${normalized}`;
  }
  return normalized;
}

function estimateDisplayWidth(value: ExcelCellValue): number {
  const text = String(value ?? '');
  const longestLine = text
    .split('\n')
    .reduce((max, line) => Math.max(max, line.length), 0);
  // Count full-width Japanese characters as ~2 columns
  let weighted = 0;
  for (const ch of text.split('\n').sort((a, b) => b.length - a.length)[0] ?? '') {
    weighted += /[\u3000-\u9FFF\uF900-\uFAFF\uFF01-\uFF60]/.test(ch) ? 2 : 1.05;
  }
  return Math.max(longestLine, Math.ceil(weighted));
}

function createFittedSheet(
  rows: ExcelCellValue[][],
  options: {
    minWidths?: number[];
    maxWidths?: number[];
    autoFilterHeaderRowIndex?: number;
  } = {}
): XLSX.WorkSheet {
  const sanitizedRows = rows.map((row) =>
    row.map((cell) =>
      typeof cell === 'string' ? sanitizeExcelText(cell) : cell
    )
  );
  const sheet = XLSX.utils.aoa_to_sheet(sanitizedRows);

  const colCount = sanitizedRows.reduce(
    (max, row) => Math.max(max, row.length),
    0
  );
  const cols: XLSX.ColInfo[] = [];

  for (let c = 0; c < colCount; c += 1) {
    let best = options.minWidths?.[c] ?? 10;
    for (const row of sanitizedRows) {
      const cell = row[c];
      if (cell !== undefined && cell !== null) {
        best = Math.max(best, estimateDisplayWidth(cell) + 3);
      }
    }
    const maxW = options.maxWidths?.[c] ?? 52;
    cols.push({ wch: Math.min(maxW, best) });
  }
  sheet['!cols'] = cols;

  if (
    typeof options.autoFilterHeaderRowIndex === 'number' &&
    sanitizedRows.length > options.autoFilterHeaderRowIndex + 1 &&
    colCount > 0
  ) {
    const startRef = XLSX.utils.encode_cell({
      r: options.autoFilterHeaderRowIndex,
      c: 0,
    });
    const endRef = XLSX.utils.encode_cell({
      r: sanitizedRows.length - 1,
      c: colCount - 1,
    });
    sheet['!autofilter'] = { ref: `${startRef}:${endRef}` };
  }

  return sheet;
}

function buildRankedCriteria(data: CareerPdfExportData) {
  const requiredSet = new Set(data.requiredCriteriaIds);
  const unneededSet = new Set(data.unneededCriteriaIds);
  const categoryLabelMap = new Map(
    WEIGHT_CATEGORIES.map((category) => [category.id, category.label])
  );
  const totalScore = data.criteria.reduce(
    (sum, item) => sum + (data.weights[item.id] ?? 0),
    0
  );

  const items = data.criteria.map((criterion, index) => {
    const isRequired = requiredSet.has(criterion.id);
    const isUnneeded = !isRequired && unneededSet.has(criterion.id);
    const score = data.weights[criterion.id] ?? 0;
    const sharePercent =
      totalScore > 0 ? Math.round((score / totalScore) * 1000) / 10 : 0;
    const comment = (data.comments[criterion.id] ?? '').trim();
    const categoryLabel =
      categoryLabelMap.get(criterion.categoryId) ?? 'その他';
    const flagLabel = isRequired ? '必須' : isUnneeded ? '不要' : '通常';
    const levelLabel = isRequired
      ? '必須（最優先）'
      : isUnneeded
        ? '不要'
        : getWeightLabel(score);

    return {
      index: index + 1,
      criterion,
      categoryLabel,
      isRequired,
      isUnneeded,
      flagLabel,
      score,
      levelLabel,
      sharePercent,
      comment,
    };
  });

  const ranked = [...items].sort((a, b) => {
    if (a.isRequired !== b.isRequired) return a.isRequired ? -1 : 1;
    if (a.isUnneeded !== b.isUnneeded) return a.isUnneeded ? 1 : -1;
    return b.score - a.score;
  });

  return { items, ranked, totalScore };
}

function buildOverviewSheet(
  data: CareerPdfExportData,
  exportDate: Date
): XLSX.WorkSheet {
  const meta = getExcelScopeMeta(data.scope);
  const { ranked } = buildRankedCriteria(data);
  const requiredItems = ranked.filter((item) => item.isRequired);
  const unneededItems = ranked.filter((item) => item.isUnneeded);
  const activeCount = ranked.filter((item) => item.score > 0).length;
  const commentedCount = ranked.filter((item) => item.comment.length > 0).length;

  const rows: ExcelCellValue[][] = [
    ['再就職キャリアステップ — 出力サマリー'],
    ['タイトル', meta.title],
    ['出力範囲', meta.scopeLabel],
    ['出力日', formatDisplayDate(exportDate)],
    [],
  ];

  if (
    data.scope === 'weights' ||
    data.scope === 'weights-summary' ||
    data.scope === 'all'
  ) {
    rows.push(
      ['【01. 自己分析サマリー指標】', '値'],
      ['総評価項目数', data.criteria.length],
      ['有効項目数（スコア1以上）', activeCount],
      ['必須条件（10固定）', requiredItems.length],
      ['不要条件（0固定）', unneededItems.length],
      ['一言コメント記入数', commentedCount],
      [],
      ['【必須条件一覧】', 'カテゴリ', '構成比(%)', '一言コメント']
    );

    if (requiredItems.length === 0) {
      rows.push(['（未設定）', '', '', '']);
    } else {
      for (const item of requiredItems) {
        rows.push([
          item.criterion.label,
          item.categoryLabel,
          item.sharePercent,
          item.comment,
        ]);
      }
    }

    rows.push([], ['【不要条件一覧】', 'カテゴリ', '一言コメント']);
    if (unneededItems.length === 0) {
      rows.push(['（なし）', '', '']);
    } else {
      for (const item of unneededItems) {
        rows.push([item.criterion.label, item.categoryLabel, item.comment]);
      }
    }
    rows.push([]);
  }

  if (
    data.scope === 'selection' ||
    data.scope === 'weights' ||
    data.scope === 'weights-summary' ||
    data.scope === 'all'
  ) {
    rows.push(
      ['【02–03. 希望業界・職種】', '内容'],
      ['検討ステータス', data.isSelectionConfirmed ? '設定確定済み' : '検討中'],
      ['希望業界', data.selectedIndustry?.name ?? '（未選択）'],
      ['希望職種（優先順）', data.selectedRoles.join(' / ') || '（未選択）'],
      []
    );
  }

  if (data.scope === 'companies' || data.scope === 'all') {
    rows.push(
      ['【04. 応募企業ステータス別集計】', '社数'],
      ['登録企業数（合計）', data.companies.length],
      ...COMPANY_STATUS_OPTIONS.map((opt) => [
        opt.label,
        data.companies.filter((company) => company.status === opt.id).length,
      ])
    );
  }

  return createFittedSheet(rows, {
    minWidths: [28, 30, 14, 42],
    maxWidths: [36, 48, 16, 60],
  });
}

function buildCategorySummarySheet(data: CareerPdfExportData): XLSX.WorkSheet {
  const { totalScore } = buildRankedCriteria(data);
  const requiredSet = new Set(data.requiredCriteriaIds);

  const header: ExcelCellValue[] = [
    '順位',
    'カテゴリ',
    '項目数',
    '合計スコア',
    '平均スコア',
    '構成比(%)',
    '必須件数',
    'コメント件数',
  ];

  const stats = WEIGHT_CATEGORIES.map((category) => {
    const items = data.criteria.filter((c) => c.categoryId === category.id);
    if (items.length === 0) return null;
    const sum = items.reduce((acc, c) => acc + (data.weights[c.id] ?? 0), 0);
    const average = Math.round((sum / items.length) * 10) / 10;
    const share = totalScore > 0 ? Math.round((sum / totalScore) * 1000) / 10 : 0;
    const reqCount = items.filter((c) => requiredSet.has(c.id)).length;
    const commentCount = items.filter(
      (c) => (data.comments[c.id] ?? '').trim().length > 0
    ).length;
    return {
      label: category.label,
      count: items.length,
      sum,
      average,
      share,
      reqCount,
      commentCount,
    };
  })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => b.average - a.average);

  const rows: ExcelCellValue[][] = [
    header,
    ...stats.map((entry, idx) => [
      idx + 1,
      entry.label,
      entry.count,
      entry.sum,
      entry.average,
      entry.share,
      entry.reqCount,
      entry.commentCount,
    ]),
  ];

  return createFittedSheet(rows, {
    minWidths: [8, 24, 10, 12, 12, 12, 10, 14],
    autoFilterHeaderRowIndex: 0,
  });
}

function buildPriorityRankingSheet(data: CareerPdfExportData): XLSX.WorkSheet {
  const { ranked } = buildRankedCriteria(data);
  const header: ExcelCellValue[] = [
    '順位',
    '項目名',
    'カテゴリ',
    '区分',
    'スコア',
    '評価レベル',
    '構成比(%)',
    '一言コメント',
  ];

  const rows: ExcelCellValue[][] = [
    header,
    ...ranked.map((item, idx) => [
      idx + 1,
      item.criterion.label,
      item.categoryLabel,
      item.flagLabel,
      item.score,
      item.levelLabel,
      item.sharePercent,
      item.comment,
    ]),
  ];

  return createFittedSheet(rows, {
    minWidths: [8, 26, 22, 10, 10, 14, 12, 36],
    maxWidths: [10, 36, 28, 12, 12, 18, 14, 60],
    autoFilterHeaderRowIndex: 0,
  });
}

function buildAllWeightsSheet(data: CareerPdfExportData): XLSX.WorkSheet {
  const { items } = buildRankedCriteria(data);
  const header: ExcelCellValue[] = [
    'No.',
    'カテゴリ',
    '項目名',
    '種別',
    '区分',
    'スコア',
    '評価レベル',
    '構成比(%)',
    '項目の説明',
    '一言コメント',
  ];

  const rows: ExcelCellValue[][] = [
    header,
    ...items.map((item) => [
      item.index,
      item.categoryLabel,
      item.criterion.label,
      item.criterion.isCustom ? '独自項目' : '標準項目',
      item.flagLabel,
      item.score,
      item.levelLabel,
      item.sharePercent,
      item.criterion.description,
      item.comment,
    ]),
  ];

  return createFittedSheet(rows, {
    minWidths: [6, 22, 26, 12, 10, 10, 14, 12, 34, 34],
    maxWidths: [8, 28, 36, 14, 12, 12, 18, 14, 52, 60],
    autoFilterHeaderRowIndex: 0,
  });
}

function buildSelectionSheet(data: CareerPdfExportData): XLSX.WorkSheet {
  const rows: ExcelCellValue[][] = [
    ['項目', '内容'],
    ['検討ステータス', data.isSelectionConfirmed ? '設定確定済み' : '検討中'],
    ['希望する業界', data.selectedIndustry?.name ?? '（未選択）'],
    ['業界の説明', data.selectedIndustry?.description ?? ''],
    ['選択職種数', data.selectedRoles.length],
    [],
    ['優先順', '希望する職種'],
    ...(data.selectedRoles.length > 0
      ? data.selectedRoles.map((role, idx) => [idx + 1, role])
      : [['—', '（未選択）']]),
  ];

  return createFittedSheet(rows, {
    minWidths: [20, 44],
    maxWidths: [24, 64],
  });
}

function buildCompaniesSheet(data: CareerPdfExportData): XLSX.WorkSheet {
  const header: ExcelCellValue[] = [
    '並び順',
    '企業名',
    '選考ステータス',
    '希望職種',
    '記入進捗',
    '採用ページURL',
    '提示条件・気になる条件',
    'アピールポイント（強み・志望動機）',
    '面接で聞きたいこと（逆質問）',
    '提出ファイル一覧',
    '添付ファイル備考',
    '独自項目まとめ',
  ];

  const rows: ExcelCellValue[][] = [
    header,
    ...data.companies.map((company, idx) => {
      const { filled, total } = getCompanyCompletionCount(company);
      const safeUrl = getSafeExternalUrl(company.url) ?? company.url.trim();
      const submittedFilesSummary = company.submittedFiles
        .map(
          (file) =>
            `${file.filename}（${formatAttachmentBytes(file.sizeBytes)}）`
        )
        .join('\n');
      const customSummary = company.customFields
        .map((field) => {
          const label = field.label.trim() || '独自項目';
          const val = field.value.trim();
          return val ? `【${label}】${val}` : `【${label}】`;
        })
        .join('\n');

      return [
        idx + 1,
        company.name.trim() || '（企業名未入力）',
        getCompanyStatusLabel(company.status),
        company.desiredRole.trim(),
        `${filled}/${total}`,
        safeUrl,
        company.conditions.trim(),
        company.appealPoints.trim(),
        company.questionsToAsk.trim(),
        submittedFilesSummary,
        company.submittedFilesNote.trim(),
        customSummary,
      ];
    }),
  ];

  return createFittedSheet(rows, {
    minWidths: [8, 24, 16, 20, 12, 28, 32, 34, 32, 28, 30, 34],
    maxWidths: [10, 34, 18, 28, 14, 42, 52, 56, 52, 48, 52, 56],
    autoFilterHeaderRowIndex: 0,
  });
}

function buildCompanyCustomFieldsSheet(
  data: CareerPdfExportData
): XLSX.WorkSheet | null {
  const customRows: ExcelCellValue[][] = [];
  data.companies.forEach((company, companyIdx) => {
    const companyName =
      company.name.trim() || `応募企業 #${companyIdx + 1}（未入力）`;
    company.customFields.forEach((field, fieldIdx) => {
      customRows.push([
        companyIdx + 1,
        companyName,
        fieldIdx + 1,
        field.label.trim() || '独自項目',
        field.value.trim(),
      ]);
    });
  });

  if (customRows.length === 0) {
    return null;
  }

  return createFittedSheet(
    [['企業順', '企業名', '項目順', '独自項目名', '内容'], ...customRows],
    {
      minWidths: [8, 24, 8, 24, 44],
      maxWidths: [10, 34, 10, 34, 64],
      autoFilterHeaderRowIndex: 0,
    }
  );
}

export function buildCareerExcelWorkbook(
  data: CareerPdfExportData,
  exportDate: Date = new Date()
): { workbook: XLSX.WorkBook; filename: string } {
  const meta = getExcelScopeMeta(data.scope);
  const workbook = XLSX.utils.book_new();
  workbook.Props = {
    Title: meta.title,
    Subject: meta.scopeLabel,
    Author: '再就職キャリアステップ',
    CreatedDate: exportDate,
  };

  XLSX.utils.book_append_sheet(
    workbook,
    buildOverviewSheet(data, exportDate),
    '概要・サマリー'
  );

  if (
    data.scope === 'weights' ||
    data.scope === 'weights-summary' ||
    data.scope === 'all'
  ) {
    XLSX.utils.book_append_sheet(
      workbook,
      buildCategorySummarySheet(data),
      'カテゴリ別集計'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildPriorityRankingSheet(data),
      '優先度ランキング'
    );
  }

  if (data.scope === 'weights' || data.scope === 'all') {
    XLSX.utils.book_append_sheet(
      workbook,
      buildAllWeightsSheet(data),
      '条件の重みづけ一覧'
    );
  }

  if (data.scope === 'selection' || data.scope === 'all') {
    XLSX.utils.book_append_sheet(
      workbook,
      buildSelectionSheet(data),
      '希望業界・職種'
    );
  }

  if (data.scope === 'companies' || data.scope === 'all') {
    XLSX.utils.book_append_sheet(
      workbook,
      buildCompaniesSheet(data),
      '応募企業一覧'
    );
    const customFieldsSheet = buildCompanyCustomFieldsSheet(data);
    if (customFieldsSheet) {
      XLSX.utils.book_append_sheet(
        workbook,
        customFieldsSheet,
        '応募企業_独自項目'
      );
    }
  }

  const filename = `${meta.filePrefix}_${formatDateStamp(exportDate)}.xlsx`;
  return { workbook, filename };
}

export function exportCareerDataToExcel(data: CareerPdfExportData): string {
  const { workbook, filename } = buildCareerExcelWorkbook(data, new Date());
  const arrayBuffer = XLSX.write(workbook, {
    bookType: 'xlsx',
    type: 'array',
  }) as ArrayBuffer;

  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, filename);
  return filename;
}
