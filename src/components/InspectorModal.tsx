import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CalendarRange,
  Clock,
  Disc3,
  ExternalLink,
  Flame,
  Hash,
  Music2,
  Play,
  ShieldAlert,
  Sparkles,
  Tag,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import type {
  ArtistStatEntry,
  EntityYearlyBreakdown,
  HistoryStats,
  TrackStatEntry,
} from '../types/history';
import type { SpotifyArtistItem, SpotifyTrackItem } from '../types/recap';
import { formatMinutes, formatRelativeDays, formatShortDate } from '../lib/statFormat';
import {
  analyzeSingleTrackAudio,
  getTrackAudioKey,
  useAudioAnalysisCache,
} from '../lib/audioWaveform';
import {
  estimateTrackMood,
  getSkipMetrics,
  getTrackTags,
} from '../lib/mixAnalysis';
import {
  getTrackUserMeta,
  saveTrackUserMeta,
  useTrackUserMetaMap,
  type ManualMoodBucket,
} from '../lib/userTrackMeta';

export type InspectorModalTarget =
  | { type: 'track'; track: SpotifyTrackItem }
  | { type: 'artist'; name: string; artist?: SpotifyArtistItem | null }
  | null;

interface InspectorModalProps {
  target: InspectorModalTarget;
  onClose: () => void;
  onSelectTarget: (next: InspectorModalTarget) => void;
  onPlayTrack: (uri: string) => void;
  getTrackStat: (track: SpotifyTrackItem) => TrackStatEntry | undefined;
  getArtistStat: (name: string) => ArtistStatEntry | undefined;
  topArtists: SpotifyArtistItem[];
  topTracks: SpotifyTrackItem[];
  historyStats: HistoryStats | null;
  artistGenresMap: Record<string, string[]>;
  artistImagesCache: Record<string, string>;
}

