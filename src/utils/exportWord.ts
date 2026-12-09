import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type FileChild,
  type ITableCellBorders,
} from 'docx';
import {
  COMPANY_STATUS_OPTIONS,
  formatAttachmentBytes,
  getCompanyCompletionCount,
  getCompanyStatusLabel,
  getSafeExternalUrl,
  type TargetCompany,
} from '../data/companies';
import {
  WEIGHT_CATEGORIES,
  getWeightLabel,
} from '../data/weights';
import { triggerBlobDownload } from './careerStateApi';
import type { CareerPdfExportData, PdfExportScope } from './exportPdf';
import { computeThemeTokens, type ThemeTokens } from './themeColor';

// Exact A4 dimensions in twips (210mm x 297mm)
const A4_WIDTH_TWIPS = 11906;
const A4_HEIGHT_TWIPS = 16838;
const PAGE_MARGIN_TWIPS = 1020; // ~18mm
const CONTENT_WIDTH_TWIPS = A4_WIDTH_TWIPS - PAGE_MARGIN_TWIPS * 2; // 9866 twips

const JP_FONT = {
  ascii: 'Yu Gothic',
  hAnsi: 'Yu Gothic',
  eastAsia: '游ゴシック',
  cs: 'Yu Gothic',
};

const CELL_MARGIN_STANDARD = {
  top: 90,
  bottom: 90,
  left: 130,
  right: 130,
};

const CELL_MARGIN_COMPACT = {
  top: 70,
  bottom: 70,
  left: 110,
  right: 110,
};

