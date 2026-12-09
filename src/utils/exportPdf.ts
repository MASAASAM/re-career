import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';
import type { IndustryOption } from '../data/industries';
import {
  COMPANY_STATUS_OPTIONS,
  formatAttachmentBytes,
  getCompanyCompletionCount,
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

export type PdfExportScope = SettingsScreenId | 'weights-summary' | 'all';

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
        subtitle: '自己分析サマリー・条件の重みづけ・希望業界／職種・応募企業準備のまとめ',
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

function buildSelfAnalysisSummaryBlocks(
  data: CareerPdfExportData,
  tokens: ThemeTokens,
  options: {
    includeSelectedIndustry: boolean;
    rankingLimit: number;
    hasDetailedListBelow: boolean;
  }
): PdfBlock[] {
  const blocks: PdfBlock[] = [];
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
      average: sum / items.length,
      share: totalScore > 0 ? Math.round((sum / totalScore) * 1000) / 10 : 0,
    };
  })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => b.average - a.average);

  // Banner: 自己分析サマリー
  blocks.push(
    buildSectionBannerBlock(
      'SUMMARY',
      '自己分析サマリー',
      `合計 ${totalScore > 0 ? '100%' : '0%'} · 有効 ${activeCount} / ${data.criteria.length} 項目`,
      tokens
    )
  );

  // 4-cell key metrics
  const statsCard = el('div', {
    border: `1px solid ${tokens.border}`,
    borderRadius: '8px',
    backgroundColor: tokens.surfaceSoft,
    padding: '10px 12px',
  });
  const statsGrid = el('div', {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gap: '8px',
  });
  const statsItems = [
    { label: '評価項目数', value: `${data.criteria.length} 項目` },
    { label: '必須条件（10固定）', value: `${requiredItems.length} 件` },
    { label: '不要条件（0固定）', value: `${unneededItems.length} 件` },
    { label: '一言コメント記入', value: `${commentedCount} 件` },
  ];
  for (const stat of statsItems) {
    const cell = el('div', {
      backgroundColor: '#FFFFFF',
      border: `1px solid ${tokens.borderSubtle}`,
      borderRadius: '6px',
      padding: '7px 9px',
    });
    cell.append(
      el('div', { fontSize: '10px', color: '#64748B', fontWeight: '600' }, stat.label),
      el(
        'div',
        { marginTop: '2px', fontSize: '14px', fontWeight: '700', color: '#0F172A' },
        stat.value
      )
    );
    statsGrid.append(cell);
  }
  statsCard.append(statsGrid);
  blocks.push({ element: statsCard, gapAfterPx: 10 });

  // 1. 必須条件（絶対に外せない項目） with full comments
  const reqHeader = el('div', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '6px 12px',
    backgroundColor: '#FFF1F2',
    border: '1px solid #FECDD3',
    borderRadius: requiredItems.length > 0 ? '6px 6px 0 0' : '6px',
  });
  reqHeader.append(
    el(
      'span',
      { fontSize: '11.5px', fontWeight: '700', color: '#9F1239' },
      '必須条件（絶対に外せない項目）'
    ),
    el(
      'span',
      { fontSize: '11px', fontWeight: '600', color: '#881337' },
      `${requiredItems.length} 件`
    )
  );

  if (requiredItems.length === 0) {
    const reqEmptyCard = el('div', {
      border: `1px solid ${tokens.border}`,
      borderRadius: '6px',
      backgroundColor: '#FFFFFF',
      padding: '8px 12px',
    });
    const headRow = el('div', {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
    });
    headRow.append(
      el(
        'span',
        { fontSize: '11.5px', fontWeight: '700', color: '#9F1239' },
        '必須条件（絶対に外せない項目）'
      ),
      el('span', { fontSize: '11px', color: '#64748B' }, '0 件')
    );
    reqEmptyCard.append(
      headRow,
      el(
        'div',
        { marginTop: '4px', fontSize: '11px', color: '#64748B' },
        '未設定（譲れない条件に「必須」をチェックするとここに集約されます）'
      )
    );
    blocks.push({ element: reqEmptyCard, gapAfterPx: 10 });
  } else {
    blocks.push({ element: reqHeader, keepWithNext: true, gapAfterPx: 0 });
    requiredItems.forEach((item, idx) => {
      const isLast = idx === requiredItems.length - 1;
      const row = el('div', {
        borderLeft: '1px solid #FECDD3',
        borderRight: '1px solid #FECDD3',
        borderBottom: '1px solid #FECDD3',
        borderRadius: isLast ? '0 0 6px 6px' : '0',
        backgroundColor: '#FFFFFF',
        padding: '7px 12px',
      });
      const top = el('div', {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: '10px',
      });
      top.append(
        el(
          'span',
          {
            fontSize: '12px',
            fontWeight: '700',
            color: '#881337',
            wordBreak: 'break-word',
          },
          item.label
        ),
        el(
          'span',
          { fontSize: '11px', fontWeight: '600', color: '#9F1239', whiteSpace: 'nowrap' },
          `必須 · ${item.percentage.toFixed(1)}%`
        )
      );
      row.append(top);
      if (item.comment) {
        row.append(
          el(
            'div',
            {
              marginTop: '3px',
              fontSize: '11px',
              lineHeight: '1.5',
              color: '#475569',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              overflowWrap: 'anywhere',
            },
            item.comment
          )
        );
      }
      blocks.push({ element: row, gapAfterPx: isLast ? 10 : 0 });
    });
  }

  // 2. 不要条件（必要としない項目） with full comments
  if (unneededItems.length > 0) {
    const unneededHeader = el('div', {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      padding: '6px 12px',
      backgroundColor: '#F1F5F9',
      border: '1px solid #CBD5E1',
      borderRadius: '6px 6px 0 0',
    });
    unneededHeader.append(
      el(
        'span',
        { fontSize: '11.5px', fontWeight: '700', color: '#334155' },
        '不要条件（必要としない項目）'
      ),
      el(
        'span',
        { fontSize: '11px', fontWeight: '600', color: '#475569' },
        `${unneededItems.length} 件`
      )
    );
    blocks.push({ element: unneededHeader, keepWithNext: true, gapAfterPx: 0 });

    unneededItems.forEach((item, idx) => {
      const isLast = idx === unneededItems.length - 1;
      const row = el('div', {
        borderLeft: '1px solid #CBD5E1',
        borderRight: '1px solid #CBD5E1',
        borderBottom: '1px solid #CBD5E1',
        borderRadius: isLast ? '0 0 6px 6px' : '0',
        backgroundColor: '#FFFFFF',
        padding: '6px 12px',
      });
      row.append(
        el(
          'div',
          {
            fontSize: '11.5px',
            fontWeight: '600',
            color: '#334155',
            wordBreak: 'break-word',
          },
          item.label
        )
      );
      if (item.comment) {
        row.append(
          el(
            'div',
            {
              marginTop: '2px',
              fontSize: '11px',
              lineHeight: '1.5',
              color: '#64748B',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              overflowWrap: 'anywhere',
            },
            item.comment
          )
        );
      }
      blocks.push({ element: row, gapAfterPx: isLast ? 10 : 0 });
    });
  }

  // 3. カテゴリ別の重視傾向（平均スコア順・全カテゴリ）
  const trendHeader = el('div', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '6px 12px',
    backgroundColor: tokens.surfaceSub,
    border: `1px solid ${tokens.border}`,
    borderRadius: '6px 6px 0 0',
  });
  trendHeader.append(
    el(
      'span',
      { fontSize: '11.5px', fontWeight: '700', color: '#0F172A' },
      'カテゴリ別の重視傾向'
    ),
    el('span', { fontSize: '10.5px', color: '#475569' }, '平均スコア順')
  );
  blocks.push({ element: trendHeader, keepWithNext: true, gapAfterPx: 0 });

  if (totalScore === 0) {
    const emptyTrend = el(
      'div',
      {
        borderLeft: `1px solid ${tokens.border}`,
        borderRight: `1px solid ${tokens.border}`,
        borderBottom: `1px solid ${tokens.border}`,
        borderRadius: '0 0 6px 6px',
        backgroundColor: '#FFFFFF',
        padding: '10px 12px',
        fontSize: '11px',
        color: '#64748B',
      },
      '各項目に重みをつけると、価値観の傾向が表示されます。'
    );
    blocks.push({ element: emptyTrend, gapAfterPx: 10 });
  } else {
    categoryBreakdown.forEach((entry, idx) => {
      const isLast = idx === categoryBreakdown.length - 1;
      const row = el('div', {
        borderLeft: `1px solid ${tokens.border}`,
        borderRight: `1px solid ${tokens.border}`,
        borderBottom: `1px solid ${tokens.border}`,
        borderRadius: isLast ? '0 0 6px 6px' : '0',
        backgroundColor: '#FFFFFF',
        padding: '7px 12px',
      });
      const labelLine = el('div', {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: '10px',
        fontSize: '11.5px',
      });
      labelLine.append(
        el('span', { fontWeight: '600', color: '#0F172A' }, entry.category.label),
        el(
          'span',
          { color: '#475569', whiteSpace: 'nowrap', fontSize: '11px' },
          `平均 ${entry.average.toFixed(1)} · ${entry.share.toFixed(1)}%`
        )
      );
      const track = el('div', {
        marginTop: '4px',
        height: '6px',
        width: '100%',
        borderRadius: '999px',
        backgroundColor: tokens.sliderTrack,
        overflow: 'hidden',
      });
      track.append(
        el('div', {
          height: '100%',
          width: `${Math.min(100, (entry.average / 10) * 100)}%`,
          borderRadius: '999px',
          backgroundColor: tokens.primary,
        })
      );
      row.append(labelLine, track);
      blocks.push({ element: row, gapAfterPx: isLast ? 10 : 0 });
    });
  }

  // 4. 個別項目の優先度ランキング
  const effectiveLimit = Math.max(options.rankingLimit, requiredItems.length);
  const displayedRankings = rankedCriteria.slice(0, effectiveLimit);

  const rankHeader = el('div', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '6px 12px',
    backgroundColor: tokens.surfaceSub,
    border: `1px solid ${tokens.border}`,
    borderRadius: '6px 6px 0 0',
  });
  rankHeader.append(
    el(
      'span',
      { fontSize: '11.5px', fontWeight: '700', color: '#0F172A' },
      `個別項目の優先度ランキング（上位 ${displayedRankings.length} 件）`
    ),
    el(
      'span',
      { fontSize: '10.5px', color: '#475569' },
      `有効 ${activeCount} / ${data.criteria.length} · コメント ${commentedCount} 件`
    )
  );
  blocks.push({ element: rankHeader, keepWithNext: true, gapAfterPx: 0 });

  if (totalScore === 0) {
    const emptyRank = el(
      'div',
      {
        borderLeft: `1px solid ${tokens.border}`,
        borderRight: `1px solid ${tokens.border}`,
        borderBottom: `1px solid ${tokens.border}`,
        borderRadius: '0 0 6px 6px',
        backgroundColor: '#FFFFFF',
        padding: '10px 12px',
        fontSize: '11px',
        color: '#64748B',
      },
      'いずれかの項目を 1 以上に設定すると、優先順位が表示されます。'
    );
    blocks.push({ element: emptyRank, gapAfterPx: 12 });
  } else {
    const hasFooterNote =
      options.hasDetailedListBelow &&
      rankedCriteria.length > displayedRankings.length;

    displayedRankings.forEach((item, idx) => {
      const isLast = idx === displayedRankings.length - 1 && !hasFooterNote;
      const row = el('div', {
        borderLeft: `1px solid ${tokens.border}`,
        borderRight: `1px solid ${tokens.border}`,
        borderBottom: `1px solid ${tokens.border}`,
        borderRadius: isLast ? '0 0 6px 6px' : '0',
        backgroundColor: item.isRequired ? '#FFF8F8' : '#FFFFFF',
        padding: '6px 12px',
      });
      const line = el('div', {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: '10px',
        fontSize: '11.5px',
      });
      const left = el('div', {
        flex: '1 1 0%',
        minWidth: '0',
        wordBreak: 'break-word',
        color: item.isUnneeded ? '#64748B' : '#0F172A',
        fontWeight: '600',
      });
      left.append(
        el('span', { color: '#64748B', marginRight: '6px' }, `${idx + 1}.`),
        el('span', {}, item.label)
      );

      const right = el('div', {
        whiteSpace: 'nowrap',
        flexShrink: '0',
        fontSize: '11px',
        color: '#475569',
      });
      const scoreBadgeText = item.isRequired
        ? '必須'
        : item.isUnneeded
          ? '不要'
          : `${item.score}/10`;
      right.append(
        el(
          'span',
          {
            fontWeight: '700',
            color: item.isRequired
              ? '#9F1239'
              : item.isUnneeded
                ? '#64748B'
                : '#0F172A',
          },
          scoreBadgeText
        ),
        el('span', { margin: '0 4px', color: '#CBD5E1' }, '·'),
        el('span', {}, `${item.percentage.toFixed(1)}%`)
      );

      line.append(left, right);
      row.append(line);

      if (item.comment) {
        row.append(
          el(
            'div',
            {
              marginTop: '3px',
              paddingLeft: '16px',
              fontSize: '10.5px',
              lineHeight: '1.45',
              color: '#475569',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              overflowWrap: 'anywhere',
            },
            item.comment
          )
        );
      }

      blocks.push({ element: row, gapAfterPx: isLast ? 12 : 0 });
    });

    if (hasFooterNote) {
      const noteRow = el(
        'div',
        {
          borderLeft: `1px solid ${tokens.border}`,
          borderRight: `1px solid ${tokens.border}`,
          borderBottom: `1px solid ${tokens.border}`,
          borderRadius: '0 0 6px 6px',
          backgroundColor: tokens.surfaceSoft,
          padding: '6px 12px',
          fontSize: '10.5px',
          color: '#475569',
        },
        `※ 全 ${rankedCriteria.length} 項目の詳細は、以降の「カテゴリ別 全項目一覧」に記載しています。`
      );
      blocks.push({ element: noteRow, gapAfterPx: 14 });
    }
  }

  // 5. 選択中の業界・職種 (when exporting weights or summary standalone)
  if (options.includeSelectedIndustry && data.selectedIndustry) {
    const indCard = el('div', {
      border: `1px solid ${tokens.border}`,
      borderRadius: '8px',
      backgroundColor: '#FFFFFF',
      padding: '10px 14px',
    });
    indCard.append(
      el(
        'div',
        { fontSize: '10.5px', fontWeight: '700', color: tokens.ink },
        '02–03. 選択中の業界・職種'
      ),
      el(
        'div',
        { marginTop: '4px', fontSize: '13px', fontWeight: '700', color: '#0F172A' },
        data.selectedIndustry.name
      ),
      el(
        'div',
        {
          marginTop: '3px',
          fontSize: '11.5px',
          lineHeight: '1.5',
          color: '#475569',
          wordBreak: 'break-word',
        },
        data.selectedRoles.length > 0
          ? data.selectedRoles.join(' · ')
          : '職種は未選択です'
      )
    );
    blocks.push({ element: indCard, gapAfterPx: 14 });
  }

  return blocks;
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

  // Always print the complete 自己分析サマリー first
  blocks.push(
    ...buildSelfAnalysisSummaryBlocks(data, tokens, {
      includeSelectedIndustry: data.scope === 'weights',
      rankingLimit: 10,
      hasDetailedListBelow: true,
    })
  );

  // Detailed category-by-category full breakdown
  blocks.push(
    buildSectionBannerBlock(
      'DETAIL',
      'カテゴリ別 全項目一覧',
      `全 ${data.criteria.length} 項目`,
      tokens
    )
  );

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

  // Dynamic selection confirmation summary (when exporting selection standalone)
  if (data.scope === 'selection') {
    const activeWeightCount = data.criteria.filter(
      (c) => (data.weights[c.id] ?? 0) > 0
    ).length;
    const topCategory = WEIGHT_CATEGORIES.map((category) => {
      const items = data.criteria.filter((c) => c.categoryId === category.id);
      if (items.length === 0) return null;
      const avg =
        items.reduce((acc, c) => acc + (data.weights[c.id] ?? 0), 0) /
        items.length;
      return { label: category.label, avg };
    })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .sort((a, b) => b.avg - a.avg)[0];

    const stepProgress = data.selectedIndustry
      ? data.selectedRoles.length > 0
        ? '3 / 3 入力済'
        : '2 / 3 入力済'
      : '1 / 3 入力済';

    const confirmCard = el('div', {
      border: `1px solid ${tokens.border}`,
      borderRadius: '8px',
      backgroundColor: tokens.surfaceSoft,
      padding: '12px 16px',
    });
    const confirmHead = el('div', {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: '10px',
    });
    confirmHead.append(
      el(
        'div',
        { fontSize: '12px', fontWeight: '700', color: '#0F172A' },
        '選択内容の確認（サマリー）'
      ),
      el('div', { fontSize: '11px', color: '#475569' }, stepProgress)
    );
    confirmCard.append(confirmHead);

    const summaryParts: string[] = [];
    if (data.requiredCriteriaIds.length > 0) {
      summaryParts.push(`必須 ${data.requiredCriteriaIds.length} 件`);
    }
    if (data.unneededCriteriaIds.length > 0) {
      summaryParts.push(`不要 ${data.unneededCriteriaIds.length} 件`);
    }
    if (topCategory && activeWeightCount > 0) {
      summaryParts.push(`最重視：${topCategory.label}`);
      summaryParts.push(`有効 ${activeWeightCount} 項目`);
    }

    confirmCard.append(
      el(
        'div',
        {
          marginTop: '6px',
          fontSize: '11.5px',
          color: '#334155',
          lineHeight: '1.5',
        },
        `01. 条件の重みづけ：${summaryParts.length > 0 ? summaryParts.join(' · ') : '未設定'}`
      )
    );
    blocks.push({ element: confirmCard, gapAfterPx: 12 });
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

  // Company completion progress list inside 応募準備サマリー
  if (data.companies.length > 0) {
    const progressWrap = el('div', {
      marginTop: '10px',
      paddingTop: '8px',
      borderTop: `1px solid ${tokens.borderSubtle}`,
    });
    progressWrap.append(
      el(
        'div',
        {
          fontSize: '11px',
          fontWeight: '700',
          color: '#334155',
          marginBottom: '5px',
        },
        '登録企業一覧・記入進捗'
      )
    );
    const listGrid = el('div', {
      display: 'grid',
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
      gap: '5px 12px',
    });
    data.companies.forEach((company, idx) => {
      const { filled, total } = getCompanyCompletionCount(company);
      const itemRow = el('div', {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: '8px',
        fontSize: '11px',
        color: '#1E293B',
      });
      itemRow.append(
        el(
          'span',
          {
            fontWeight: '600',
            wordBreak: 'break-word',
          },
          `${idx + 1}. ${company.name.trim() || '（企業名未入力）'}（${getCompanyStatusLabel(company.status)}）`
        ),
        el(
          'span',
          { color: tokens.ink, fontWeight: '700', whiteSpace: 'nowrap' },
          `${filled}/${total}`
        )
      );
      listGrid.append(itemRow);
    });
    progressWrap.append(listGrid);
    statusCard.append(progressWrap);
  }

  // Self-analysis axis reminder inside 応募準備サマリー (when exporting companies standalone)
  if (data.scope === 'companies') {
    const requiredSet = new Set(data.requiredCriteriaIds);
    const reqLabels = data.criteria
      .filter((c) => requiredSet.has(c.id))
      .map((c) => c.label);

    const axisWrap = el('div', {
      marginTop: '10px',
      paddingTop: '8px',
      borderTop: `1px solid ${tokens.borderSubtle}`,
      fontSize: '11px',
      lineHeight: '1.55',
      color: '#334155',
    });
    axisWrap.append(
      el(
        'div',
        { fontWeight: '700', color: tokens.ink, marginBottom: '3px' },
        'あなたの自己分析の軸'
      ),
      el(
        'div',
        { wordBreak: 'break-word' },
        `必須条件：${reqLabels.length > 0 ? reqLabels.join(' · ') : '未設定'}`
      ),
      el(
        'div',
        { wordBreak: 'break-word' },
        `目指す業界・職種：${
          data.selectedIndustry
            ? `${data.selectedIndustry.name}${
                data.selectedRoles.length > 0
                  ? `（${data.selectedRoles.join(' · ')}）`
                  : ''
              }`
            : '未選択'
        }`
      )
    );
    statusCard.append(axisWrap);
  }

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
    if (company.submittedFiles.length > 0) {
      fields.push({
        label: `提出したファイル・添付資料（${company.submittedFiles.length} 件）`,
        value: company.submittedFiles
          .map(
            (file) =>
              `・${file.filename}（${formatAttachmentBytes(file.sizeBytes)}）`
          )
          .join('\n'),
      });
    }
    if (company.submittedFilesNote.trim()) {
      fields.push({
        label: '添付ファイルについての備考',
        value: company.submittedFilesNote,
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

  if (data.scope === 'weights-summary') {
    blocks.push(
      ...buildSelfAnalysisSummaryBlocks(data, tokens, {
        includeSelectedIndustry: true,
        rankingLimit: 20,
        hasDetailedListBelow: false,
      })
    );
  }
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
