'use client';

import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';

const PALETTE_ROWS: string[][] = [
  ['#ffffff', '#d1d4dc', '#b2b5be', '#9598a1', '#787b86', '#5d606b', '#434651', '#2a2e39', '#131722', '#000000'],
  ['#f23645', '#ff9800', '#ffeb3b', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#673ab7', '#9c27b0', '#e91e63'],
  ['#fccbcd', '#ffe0b2', '#fff9c4', '#c8e6c9', '#ace5dc', '#b2ebf2', '#bbd9fb', '#d1c4e9', '#e1bee7', '#f8bbd0'],
  ['#faa1a4', '#ffcc80', '#fff59d', '#a5d6a7', '#70ccbd', '#80deea', '#90bff9', '#b39ddb', '#ce93d8', '#f48fb1'],
  ['#f77c80', '#ffb74d', '#fff176', '#81c784', '#42bda8', '#4dd0e1', '#5b9cf6', '#9575cd', '#ba68c8', '#f06292'],
  ['#f7525f', '#ffa726', '#ffee58', '#66bb6a', '#22ab94', '#26c6da', '#3179f5', '#7e57c2', '#ab47bc', '#ec407a'],
  ['#b22833', '#f57c00', '#fbc02d', '#388e3c', '#056656', '#0097a7', '#1848cc', '#512da8', '#7b1fa2', '#c2185b'],
  ['#801922', '#e65100', '#f57f17', '#1b5e20', '#00332a', '#006064', '#0c3299', '#311b92', '#4a148c', '#880e4f'],
];

function parseColor(input: string): { hex: string; opacity: number } {
  const trimmed = input.trim();
  const rgbaMatch = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (rgbaMatch) {
    const r = Math.min(255, Number(rgbaMatch[1])).toString(16).padStart(2, '0');
    const g = Math.min(255, Number(rgbaMatch[2])).toString(16).padStart(2, '0');
    const b = Math.min(255, Number(rgbaMatch[3])).toString(16).padStart(2, '0');
    const a = rgbaMatch[4] !== undefined ? Math.round(Math.min(1, Math.max(0, Number(rgbaMatch[4]))) * 100) : 100;
    return { hex: `#${r}${g}${b}`.toLowerCase(), opacity: a };
  }
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    return { hex: trimmed.toLowerCase(), opacity: 100 };
  }
  if (/^#[0-9a-f]{8}$/i.test(trimmed)) {
    const a = Math.round((parseInt(trimmed.slice(7, 9), 16) / 255) * 100);
    return { hex: trimmed.slice(0, 7).toLowerCase(), opacity: a };
  }
  return { hex: '#2962ff', opacity: 100 };
}

function formatColor(hex: string, opacity: number): string {
  const cleanHex = /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : '#2962ff';
  const clamped = Math.min(100, Math.max(0, Math.round(opacity)));
  if (clamped === 100) return cleanHex;
  const r = parseInt(cleanHex.slice(1, 3), 16);
  const g = parseInt(cleanHex.slice(3, 5), 16);
  const b = parseInt(cleanHex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Number((clamped / 100).toFixed(2))})`;
}

interface ColorPickerPopoverProps {
  value: string;
  disabled?: boolean;
  onChange: (color: string) => void;
}

export default function ColorPickerPopover({
  value,
  disabled,
  onChange,
}: ColorPickerPopoverProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [customColors, setCustomColors] = useState<string[]>([]);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const nativeInputRef = useRef<HTMLInputElement>(null);

  const { hex, opacity } = parseColor(value);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const toggleOpen = () => {
    if (disabled) return;
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const popWidth = 248;
      const popHeight = 310;
      const left = Math.min(window.innerWidth - popWidth - 12, Math.max(12, rect.left));
      const openBelow = rect.bottom + 8 + popHeight <= window.innerHeight;
      const top = openBelow ? rect.bottom + 8 : Math.max(12, rect.top - popHeight - 8);
      setPos({ top, left });
    }
    setOpen((v) => !v);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={toggleOpen}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border p-1 transition ${
          disabled
            ? 'cursor-not-allowed border-slate-200 opacity-45 dark:border-slate-700'
            : open
              ? 'border-2 border-blue-600'
              : 'border-slate-300 hover:border-slate-400 dark:border-slate-600'
        }`}
      >
        <span
          className="h-full w-full rounded border border-slate-400/20"
          style={{ backgroundColor: value }}
        />
      </button>

      {open && (
        <div
          ref={popoverRef}
          style={{ top: pos.top, left: pos.left }}
          className="fixed z-[100] w-[248px] rounded-xl border border-slate-200 bg-white p-3 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <div className="space-y-1.5">
            {PALETTE_ROWS.map((row, rIdx) => (
              <div
                key={rIdx}
                className={`grid grid-cols-10 gap-1.5 ${rIdx === 1 ? 'pb-1.5' : ''}`}
              >
                {row.map((swatch) => {
                  const selected = swatch.toLowerCase() === hex;
                  return (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => onChange(formatColor(swatch, opacity))}
                      title={swatch}
                      className={`h-4 w-4 rounded-[4px] border border-slate-300/60 transition hover:scale-110 dark:border-slate-600/60 ${
                        selected ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-white dark:ring-offset-slate-900' : ''
                      }`}
                      style={{ backgroundColor: swatch }}
                    />
                  );
                })}
              </div>
            ))}
          </div>

          <div className="my-3 h-px bg-slate-200 dark:bg-slate-700" />

          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {customColors.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onChange(formatColor(c, opacity))}
                className={`h-5 w-5 rounded-[4px] border border-slate-300/70 ${
                  c === hex ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-white' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}

            <button
              type="button"
              onClick={() => nativeInputRef.current?.click()}
              title="Add custom color"
              className="grid h-6 w-6 place-items-center rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
            </button>
            <input
              ref={nativeInputRef}
              type="color"
              value={hex}
              onChange={(e) => {
                const picked = e.target.value.toLowerCase();
                setCustomColors((prev) => (prev.includes(picked) ? prev : [...prev.slice(-7), picked]));
                onChange(formatColor(picked, opacity));
              }}
              className="sr-only"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs text-slate-500">Opacity</span>
            <div className="flex items-center gap-2.5">
              <div
                className="relative flex-1 rounded-full border border-slate-300/70 dark:border-slate-600"
                style={{
                  backgroundImage: `linear-gradient(to right, transparent, ${hex}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
                  backgroundSize: '100% 100%, 8px 8px',
                }}
              >
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={opacity}
                  onChange={(e) => onChange(formatColor(hex, Number(e.target.value)))}
                  className="block h-3 w-full cursor-pointer appearance-none bg-transparent accent-white"
                />
              </div>
              <div className="flex w-16 items-center justify-center gap-0.5 rounded-md border border-slate-300 px-1.5 py-1 text-xs font-medium tabular-nums dark:border-slate-600">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={opacity}
                  onChange={(e) => onChange(formatColor(hex, Number(e.target.value) || 0))}
                  className="w-9 bg-transparent text-right outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <span>%</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