function stripHash(hex: string): string {
  return hex.replace(/^#/, '').toUpperCase();
}

function formatDateStamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

function formatDisplayDate(date: Date): string {
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

function getWordScopeMeta(scope: PdfExportScope): {
  title: string;
  subtitle: string;
  filePrefix: string;
} {
  switch (scope) {
    case 'weights':
      return {
        title: '01. 自己分析・就職条件の重みづけ',
        subtitle: '自己分析サマリーとカテゴリ別 全項目の重みづけ・コメント',
        filePrefix: '再就職_01_条件の重みづけ',
      };
    case 'weights-summary':
      return {
        title: '自己分析サマリー',
        subtitle: '必須／不要条件・カテゴリ別の重視傾向・優先度ランキングのまとめ',
        filePrefix: '再就職_自己分析サマリー',
      };
    case 'selection':
      return {
        title: '02–03. 希望する業界と職種',
        subtitle: '選択内容の確認と希望業界・職種の一覧',
        filePrefix: '再就職_02-03_業界・職種選択',
      };
    case 'companies':
      return {
        title: '04. 応募する企業の整理と面接準備',
        subtitle: '応募準備サマリーと企業ごとの条件・アピールポイント・逆質問・独自項目',
        filePrefix: '再就職_04_応募企業の準備',
      };
    case 'all':
      return {
        title: '再就職キャリア整理シート（全ステップ）',
        subtitle:
          '自己分析サマリー・条件の重みづけ・希望業界／職種・応募企業準備のまとめ',
        filePrefix: '再就職_キャリア整理シート_全体',
      };
  }
}

function makeTextRun(
  text: string,
  options: {
    bold?: boolean;
    size?: number;
    color?: string;
  } = {}
): TextRun {
  return new TextRun({
    text,
    font: JP_FONT,
    bold: options.bold,
    size: options.size ?? 19, // 9.5pt
    color: options.color ? stripHash(options.color) : '0F172A',
  });
}

function makeMultilineParagraphs(
  text: string,
  options: {
    size?: number;
    color?: string;
    bold?: boolean;
    alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
  } = {}
): Paragraph[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [
      new Paragraph({
        alignment: options.alignment,
        spacing: { before: 0, after: 0, line: 280 },
        children: [makeTextRun('—', { size: options.size ?? 18, color: '94A3B8' })],
      }),
    ];
  }

  const lines = normalized.split('\n');
  return lines.map(
    (line, idx) =>
      new Paragraph({
        alignment: options.alignment,
        spacing: {
          before: 0,
          after: idx === lines.length - 1 ? 0 : 40,
          line: 290,
        },
        children: [
          makeTextRun(line, {
            size: options.size ?? 18,
            color: options.color ?? '1E293B',
            bold: options.bold,
          }),
        ],
      })
  );
}

function thinBorders(colorHex: string): ITableCellBorders {
  const color = stripHash(colorHex);
  return {
    top: { style: BorderStyle.SINGLE, size: 4, color },
    bottom: { style: BorderStyle.SINGLE, size: 4, color },
    left: { style: BorderStyle.SINGLE, size: 4, color },
    right: { style: BorderStyle.SINGLE, size: 4, color },
  };
}

function createHeaderCell(
  text: string,
  widthTwips: number,
  tokens: ThemeTokens,
  alignment: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT
): TableCell {
  return new TableCell({
    width: { size: widthTwips, type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    margins: CELL_MARGIN_COMPACT,
    shading: {
      type: ShadingType.CLEAR,
      fill: stripHash(tokens.surfaceSub),
    },
    borders: thinBorders(tokens.border),
    children: [
      new Paragraph({
        alignment,
        spacing: { before: 0, after: 0 },
        children: [makeTextRun(text, { bold: true, size: 17, color: tokens.ink })],
      }),
    ],
  });
}

function createBodyCell(
  children: Paragraph[],
  widthTwips: number,
  borderHex: string,
  options: {
    fillHex?: string;
    verticalAlign?:
      | typeof VerticalAlign.TOP
      | typeof VerticalAlign.CENTER
      | typeof VerticalAlign.BOTTOM;
    compact?: boolean;
  } = {}
): TableCell {
  return new TableCell({
    width: { size: widthTwips, type: WidthType.DXA },
    verticalAlign: options.verticalAlign ?? VerticalAlign.TOP,
    margins: options.compact ? CELL_MARGIN_COMPACT : CELL_MARGIN_STANDARD,
    shading: options.fillHex
      ? {
          type: ShadingType.CLEAR,
          fill: stripHash(options.fillHex),
        }
      : undefined,
    borders: thinBorders(borderHex),
    children,
  });
}

function createSectionBanner(
  stepLabel: string,
  title: string,
  rightNote: string,
  tokens: ThemeTokens
): Paragraph {
  return new Paragraph({
    keepNext: true,
    spacing: { before: 260, after: 120 },
    shading: {
      type: ShadingType.CLEAR,
      fill: stripHash(tokens.surfaceSub),
    },
    border: {
      left: {
        style: BorderStyle.SINGLE,
        size: 24,
        color: stripHash(tokens.primary),
        space: 10,
      },
      bottom: {
        style: BorderStyle.SINGLE,
        size: 4,
        color: stripHash(tokens.border),
        space: 6,
      },
    },
    children: [
      makeTextRun(`${stepLabel}  `, { bold: true, size: 18, color: tokens.ink }),
      makeTextRun(title, { bold: true, size: 23, color: '0F172A' }),
      ...(rightNote
        ? [makeTextRun(`   （${rightNote}）`, { size: 17, color: '475569' })]
        : []),
    ],
  });
}

function createSubHeading(
  title: string,
  note: string | undefined,
  tokens: ThemeTokens
): Paragraph {
  return new Paragraph({
    keepNext: true,
    spacing: { before: 200, after: 80 },
    border: {
      bottom: {
        style: BorderStyle.SINGLE,
        size: 8,
        color: stripHash(tokens.primary),
        space: 4,
      },
    },
    children: [
      makeTextRun(title, { bold: true, size: 20, color: '0F172A' }),
      ...(note ? [makeTextRun(`   ${note}`, { size: 17, color: tokens.ink })] : []),
    ],
  });
}

function createSpacer(after = 120): Paragraph {
  return new Paragraph({
    spacing: { before: 0, after },
    children: [],
  });
}

function buildDocumentTitleBlock(
  scope: PdfExportScope,
  tokens: ThemeTokens,
  exportDate: Date
): FileChild[] {
  const meta = getWordScopeMeta(scope);
  return [
    new Paragraph({
      spacing: { before: 0, after: 60 },
      border: {
        top: {
          style: BorderStyle.SINGLE,
          size: 24,
          color: stripHash(tokens.primary),
          space: 10,
        },
      },
      children: [
        makeTextRun('再就職キャリアステップ', {
          bold: true,
          size: 18,
          color: tokens.ink,
        }),
        makeTextRun(`　｜　出力日：${formatDisplayDate(exportDate)}`, {
          size: 17,
          color: '475569',
        }),
      ],
    }),
    new Paragraph({
      keepNext: true,
      spacing: { before: 40, after: 60 },
      children: [
        makeTextRun(meta.title, {
          bold: true,
          size: 32,
          color: '0F172A',
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 0, after: 180 },
      border: {
        bottom: {
          style: BorderStyle.SINGLE,
          size: 6,
          color: stripHash(tokens.border),
          space: 10,
        },
      },
      children: [
        makeTextRun(meta.subtitle, {
          size: 18,
          color: '475569',
        }),
      ],
    }),
  ];
}

function buildSelfAnalysisSummaryChildren(
  data: CareerPdfExportData,
  tokens: ThemeTokens,
  options: {
    includeSelectedIndustry: boolean;
    rankingLimit: number;
    hasDetailedListBelow: boolean;
  }
): FileChild[] {
  const children: FileChild[] = [];
  const requiredSet = new Set(data.requiredCriteriaIds);
  const unneededSet = new Set(data.unneededCriteriaIds);

  const totalScore = data.criteria.reduce(
    (sum, item) => sum + (data.weights[item.id] ?? 0),
    0
  );

  const rankedCriteria = [...data.criteria]
    .map((criterion) => {
      const isRequired = requiredSet.has(criterion.id);
      const isUnneeded = !isRequired && unneededSet.has(criterion.id);
      const score = data.weights[criterion.id] ?? 0;
      const percentage =
        totalScore > 0 ? Math.round((score / totalScore) * 1000) / 10 : 0;
      const comment = (data.comments[criterion.id] ?? '').trim();
      return {
        ...criterion,
        isRequired,
        isUnneeded,
        score,
        percentage,
        comment,
      };
    })
    .sort((a, b) => {
      if (a.isRequired !== b.isRequired) return a.isRequired ? -1 : 1;
      if (a.isUnneeded !== b.isUnneeded) return a.isUnneeded ? 1 : -1;
      return b.score - a.score;
    });

  const requiredItems = rankedCriteria.filter((item) => item.isRequired);
  const unneededItems = rankedCriteria.filter((item) => item.isUnneeded);
  const activeCount = rankedCriteria.filter((item) => item.score > 0).length;
  const commentedCount = rankedCriteria.filter((item) => item.comment.length > 0).length;

  const categoryBreakdown = WEIGHT_CATEGORIES.map((category) => {
    const items = data.criteria.filter((c) => c.categoryId === category.id);
    if (items.length === 0) return null;
    const sum = items.reduce((acc, c) => acc + (data.weights[c.id] ?? 0), 0);
    return {
      category,
      count: items.length,
      average: sum / items.length,
      share: totalScore > 0 ? Math.round((sum / totalScore) * 1000) / 10 : 0,
    };
  })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => b.average - a.average);

  children.push(
    createSectionBanner(
      'SUMMARY',
      '自己分析サマリー',
      `有効 ${activeCount} / ${data.criteria.length} 項目`,
      tokens
    )
  );

  // 4-cell KPI strip
  const kpiColWidth = Math.floor(CONTENT_WIDTH_TWIPS / 4);
  const kpiCols = [
    kpiColWidth,
    kpiColWidth,
    kpiColWidth,
    CONTENT_WIDTH_TWIPS - kpiColWidth * 3,
  ];
  const kpiMetrics = [
    { label: '評価項目数', value: `${data.criteria.length} 項目` },
    { label: '必須条件（10固定）', value: `${requiredItems.length} 件` },
    { label: '不要条件（0固定）', value: `${unneededItems.length} 件` },
    { label: '一言コメント記入', value: `${commentedCount} 件` },
  ];

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      columnWidths: kpiCols,
      rows: [
        new TableRow({
          cantSplit: true,
          children: kpiMetrics.map((metric, idx) =>
            createBodyCell(
              [
                new Paragraph({
                  spacing: { before: 0, after: 40 },
                  children: [
                    makeTextRun(metric.label, {
                      bold: true,
                      size: 16,
                      color: '64748B',
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { before: 0, after: 0 },
                  children: [
                    makeTextRun(metric.value, {
                      bold: true,
                      size: 24,
                      color: '0F172A',
                    }),
                  ],
                }),
              ],
              kpiCols[idx],
              tokens.border,
              { fillHex: tokens.surfaceSoft }
            )
          ),
        }),
      ],
    })
  );

  // 1. 必須条件
  children.push(
    createSubHeading(
      '必須条件（絶対に外せない項目）',
      `${requiredItems.length} 件`,
      tokens
    )
  );

  if (requiredItems.length === 0) {
    children.push(
      new Paragraph({
        spacing: { before: 40, after: 100 },
        children: [
          makeTextRun(
            '未設定（譲れない条件に「必須」をチェックするとここに集約されます）',
            { size: 18, color: '64748B' }
          ),
        ],
      })
    );
  } else {
    const reqCols = [3000, 1200, CONTENT_WIDTH_TWIPS - 4200];
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        columnWidths: reqCols,
        rows: [
          new TableRow({
            tableHeader: true,
            cantSplit: true,
            children: [
              createHeaderCell('項目名', reqCols[0], tokens),
              createHeaderCell('構成比', reqCols[1], tokens, AlignmentType.RIGHT),
              createHeaderCell('一言コメント', reqCols[2], tokens),
            ],
          }),
          ...requiredItems.map(
            (item) =>
              new TableRow({
                cantSplit: true,
                children: [
                  createBodyCell(
                    [
                      new Paragraph({
                        spacing: { before: 0, after: 0 },
                        children: [
                          makeTextRun(item.label, {
                            bold: true,
                            size: 18,
                            color: '881337',
                          }),
                        ],
                      }),
                    ],
                    reqCols[0],
                    tokens.border,
                    { fillHex: 'FFF8F8', compact: true }
                  ),
                  createBodyCell(
                    [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        spacing: { before: 0, after: 0 },
                        children: [
                          makeTextRun(`${item.percentage.toFixed(1)}%`, {
                            bold: true,
                            size: 18,
                            color: '9F1239',
                          }),
                        ],
                      }),
                    ],
                    reqCols[1],
                    tokens.border,
                    { fillHex: 'FFF8F8', compact: true }
                  ),
                  createBodyCell(
                    makeMultilineParagraphs(item.comment, { size: 18 }),
                    reqCols[2],
                    tokens.border,
                    { fillHex: 'FFF8F8', compact: true }
                  ),
                ],
              })
          ),
        ],
      })
    );
  }

  // 2. 不要条件
  if (unneededItems.length > 0) {
    children.push(
      createSubHeading(
        '不要条件（必要としない項目）',
        `${unneededItems.length} 件`,
        tokens
      )
    );
    const unneededCols = [3400, CONTENT_WIDTH_TWIPS - 3400];
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        columnWidths: unneededCols,
        rows: [
          new TableRow({
            tableHeader: true,
            cantSplit: true,
            children: [
              createHeaderCell('項目名', unneededCols[0], tokens),
              createHeaderCell('一言コメント', unneededCols[1], tokens),
            ],
          }),
          ...unneededItems.map(
            (item) =>
              new TableRow({
                cantSplit: true,
                children: [
                  createBodyCell(
                    [
                      new Paragraph({
                        spacing: { before: 0, after: 0 },
                        children: [
                          makeTextRun(item.label, {
                            bold: true,
                            size: 18,
                            color: '334155',
                          }),
                        ],
                      }),
                    ],
                    unneededCols[0],
                    tokens.border,
                    { fillHex: 'F8FAFC', compact: true }
                  ),
                  createBodyCell(
                    makeMultilineParagraphs(item.comment, {
                      size: 18,
                      color: '475569',
                    }),
                    unneededCols[1],
                    tokens.border,
                    { fillHex: 'F8FAFC', compact: true }
                  ),
                ],
              })
          ),
        ],
      })
    );
  }

  // 3. カテゴリ別の重視傾向
  children.push(createSubHeading('カテゴリ別の重視傾向', '平均スコア順', tokens));
  if (totalScore === 0) {
    children.push(
      new Paragraph({
        spacing: { before: 40, after: 100 },
        children: [
          makeTextRun('各項目に重みをつけると、価値観の傾向が表示されます。', {
            size: 18,
            color: '64748B',
          }),
        ],
      })
    );
  } else {
    const catCols = [4800, 1400, 1800, CONTENT_WIDTH_TWIPS - 8000];
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        columnWidths: catCols,
        rows: [
          new TableRow({
            tableHeader: true,
            cantSplit: true,
            children: [
              createHeaderCell('カテゴリ', catCols[0], tokens),
              createHeaderCell('項目数', catCols[1], tokens, AlignmentType.RIGHT),
              createHeaderCell('平均スコア', catCols[2], tokens, AlignmentType.RIGHT),
              createHeaderCell('構成比', catCols[3], tokens, AlignmentType.RIGHT),
            ],
          }),
          ...categoryBreakdown.map(
            (entry, idx) =>
              new TableRow({
                cantSplit: true,
                children: [
                  createBodyCell(
                    [
                      new Paragraph({
                        spacing: { before: 0, after: 0 },
                        children: [
                          makeTextRun(entry.category.label, {
                            bold: idx < 2,
                            size: 18,
                          }),
                        ],
                      }),
                    ],
                    catCols[0],
                    tokens.border,
                    { fillHex: idx % 2 === 1 ? 'F8FAFC' : undefined, compact: true }
                  ),
                  createBodyCell(
                    [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        spacing: { before: 0, after: 0 },
                        children: [makeTextRun(`${entry.count} 項目`, { size: 18 })],
                      }),
                    ],
                    catCols[1],
                    tokens.border,
                    { fillHex: idx % 2 === 1 ? 'F8FAFC' : undefined, compact: true }
                  ),
                  createBodyCell(
                    [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        spacing: { before: 0, after: 0 },
                        children: [
                          makeTextRun(`${entry.average.toFixed(1)} / 10`, {
                            bold: true,
                            size: 18,
                            color: tokens.ink,
                          }),
                        ],
                      }),
                    ],
                    catCols[2],
                    tokens.border,
                    { fillHex: idx % 2 === 1 ? 'F8FAFC' : undefined, compact: true }
                  ),
                  createBodyCell(
                    [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        spacing: { before: 0, after: 0 },
                        children: [
                          makeTextRun(`${entry.share.toFixed(1)}%`, { size: 18 }),
                        ],
                      }),
                    ],
                    catCols[3],
                    tokens.border,
                    { fillHex: idx % 2 === 1 ? 'F8FAFC' : undefined, compact: true }
                  ),
                ],
              })
          ),
        ],
      })
    );
  }

  // 4. 個別項目の優先度ランキング
  const effectiveLimit = Math.max(options.rankingLimit, requiredItems.length);
  const displayedRankings = rankedCriteria.slice(0, effectiveLimit);
  children.push(
    createSubHeading(
      `個別項目の優先度ランキング（上位 ${displayedRankings.length} 件）`,
      `コメント ${commentedCount} 件`,
      tokens
    )
  );

  if (totalScore === 0) {
    children.push(
      new Paragraph({
        spacing: { before: 40, after: 100 },
        children: [
          makeTextRun('いずれかの項目を 1 以上に設定すると、優先順位が表示されます。', {
            size: 18,
            color: '64748B',
          }),
        ],
      })
    );
  } else {
    const rankCols = [700, 2700, 1100, 1100, CONTENT_WIDTH_TWIPS - 5600];
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        columnWidths: rankCols,
        rows: [
          new TableRow({
            tableHeader: true,
            cantSplit: true,
            children: [
              createHeaderCell('順位', rankCols[0], tokens, AlignmentType.CENTER),
              createHeaderCell('項目名', rankCols[1], tokens),
              createHeaderCell('スコア', rankCols[2], tokens, AlignmentType.CENTER),
              createHeaderCell('構成比', rankCols[3], tokens, AlignmentType.RIGHT),
              createHeaderCell('一言コメント', rankCols[4], tokens),
            ],
          }),
          ...displayedRankings.map((item, idx) => {
            const scoreLabel = item.isRequired
              ? '必須 (10)'
              : item.isUnneeded
                ? '不要 (0)'
                : `${item.score} / 10`;
            const fillHex = item.isRequired
              ? 'FFF8F8'
              : idx % 2 === 1
                ? 'F8FAFC'
                : undefined;

            return new TableRow({
              cantSplit: true,
              children: [
                createBodyCell(
                  [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      spacing: { before: 0, after: 0 },
                      children: [
                        makeTextRun(`${idx + 1}`, {
                          bold: true,
                          size: 18,
                          color: '475569',
                        }),
                      ],
                    }),
                  ],
                  rankCols[0],
                  tokens.border,
                  { fillHex, compact: true }
                ),
                createBodyCell(
                  [
                    new Paragraph({
                      spacing: { before: 0, after: 0 },
                      children: [
                        makeTextRun(item.label, {
                          bold: true,
                          size: 18,
                          color: item.isUnneeded ? '64748B' : '0F172A',
                        }),
                      ],
                    }),
                  ],
                  rankCols[1],
                  tokens.border,
                  { fillHex, compact: true }
                ),
                createBodyCell(
                  [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      spacing: { before: 0, after: 0 },
                      children: [
                        makeTextRun(scoreLabel, {
                          bold: true,
                          size: 17,
                          color: item.isRequired
                            ? '9F1239'
                            : item.isUnneeded
                              ? '64748B'
                              : tokens.ink,
                        }),
                      ],
                    }),
                  ],
                  rankCols[2],
                  tokens.border,
                  { fillHex, compact: true }
                ),
                createBodyCell(
                  [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      spacing: { before: 0, after: 0 },
                      children: [
                        makeTextRun(`${item.percentage.toFixed(1)}%`, { size: 18 }),
                      ],
                    }),
                  ],
                  rankCols[3],
                  tokens.border,
                  { fillHex, compact: true }
                ),
                createBodyCell(
                  makeMultilineParagraphs(item.comment, { size: 17 }),
                  rankCols[4],
                  tokens.border,
                  { fillHex, compact: true }
                ),
              ],
            });
          }),
        ],
      })
    );

    if (
      options.hasDetailedListBelow &&
      rankedCriteria.length > displayedRankings.length
    ) {
      children.push(
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            makeTextRun(
              `※ 全 ${rankedCriteria.length} 項目の詳細は、以降の「カテゴリ別 全項目一覧」に記載しています。`,
              { size: 16, color: '64748B' }
            ),
          ],
        })
      );
    }
  }

  // 5. 選択中の業界・職種 (standalone summary / weights)
  if (options.includeSelectedIndustry && data.selectedIndustry) {
    children.push(createSubHeading('02–03. 選択中の業界・職種', undefined, tokens));
    const cols = [2400, CONTENT_WIDTH_TWIPS - 2400];
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        columnWidths: cols,
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              createHeaderCell('希望業界', cols[0], tokens),
              createBodyCell(
                [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [
                      makeTextRun(data.selectedIndustry.name, {
                        bold: true,
                        size: 19,
                      }),
                    ],
                  }),
                ],
                cols[1],
                tokens.border,
                { compact: true }
              ),
            ],
          }),
          new TableRow({
            cantSplit: true,
            children: [
              createHeaderCell('希望職種', cols[0], tokens),
              createBodyCell(
                [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [
                      makeTextRun(
                        data.selectedRoles.length > 0
                          ? data.selectedRoles.join(' / ')
                          : '職種は未選択です',
                        { size: 18, color: '334155' }
                      ),
                    ],
                  }),
                ],
                cols[1],
                tokens.border,
                { compact: true }
              ),
            ],
          }),
        ],
      })
    );
  }

  return children;
}

