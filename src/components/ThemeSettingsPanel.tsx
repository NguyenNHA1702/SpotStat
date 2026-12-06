import { useState } from 'react';
import { Check, Palette, RotateCcw, Save } from 'lucide-react';
import type { ThemeConfig } from '../types/recap';

export interface ThemePreset {
  id: string;
  name: string;
  desc: string;
  vars: {
    '--bg-primary': string;
    '--bg-surface': string;
    '--bg-elevated': string;
    '--accent-primary': string;
    '--accent-secondary': string;
    '--accent-tertiary': string;
  };
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'wrapped-2026',
    name: 'Wrapped 2026 Chromatic',
    desc: 'Charcoal mịn + Lime cốm, Lavender & sóng nhiệt cầu vồng (chuẩn bộ ảnh 2026)',
    vars: {
      '--bg-primary': '#121214',
      '--bg-surface': '#19191d',
      '--bg-elevated': '#24242a',
      '--accent-primary': '#c9e265',
      '--accent-secondary': '#a5a6f6',
      '--accent-tertiary': '#f29a86',
    },
  },
  {
    id: 'recap-pink',
    name: 'Recap 2026 Pink',
    desc: 'Hồng neon nổi bật trên nền đen sâu',
    vars: {
      '--bg-primary': '#060608',
      '--bg-surface': '#111115',
      '--bg-elevated': '#1b1b22',
      '--accent-primary': '#ff4d8d',
      '--accent-secondary': '#1db954',
      '--accent-tertiary': '#7c3aed',
    },
  },
  {
    id: 'spotify-green',
    name: 'Spotify Classic',
    desc: 'Xanh Spotify chuẩn mực, dễ nhìn',
    vars: {
      '--bg-primary': '#060606',
      '--bg-surface': '#121212',
      '--bg-elevated': '#1f1f1f',
      '--accent-primary': '#1db954',
      '--accent-secondary': '#38bdf8',
      '--accent-tertiary': '#a855f7',
    },
  },
  {
    id: 'cyber-neon',
    name: 'Cyber Acid Neon',
    desc: 'Cyan điện tử & tím tương lai',
    vars: {
      '--bg-primary': '#05070d',
      '--bg-surface': '#0d111d',
      '--bg-elevated': '#171d30',
      '--accent-primary': '#00f5d4',
      '--accent-secondary': '#c084fc',
      '--accent-tertiary': '#f472b6',
    },
  },
  {
    id: 'amber-vinyl',
    name: 'Vinyl Editorial',
    desc: 'Vàng hổ phách ấm áp kiểu đĩa than',
    vars: {
      '--bg-primary': '#0a0806',
      '--bg-surface': '#16120e',
      '--bg-elevated': '#241e18',
      '--accent-primary': '#f59e0b',
      '--accent-secondary': '#fb7185',
      '--accent-tertiary': '#34d399',
    },
  },
  {
    id: 'indigo-night',
    name: 'Midnight Indigo',
    desc: 'Xanh chàm dịu mắt cho cày đêm',
    vars: {
      '--bg-primary': '#060714',
      '--bg-surface': '#0f1124',
      '--bg-elevated': '#1a1d38',
      '--accent-primary': '#818cf8',
      '--accent-secondary': '#34d399',
      '--accent-tertiary': '#f472b6',
    },
  },
];

interface ThemeSettingsPanelProps {
  theme: ThemeConfig;
  onChangeTheme: (next: ThemeConfig) => void;
}

export function ThemeSettingsPanel({ theme, onChangeTheme }: ThemeSettingsPanelProps) {
  const [draftCss, setDraftCss] = useState(theme.customCss);
  const [savedNotice, setSavedNotice] = useState(false);

  async function applyAndSave(next: ThemeConfig) {
    onChangeTheme(next);
    await window.spotifyBridge?.saveThemeConfig(next);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1600);
  }

  return (
    <div className="space-y-6">
      {/* Presets */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Palette className="w-4 h-4 text-[var(--accent-primary)]" />
          Chọn Theme có sẵn
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {THEME_PRESETS.map((preset) => {
            const active = theme.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => void applyAndSave({ ...theme, presetId: preset.id })}
                className={`p-4 rounded-2xl text-left border transition cursor-pointer ${
                  active
                    ? 'border-[var(--accent-primary)] bg-white/10 shadow-[0_0_24px_rgba(255,255,255,0.06)]'
                    : 'border-white/[0.07] glass-card hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-4 h-4 rounded-full"
                      style={{ backgroundColor: preset.vars['--accent-primary'] }}
                    />
                    <span
                      className="w-4 h-4 rounded-full"
                      style={{ backgroundColor: preset.vars['--accent-secondary'] }}
                    />
                    <span
                      className="w-4 h-4 rounded-full"
                      style={{ backgroundColor: preset.vars['--accent-tertiary'] }}
                    />
                  </div>
                  {active && <Check className="w-4 h-4 text-[var(--accent-primary)]" />}
                </div>
                <div className="text-sm font-bold">{preset.name}</div>
                <div className="text-xs text-zinc-400 mt-0.5">{preset.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom CSS Editor */}
      <div className="p-5 rounded-lg bg-[#18181b] border border-white/10 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold">Custom CSS Editor (Live Preview)</h3>
            <p className="text-xs text-zinc-400">
              Tự đổi màu <code>--accent-primary</code>, font chữ, bo góc <code>--radius-card</code>{' '}
              hoặc bất kỳ class CSS nào.
            </p>
          </div>
          {savedNotice && (
            <span className="text-xs font-semibold text-emerald-400">Đã lưu!</span>
          )}
        </div>

        <textarea
          value={draftCss}
          onChange={(e) => setDraftCss(e.target.value)}
          rows={8}
          spellCheck={false}
          placeholder={`/* Ví dụ:\n:root {\n  --accent-primary: #a855f7;\n  --radius-card: 14px;\n}\n*/`}
          className="w-full p-3 rounded-lg bg-black/60 border border-white/10 font-mono text-xs text-emerald-300 focus:outline-none focus:border-[var(--accent-primary)]"
        />

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => {
              setDraftCss('');
              void applyAndSave({ ...theme, customCss: '' });
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset CSS
          </button>
          <button
            type="button"
            onClick={() => void applyAndSave({ ...theme, customCss: draftCss })}
            className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent-primary)] text-black text-xs font-bold hover:brightness-110 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Áp dụng & Lưu CSS
          </button>
        </div>
      </div>
    </div>
  );
}