function formatDurationMs(ms: number): string {
  const sec = Math.floor(ms / 1000);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function StatTile({
  label,
  value,
  sub,
  highlight = false,
}: {
  label: string;
  value: string;
  sub?: string;
  highlight?: boolean;
}) {
  return (
    <div className="p-3 rounded-xl bg-white/[0.045] border border-white/[0.08] space-y-0.5">
      <div className="text-[10px] uppercase tracking-wider text-zinc-400">{label}</div>
      <div
        className={`text-sm font-bold truncate ${
          highlight ? 'text-[var(--accent-primary)]' : 'text-white'
        }`}
      >
        {value}
      </div>
      {sub && <div className="text-[10px] text-zinc-500 truncate">{sub}</div>}
    </div>
  );
}

const PRESET_PERSONAL_TAGS = [
  'pop metal',
  'metalcore',
  'vocaloid',
  'j-rock',
  'edm',
  'ballad',
  'acoustic',
  'lofi',
  'cày game',
  'chill đêm',
];

function TrackPersonalTagMoodSection({
  track,
  historyStats,
  artistGenresMap,
}: {
  track: SpotifyTrackItem;
  historyStats: HistoryStats | null;
  artistGenresMap: Record<string, string[]>;
}) {
  const userMetaMap = useTrackUserMetaMap();
  const audioCache = useAudioAnalysisCache();
  const [tagInput, setTagInput] = useState('');
  const [analyzingAudio, setAnalyzingAudio] = useState(false);

  const userMeta = getTrackUserMeta(track, userMetaMap);
  const audio = audioCache[getTrackAudioKey(track)];
  const skip = getSkipMetrics(track, historyStats);
  const allTags = getTrackTags(track, artistGenresMap, userMeta);
  const mood = estimateTrackMood(track, allTags, skip, { audio, userMeta });

  const customTags = userMeta?.customTags ?? [];
  const manualMood = userMeta?.manualMood ?? null;

  function addCustomTag(raw: string) {
    const cleaned = raw.trim().toLowerCase();
    if (!cleaned) return;
    saveTrackUserMeta(track, {
      customTags: [...customTags, cleaned],
    });
    setTagInput('');
  }

  function removeCustomTag(tag: string) {
    saveTrackUserMeta(track, {
      customTags: customTags.filter((t) => t !== tag),
    });
  }

  function setMoodOverride(next: ManualMoodBucket | null) {
    const defaultEnergy =
      next === 'peak' ? 84 : next === 'mid' ? 54 : next === 'chill' ? 28 : null;
    saveTrackUserMeta(track, {
      manualMood: next,
      manualEnergy: defaultEnergy,
    });
  }

  async function handleMeasureWaveform() {
    setAnalyzingAudio(true);
    try {
      await analyzeSingleTrackAudio(track);
    } finally {
      setAnalyzingAudio(false);
    }
  }

  const moodBadgeColor =
    mood.bucket === 'peak'
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
      : mood.bucket === 'chill'
        ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
        : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';

  return (
    <div className="p-4 rounded-2xl bg-white/[0.035] border border-white/[0.08] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-purple-300" />
          Tag cá nhân, Mood & Sóng âm
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${moodBadgeColor}`}
            title={mood.reasons.join(' • ')}
          >
            {mood.isManual ? '★ ' : ''}
            {mood.label} ({mood.energy}/100) • {mood.valenceLabel}
          </span>
          <button
            type="button"
            disabled={analyzingAudio}
            onClick={() => void handleMeasureWaveform()}
            className="px-2.5 py-0.5 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-50 text-[10px] font-semibold text-cyan-200 cursor-pointer"
          >
            {analyzingAudio
              ? 'Đang đo sóng âm...'
              : audio
                ? 'Đo lại BPM/dB'
                : 'Đo Waveform (BPM & dB)'}
          </button>
        </div>
      </div>

      {/* Audio Waveform Readout */}
      {audio && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-300 bg-black/30 px-3 py-1.5 rounded-xl border border-white/[0.06]">
          <span>
            BPM: <strong className="text-white">{audio.bpm ?? '—'}</strong>
          </span>
          <span>•</span>
          <span>
            Gain:{' '}
            <strong className="text-white">
              {typeof audio.gainDb === 'number' ? `${audio.gainDb} dB` : '—'}
            </strong>
          </span>
          <span>•</span>
          <span>
            RMS:{' '}
            <strong className="text-white">
              {typeof audio.rmsDb === 'number' ? `${audio.rmsDb} dBFS` : '—'}
            </strong>
          </span>
          {typeof audio.onsetRate === 'number' ? (
            <>
              <span>•</span>
              <span>
                Nhịp dồn: <strong className="text-white">{audio.onsetRate.toFixed(1)}/s</strong>
              </span>
            </>
          ) : typeof audio.zcr === 'number' ? (
            <>
              <span>•</span>
              <span>
                Độ sáng sóng: <strong className="text-white">{Math.round(audio.zcr * 1000)}</strong>
              </span>
            </>
          ) : null}
          {typeof audio.bassRatio === 'number' && (
            <>
              <span>•</span>
              <span>
                Bass: <strong className="text-white">{Math.round(audio.bassRatio * 100)}%</strong>
              </span>
            </>
          )}
          <span className="text-zinc-500 ml-auto text-[10px]">
            {mood.reasons.join(' • ')}
          </span>
        </div>
      )}

      {/* Manual Mood Selector */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="text-zinc-400 font-semibold">Gán Mood cho bài này:</span>
          <div className="flex flex-wrap items-center gap-1 bg-black/40 p-0.5 rounded-full">
            {(
              [
                { id: null, label: 'Tự động' },
                { id: 'peak', label: 'Cao trào' },
                { id: 'mid', label: 'Nhịp tươi' },
                { id: 'chill', label: 'Trầm lắng' },
              ] as const
            ).map((opt) => (
              <button
                key={String(opt.id)}
                type="button"
                onClick={() => setMoodOverride(opt.id)}
                className={`px-2.5 py-0.5 rounded-full font-semibold text-[10px] cursor-pointer ${
                  manualMood === opt.id
                    ? 'bg-[var(--accent-primary)] text-black'
                    : 'text-zinc-300 hover:bg-white/5'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {manualMood && (
          <div className="flex items-center gap-2 text-[11px] text-zinc-300">
            <span className="text-zinc-400 shrink-0">Mức tham khảo:</span>
            <button
              type="button"
              onClick={() =>
                saveTrackUserMeta(track, {
                  manualMood,
                  manualEnergy: Math.max(8, Math.round(((userMeta?.manualEnergy ?? mood.energy) - 6) * 10) / 10),
                })
              }
              className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-200 font-bold text-[10px] cursor-pointer hover:bg-cyan-500/30"
            >
              Nhẹ
            </button>
            <div
              className="relative flex-1 h-2 rounded-full bg-black/55 border border-white/10 overflow-hidden"
              title="Thanh Mood tham khảo — nhấn Nhẹ / Mạnh hoặc dùng Survey / Spectrum để căn tương đối"
            >
              <div
                className="h-full bg-gradient-to-r from-indigo-400 via-cyan-400 via-amber-400 to-rose-500 rounded-full transition-all"
                style={{
                  width: `${Math.max(2, Math.min(100, userMeta?.manualEnergy ?? mood.energy))}%`,
                }}
              />
            </div>
            <button
              type="button"
              onClick={() =>
                saveTrackUserMeta(track, {
                  manualMood,
                  manualEnergy: Math.min(98, Math.round(((userMeta?.manualEnergy ?? mood.energy) + 6) * 10) / 10),
                })
              }
              className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-200 font-bold text-[10px] cursor-pointer hover:bg-rose-500/30"
            >
              Mạnh
            </button>
            <span className="w-8 text-right font-bold tabular-nums text-white">
              {userMeta?.manualEnergy ?? mood.energy}
            </span>
          </div>
        )}
      </div>

      {/* Custom Personal Tags */}
      <div className="space-y-2 pt-1 border-t border-white/[0.06]">
        <div className="text-[11px] text-zinc-400 font-semibold">
          Tag cá nhân (dùng để lọc trực tiếp trong Mix Studio):
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {customTags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-500/25 border border-purple-400/40 text-[11px] font-semibold text-purple-100"
            >
              {tag}
              <button
                type="button"
                onClick={() => removeCustomTag(tag)}
                className="hover:text-rose-300 cursor-pointer"
                title="Xóa tag"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addCustomTag(tagInput);
            }}
            className="inline-flex items-center gap-1"
          >
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="Thêm tag (vd: pop metal)..."
              className="bg-black/45 border border-white/15 rounded-full px-3 py-1 text-[11px] text-white focus:border-purple-400 focus:outline-none w-44"
            />
            <button
              type="submit"
              disabled={!tagInput.trim()}
              className="px-2.5 py-1 rounded-full bg-purple-400 text-black text-[10px] font-bold disabled:opacity-40 cursor-pointer"
            >
              + Thêm
            </button>
          </form>
        </div>
        <div className="flex flex-wrap gap-1">
          {PRESET_PERSONAL_TAGS.filter((t) => !customTags.includes(t)).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => addCustomTag(preset)}
              className="px-2 py-0.5 rounded-full bg-white/[0.05] hover:bg-purple-500/20 text-[10px] text-zinc-400 hover:text-purple-200 cursor-pointer"
            >
              + {preset}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function YearlyBreakdownSection({
  yearly,
  loading,
  isArtist = false,
  onPlayTrack,
}: {
  yearly: EntityYearlyBreakdown | null;
  loading: boolean;
  isArtist?: boolean;
  onPlayTrack?: (uri: string) => void;
}) {
  const [selectedYear, setSelectedYear] = useState<string | null>(null);
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
  const [granularity, setGranularity] = useState<'year' | 'month' | 'day'>('year');
  const [metric, setMetric] = useState<'minutes' | 'plays' | 'skip'>('minutes');

  useEffect(() => {
    if (yearly?.years?.length) {
      setSelectedYear(yearly.years[yearly.years.length - 1].year);
    } else {
      setSelectedYear(null);
    }
    if (yearly?.months?.length) {
      setSelectedPeriod(yearly.months[yearly.months.length - 1].period);
    } else {
      setSelectedPeriod(null);
    }
  }, [yearly]);

  useEffect(() => {
    if (!yearly) return;
    if (granularity === 'month' && yearly.months?.length) {
      setSelectedPeriod(yearly.months[yearly.months.length - 1].period);
    } else if (granularity === 'day' && yearly.days?.length) {
      setSelectedPeriod(yearly.days[yearly.days.length - 1].period);
    }
  }, [granularity, yearly]);

  if (loading) {
    return (
      <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.06] text-xs text-zinc-400">
        Đang tải thống kê biến động...
      </div>
    );
  }
  if (!yearly || yearly.years.length === 0) {
    return null;
  }

  const periodList =
    granularity === 'month'
      ? yearly.months ?? []
      : granularity === 'day'
        ? yearly.days ?? []
        : [];

  const getYearSkipPct = (y: (typeof yearly.years)[number]) =>
    y.skipPct ?? (y.plays > 0 ? Math.round((y.skippedCount / y.plays) * 1000) / 10 : 0);
  const getPeriodSkipPct = (p: (typeof periodList)[number]) =>
    p.skipPct ?? (p.plays > 0 ? Math.round((p.skippedCount / p.plays) * 1000) / 10 : 0);

  const maxVal = Math.max(
    1,
    ...(granularity === 'year'
      ? yearly.years.map((y) =>
          metric === 'minutes' ? y.msPlayed : metric === 'plays' ? y.plays : getYearSkipPct(y)
        )
      : periodList.map((p) =>
          metric === 'minutes' ? p.msPlayed : metric === 'plays' ? p.plays : getPeriodSkipPct(p)
        ))
  );
  const activeYearStat =
    yearly.years.find((y) => y.year === selectedYear) ?? yearly.years[yearly.years.length - 1];
  const activePeriodStat =
    periodList.find((p) => p.period === selectedPeriod) ?? periodList[periodList.length - 1];

  const formatPeriodLabel = (p: string) => {
    const parts = p.split('-');
    if (parts.length === 2) return `${parts[1]}/${parts[0].slice(2)}`;
    if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
    return p;
  };
  const formatPeriodFull = (p: string) => {
    const parts = p.split('-');
    if (parts.length === 2) return `Tháng ${parts[1]}/${parts[0]}`;
    if (parts.length === 3) return `Ngày ${parts[2]}/${parts[1]}/${parts[0]}`;
    return p;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
          <CalendarRange className="w-3.5 h-3.5 text-cyan-400" />
          Biến động ({yearly.years.length} năm • {yearly.months?.length ?? 0} tháng • {yearly.totalPlays.toLocaleString('vi-VN')} lượt)
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-0.5 bg-white/[0.05] p-0.5 rounded-full text-[10px]">
            {(
              [
                { id: 'year', label: 'Năm' },
                { id: 'month', label: 'Tháng' },
                { id: 'day', label: 'Ngày' },
              ] as const
            ).map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGranularity(g.id)}
                className={`px-2 py-0.5 rounded-full font-semibold cursor-pointer ${
                  granularity === g.id ? 'bg-cyan-400 text-black' : 'text-zinc-300'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-0.5 bg-white/[0.05] p-0.5 rounded-full text-[10px]">
            <button
              type="button"
              onClick={() => setMetric('minutes')}
              className={`px-2 py-0.5 rounded-full font-semibold cursor-pointer ${
                metric === 'minutes' ? 'bg-[var(--accent-primary)] text-black' : 'text-zinc-300'
              }`}
            >
              Phút
            </button>
            <button
              type="button"
              onClick={() => setMetric('plays')}
              className={`px-2 py-0.5 rounded-full font-semibold cursor-pointer ${
                metric === 'plays' ? 'bg-[var(--accent-primary)] text-black' : 'text-zinc-300'
              }`}
            >
              Lượt nghe
            </button>
            <button
              type="button"
              onClick={() => setMetric('skip')}
              className={`px-2 py-0.5 rounded-full font-semibold cursor-pointer ${
                metric === 'skip' ? 'bg-amber-400 text-black' : 'text-zinc-300'
              }`}
            >
              Skip %
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Bar chart */}
      <div className="p-4 rounded-2xl bg-white/[0.035] border border-white/[0.08] space-y-2">
        <div className="text-[10px] text-zinc-400">
          Nhấn vào từng cột ({granularity === 'year' ? 'năm' : granularity === 'month' ? 'tháng' : 'ngày có nghe'}) để xem chi tiết{isArtist && granularity === 'year' ? ' & danh sách bài hát' : ''}:
        </div>
        {granularity === 'year' ? (
          <div className="h-32 flex items-end gap-2 pt-3">
            {yearly.years.map((y) => {
              const skipPct = getYearSkipPct(y);
              const rawVal =
                metric === 'minutes' ? y.msPlayed : metric === 'plays' ? y.plays : skipPct;
              const hPct =
                rawVal === 0 && metric === 'skip'
                  ? 4
                  : Math.max(10, Math.round((rawVal / maxVal) * 100));
              const isSelected = activeYearStat?.year === y.year;
              return (
                <button
                  key={y.year}
                  type="button"
                  onClick={() => setSelectedYear(y.year)}
                  className={`h-full flex-1 flex flex-col items-center justify-end gap-1 rounded-lg px-1 py-1 transition cursor-pointer ${
                    isSelected ? 'bg-white/[0.08] ring-1 ring-[var(--accent-primary)]/60' : 'hover:bg-white/[0.04]'
                  }`}
                  title={`${y.year}: ${formatMinutes(y.msPlayed)} • ${y.plays} lượt • Skip ${skipPct}%`}
                >
                  <span className="text-[10px] font-semibold text-zinc-200 tabular-nums">
                    {metric === 'minutes'
                      ? `${Math.round(y.msPlayed / 60_000)}p`
                      : metric === 'plays'
                        ? `${y.plays}x`
                        : `${skipPct}%`}
                  </span>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        metric === 'skip'
                          ? 'bg-gradient-to-t from-amber-500/70 to-rose-400'
                          : isSelected
                            ? 'bg-gradient-to-t from-emerald-400 to-[var(--accent-primary)]'
                            : 'bg-gradient-to-t from-cyan-500/60 to-[var(--accent-primary)]/75'
                      }`}
                      style={{ height: `${hPct}%` }}
                    />
                  </div>
                  <span
                    className={`text-[10px] font-bold tabular-nums ${
                      isSelected ? 'text-[var(--accent-primary)]' : 'text-zinc-300'
                    }`}
                  >
                    {y.year}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="h-32 flex items-end gap-1.5 pt-3 overflow-x-auto pb-1">
            {periodList.map((p) => {
              const skipPct = getPeriodSkipPct(p);
              const rawVal =
                metric === 'minutes' ? p.msPlayed : metric === 'plays' ? p.plays : skipPct;
              const hPct =
                rawVal === 0 && metric === 'skip'
                  ? 4
                  : Math.max(10, Math.round((rawVal / maxVal) * 100));
              const isSelected = activePeriodStat?.period === p.period;
              return (
                <button
                  key={p.period}
                  type="button"
                  onClick={() => setSelectedPeriod(p.period)}
                  className={`h-full min-w-[36px] flex-1 flex flex-col items-center justify-end gap-1 rounded-lg px-1 py-1 transition cursor-pointer ${
                    isSelected ? 'bg-white/[0.08] ring-1 ring-cyan-400/60' : 'hover:bg-white/[0.04]'
                  }`}
                  title={`${formatPeriodFull(p.period)}: ${formatMinutes(p.msPlayed)} • ${p.plays} lượt • Skip ${skipPct}%`}
                >
                  <span className="text-[9px] font-semibold text-zinc-200 tabular-nums">
                    {metric === 'minutes'
                      ? `${Math.round(p.msPlayed / 60_000)}p`
                      : metric === 'plays'
                        ? `${p.plays}x`
                        : `${skipPct}%`}
                  </span>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        metric === 'skip'
                          ? 'bg-gradient-to-t from-amber-500/70 to-rose-400'
                          : isSelected
                            ? 'bg-gradient-to-t from-emerald-400 to-cyan-300'
                            : 'bg-gradient-to-t from-cyan-500/60 to-cyan-400/75'
                      }`}
                      style={{ height: `${hPct}%` }}
                    />
                  </div>
                  <span
                    className={`text-[9px] font-bold tabular-nums whitespace-nowrap ${
                      isSelected ? 'text-cyan-300' : 'text-zinc-400'
                    }`}
                  >
                    {formatPeriodLabel(p.period)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Period Drill-Down (Month / Day) */}
      {granularity !== 'year' && activePeriodStat && (() => {
        const skipPct = getPeriodSkipPct(activePeriodStat);
        const skipDelta = activePeriodStat.skipDeltaFromPrevPeriod ?? null;
        const prevLabel = granularity === 'month' ? 'tháng trước' : 'ngày trước';
        return (
          <div className="p-3.5 rounded-2xl bg-white/[0.05] border border-cyan-400/35 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-black text-cyan-300">
                {formatPeriodFull(activePeriodStat.period)}
              </span>
              <span className="text-xs font-semibold text-white">
                {activePeriodStat.plays.toLocaleString('vi-VN')} lượt nghe •{' '}
                {formatMinutes(activePeriodStat.msPlayed)}
                {typeof activePeriodStat.activeDays === 'number'
                  ? ` • ${activePeriodStat.activeDays} ngày`
                  : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="px-2 py-0.5 rounded-full bg-white/10 text-zinc-200 font-semibold">
                Skip: {skipPct}% ({activePeriodStat.skippedCount}/{activePeriodStat.plays})
              </span>
              {skipDelta !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    skipDelta <= 0
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {skipDelta <= 0 ? (
                    <TrendingDown className="w-2.5 h-2.5" />
                  ) : (
                    <TrendingUp className="w-2.5 h-2.5" />
                  )}
                  {skipDelta > 0 ? `+${skipDelta}%` : `${skipDelta}%`} skip vs {prevLabel}
                </span>
              )}
              {typeof activePeriodStat.deltaPercentFromPrevPeriod === 'number' && (
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    activePeriodStat.deltaPercentFromPrevPeriod >= 0
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : 'bg-zinc-500/20 text-zinc-300'
                  }`}
                >
                  {activePeriodStat.deltaPercentFromPrevPeriod >= 0 ? '+' : ''}
                  {activePeriodStat.deltaPercentFromPrevPeriod}% phút vs {prevLabel}
                </span>
              )}
            </div>
          </div>
        );
      })()}

      {/* Selected Year Drill-Down */}
      {granularity === 'year' && activeYearStat && (
        <div className="p-3.5 rounded-2xl bg-white/[0.05] border border-[var(--accent-primary)]/35 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-black text-[var(--accent-primary)]">
                Năm {activeYearStat.year}
              </span>
              <span className="text-xs font-semibold text-white">
                {activeYearStat.plays.toLocaleString('vi-VN')} lượt nghe •{' '}
                {formatMinutes(activeYearStat.msPlayed)}
                {isArtist && activeYearStat.uniqueTracksCount
                  ? ` • ${activeYearStat.uniqueTracksCount} bài đã nghe`
                  : ''}
                {` • ${activeYearStat.activeDays} ngày`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-semibold text-zinc-200">
                Skip: {getYearSkipPct(activeYearStat)}% ({activeYearStat.skippedCount}/{activeYearStat.plays})
              </span>
              {typeof activeYearStat.skipDeltaFromPrevYear === 'number' && (
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    activeYearStat.skipDeltaFromPrevYear <= 0
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {activeYearStat.skipDeltaFromPrevYear <= 0 ? (
                    <TrendingDown className="w-2.5 h-2.5" />
                  ) : (
                    <TrendingUp className="w-2.5 h-2.5" />
                  )}
                  {activeYearStat.skipDeltaFromPrevYear > 0
                    ? `+${activeYearStat.skipDeltaFromPrevYear}%`
                    : `${activeYearStat.skipDeltaFromPrevYear}%`}{' '}
                  skip vs năm trước
                </span>
              )}
              {activeYearStat.deltaPercentFromPrevYear !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    activeYearStat.deltaPercentFromPrevYear >= 0
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {activeYearStat.deltaPercentFromPrevYear >= 0 ? (
                    <TrendingUp className="w-2.5 h-2.5" />
                  ) : (
                    <TrendingDown className="w-2.5 h-2.5" />
                  )}
                  {activeYearStat.deltaPercentFromPrevYear >= 0 ? '+' : ''}
                  {activeYearStat.deltaPercentFromPrevYear}% phút vs năm trước
                </span>
              )}
            </div>
          </div>

          {isArtist && activeYearStat.tracks && activeYearStat.tracks.length > 0 && (
            <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
              {activeYearStat.tracks.map((tr, i) => (
                <div
                  key={`${tr.uri || tr.name}-${i}`}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/[0.05] text-xs"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="text-[10px] font-bold text-zinc-500 w-4">#{i + 1}</span>
                    <div className="min-w-0">
                      <div className="font-semibold text-zinc-100 truncate">{tr.name}</div>
                      {tr.album && (
                        <div className="text-[10px] text-zinc-400 truncate">{tr.album}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-semibold text-zinc-300 tabular-nums">
                      {tr.plays} lượt • {formatMinutes(tr.msPlayed)}
                    </span>
                    {tr.uri && onPlayTrack && (
                      <button
                        type="button"
                        onClick={() => onPlayTrack(tr.uri)}
                        className="p-1.5 rounded-full bg-white/10 hover:bg-[var(--accent-primary)] hover:text-black transition cursor-pointer"
                        title="Phát bài này"
                      >
                        <Play className="w-3 h-3 fill-current" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Year cards with % delta */}
      <div className="grid sm:grid-cols-2 gap-2">
        {yearly.years
          .slice()
          .reverse()
          .map((y) => (
            <button
              key={y.year}
              type="button"
              onClick={() => setSelectedYear(y.year)}
              className={`p-3 rounded-xl text-left border space-y-1 transition cursor-pointer ${
                activeYearStat?.year === y.year
                  ? 'bg-white/[0.08] border-[var(--accent-primary)]/45'
                  : 'bg-white/[0.04] border-white/[0.07] hover:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-black text-white">{y.year}</span>
                {y.deltaPercentFromPrevYear !== null && (
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      y.deltaPercentFromPrevYear >= 0
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {y.deltaPercentFromPrevYear >= 0 ? (
                      <TrendingUp className="w-2.5 h-2.5" />
                    ) : (
                      <TrendingDown className="w-2.5 h-2.5" />
                    )}
                    {y.deltaPercentFromPrevYear >= 0 ? '+' : ''}
                    {y.deltaPercentFromPrevYear}% vs năm trước
                  </span>
                )}
              </div>
              <div className="text-xs font-semibold text-zinc-200">
                {formatMinutes(y.msPlayed)} • {y.plays.toLocaleString('vi-VN')} lượt
                {isArtist && y.uniqueTracksCount ? ` • ${y.uniqueTracksCount} bài` : ''} •{' '}
                {y.activeDays} ngày
              </div>
              {y.topTrackName && (
                <div className="text-[11px] text-zinc-400 truncate">
                  Top: <span className="text-zinc-200">{y.topTrackName}</span>
                </div>
              )}
            </button>
          ))}
      </div>
    </div>
  );
}

export function InspectorModal({
  target,
  onClose,
  onSelectTarget,
  onPlayTrack,
  getTrackStat,
  getArtistStat,
  topArtists,
  topTracks,
  historyStats,
  artistGenresMap,
  artistImagesCache,
}: InspectorModalProps) {
  const [yearly, setYearly] = useState<EntityYearlyBreakdown | null>(null);
  const [yearlyLoading, setYearlyLoading] = useState(false);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  useEffect(() => {
    if (!target || !window.spotifyBridge?.getEntityYearly) {
      setYearly(null);
      return;
    }
    let cancelled = false;
    setYearlyLoading(true);
    const query =
      target.type === 'track'
        ? {
            type: 'track' as const,
            uri: target.track.uri,
            name: target.track.name,
            artist: target.track.artists?.[0]?.name ?? '',
          }
        : {
            type: 'artist' as const,
            name: target.name,
          };

    void window.spotifyBridge
      .getEntityYearly(query)
      .then((res) => {
        if (!cancelled) setYearly(res);
      })
      .catch(() => {
        if (!cancelled) setYearly(null);
      })
      .finally(() => {
        if (!cancelled) setYearlyLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [target]);

  const openSpotifyUrl = (url?: string) => {
    if (!url) return;
    void window.spotifyBridge?.openExternal(url);
  };

  return createPortal(
    <AnimatePresence>
      {target && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88vh] rounded-3xl glass-panel flex flex-col overflow-hidden"
          >
            {target.type === 'track' ? (
              (() => {
                const { track } = target;
                const stat = getTrackStat(track);
                const avgMsPerPlay =
                  stat && stat.plays > 0 ? Math.round(stat.msPlayed / stat.plays) : 0;
                const skipPct =
                  stat && stat.plays > 0
                    ? Math.round((stat.skippedCount / stat.plays) * 100)
                    : 0;

                const trackGenres = Array.from(
                  new Set(
                    (track.artists ?? []).flatMap(
                      (a) => artistGenresMap[a.name.toLowerCase()] ?? []
                    )
                  )
                );

                return (
                  <>
                    {/* Track Header */}
                    <div className="p-6 border-b border-white/10 flex flex-col sm:flex-row sm:items-end gap-5 bg-gradient-to-b from-white/[0.06] to-transparent relative">
                      <button
                        type="button"
                        onClick={onClose}
                        className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 cursor-pointer"
                        title="Đóng (Esc)"
                      >
                        <X className="w-4 h-4" />
                      </button>

                      {track.album?.images?.[0]?.url ? (
                        <img
                          src={track.album.images[0].url}
                          alt={track.name}
                          className="w-32 h-32 rounded-2xl object-cover shadow-2xl border border-white/15 shrink-0"
                        />
                      ) : (
                        <div className="w-32 h-32 rounded-2xl bg-zinc-800 flex items-center justify-center shrink-0">
                          <Music2 className="w-10 h-10 text-zinc-500" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-2 pr-8">
                        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                          <span>Chi tiết bài hát</span>
                          {track.explicit && (
                            <span className="px-1.5 py-0.5 rounded bg-white/15 text-white text-[9px] inline-flex items-center gap-0.5">
                              <ShieldAlert className="w-2.5 h-2.5" /> EXPLICIT
                            </span>
                          )}
                        </div>
                        <h2 className="text-2xl font-black text-white chromatic-text leading-tight">
                          {track.name}
                        </h2>
                        <div className="flex flex-wrap items-center gap-1.5 text-sm text-zinc-300">
                          {(track.artists ?? []).map((a, idx) => (
                            <span key={`${a.name}-${idx}`} className="inline-flex items-center">
                              <button
                                type="button"
                                onClick={() => {
                                  const matched = topArtists.find(
                                    (ta) => ta.name.toLowerCase() === a.name.toLowerCase()
                                  );
                                  onSelectTarget({ type: 'artist', name: a.name, artist: matched });
                                }}
                                className="hover:text-[var(--accent-primary)] hover:underline font-semibold cursor-pointer"
                              >
                                {a.name}
                              </button>
                              {idx < (track.artists?.length ?? 0) - 1 && (
                                <span className="mr-1">,</span>
                              )}
                            </span>
                          ))}
                        </div>

                        {trackGenres.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {trackGenres.slice(0, 4).map((g) => (
                              <span
                                key={g}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-[10px] text-zinc-200 capitalize"
                              >
                                <Tag className="w-2.5 h-2.5 text-violet-300" />
                                {g}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <button
                            type="button"
                            onClick={() => onPlayTrack(track.uri)}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--accent-primary)] text-black font-bold text-xs hover:brightness-110 cursor-pointer shadow-lg"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            Phát bài này trên Spotify
                          </button>
                          {track.external_urls?.spotify && (
                            <button
                              type="button"
                              onClick={() => openSpotifyUrl(track.external_urls.spotify)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Mở Spotify
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Track Body */}
                    <div className="flex-1 overflow-y-auto p-6 space-y-5">
                      {/* Personal History Stats */}
                      <div className="space-y-2.5">
                        <div className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                          <Flame className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                          Thống kê nghe cá nhân (Local DB)
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          <StatTile
                            label="Lượt nghe"
                            value={stat ? `${stat.plays.toLocaleString('vi-VN')} lần` : 'Chưa ghi nhận'}
                          />
                          <StatTile
                            label="Tổng thời gian"
                            value={stat ? formatMinutes(stat.msPlayed) : '—'}
                            highlight
                          />
                          <StatTile
                            label="TB mỗi lượt"
                            value={avgMsPerPlay > 0 ? formatDurationMs(avgMsPerPlay) : '—'}
                          />
                          <StatTile
                            label="Nghe từ ngày"
                            value={formatShortDate(stat?.firstPlayedTs)}
                          />
                          <StatTile
                            label="Nghe gần nhất"
                            value={formatRelativeDays(stat?.lastPlayedTs)}
                            sub={stat ? formatShortDate(stat.lastPlayedTs) : undefined}
                          />
                          <StatTile
                            label="Skip Rate"
                            value={stat ? `${skipPct}%` : '—'}
                            sub={stat ? `${stat.skippedCount} lần skip` : undefined}
                          />
                        </div>
                      </div>

                      {/* Personal Custom Tags, Mood Override & Audio Waveform */}
                      <TrackPersonalTagMoodSection
                        track={track}
                        historyStats={historyStats}
                        artistGenresMap={artistGenresMap}
                      />

                      {/* Year-by-year evolution */}
                      <YearlyBreakdownSection
                        yearly={yearly}
                        loading={yearlyLoading}
                      />

                      {/* Spotify Metadata */}
                      <div className="space-y-2.5">
                        <div className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                          <Disc3 className="w-3.5 h-3.5 text-emerald-400" />
                          Thông số từ Spotify API
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          <StatTile
                            label="Album"
                            value={track.album?.name || '—'}
                            sub={
                              track.album?.album_type
                                ? `${track.album.album_type.toUpperCase()}${
                                    track.album.total_tracks
                                      ? ` • ${track.album.total_tracks} bài`
                                      : ''
                                  }`
                                : undefined
                            }
                          />
                          <StatTile
                            label="Ngày phát hành"
                            value={track.album?.release_date || '—'}
                          />
                          <StatTile
                            label="Thời lượng"
                            value={formatDurationMs(track.duration_ms)}
                            sub={`${track.duration_ms.toLocaleString('vi-VN')} ms`}
                          />
                          <StatTile
                            label="Độ phổ biến"
                            value={
                              typeof track.popularity === 'number'
                                ? `${track.popularity} / 100`
                                : '—'
                            }
                          />
                          <StatTile
                            label="Vị trí đĩa"
                            value={
                              track.track_number
                                ? `Track #${track.track_number}${
                                    track.disc_number ? ` (Disc ${track.disc_number})` : ''
                                  }`
                                : '—'
                            }
                          />
                          <StatTile
                            label="Thị trường khả dụng"
                            value={
                              track.available_markets?.length
                                ? `${track.available_markets.length} quốc gia`
                                : 'Toàn cầu / API'
                            }
                          />
                        </div>
                        <div className="p-2.5 rounded-xl bg-black/30 border border-white/5 text-[11px] text-zinc-400 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <Hash className="w-3 h-3 shrink-0" />
                            <span className="truncate">{track.uri}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()
            ) : (
              (() => {
                const artistName = target.name;
                const matchedObj =
                  target.artist ??
                  topArtists.find((a) => a.name.toLowerCase() === artistName.toLowerCase()) ??
                  null;
                const stat = getArtistStat(artistName);
                const portrait =
                  matchedObj?.images?.[0]?.url ?? artistImagesCache[artistName.toLowerCase()];
                const genres =
                  (matchedObj?.genres?.length
                    ? matchedObj.genres
                    : artistGenresMap[artistName.toLowerCase()]) ?? [];
                const skipPct =
                  stat && stat.plays > 0
                    ? Math.round((stat.skippedCount / stat.plays) * 100)
                    : 0;

                const relatedTracks = topTracks.filter((t) =>
                  (t.artists ?? []).some((a) => a.name.toLowerCase() === artistName.toLowerCase())
                );
                const localTracks =
                  yearly?.artistTracks ??
                  (historyStats?.topTracks ?? []).filter((t) =>
                    t.artist.toLowerCase().includes(artistName.toLowerCase())
                  );

                return (
                  <>
                    {/* Artist Header */}
                    <div className="p-6 border-b border-white/10 flex flex-col sm:flex-row sm:items-end gap-5 bg-gradient-to-b from-white/[0.06] to-transparent relative">
                      <button
                        type="button"
                        onClick={onClose}
                        className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 cursor-pointer"
                        title="Đóng (Esc)"
                      >
                        <X className="w-4 h-4" />
                      </button>

                      {portrait ? (
                        <img
                          src={portrait}
                          alt={artistName}
                          className="w-28 h-28 rounded-full object-cover shadow-2xl ring-2 ring-white/20 shrink-0"
                        />
                      ) : (
                        <div className="w-28 h-28 rounded-full bg-gradient-to-br from-[var(--accent-primary)]/40 to-[var(--accent-tertiary)]/40 flex items-center justify-center text-3xl font-black text-white shrink-0">
                          {artistName.slice(0, 1).toUpperCase()}
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-2 pr-8">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5" />
                          Chi tiết nghệ sĩ
                        </div>
                        <h2 className="text-2xl sm:text-3xl font-black text-white chromatic-text leading-tight truncate">
                          {artistName}
                        </h2>

                        {genres.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {genres.slice(0, 5).map((g) => (
                              <span
                                key={g}
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] text-zinc-200 capitalize"
                              >
                                <Tag className="w-2.5 h-2.5 text-violet-300" />
                                {g}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {relatedTracks[0] && (
                            <button
                              type="button"
                              onClick={() => onPlayTrack(relatedTracks[0].uri)}
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--accent-primary)] text-black font-bold text-xs hover:brightness-110 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              Phát nhạc của {artistName}
                            </button>
                          )}
                          {matchedObj?.external_urls?.spotify && (
                            <button
                              type="button"
                              onClick={() => openSpotifyUrl(matchedObj.external_urls.spotify)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Mở Spotify
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Artist Body */}
                    <div className="flex-1 overflow-y-auto p-6 space-y-5">
                      {/* Local History Stats */}
                      <div className="space-y-2.5">
                        <div className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                          Thống kê cá nhân (Local DB)
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          <StatTile
                            label="Tổng thời gian"
                            value={stat ? formatMinutes(stat.msPlayed) : 'Chưa ghi nhận'}
                            highlight
                          />
                          <StatTile
                            label="Tổng lượt phát"
                            value={stat ? `${stat.plays.toLocaleString('vi-VN')} lần` : '—'}
                          />
                          <StatTile
                            label="Số bài đã nghe"
                            value={stat ? `${stat.uniqueTracksCount} bài` : '—'}
                          />
                          <StatTile
                            label="Số ngày hoạt động"
                            value={stat ? `${stat.activeDaysCount} ngày` : '—'}
                          />
                          <StatTile
                            label="Nghe từ ngày"
                            value={formatShortDate(stat?.firstPlayedTs)}
                          />
                          <StatTile
                            label="Gần đây nhất"
                            value={formatRelativeDays(stat?.lastPlayedTs)}
                            sub={stat ? `Skip: ${skipPct}%` : undefined}
                          />
                        </div>
                      </div>

                      {/* Year-by-year evolution */}
                      <YearlyBreakdownSection
                        yearly={yearly}
                        loading={yearlyLoading}
                        isArtist
                        onPlayTrack={onPlayTrack}
                      />

                      {/* Spotify Profile Metadata */}
                      {matchedObj && (
                        <div className="space-y-2.5">
                          <div className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                            Thông số Spotify
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                            <StatTile
                              label="Followers"
                              value={
                                (matchedObj.followers?.total ?? 0) > 0
                                  ? matchedObj.followers.total.toLocaleString('vi-VN')
                                  : 'Dev Mode (ẩn)'
                              }
                            />
                            <StatTile
                              label="Popularity"
                              value={
                                typeof matchedObj.popularity === 'number'
                                  ? `${matchedObj.popularity} / 100`
                                  : '—'
                              }
                            />
                            <StatTile
                              label="Thể loại chính"
                              value={genres[0] ?? '—'}
                            />
                          </div>
                        </div>
                      )}

                      {/* Tracks by Artist */}
                      {(relatedTracks.length > 0 || localTracks.length > 0) && (
                        <div className="space-y-2.5">
                          <div className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-violet-400" />
                            Bài hát của {artistName} bạn hay nghe
                          </div>
                          <div className="space-y-1.5">
                            {relatedTracks.length > 0
                              ? relatedTracks.slice(0, 8).map((t) => {
                                  const ts = getTrackStat(t);
                                  return (
                                    <div
                                      key={t.id}
                                      onClick={() => onSelectTarget({ type: 'track', track: t })}
                                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.05] cursor-pointer transition"
                                    >
                                      <div className="flex items-center gap-3 min-w-0">
                                        {t.album?.images?.[0]?.url && (
                                          <img
                                            src={t.album.images[0].url}
                                            alt={t.name}
                                            className="w-9 h-9 rounded object-cover shrink-0"
                                          />
                                        )}
                                        <div className="min-w-0">
                                          <div className="text-xs font-semibold text-white truncate">
                                            {t.name}
                                          </div>
                                          <div className="text-[11px] text-zinc-400 truncate">
                                            {t.album?.name}
                                            {ts ? ` • ${ts.plays} lần • ${formatMinutes(ts.msPlayed)}` : ''}
                                          </div>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onPlayTrack(t.uri);
                                        }}
                                        className="p-2 rounded-full bg-white/10 hover:bg-[var(--accent-primary)] hover:text-black text-white cursor-pointer shrink-0"
                                        title="Phát bài này"
                                      >
                                        <Play className="w-3 h-3 fill-current" />
                                      </button>
                                    </div>
                                  );
                                })
                              : localTracks.slice(0, 8).map((t) => (
                                  <div
                                    key={t.uri || t.name}
                                    className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.05]"
                                  >
                                    <div className="min-w-0">
                                      <div className="text-xs font-semibold text-white truncate">
                                        {t.name}
                                      </div>
                                      <div className="text-[11px] text-zinc-400 truncate">
                                        {t.album} • {t.plays} lần • {formatMinutes(t.msPlayed)}
                                      </div>
                                    </div>
                                    {t.uri && (
                                      <button
                                        type="button"
                                        onClick={() => onPlayTrack(t.uri)}
                                        className="p-2 rounded-full bg-white/10 hover:bg-[var(--accent-primary)] hover:text-black text-white cursor-pointer shrink-0"
                                        title="Phát bài này"
                                      >
                                        <Play className="w-3 h-3 fill-current" />
                                      </button>
                                    )}
                                  </div>
                                ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