function buildWeightsChildren(
  data: CareerPdfExportData,
  tokens: ThemeTokens,
  includeSectionBanner: boolean
): FileChild[] {
  const children: FileChild[] = [];
  const requiredSet = new Set(data.requiredCriteriaIds);
  const unneededSet = new Set(data.unneededCriteriaIds);
  const totalScore = data.criteria.reduce(
    (sum, item) => sum + (data.weights[item.id] ?? 0),
    0
  );

  if (includeSectionBanner) {
    children.push(
      createSectionBanner(
        'STEP 01',
        '自己分析・就職条件の重みづけ',
        `全 ${data.criteria.length} 項目`,
        tokens
      )
    );
  }

  children.push(
    ...buildSelfAnalysisSummaryChildren(data, tokens, {
      includeSelectedIndustry: data.scope === 'weights',
      rankingLimit: 10,
      hasDetailedListBelow: true,
    })
  );

  children.push(
    createSectionBanner(
      'DETAIL',
      'カテゴリ別 全項目一覧',
      `全 ${data.criteria.length} 項目`,
      tokens
    )
  );

  const detailCols = [2600, 1150, 1250, CONTENT_WIDTH_TWIPS - 5000];

  for (const category of WEIGHT_CATEGORIES) {
    const items = data.criteria.filter((c) => c.categoryId === category.id);
    if (items.length === 0) continue;

    const sum = items.reduce((acc, c) => acc + (data.weights[c.id] ?? 0), 0);
    const average = sum / items.length;
    const share = totalScore > 0 ? Math.round((sum / totalScore) * 1000) / 10 : 0;

    children.push(
      createSubHeading(
        `${category.label}（${items.length}項目）`,
        `平均 ${average.toFixed(1)} · 構成比 ${share.toFixed(1)}%`,
        tokens
      )
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        columnWidths: detailCols,
        rows: [
          new TableRow({
            tableHeader: true,
            cantSplit: true,
            children: [
              createHeaderCell('項目名・説明', detailCols[0], tokens),
              createHeaderCell('区分', detailCols[1], tokens, AlignmentType.CENTER),
              createHeaderCell('スコア', detailCols[2], tokens, AlignmentType.CENTER),
              createHeaderCell('一言コメント', detailCols[3], tokens),
            ],
          }),
          ...items.map((criterion, idx) => {
            const score = data.weights[criterion.id] ?? 0;
            const isRequired = requiredSet.has(criterion.id);
            const isUnneeded = !isRequired && unneededSet.has(criterion.id);
            const commentText = (data.comments[criterion.id] ?? '').trim();
            const fillHex = isRequired
              ? tokens.surfaceSoft
              : isUnneeded
                ? 'F8FAFC'
                : idx % 2 === 1
                  ? 'FCFDFE'
                  : undefined;

            const statusText = isRequired
              ? '必須'
              : isUnneeded
                ? '不要'
                : criterion.isCustom
                  ? '独自'
                  : '通常';

            const nameParagraphs: Paragraph[] = [
              new Paragraph({
                spacing: { before: 0, after: criterion.description ? 30 : 0 },
                children: [
                  makeTextRun(criterion.label, {
                    bold: true,
                    size: 18,
                    color: isUnneeded ? '64748B' : '0F172A',
                  }),
                ],
              }),
            ];
            if (criterion.description) {
              nameParagraphs.push(
                new Paragraph({
                  spacing: { before: 0, after: 0 },
                  children: [
                    makeTextRun(criterion.description, {
                      size: 15,
                      color: '64748B',
                    }),
                  ],
                })
              );
            }

            return new TableRow({
              cantSplit: true,
              children: [
                createBodyCell(nameParagraphs, detailCols[0], tokens.border, {
                  fillHex,
                  compact: true,
                }),
                createBodyCell(
                  [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      spacing: { before: 0, after: 0 },
                      children: [
                        makeTextRun(statusText, {
                          bold: isRequired || isUnneeded,
                          size: 17,
                          color: isRequired
                            ? '9F1239'
                            : isUnneeded
                              ? '64748B'
                              : tokens.ink,
                        }),
                      ],
                    }),
                  ],
                  detailCols[1],
                  tokens.border,
                  { fillHex, compact: true }
                ),
                createBodyCell(
                  [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      spacing: { before: 0, after: 20 },
                      children: [
                        makeTextRun(`${score} / 10`, {
                          bold: true,
                          size: 18,
                          color: isUnneeded ? '64748B' : '0F172A',
                        }),
                      ],
                    }),
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      spacing: { before: 0, after: 0 },
                      children: [
                        makeTextRun(
                          isRequired
                            ? '最優先'
                            : isUnneeded
                              ? '不要'
                              : getWeightLabel(score),
                          { size: 15, color: '64748B' }
                        ),
                      ],
                    }),
                  ],
                  detailCols[2],
                  tokens.border,
                  { fillHex, compact: true }
                ),
                createBodyCell(
                  makeMultilineParagraphs(commentText, { size: 17 }),
                  detailCols[3],
                  tokens.border,
                  { fillHex, compact: true }
                ),
              ],
            });
          }),
        ],
      })
    );
  }

  return children;
}

