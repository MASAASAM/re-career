import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';
import type { IndustryOption } from '../data/industries';
import {
  COMPANY_STATUS_OPTIONS,
  getCompanyStatusLabel,
  type TargetCompany,
} from '../data/companies';
import {
  WEIGHT_CATEGORIES,
  getWeightLabel,
  type WeightCriterion,
} from '../data/weights';
import type { SettingsScreenId } from './settingsTransfer';
import { computeThemeTokens, type ThemeTokens } from './themeColor';

export type PdfExportScope = SettingsScreenId | 'all';

export interface CareerPdfExportData {
  scope: PdfExportScope;
  themeColor: string;
  criteria: WeightCriterion[];
  weights: Record<string, number>;
  requiredCriteriaIds: string[];
  unneededCriteriaIds: string[];
  comments: Record<string, string>;
  selectedIndustry?: IndustryOption;
  selectedRoles: string[];
  isSelectionConfirmed: boolean;
  companies: TargetCompany[];
}

// Exact A4 dimensions at 96 DPI (210mm x 297mm)
const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const PAGE_WIDTH_PX = 794;
const PAGE_HEIGHT_PX = 1123;
const PAGE_PAD_X_PX = 44;
const PAGE_PAD_TOP_PX = 40;
const PAGE_PAD_BOTTOM_PX = 24;
const FOOTER_HEIGHT_PX = 34;
const BODY_WIDTH_PX = PAGE_WIDTH_PX - PAGE_PAD_X_PX * 2; // 706px
const MAX_BODY_HEIGHT_PX =
  PAGE_HEIGHT_PX - PAGE_PAD_TOP_PX - PAGE_PAD_BOTTOM_PX - FOOTER_HEIGHT_PX - 16; // 1009px safe ceiling

const FONT_STACK =
  '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Yu Gothic", "Meiryo", "Noto Sans JP", system-ui, -apple-system, sans-serif';

interface PdfBlock {
  element: HTMLElement;
  keepWithNext?: boolean;
  gapAfterPx?: number;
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

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  style: Partial<CSSStyleDeclaration> = {},
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function getScopeMeta(scope: PdfExportScope): {
  title: string;
  subtitle: string;
  filePrefix: string;
} {
  switch (scope) {
    case 'weights':
      return {
        title: '01. 自己分析・就職条件の重みづけ',
        subtitle: '希望条件の優先度（0〜10段階・必須／不要）と一言コメント',
        filePrefix: '再就職_01_条件の重みづけ',
      };
    case 'selection':
      return {
        title: '02–03. 希望する業界と職種',
        subtitle: '目指す業界と複数選択した希望職種の一覧',
        filePrefix: '再就職_02-03_業界・職種選択',
      };
    case 'companies':
      return {
        title: '04. 応募する企業の整理と面接準備',
        subtitle: '応募候補企業ごとの条件・アピールポイント・逆質問・独自項目',
        filePrefix: '再就職_04_応募企業の準備',
      };
    case 'all':
      return {
        title: '再就職キャリア整理シート（全ステップ）',
        subtitle: '条件の重みづけ・希望業界／職種・応募企業準備のまとめ',
        filePrefix: '再就職_キャリア整理シート_全体',
      };
  }
}

function createBadge(
  text: string,
  bgColor: string,
  textColor: string,
  borderColor?: string
): HTMLSpanElement {
  return el(
    'span',
    {
      display: 'inline-block',
      padding: '2px 8px',
      borderRadius: '4px',
      fontSize: '11px',
      fontWeight: '600',
      lineHeight: '1.45',
      backgroundColor: bgColor,
      color: textColor,
      border: borderColor ? `1px solid ${borderColor}` : 'none',
      wordBreak: 'break-word',
      overflowWrap: 'anywhere',
      maxWidth: '100%',
    },
    text
  );
}

function splitLongTextIntoParagraphChunks(
  text: string,
  maxCharsPerChunk = 360
): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxCharsPerChunk && normalized.split('\n').length <= 8) {
    return [normalized];
  }

  const lines = normalized.split('\n');
  const chunks: string[] = [];
  let current = '';
  let currentLineCount = 0;

  const pushCurrent = () => {
    if (current.length > 0) {
      chunks.push(current);
      current = '';
      currentLineCount = 0;
    }
  };

  for (const rawLine of lines) {
    // If a single line is extremely long without line breaks, chunk it safely
    if (rawLine.length > maxCharsPerChunk) {
      pushCurrent();
      for (let i = 0; i < rawLine.length; i += maxCharsPerChunk) {
        chunks.push(rawLine.slice(i, i + maxCharsPerChunk));
      }
      continue;
    }

    const candidateLen = current.length + (current ? 1 : 0) + rawLine.length;
    if (
      current.length > 0 &&
      (candidateLen > maxCharsPerChunk || currentLineCount >= 7)
    ) {
      pushCurrent();
    }
    current = current ? `${current}\n${rawLine}` : rawLine;
    currentLineCount += 1;
  }

  pushCurrent();
  return chunks;
}

