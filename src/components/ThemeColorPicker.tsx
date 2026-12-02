import { useEffect, useRef, useState } from 'react';
import { Check, Palette, RotateCcw } from 'lucide-react';
import {
  DEFAULT_THEME_COLOR,
  WINDOWS_PALETTE_COLORS,
  getColorName,
  normalizeHex,
} from '../utils/themeColor';

interface ThemeColorPickerProps {
  selectedColor: string;
  recentColors: string[];
  onSelectColor: (hex: string) => void;
  onResetDefault: () => void;
}

export function ThemeColorPicker({
  selectedColor,
  recentColors,
  onSelectColor,
  onResetDefault,
}: ThemeColorPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const customInputRef = useRef<HTMLInputElement | null>(null);

  const normalizedSelected = normalizeHex(selectedColor);
  const isDefaultColor = normalizedSelected === DEFAULT_THEME_COLOR;

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setHoveredKey(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        setHoveredKey(null);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleChoose = (hex: string) => {
    onSelectColor(normalizeHex(hex));
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className="inline-flex h-8 items-center gap-2 rounded-md border border-[var(--theme-border-control)] bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
      >
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 rounded-[3px] border border-black/15 shrink-0"
          style={{ backgroundColor: normalizedSelected }}
        />
        <span>ベースカラー</span>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="ベースカラーの選択"
          className="absolute left-0 top-full z-50 mt-2 w-[368px] max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-4 shadow-2xl sm:left-auto sm:right-0"
        >
          <div>
            <h3 className="text-xs font-medium text-slate-700">
              最近使用した色
            </h3>
            <div
              role="radiogroup"
              aria-label="最近使用した色"
              className="mt-2 flex flex-wrap gap-1.5"
            >
              {recentColors.map((hex) => {
                const normalized = normalizeHex(hex);
                const isSelected = normalized === normalizedSelected;
                const key = `recent-${normalized}`;
                const label = getColorName(normalized);
                const isHovered = hoveredKey === key;

                return (
                  <div key={key} className="relative">
                    {isHovered && (
                      <div
                        role="tooltip"
                        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 shadow-md"
                      >
                        {label}
                      </div>
                    )}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      aria-label={label}
                      onClick={() => handleChoose(normalized)}
                      onMouseEnter={() => setHoveredKey(key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      onFocus={() => setHoveredKey(key)}
                      onBlur={() => setHoveredKey(null)}
                      style={{ backgroundColor: normalized }}
                      className={`relative h-9 w-9 overflow-hidden rounded-[4px] transition-transform focus-visible:outline-none ${
                        isSelected
                          ? 'ring-2 ring-slate-900 ring-offset-1'
                          : 'hover:ring-2 hover:ring-slate-900/80 focus-visible:ring-2 focus-visible:ring-slate-900'
                      }`}
                    >
                      {isSelected && (
                        <span
                          aria-hidden="true"
                          className="absolute right-0 top-0 flex h-4 w-4 items-center justify-center bg-slate-950 text-white"
                        >
                          <Check className="h-3 w-3 stroke-[3]" />
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-medium text-slate-700">
                テーマカラー パレット
              </h3>
              <span className="truncate text-[11px] text-slate-500">
                現在：{getColorName(normalizedSelected)}
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label="テーマカラー パレット"
              className="mt-2 grid grid-cols-9 gap-1.5"
            >
              {WINDOWS_PALETTE_COLORS.map((swatch) => {
                const normalized = normalizeHex(swatch.hex);
                const isSelected = normalized === normalizedSelected;
                const key = `palette-${swatch.id}`;
                const isHovered = hoveredKey === key;

                return (
                  <div key={swatch.id} className="relative">
                    {isHovered && (
                      <div
                        role="tooltip"
                        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 shadow-md"
                      >
                        {swatch.name}
                      </div>
                    )}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      aria-label={swatch.name}
                      onClick={() => handleChoose(normalized)}
                      onMouseEnter={() => setHoveredKey(key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      onFocus={() => setHoveredKey(key)}
                      onBlur={() => setHoveredKey(null)}
                      style={{ backgroundColor: normalized }}
                      className={`relative aspect-square w-full overflow-hidden rounded-[4px] transition-transform focus-visible:outline-none ${
                        isSelected
                          ? 'ring-2 ring-slate-900 ring-offset-1'
                          : 'hover:ring-2 hover:ring-slate-900/80 focus-visible:ring-2 focus-visible:ring-slate-900'
                      }`}
                    >
                      {isSelected && (
                        <span
                          aria-hidden="true"
                          className="absolute right-0 top-0 flex h-3.5 w-3.5 items-center justify-center bg-slate-950 text-white"
                        >
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex items-center gap-2">
              <input
                ref={customInputRef}
                type="color"
                value={normalizedSelected}
                onChange={(e) => handleChoose(e.target.value)}
                aria-label="カスタムカラーを選択"
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => customInputRef.current?.click()}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
              >
                <Palette aria-hidden="true" className="h-3.5 w-3.5 text-slate-500" />
                <span>カスタム色を選ぶ</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onResetDefault}
              disabled={isDefaultColor}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
            >
              <RotateCcw aria-hidden="true" className="h-3 w-3" />
              <span>標準グリーンに戻す</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