function buildSelectionChildren(
  data: CareerPdfExportData,
  tokens: ThemeTokens,
  includeSectionBanner: boolean
): FileChild[] {
  const children: FileChild[] = [];

  if (includeSectionBanner) {
    children.push(
      createSectionBanner(
        'STEP 02–03',
        '希望する業界と職種',
        data.selectedIndustry
          ? `職種 ${data.selectedRoles.length} 件選択`
          : '未選択',
        tokens
      )
    );
  }

  const cols = [2400, CONTENT_WIDTH_TWIPS - 2400];

  const rows: TableRow[] = [
    new TableRow({
      cantSplit: true,
      children: [
        createHeaderCell('検討ステータス', cols[0], tokens),
        createBodyCell(
          [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: [
                makeTextRun(data.isSelectionConfirmed ? '設定確定済み' : '検討中', {
                  bold: true,
                  size: 19,
                  color: tokens.ink,
                }),
              ],
            }),
          ],
          cols[1],
          tokens.border
        ),
      ],
    }),
    new TableRow({
      cantSplit: true,
      children: [
        createHeaderCell('02. 希望する業界', cols[0], tokens),
        createBodyCell(
          data.selectedIndustry
            ? [
                new Paragraph({
                  spacing: { before: 0, after: 60 },
                  children: [
                    makeTextRun(data.selectedIndustry.name, {
                      bold: true,
                      size: 21,
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { before: 0, after: 0 },
                  children: [
                    makeTextRun(data.selectedIndustry.description, {
                      size: 18,
                      color: '475569',
                    }),
                  ],
                }),
              ]
            : [
                new Paragraph({
                  spacing: { before: 0, after: 0 },
                  children: [
                    makeTextRun('希望する業界はまだ選択されていません。', {
                      size: 18,
                      color: '64748B',
                    }),
                  ],
                }),
              ],
          cols[1],
          tokens.border
        ),
      ],
    }),
    new TableRow({
      cantSplit: true,
      children: [
        createHeaderCell(
          `03. 希望する職種（${data.selectedRoles.length} 件）`,
          cols[0],
          tokens
        ),
        createBodyCell(
          data.selectedRoles.length > 0
            ? data.selectedRoles.map(
                (role, idx) =>
                  new Paragraph({
                    spacing: {
                      before: 0,
                      after: idx === data.selectedRoles.length - 1 ? 0 : 40,
                    },
                    children: [
                      makeTextRun(`${idx + 1}. `, {
                        bold: true,
                        size: 18,
                        color: tokens.ink,
                      }),
                      makeTextRun(role, { size: 19 }),
                    ],
                  })
              )
            : [
                new Paragraph({
                  spacing: { before: 0, after: 0 },
                  children: [
                    makeTextRun('希望する職種はまだ選択されていません。', {
                      size: 18,
                      color: '64748B',
                    }),
                  ],
                }),
              ],
          cols[1],
          tokens.border
        ),
      ],
    }),
  ];

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      columnWidths: cols,
      rows,
    })
  );

  return children;
}