function buildDocumentHeaderBlock(
  scope: PdfExportScope,
  tokens: ThemeTokens,
  exportDate: Date
): PdfBlock {
  const meta = getScopeMeta(scope);

  const wrapper = el('div', {
    borderTop: `4px solid ${tokens.primary}`,
    borderBottom: `1px solid ${tokens.border}`,
    paddingTop: '14px',
    paddingBottom: '14px',
  });

  const topRow = el('div', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: '16px',
  });

  const brand = el(
    'div',
    {
      fontSize: '11px',
      fontWeight: '700',
      letterSpacing: '0.04em',
      color: tokens.ink,
    },
    '再就職キャリアステップ'
  );

  const dateText = el(
    'div',
    {
      fontSize: '11px',
      color: '#475569',
      whiteSpace: 'nowrap',
    },
    `出力日：${formatDisplayDate(exportDate)}`
  );

  topRow.append(brand, dateText);

  const title = el(
    'h1',
    {
      margin: '6px 0 0 0',
      fontSize: '20px',
      fontWeight: '700',
      lineHeight: '1.35',
      color: '#0F172A',
      wordBreak: 'break-word',
    },
    meta.title
  );

  const subtitle = el(
    'p',
    {
      margin: '4px 0 0 0',
      fontSize: '12px',
      lineHeight: '1.5',
      color: '#475569',
    },
    meta.subtitle
  );

  wrapper.append(topRow, title, subtitle);

  return {
    element: wrapper,
    gapAfterPx: 16,
  };
}

function buildSectionBannerBlock(
  stepLabel: string,
  titleText: string,
  rightNote: string,
  tokens: ThemeTokens
): PdfBlock {
  const box = el('div', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '12px',
    padding: '8px 12px',
    borderRadius: '6px',
    backgroundColor: tokens.surfaceSub,
    borderLeft: `4px solid ${tokens.primary}`,
  });

  const left = el('div', {
    display: 'flex',
    alignItems: 'baseline',
    gap: '8px',
    minWidth: '0',
  });
  left.append(
    el(
      'span',
      {
        fontSize: '12px',
        fontWeight: '700',
        color: tokens.ink,
        whiteSpace: 'nowrap',
      },
      stepLabel
    ),
    el(
      'span',
      {
        fontSize: '14px',
        fontWeight: '700',
        color: '#0F172A',
      },
      titleText
    )
  );

  const right = el(
    'span',
    {
      fontSize: '11px',
      fontWeight: '600',
      color: '#475569',
      whiteSpace: 'nowrap',
    },
    rightNote
  );

  box.append(left, right);
  return {
    element: box,
    keepWithNext: true,
    gapAfterPx: 10,
  };
}

