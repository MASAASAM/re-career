export interface ThemeColorSwatch {
  id: string;
  name: string;
  hex: string;
}

export interface ThemeTokens {
  primary: string;
  primaryHover: string;
  onPrimary: string;
  onPrimaryMuted: string;
  ink: string;
  canvas: string;
  surfaceSub: string;
  surfaceTray: string;
  surfaceSoft: string;
  border: string;
  borderSubtle: string;
  borderControl: string;
  borderHover: string;
  ring: string;
  sliderTrack: string;
}

export const DEFAULT_THEME_COLOR = '#2E6F56';

export const DEFAULT_THEME_SWATCH: ThemeColorSwatch = {
  id: 'botanical-green',
  name: 'ボタニカル グリーン（標準）',
  hex: DEFAULT_THEME_COLOR,
};

// 48 Windows-style accent colors matching the reference palette grid (9 columns)
// plus the default gentle botanical green.
export const WINDOWS_PALETTE_COLORS: ThemeColorSwatch[] = [
  // Row 1 (9)
  { id: 'yellow-gold', name: 'イエロー ゴールド', hex: '#FFB900' },
  { id: 'gold', name: 'ゴールド', hex: '#FF8C00' },
  { id: 'orange-bright', name: 'オレンジ ブライト', hex: '#F7630C' },
  { id: 'orange-dark', name: 'ダーク オレンジ', hex: '#CA5010' },
  { id: 'rust', name: 'ラスト', hex: '#DA3B01' },
  { id: 'pale-rust', name: 'ペール ラスト', hex: '#EF6950' },
  { id: 'brick-red', name: 'ブリック レッド', hex: '#D13438' },
  { id: 'mod-red', name: 'モッド レッド', hex: '#FF4343' },
  { id: 'pale-red', name: 'ペール レッド', hex: '#E74856' },

  // Row 2 (9)
  { id: 'red', name: 'レッド', hex: '#E81123' },
  { id: 'rose-bright', name: 'ローズ ブライト', hex: '#EA005E' },
  { id: 'rose', name: 'ローズ', hex: '#C30052' },
  { id: 'plum-light', name: 'プラム ライト', hex: '#E3008C' },
  { id: 'plum', name: 'プラム', hex: '#BF0077' },
  { id: 'orchid-light', name: 'オーキッド ライト', hex: '#C239B3' },
  { id: 'orchid', name: 'オーキッド', hex: '#9A0089' },
  { id: 'default-blue', name: '既定のブルー', hex: '#0078D7' },
  { id: 'navy-blue', name: 'ネイビー ブルー', hex: '#0063B1' },

  // Row 3 (9)
  { id: 'purple-shadow', name: 'パープル シャドウ', hex: '#8E8CD8' },
  { id: 'purple-shadow-dark', name: 'ダーク パープル シャドウ', hex: '#6B69D6' },
  { id: 'iris-pastel', name: 'アイリス パステル', hex: '#8764B8' },
  { id: 'iris-spring', name: 'アイリス スプリング', hex: '#744DA9' },
  { id: 'violet-red-light', name: 'バイオレット ライト', hex: '#B146C2' },
  { id: 'violet-red', name: 'バイオレット', hex: '#881798' },
  { id: 'cool-blue-bright', name: 'クール ブルー ブライト', hex: '#0099BC' },
  { id: 'cool-blue', name: 'クール ブルー', hex: '#2D7D9A' },
  { id: 'seafoam', name: 'シーフォーム', hex: '#00B7C3' },

  // Row 4 (9)
  { id: 'seafoam-teal', name: 'シーフォーム ティール', hex: '#038387' },
  { id: 'mint-light', name: 'ミント ライト', hex: '#00B294' },
  { id: 'mint-dark', name: 'ミント ダーク', hex: '#018574' },
  { id: 'turf-green', name: 'ターフ グリーン', hex: '#00CC6A' },
  { id: 'sport-green', name: 'スポーツ グリーン', hex: '#10893E' },
  { id: 'gray', name: 'グレー', hex: '#7A7574' },
  { id: 'gray-brown', name: 'グレー ブラウン', hex: '#5D5A58' },
  { id: 'steel-blue', name: 'スチール ブルー', hex: '#68768A' },
  { id: 'metal-blue', name: 'メタル ブルー', hex: '#515C6B' },

  // Row 5 (9)
  { id: 'pale-moss', name: 'ペール モス', hex: '#567C73' },
  { id: 'moss', name: 'モス', hex: '#486860' },
  { id: 'meadow-green', name: 'メドウ グリーン', hex: '#498205' },
  { id: 'green', name: 'グリーン', hex: '#107C10' },
  { id: 'overcast', name: 'オーバーキャスト', hex: '#767676' },
  { id: 'storm', name: 'ストーム', hex: '#4C4A48' },
  { id: 'blue-gray', name: 'ブルー グレー', hex: '#69797E' },
  { id: 'gray-dark', name: 'ダーク グレー', hex: '#4A5459' },
  { id: 'liddy-green', name: 'セージ モス', hex: '#647C64' },

  // Row 6 (4 including default gentle botanical green)
  { id: 'sage', name: 'ダーク セージ', hex: '#525E54' },
  { id: 'camouflage-desert', name: 'カーキ サンド', hex: '#847545' },
  { id: 'camouflage', name: 'カモフラージュ', hex: '#7E735F' },
  DEFAULT_THEME_SWATCH,
];