function buildCompanyDetailTable(
  company: TargetCompany,
  index: number,
  tokens: ThemeTokens
): FileChild[] {
  const titleText = company.name.trim() || `応募企業 #${index + 1}（企業名未入力）`;
  const statusLabel = getCompanyStatusLabel(company.status);
  const { filled, total } = getCompanyCompletionCount(company);
  const safeUrl = getSafeExternalUrl(company.url) ?? company.url.trim();

  const cols = [2600, CONTENT_WIDTH_TWIPS - 2600];

  const submittedFilesSummary =
    company.submittedFiles.length > 0
      ? company.submittedFiles
          .map(
            (file) =>
              `・${file.filename}（${formatAttachmentBytes(file.sizeBytes)}）`
          )
          .join('\n')
      : '';

  const detailFields: Array<{ label: string; value: string }> = [
    { label: '選考ステータス', value: statusLabel },
    { label: '希望職種', value: company.desiredRole.trim() },
    { label: '採用ページ / 企業URL', value: safeUrl },
    { label: '提示条件・気になる条件', value: company.conditions },
    { label: 'どこにアピールするか（強み・志望動機）', value: company.appealPoints },
    { label: '面接で聞きたいこと（逆質問）', value: company.questionsToAsk },
    { label: '提出したファイル', value: submittedFilesSummary },
    { label: '添付ファイルについての備考', value: company.submittedFilesNote },
    ...company.customFields.map((field) => ({
      label: field.label.trim() || '独自項目',
      value: field.value,
    })),
  ];

  return [
    createSubHeading(
      `${index + 1}. ${titleText}`,
      `${statusLabel} · 入力進捗 ${filled}/${total}`,
      tokens
    ),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      columnWidths: cols,
      rows: detailFields.map(
        (field, idx) =>
          new TableRow({
            cantSplit: true,
            children: [
              createHeaderCell(field.label, cols[0], tokens),
              createBodyCell(
                makeMultilineParagraphs(field.value, { size: 18 }),
                cols[1],
                tokens.border,
                { fillHex: idx % 2 === 1 ? 'FCFDFE' : undefined }
              ),
            ],
          })
      ),
    }),
    createSpacer(100),
  ];
}