function buildWeightsBlocks(
  data: CareerPdfExportData,
  tokens: ThemeTokens,
  includeSectionBanner: boolean
): PdfBlock[] {
  const blocks: PdfBlock[] = [];
  const requiredSet = new Set(data.requiredCriteriaIds);
  const unneededSet = new Set(data.unneededCriteriaIds);

  const totalScore = data.criteria.reduce(
    (sum, item) => sum + (data.weights[item.id] ?? 0),
    0
  );
  const commentedCount = data.criteria.filter(
    (item) => (data.comments[item.id] ?? '').trim().length > 0
  ).length;

  if (includeSectionBanner) {
    blocks.push(
      buildSectionBannerBlock(
        'STEP 01',
        '自己分析・就職条件の重みづけ',
        `全 ${data.criteria.length} 項目`,
        tokens
      )
    );
  }

  // Summary card
  const summaryCard = el('div', {
    border: `1px solid ${tokens.border}`,
    borderRadius: '8px',
    backgroundColor: tokens.surfaceSoft,
    padding: '12px 14px',
  });

  const statsGrid = el('div', {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gap: '8px',
  });

  const statsItems = [
    { label: '評価項目数', value: `${data.criteria.length} 項目` },
    { label: '必須条件（10固定）', value: `${data.requiredCriteriaIds.length} 件` },
    { label: '不要条件（0固定）', value: `${data.unneededCriteriaIds.length} 件` },
    { label: '一言コメント記入', value: `${commentedCount} 件` },
  ];

  for (const stat of statsItems) {
    const cell = el('div', {
      backgroundColor: '#FFFFFF',
      border: `1px solid ${tokens.borderSubtle}`,
      borderRadius: '6px',
      padding: '8px 10px',
    });
    cell.append(
      el('div', { fontSize: '10px', color: '#64748B', fontWeight: '600' }, stat.label),
      el(
        'div',
        {
          marginTop: '2px',
          fontSize: '14px',
          fontWeight: '700',
          color: '#0F172A',
        },
        stat.value
      )
    );
    statsGrid.append(cell);
  }
  summaryCard.append(statsGrid);

  const requiredItems = data.criteria.filter((c) => requiredSet.has(c.id));
  if (requiredItems.length > 0) {
    const reqWrap = el('div', { marginTop: '10px' });
    reqWrap.append(
      el(
        'div',
        {
          fontSize: '11px',
          fontWeight: '700',
          color: tokens.ink,
          marginBottom: '5px',
        },
        '絶対に外せない必須条件'
      )
    );
    const chipRow = el('div', {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '5px',
    });
    for (const item of requiredItems) {
      chipRow.append(createBadge(item.label, tokens.primary, tokens.onPrimary));
    }
    reqWrap.append(chipRow);
    summaryCard.append(reqWrap);
  }

  const unneededItems = data.criteria.filter((c) => unneededSet.has(c.id));
  if (unneededItems.length > 0) {
    const unneededWrap = el('div', { marginTop: '10px' });
    unneededWrap.append(
      el(
        'div',
        {
          fontSize: '11px',
          fontWeight: '700',
          color: '#475569',
          marginBottom: '5px',
        },
        '不要（必要としない）条件'
      )
    );
    const chipRow = el('div', {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '5px',
    });
    for (const item of unneededItems) {
      chipRow.append(createBadge(item.label, '#E2E8F0', '#334155'));
    }
    unneededWrap.append(chipRow);
    summaryCard.append(unneededWrap);
  }

  // Top 4 categories bar summary
  const categoryStats = WEIGHT_CATEGORIES.map((category) => {
    const items = data.criteria.filter((c) => c.categoryId === category.id);
    if (items.length === 0) return null;
    const sum = items.reduce((acc, c) => acc + (data.weights[c.id] ?? 0), 0);
    return {
      category,
      items,
      average: sum / items.length,
      share: totalScore > 0 ? Math.round((sum / totalScore) * 1000) / 10 : 0,
    };
  }).filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const topCategories = [...categoryStats]
    .sort((a, b) => b.average - a.average)
    .slice(0, 4);

  if (topCategories.length > 0) {
    const catWrap = el('div', {
      marginTop: '10px',
      paddingTop: '8px',
      borderTop: `1px solid ${tokens.borderSubtle}`,
    });
    catWrap.append(
      el(
        'div',
        {
          fontSize: '11px',
          fontWeight: '700',
          color: '#334155',
          marginBottom: '5px',
        },
        '重視しているカテゴリ上位'
      )
    );
    const catGrid = el('div', {
      display: 'grid',
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
      gap: '6px 14px',
    });
    for (const entry of topCategories) {
      const row = el('div', {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        fontSize: '11px',
        color: '#1E293B',
      });
      row.append(
        el('span', { fontWeight: '600' }, entry.category.label),
        el(
          'span',
          { color: tokens.ink, fontWeight: '700', whiteSpace: 'nowrap' },
          `平均 ${entry.average.toFixed(1)} / 10`
        )
      );
      catGrid.append(row);
    }
    catWrap.append(catGrid);
    summaryCard.append(catWrap);
  }

  blocks.push({
    element: summaryCard,
    gapAfterPx: 14,
  });

  // Category groups & atomic criterion rows
  for (const group of categoryStats) {
    const catHeader = el('div', {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: '12px',
      padding: '6px 10px',
      backgroundColor: tokens.surfaceSub,
      borderBottom: `1.5px solid ${tokens.primary}`,
      borderRadius: '4px 4px 0 0',
    });
    catHeader.append(
      el(
        'div',
        {
          fontSize: '12px',
          fontWeight: '700',
          color: '#0F172A',
        },
        `${group.category.label}（${group.items.length}項目）`
      ),
      el(
        'div',
        {
          fontSize: '11px',
          fontWeight: '600',
          color: tokens.ink,
          whiteSpace: 'nowrap',
        },
        `平均 ${group.average.toFixed(1)} · 構成比 ${group.share.toFixed(1)}%`
      )
    );

    blocks.push({
      element: catHeader,
      keepWithNext: true,
      gapAfterPx: 0,
    });

    group.items.forEach((criterion, idx) => {
      const score = data.weights[criterion.id] ?? 0;
      const isRequired = requiredSet.has(criterion.id);
      const isUnneeded = !isRequired && unneededSet.has(criterion.id);
      const commentText = (data.comments[criterion.id] ?? '').trim();
      const isLast = idx === group.items.length - 1;

      const rowCard = el('div', {
        borderLeft: `1px solid ${tokens.border}`,
        borderRight: `1px solid ${tokens.border}`,
        borderBottom: `1px solid ${tokens.border}`,
        borderRadius: isLast ? '0 0 6px 6px' : '0',
        backgroundColor: isRequired
          ? tokens.surfaceSoft
          : isUnneeded
            ? '#F8FAFC'
            : '#FFFFFF',
        padding: '8px 12px',
      });

      const topLine = el('div', {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '14px',
      });

      const leftCol = el('div', {
        flex: '1 1 0%',
        minWidth: '0',
      });

      const labelRow = el('div', {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '6px',
      });
      labelRow.append(
        el(
          'span',
          {
            fontSize: '12px',
            fontWeight: '700',
            color: isUnneeded ? '#64748B' : '#0F172A',
            wordBreak: 'break-word',
          },
          criterion.label
        )
      );

      if (isRequired) {
        labelRow.append(createBadge('必須', tokens.primary, tokens.onPrimary));
      } else if (isUnneeded) {
        labelRow.append(createBadge('不要', '#CBD5E1', '#334155'));
      }
      if (criterion.isCustom) {
        labelRow.append(
          createBadge('独自項目', '#FFFFFF', tokens.ink, tokens.borderControl)
        );
      }

      leftCol.append(labelRow);

      if (criterion.description) {
        leftCol.append(
          el(
            'div',
            {
              marginTop: '2px',
              fontSize: '10.5px',
              lineHeight: '1.45',
              color: '#64748B',
              wordBreak: 'break-word',
            },
            criterion.description
          )
        );
      }

      const rightCol = el('div', {
        width: '156px',
        flexShrink: '0',
      });

      const scoreRow = el('div', {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: '6px',
      });
      scoreRow.append(
        el(
          'span',
          {
            fontSize: '10.5px',
            fontWeight: '600',
            color: isRequired ? tokens.ink : '#475569',
          },
          isRequired ? '必須（最優先）' : isUnneeded ? '不要' : getWeightLabel(score)
        ),
        el(
          'span',
          {
            fontSize: '12px',
            fontWeight: '700',
            color: isUnneeded ? '#64748B' : '#0F172A',
            whiteSpace: 'nowrap',
          },
          `${score} / 10`
        )
      );

      const barTrack = el('div', {
        marginTop: '4px',
        height: '6px',
        width: '100%',
        borderRadius: '999px',
        backgroundColor: tokens.sliderTrack,
        overflow: 'hidden',
      });
      const barFill = el('div', {
        height: '100%',
        width: `${Math.max(0, Math.min(10, score)) * 10}%`,
        borderRadius: '999px',
        backgroundColor: isUnneeded ? '#94A3B8' : tokens.primary,
      });
      barTrack.append(barFill);
      rightCol.append(scoreRow, barTrack);

      topLine.append(leftCol, rightCol);
      rowCard.append(topLine);

      if (commentText) {
        const commentBox = el('div', {
          marginTop: '6px',
          padding: '5px 8px',
          borderRadius: '4px',
          backgroundColor: '#FFFFFF',
          border: `1px solid ${tokens.borderSubtle}`,
          fontSize: '11px',
          lineHeight: '1.5',
          color: '#1E293B',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          overflowWrap: 'anywhere',
        });
        commentBox.append(
          el(
            'span',
            { fontWeight: '700', color: tokens.ink, marginRight: '6px' },
            'コメント:'
          ),
          el('span', {}, commentText)
        );
        rowCard.append(commentBox);
      }

      blocks.push({
        element: rowCard,
        gapAfterPx: isLast ? 12 : 0,
      });
    });
  }

  return blocks;
}