const HEX_PATTERN = /^#[0-9A-Fa-f]{6}$/;

export function normalizeHex(hex: string): string {
  const trimmed = hex.trim().toUpperCase();
  if (HEX_PATTERN.test(trimmed)) return trimmed;
  return DEFAULT_THEME_COLOR;
}

export function isValidHexColor(hex: string): boolean {
  return HEX_PATTERN.test(hex.trim());
}

export function getColorName(hex: string): string {
  const normalized = normalizeHex(hex);
  const found = WINDOWS_PALETTE_COLORS.find(
    (item) => item.hex.toUpperCase() === normalized
  );
  return found ? found.name : `カスタムカラー (${normalized})`;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHex(hex).slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function rgbToHsl(
  r: number,
  g: number,
  b: number
): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  return { h, s: s * 100, l: l * 100 };
}

function hslToRgb(
  h: number,
  s: number,
  l: number
): { r: number; g: number; b: number } {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hn < 60) {
    r1 = c;
    g1 = x;
  } else if (hn < 120) {
    r1 = x;
    g1 = c;
  } else if (hn < 180) {
    g1 = c;
    b1 = x;
  } else if (hn < 240) {
    g1 = x;
    b1 = c;
  } else if (hn < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return {
    r: (r1 + m) * 255,
    g: (g1 + m) * 255,
    b: (b1 + m) * 255,
  };
}

function hslToHex(h: number, s: number, l: number): string {
  const { r, g, b } = hslToRgb(h, s, l);
  return rgbToHex(r, g, b);
}