function buildCompaniesChildren(
  data: CareerPdfExportData,
  tokens: ThemeTokens,
  includeSectionBanner: boolean
): FileChild[] {
  const children: FileChild[] = [];

  if (includeSectionBanner) {
    children.push(
      createSectionBanner(
        'STEP 04',
        '応募する企業の整理と面接準備',
        `全 ${data.companies.length} 社`,
        tokens
      )
    );
  }

  // Status summary strip (5 columns)
  const statusCells = [
    { label: '登録企業数', count: data.companies.length },
    ...COMPANY_STATUS_OPTIONS.map((opt) => ({
      label: opt.label,
      count: data.companies.filter((c) => c.status === opt.id).length,
    })),
  ];
  const colW = Math.floor(CONTENT_WIDTH_TWIPS / statusCells.length);
  const statusColWidths = statusCells.map((_, idx) =>
    idx === statusCells.length - 1
      ? CONTENT_WIDTH_TWIPS - colW * (statusCells.length - 1)
      : colW
  );

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      columnWidths: statusColWidths,
      rows: [
        new TableRow({
          cantSplit: true,
          children: statusCells.map((item, idx) =>
            createBodyCell(
              [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 40 },
                  children: [
                    makeTextRun(item.label, {
                      bold: true,
                      size: 16,
                      color: '64748B',
                    }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 0 },
                  children: [
                    makeTextRun(`${item.count} 社`, {
                      bold: true,
                      size: 22,
                      color: '0F172A',
                    }),
                  ],
                }),
              ],
              statusColWidths[idx],
              tokens.border,
              { fillHex: tokens.surfaceSoft, compact: true }
            )
          ),
        }),
      ],
    })
  );

  if (data.companies.length === 0) {
    children.push(
      new Paragraph({
        spacing: { before: 120, after: 120 },
        children: [
          makeTextRun('応募候補の企業はまだ登録されていません。', {
            size: 18,
            color: '64748B',
          }),
        ],
      })
    );
    return children;
  }

  // Overview table of companies
  children.push(createSubHeading('登録企業一覧・記入進捗', undefined, tokens));
  const listCols = [700, 3200, 2200, 1800, CONTENT_WIDTH_TWIPS - 7900];
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      columnWidths: listCols,
      rows: [
        new TableRow({
          tableHeader: true,
          cantSplit: true,
          children: [
            createHeaderCell('順', listCols[0], tokens, AlignmentType.CENTER),
            createHeaderCell('企業名', listCols[1], tokens),
            createHeaderCell('希望職種', listCols[2], tokens),
            createHeaderCell('ステータス', listCols[3], tokens, AlignmentType.CENTER),
            createHeaderCell('記入進捗', listCols[4], tokens, AlignmentType.CENTER),
          ],
        }),
        ...data.companies.map((company, idx) => {
          const { filled, total } = getCompanyCompletionCount(company);
          const fillHex = idx % 2 === 1 ? 'F8FAFC' : undefined;
          return new TableRow({
            cantSplit: true,
            children: [
              createBodyCell(
                [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 0, after: 0 },
                    children: [makeTextRun(`${idx + 1}`, { size: 17, color: '475569' })],
                  }),
                ],
                listCols[0],
                tokens.border,
                { fillHex, compact: true }
              ),
              createBodyCell(
                [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [
                      makeTextRun(company.name.trim() || '（企業名未入力）', {
                        bold: true,
                        size: 18,
                      }),
                    ],
                  }),
                ],
                listCols[1],
                tokens.border,
                { fillHex, compact: true }
              ),
              createBodyCell(
                [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [
                      makeTextRun(company.desiredRole.trim() || '—', { size: 17 }),
                    ],
                  }),
                ],
                listCols[2],
                tokens.border,
                { fillHex, compact: true }
              ),
              createBodyCell(
                [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 0, after: 0 },
                    children: [
                      makeTextRun(getCompanyStatusLabel(company.status), {
                        bold: true,
                        size: 17,
                        color: tokens.ink,
                      }),
                    ],
                  }),
                ],
                listCols[3],
                tokens.border,
                { fillHex, compact: true }
              ),
              createBodyCell(
                [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 0, after: 0 },
                    children: [
                      makeTextRun(`${filled} / ${total}`, {
                        bold: true,
                        size: 17,
                      }),
                    ],
                  }),
                ],
                listCols[4],
                tokens.border,
                { fillHex, compact: true }
              ),
            ],
          });
        }),
      ],
    })
  );

  // Per-company detail tables
  data.companies.forEach((company, idx) => {
    children.push(...buildCompanyDetailTable(company, idx, tokens));
  });

  return children;
}