function buildSelectionBlocks(
  data: CareerPdfExportData,
  tokens: ThemeTokens,
  includeSectionBanner: boolean
): PdfBlock[] {
  const blocks: PdfBlock[] = [];

  if (includeSectionBanner) {
    blocks.push(
      buildSectionBannerBlock(
        'STEP 02–03',
        '希望する業界と職種',
        data.selectedIndustry
          ? `職種 ${data.selectedRoles.length} 件選択`
          : '未選択',
        tokens
      )
    );
  }

  // Industry block
  const industryCard = el('div', {
    border: `1px solid ${tokens.border}`,
    borderRadius: '8px',
    backgroundColor: '#FFFFFF',
    padding: '14px 16px',
  });

  const industryHead = el('div', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '10px',
  });
  industryHead.append(
    el(
      'div',
      { fontSize: '11px', fontWeight: '700', color: tokens.ink },
      '02. 希望する業界'
    ),
    createBadge(
      data.isSelectionConfirmed ? '設定確定済み' : '検討中',
      data.isSelectionConfirmed ? tokens.primary : tokens.surfaceSub,
      data.isSelectionConfirmed ? tokens.onPrimary : tokens.ink
    )
  );
  industryCard.append(industryHead);

  if (data.selectedIndustry) {
    industryCard.append(
      el(
        'div',
        {
          marginTop: '6px',
          fontSize: '16px',
          fontWeight: '700',
          color: '#0F172A',
          wordBreak: 'break-word',
        },
        data.selectedIndustry.name
      ),
      el(
        'p',
        {
          margin: '4px 0 0 0',
          fontSize: '12px',
          lineHeight: '1.6',
          color: '#475569',
          wordBreak: 'break-word',
        },
        data.selectedIndustry.description
      )
    );
  } else {
    industryCard.append(
      el(
        'p',
        {
          margin: '8px 0 0 0',
          fontSize: '12px',
          color: '#64748B',
        },
        '希望する業界はまだ選択されていません。'
      )
    );
  }

  blocks.push({
    element: industryCard,
    gapAfterPx: 12,
  });

  // Roles block
  const rolesCard = el('div', {
    border: `1px solid ${tokens.border}`,
    borderRadius: '8px',
    backgroundColor: '#FFFFFF',
    padding: '14px 16px',
  });
  rolesCard.append(
    el(
      'div',
      {
        fontSize: '11px',
        fontWeight: '700',
        color: tokens.ink,
        marginBottom: '8px',
      },
      `03. 希望する職種（${data.selectedRoles.length} 件）`
    )
  );

  if (data.selectedRoles.length > 0) {
    const tagWrap = el('div', {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '6px',
    });
    for (const role of data.selectedRoles) {
      tagWrap.append(
        createBadge(role, tokens.surfaceSoft, '#0F172A', tokens.borderControl)
      );
    }
    rolesCard.append(tagWrap);
  } else {
    rolesCard.append(
      el(
        'p',
        { margin: '0', fontSize: '12px', color: '#64748B' },
        '希望する職種はまだ選択されていません。'
      )
    );
  }

  blocks.push({
    element: rolesCard,
    gapAfterPx: 16,
  });

  return blocks;
}