function relativeLuminance(r: number, g: number, b: number): number {
  const linear = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(lum1: number, lum2: number): number {
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}

const DEFAULT_GREEN_TOKENS: ThemeTokens = {
  primary: '#2E6F56',
  primaryHover: '#245A45',
  onPrimary: '#FFFFFF',
  onPrimaryMuted: 'rgba(236, 253, 245, 0.9)',
  ink: '#1F4E3C',
  canvas: '#F3F7F4',
  surfaceSub: '#ECF3EE',
  surfaceTray: '#E9F1EC',
  surfaceSoft: '#F2F7F4',
  border: '#D8E4DC',
  borderSubtle: '#E7EFE9',
  borderControl: '#C6D7CC',
  borderHover: '#9EB9A8',
  ring: 'rgba(46, 111, 86, 0.30)',
  sliderTrack: '#DCE6DF',
};

export function computeThemeTokens(hex: string): ThemeTokens {
  const normalized = normalizeHex(hex);
  if (normalized === DEFAULT_THEME_COLOR) {
    return DEFAULT_GREEN_TOKENS;
  }

  const rgb = hexToRgb(normalized);
  const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const lum = relativeLuminance(rgb.r, rgb.g, rgb.b);

  // Pick crisp dark or white text on primary controls for WCAG AA contrast
  const whiteContrast = contrastRatio(lum, 1);
  const darkLum = relativeLuminance(15, 23, 42);
  const darkContrast = contrastRatio(lum, darkLum);
  const useDarkOnPrimary = whiteContrast < 4.0 && darkContrast > whiteContrast;

  const primaryHover = hslToHex(h, Math.min(100, s * 1.04), Math.max(12, l - 7));

  // Ensure text on white background always achieves WCAG AA contrast (>= 4.5:1)
  let inkLightness = Math.min(l, 36);
  let inkSat = Math.min(s, 78);
  let inkHex = hslToHex(h, inkSat, inkLightness);
  for (let i = 0; i < 12; i += 1) {
    const inkRgb = hexToRgb(inkHex);
    const inkLum = relativeLuminance(inkRgb.r, inkRgb.g, inkRgb.b);
    if (contrastRatio(inkLum, 1) >= 4.7) break;
    inkLightness = Math.max(14, inkLightness - 3);
    inkSat = Math.max(12, inkSat - 2);
    inkHex = hslToHex(h, inkSat, inkLightness);
  }

  // Gentle low-saturation tinted surfaces derived from the chosen hue
  const tintSat = s < 8 ? s : Math.min(22, Math.max(10, s * 0.32));
  const borderSat = s < 8 ? s : Math.min(18, Math.max(8, s * 0.28));

  return {
    primary: normalized,
    primaryHover,
    onPrimary: useDarkOnPrimary ? '#0F172A' : '#FFFFFF',
    onPrimaryMuted: useDarkOnPrimary
      ? 'rgba(15, 23, 42, 0.78)'
      : 'rgba(255, 255, 255, 0.88)',
    ink: inkHex,
    canvas: hslToHex(h, Math.min(18, tintSat * 0.85), 96.5),
    surfaceSub: hslToHex(h, tintSat, 94.2),
    surfaceTray: hslToHex(h, tintSat, 92.2),
    surfaceSoft: hslToHex(h, tintSat, 95.8),
    border: hslToHex(h, borderSat, 86.5),
    borderSubtle: hslToHex(h, borderSat * 0.85, 92),
    borderControl: hslToHex(h, borderSat, 80.5),
    borderHover: hslToHex(h, Math.min(24, borderSat * 1.2), 66),
    ring: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.30)`,
    sliderTrack: hslToHex(h, borderSat * 0.9, 88.5),
  };
}

export function applyThemeTokensToDocument(hex: string): ThemeTokens {
  const tokens = computeThemeTokens(hex);
  if (typeof document === 'undefined') return tokens;

  const root = document.documentElement;
  root.style.setProperty('--theme-primary', tokens.primary);
  root.style.setProperty('--theme-primary-hover', tokens.primaryHover);
  root.style.setProperty('--theme-on-primary', tokens.onPrimary);
  root.style.setProperty('--theme-on-primary-muted', tokens.onPrimaryMuted);
  root.style.setProperty('--theme-ink', tokens.ink);
  root.style.setProperty('--theme-canvas', tokens.canvas);
  root.style.setProperty('--theme-surface-sub', tokens.surfaceSub);
  root.style.setProperty('--theme-surface-tray', tokens.surfaceTray);
  root.style.setProperty('--theme-surface-soft', tokens.surfaceSoft);
  root.style.setProperty('--theme-border', tokens.border);
  root.style.setProperty('--theme-border-subtle', tokens.borderSubtle);
  root.style.setProperty('--theme-border-control', tokens.borderControl);
  root.style.setProperty('--theme-border-hover', tokens.borderHover);
  root.style.setProperty('--theme-ring', tokens.ring);
  root.style.setProperty('--theme-slider-track', tokens.sliderTrack);

  return tokens;
}