export function buildCareerWordDocument(
  data: CareerPdfExportData,
  exportDate: Date = new Date()
): { document: Document; filename: string } {
  const tokens = computeThemeTokens(data.themeColor);
  const meta = getWordScopeMeta(data.scope);
  const children: FileChild[] = [
    ...buildDocumentTitleBlock(data.scope, tokens, exportDate),
  ];

  if (data.scope === 'weights') {
    children.push(...buildWeightsChildren(data, tokens, false));
  } else if (data.scope === 'weights-summary') {
    children.push(
      ...buildSelfAnalysisSummaryChildren(data, tokens, {
        includeSelectedIndustry: true,
        rankingLimit: 20,
        hasDetailedListBelow: false,
      })
    );
  } else if (data.scope === 'selection') {
    children.push(...buildSelectionChildren(data, tokens, false));
  } else if (data.scope === 'companies') {
    children.push(...buildCompaniesChildren(data, tokens, false));
  } else {
    children.push(...buildWeightsChildren(data, tokens, true));
    children.push(...buildSelectionChildren(data, tokens, true));
    children.push(...buildCompaniesChildren(data, tokens, true));
  }

  const document = new Document({
    creator: '再就職キャリアステップ',
    title: meta.title,
    description: meta.subtitle,
    styles: {
      default: {
        document: {
          run: {
            font: JP_FONT,
            size: 19,
            color: '0F172A',
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: A4_WIDTH_TWIPS,
              height: A4_HEIGHT_TWIPS,
            },
            margin: {
              top: PAGE_MARGIN_TWIPS,
              right: PAGE_MARGIN_TWIPS,
              bottom: PAGE_MARGIN_TWIPS,
              left: PAGE_MARGIN_TWIPS,
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  makeTextRun(`再就職キャリアステップ｜${meta.title}`, {
                    size: 15,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  makeTextRun('Page ', { size: 15, color: '64748B' }),
                  new TextRun({
                    font: JP_FONT,
                    size: 15,
                    color: '64748B',
                    children: [PageNumber.CURRENT],
                  }),
                  makeTextRun(' / ', { size: 15, color: '64748B' }),
                  new TextRun({
                    font: JP_FONT,
                    size: 15,
                    color: '64748B',
                    children: [PageNumber.TOTAL_PAGES],
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const filename = `${meta.filePrefix}_${formatDateStamp(exportDate)}.docx`;
  return { document, filename };
}

export async function exportCareerDataToWord(
  data: CareerPdfExportData
): Promise<string> {
  const { document, filename } = buildCareerWordDocument(data, new Date());
  const blob = await Packer.toBlob(document);
  triggerBlobDownload(blob, filename);
  return filename;
}