function buildCompanyFieldBlocks(
  label: string,
  value: string,
  tokens: ThemeTokens,
  isLastFieldInCompany: boolean
): PdfBlock[] {
  const chunks = splitLongTextIntoParagraphChunks(value, 360);
  if (chunks.length === 0) return [];

  return chunks.map((chunk, chunkIdx) => {
    const isFirstChunk = chunkIdx === 0;
    const isLastChunk = chunkIdx === chunks.length - 1;
    const isBottomEdge = isLastFieldInCompany && isLastChunk;

    const fieldBox = el('div', {
      borderLeft: `1px solid ${tokens.border}`,
      borderRight: `1px solid ${tokens.border}`,
      borderBottom: isLastChunk
        ? `1px solid ${tokens.border}`
        : `1px dashed ${tokens.borderSubtle}`,
      borderRadius: isBottomEdge ? '0 0 8px 8px' : '0',
      backgroundColor: '#FFFFFF',
      padding: isFirstChunk ? '9px 14px' : '6px 14px 9px 14px',
    });

    if (isFirstChunk) {
      fieldBox.append(
        el(
          'div',
          {
            fontSize: '11px',
            fontWeight: '700',
            color: tokens.ink,
            marginBottom: '4px',
            wordBreak: 'break-word',
          },
          label
        )
      );
    } else {
      fieldBox.append(
        el(
          'div',
          {
            fontSize: '10px',
            fontWeight: '600',
            color: '#64748B',
            marginBottom: '3px',
          },
          `${label}（続き）`
        )
      );
    }

    fieldBox.append(
      el(
        'div',
        {
          fontSize: '12px',
          lineHeight: '1.6',
          color: '#1E293B',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          overflowWrap: 'anywhere',
        },
        chunk
      )
    );

    return {
      element: fieldBox,
      gapAfterPx: isBottomEdge ? 14 : 0,
    };
  });
}

