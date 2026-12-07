import { useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Palette, RotateCcw, Save, Trash2, X } from 'lucide-react';
import type { ThemeConfig } from '../types/recap';
import { resetTrackUserMeta } from '../lib/userTrackMeta';
import { resetArtistGenreOverrides } from '../lib/spotifyApi';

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
  onGenresReset?: () => void;
}

type ResetScope = 'tier' | 'tags' | 'mood' | 'all';

const RESET_SCOPE_META: Record<
  ResetScope,
  { title: string; desc: string; buttonLabel: string }
> = {
  tier: {
    title: 'Reset toàn bộ Tier List & Số sao?',
    desc: 'Xóa sạch hạng S / A / B / C / D, số sao (1–5 ★) và điểm so sánh Elo của tất cả bài hát. Không ảnh hưởng Mood, Tag hay lịch sử nghe nhạc.',
    buttonLabel: 'Reset Tier & Sao',
  },
  tags: {
    title: 'Reset toàn bộ Tag & Thể loại tự sửa?',
    desc: 'Xóa sạch Tag cá nhân bạn đã gán cho từng bài và khôi phục Thể loại nghệ sĩ (Race) về dữ liệu gốc từ Spotify.',
    buttonLabel: 'Reset Tag & Thể loại',
  },
  mood: {
    title: 'Reset toàn bộ Mood & Spectrum?',
    desc: 'Xóa sạch điểm Độ mạnh (0–100) và Mood thủ công đã cân chỉnh để công thức tự động tính lại từ đầu theo BPM / Âm lượng / Genre.',
    buttonLabel: 'Reset Mood / Spectrum',
  },
  all: {
    title: 'Reset TẤT CẢ Tier, Tag và Mood về mặc định?',
    desc: 'Xóa toàn bộ xếp hạng S/A/B/C/D, số sao, điểm Elo, Tag cá nhân, Thể loại tự sửa (Race) và điểm Độ mạnh Spectrum. Lịch sử nghe Spotify vẫn được giữ nguyên.',
    buttonLabel: 'Reset Tất cả về mặc định',
  },
};

export function ThemeSettingsPanel({
  theme,
  onChangeTheme,
  onGenresReset,
}: ThemeSettingsPanelProps) {
  const [draftCss, setDraftCss] = useState(theme.customCss);
  const [savedNotice, setSavedNotice] = useState(false);
  const [pendingReset, setPendingReset] = useState<ResetScope | null>(null);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);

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

      {/* Reset Tier / Tag / Mood Data to Default */}
      <div className="p-5 rounded-xl bg-rose-950/20 border border-rose-500/25 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-rose-400" />
            <div>
              <h3 className="text-base font-bold text-white">
                Đặt lại dữ liệu đánh giá (Tier, Tag, Mood)
              </h3>
              <p className="text-xs text-zinc-400">
                Đưa các xếp hạng, tag và điểm độ mạnh về trạng thái mặc định ban đầu (có màn cảnh báo xác nhận).
              </p>
            </div>
          </div>
          {resetSuccessMsg && (
            <span className="text-xs font-semibold text-emerald-300 bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 rounded-full">
              {resetSuccessMsg}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {(
            [
              { scope: 'tier' as const, cls: 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/30 text-amber-200' },
              { scope: 'tags' as const, cls: 'bg-purple-500/15 hover:bg-purple-500/25 border-purple-400/30 text-purple-200' },
              { scope: 'mood' as const, cls: 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-400/30 text-cyan-200' },
              { scope: 'all' as const, cls: 'bg-rose-500/20 hover:bg-rose-500/35 border-rose-400/45 text-rose-100' },
            ]
          ).map(({ scope, cls }) => (
            <button
              key={scope}
              type="button"
              onClick={() => setPendingReset(scope)}
              className={`flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-bold cursor-pointer transition ${cls}`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {RESET_SCOPE_META[scope].buttonLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Warning Confirmation Modal */}
      {pendingReset &&
        createPortal(
          <div
            onClick={() => setPendingReset(null)}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl glass-panel border border-rose-500/40 p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5 text-rose-400" />
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-black text-rose-400">
                      Cảnh báo thao tác không thể hoàn tác
                    </div>
                    <h4 className="text-sm font-black text-white">
                      {RESET_SCOPE_META[pendingReset].title}
                    </h4>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingReset(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-zinc-300 leading-relaxed bg-black/35 p-3 rounded-xl border border-white/10">
                {RESET_SCOPE_META[pendingReset].desc}
              </p>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingReset(null)}
                  className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const scope = pendingReset;
                    if (scope === 'tier') {
                      resetTrackUserMeta({ tier: true });
                      setResetSuccessMsg('Đã reset Tier List & Số sao về mặc định!');
                    } else if (scope === 'tags') {
                      resetTrackUserMeta({ tags: true });
                      resetArtistGenreOverrides();
                      onGenresReset?.();
                      setResetSuccessMsg('Đã reset Tag & Thể loại về mặc định!');
                    } else if (scope === 'mood') {
                      resetTrackUserMeta({ mood: true });
                      setResetSuccessMsg('Đã reset Mood & Spectrum về mặc định!');
                    } else {
                      resetTrackUserMeta({ tier: true, tags: true, mood: true });
                      resetArtistGenreOverrides();
                      onGenresReset?.();
                      setResetSuccessMsg('Đã reset toàn bộ Tier, Tag & Mood về mặc định!');
                    }
                    setPendingReset(null);
                    setTimeout(() => setResetSuccessMsg(null), 4000);
                  }}
                  className="px-4 py-2 rounded-full bg-rose-500 hover:bg-rose-400 text-white text-xs font-black cursor-pointer"
                >
                  Xác nhận Reset
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