function buildCompaniesBlocks(
  data: CareerPdfExportData,
  tokens: ThemeTokens,
  includeSectionBanner: boolean
): PdfBlock[] {
  const blocks: PdfBlock[] = [];

  if (includeSectionBanner) {
    blocks.push(
      buildSectionBannerBlock(
        'STEP 04',
        '応募する企業の整理と面接準備',
        `全 ${data.companies.length} 社`,
        tokens
      )
    );
  }

  // Status overview strip
  const statusCard = el('div', {
    border: `1px solid ${tokens.border}`,
    borderRadius: '8px',
    backgroundColor: tokens.surfaceSoft,
    padding: '10px 14px',
  });
  const statusGrid = el('div', {
    display: 'grid',
    gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
    gap: '8px',
  });

  const statusCells = [
    { label: '登録企業数', count: data.companies.length },
    ...COMPANY_STATUS_OPTIONS.map((opt) => ({
      label: opt.label,
      count: data.companies.filter((c) => c.status === opt.id).length,
    })),
  ];

  for (const item of statusCells) {
    const cell = el('div', {
      backgroundColor: '#FFFFFF',
      border: `1px solid ${tokens.borderSubtle}`,
      borderRadius: '6px',
      padding: '6px 8px',
      textAlign: 'center',
    });
    cell.append(
      el('div', { fontSize: '10px', color: '#64748B', fontWeight: '600' }, item.label),
      el(
        'div',
        {
          marginTop: '2px',
          fontSize: '14px',
          fontWeight: '700',
          color: '#0F172A',
        },
        `${item.count} 社`
      )
    );
    statusGrid.append(cell);
  }
  statusCard.append(statusGrid);
  blocks.push({ element: statusCard, gapAfterPx: 14 });

  if (data.companies.length === 0) {
    const emptyBox = el(
      'div',
      {
        border: `1px solid ${tokens.border}`,
        borderRadius: '8px',
        padding: '20px',
        textAlign: 'center',
        fontSize: '12px',
        color: '#64748B',
        backgroundColor: '#FFFFFF',
      },
      '応募候補の企業はまだ登録されていません。'
    );
    blocks.push({ element: emptyBox, gapAfterPx: 14 });
    return blocks;
  }

  data.companies.forEach((company, index) => {
    const fields: Array<{ label: string; value: string }> = [];
    if (company.conditions.trim()) {
      fields.push({ label: '条件・求人メモ', value: company.conditions });
    }
    if (company.appealPoints.trim()) {
      fields.push({
        label: 'どこにアピールするか（強み・志望動機）',
        value: company.appealPoints,
      });
    }
    if (company.questionsToAsk.trim()) {
      fields.push({
        label: '面接で聞きたいこと（逆質問）',
        value: company.questionsToAsk,
      });
    }
    for (const customField of company.customFields) {
      const label = customField.label.trim();
      const val = customField.value.trim();
      if (label || val) {
        fields.push({
          label: label || '独自項目',
          value: val || '（未入力）',
        });
      }
    }

    const hasFields = fields.length > 0;

    // Company Header Block
    const headerCard = el('div', {
      border: `1px solid ${tokens.border}`,
      borderRadius: hasFields ? '8px 8px 0 0' : '8px',
      backgroundColor: tokens.surfaceSub,
      padding: '11px 14px',
    });

    const titleRow = el('div', {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: '10px',
    });

    const nameGroup = el('div', {
      display: 'flex',
      alignItems: 'baseline',
      gap: '8px',
      minWidth: '0',
      flex: '1 1 0%',
    });
    nameGroup.append(
      el(
        'span',
        {
          fontSize: '11px',
          fontWeight: '700',
          color: tokens.ink,
          whiteSpace: 'nowrap',
        },
        `企業 ${String(index + 1).padStart(2, '0')}`
      ),
      el(
        'span',
        {
          fontSize: '14px',
          fontWeight: '700',
          color: '#0F172A',
          wordBreak: 'break-word',
          overflowWrap: 'anywhere',
        },
        company.name.trim() || '（企業名未入力）'
      )
    );

    const statusBadge = createBadge(
      getCompanyStatusLabel(company.status),
      tokens.primary,
      tokens.onPrimary
    );
    statusBadge.style.flexShrink = '0';

    titleRow.append(nameGroup, statusBadge);
    headerCard.append(titleRow);

    const metaList = el('div', {
      marginTop: '6px',
      display: 'flex',
      flexDirection: 'column',
      gap: '3px',
      fontSize: '11.5px',
      color: '#334155',
    });

    const roleLine = el('div', {
      wordBreak: 'break-word',
      overflowWrap: 'anywhere',
    });
    roleLine.append(
      el('span', { fontWeight: '700', color: '#475569' }, '希望職種：'),
      el('span', {}, company.desiredRole.trim() || '未設定')
    );
    metaList.append(roleLine);

    if (company.url.trim()) {
      const urlLine = el('div', {
        wordBreak: 'break-all',
        overflowWrap: 'anywhere',
      });
      urlLine.append(
        el('span', { fontWeight: '700', color: '#475569' }, 'URL：'),
        el('span', { color: tokens.ink }, company.url.trim())
      );
      metaList.append(urlLine);
    }

    headerCard.append(metaList);

    blocks.push({
      element: headerCard,
      keepWithNext: hasFields,
      gapAfterPx: hasFields ? 0 : 14,
    });

    fields.forEach((field, fieldIdx) => {
      const isLast = fieldIdx === fields.length - 1;
      blocks.push(
        ...buildCompanyFieldBlocks(field.label, field.value, tokens, isLast)
      );
    });
  });

  return blocks;
}

function createA4PageElement(
  pageNumber: number,
  totalPages: number,
  footerTitle: string,
  tokens: ThemeTokens
): { pageEl: HTMLDivElement; bodyEl: HTMLDivElement } {
  const pageEl = el('div', {
    position: 'relative',
    width: `${PAGE_WIDTH_PX}px`,
    height: `${PAGE_HEIGHT_PX}px`,
    backgroundColor: '#FFFFFF',
    color: '#0F172A',
    fontFamily: FONT_STACK,
    boxSizing: 'border-box',
    padding: `${PAGE_PAD_TOP_PX}px ${PAGE_PAD_X_PX}px ${PAGE_PAD_BOTTOM_PX}px ${PAGE_PAD_X_PX}px`,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    overflow: 'hidden',
  });

  const bodyEl = el('div', {
    width: `${BODY_WIDTH_PX}px`,
    boxSizing: 'border-box',
  });

  const footerEl = el('div', {
    height: `${FOOTER_HEIGHT_PX}px`,
    borderTop: `1px solid ${tokens.borderSubtle}`,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontSize: '10px',
    color: '#64748B',
    paddingTop: '6px',
    boxSizing: 'border-box',
    flexShrink: '0',
  });

  footerEl.append(
    el('span', {}, `再就職キャリアステップ — ${footerTitle}`),
    el('span', { fontWeight: '600' }, `${pageNumber} / ${totalPages}`)
  );

  pageEl.append(bodyEl, footerEl);
  return { pageEl, bodyEl };
}

function paginateBlocks(
  blocks: PdfBlock[],
  measureHost: HTMLElement
): PdfBlock[][] {
  // Measure exact rendered heights in the live DOM at the exact print body width
  const measuredHeights: number[] = [];

  for (const block of blocks) {
    block.element.style.boxSizing = 'border-box';
    block.element.style.width = '100%';
    measureHost.appendChild(block.element);
  }

  for (const block of blocks) {
    const rect = block.element.getBoundingClientRect();
    measuredHeights.push(Math.ceil(rect.height));
  }

  // Detach blocks from measure host before moving into final A4 pages
  measureHost.replaceChildren();

  const pages: PdfBlock[][] = [];
  let currentPage: PdfBlock[] = [];
  let currentHeight = 0;

  const startNewPage = () => {
    if (currentPage.length > 0) {
      pages.push(currentPage);
      currentPage = [];
      currentHeight = 0;
    }
  };

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const blockH = measuredHeights[i];
    const gapAfter = block.gapAfterPx ?? 0;

    // Prevent orphan headings: ensure keepWithNext blocks fit together with the following block
    let requiredHeight = blockH;
    if (block.keepWithNext && i + 1 < blocks.length) {
      requiredHeight += gapAfter + measuredHeights[i + 1];
    }

    if (
      currentPage.length > 0 &&
      currentHeight + requiredHeight > MAX_BODY_HEIGHT_PX
    ) {
      startNewPage();
    }

    currentPage.push(block);
    currentHeight += blockH + gapAfter;
  }

  if (currentPage.length > 0) {
    pages.push(currentPage);
  }

  return pages;
}

export async function exportCareerDataToA4Pdf(
  data: CareerPdfExportData
): Promise<string> {
  const tokens = computeThemeTokens(data.themeColor);
  const now = new Date();
  const meta = getScopeMeta(data.scope);

  const blocks: PdfBlock[] = [
    buildDocumentHeaderBlock(data.scope, tokens, now),
  ];

  if (data.scope === 'weights' || data.scope === 'all') {
    blocks.push(
      ...buildWeightsBlocks(data, tokens, data.scope === 'all')
    );
  }
  if (data.scope === 'selection' || data.scope === 'all') {
    blocks.push(
      ...buildSelectionBlocks(data, tokens, data.scope === 'all')
    );
  }
  if (data.scope === 'companies' || data.scope === 'all') {
    blocks.push(
      ...buildCompaniesBlocks(data, tokens, data.scope === 'all')
    );
  }

  // Off-screen sandbox host; inner page elements stay at static (0,0) so html-to-image captures cleanly
  const sandbox = el('div', {
    position: 'fixed',
    left: '-12000px',
    top: '0',
    width: `${PAGE_WIDTH_PX}px`,
    pointerEvents: 'none',
    zIndex: '-1',
    opacity: '1',
    fontFamily: FONT_STACK,
  });

  const measureHost = el('div', {
    width: `${BODY_WIDTH_PX}px`,
    boxSizing: 'border-box',
  });
  sandbox.appendChild(measureHost);
  document.body.appendChild(sandbox);

  try {
    const paginatedBlocks = paginateBlocks(blocks, measureHost);
    const totalPages = Math.max(1, paginatedBlocks.length);

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    for (let pageIdx = 0; pageIdx < paginatedBlocks.length; pageIdx += 1) {
      const pageBlocks = paginatedBlocks[pageIdx];
      const { pageEl, bodyEl } = createA4PageElement(
        pageIdx + 1,
        totalPages,
        meta.title,
        tokens
      );

      pageBlocks.forEach((block, blockIdx) => {
        const isFirstOnPage = blockIdx === 0;
        const isLastOnPage = blockIdx === pageBlocks.length - 1;
        if (
          isFirstOnPage &&
          block.element.style.borderLeft &&
          !block.element.style.borderTop
        ) {
          block.element.style.borderTop = `1px solid ${tokens.border}`;
          block.element.style.borderTopLeftRadius = '6px';
          block.element.style.borderTopRightRadius = '6px';
        }
        if (
          isLastOnPage &&
          block.element.style.borderLeft &&
          (!block.element.style.borderBottom ||
            block.element.style.borderBottom.includes('dashed'))
        ) {
          block.element.style.borderBottom = `1px solid ${tokens.border}`;
          block.element.style.borderBottomLeftRadius = '6px';
          block.element.style.borderBottomRightRadius = '6px';
        }
        block.element.style.marginBottom = isLastOnPage
          ? '0px'
          : `${block.gapAfterPx ?? 0}px`;
        bodyEl.appendChild(block.element);
      });

      sandbox.appendChild(pageEl);

      // Final belt-and-suspenders guard: if a single indivisible block is taller than body ceiling,
      // gently scale bodyEl inside the page so zero content is ever clipped.
      const renderedBodyHeight = bodyEl.getBoundingClientRect().height;
      if (renderedBodyHeight > MAX_BODY_HEIGHT_PX) {
        const scale = MAX_BODY_HEIGHT_PX / renderedBodyHeight;
        bodyEl.style.transformOrigin = 'top left';
        bodyEl.style.transform = `scale(${scale.toFixed(4)})`;
      }

      const canvas = await toCanvas(pageEl, {
        width: PAGE_WIDTH_PX,
        height: PAGE_HEIGHT_PX,
        pixelRatio: 2,
        backgroundColor: '#FFFFFF',
        cacheBust: true,
        skipFonts: true,
      });

      sandbox.removeChild(pageEl);

      if (pageIdx > 0) {
        pdf.addPage();
      }

      const imgData = canvas.toDataURL('image/png');
      pdf.addImage(
        imgData,
        'PNG',
        0,
        0,
        A4_WIDTH_MM,
        A4_HEIGHT_MM,
        undefined,
        'FAST'
      );
    }

    const filename = `${meta.filePrefix}_${formatDateStamp(now)}.pdf`;
    pdf.save(filename);
    return filename;
  } finally {
    sandbox.remove();
  }
}
