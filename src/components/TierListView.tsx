import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Flame,
  Minus,
  Moon,
  Play,
  Plus,
  Search,
  Sparkles,
  Swords,
  Waves,
} from 'lucide-react';
import type { HistoryStats } from '../types/history';
import type { SpotifyTrackItem } from '../types/recap';
import { estimateTrackMood, getSkipMetrics, getTrackTags } from '../lib/mixAnalysis';
import { getTrackAudioKey, useAudioAnalysisCache } from '../lib/audioWaveform';
import {
  applyRelativeEnergyComparison,
  getTrackUserMeta,
  saveTrackUserMeta,
  useTrackUserMetaMap,
  type TrackTier,
} from '../lib/userTrackMeta';

interface TierListViewProps {
  topTracks: SpotifyTrackItem[];
  likedTracks: SpotifyTrackItem[];
  playingTrack: SpotifyTrackItem | null;
  historyStats: HistoryStats | null;
  artistGenresMap: Record<string, string[]>;
  onPlayTrack: (uri: string) => void;
  onPlayTrackList: (uris: string[], label: string) => void;
}

interface IntensityTierConfig {
  tier: TrackTier;
  label: string;
  title: string;
  min: number;
  max: number;
  lowLabel: string;
  highLabel: string;
  badgeClass: string;
  rowBorder: string;
  spectrumBg: string;
  dotColor: string;
}

const INTENSITY_TIERS: IntensityTierConfig[] = [
  {
    tier: 'S',
    label: 'S',
    title: 'Cực Mạnh / Bùng Nổ',
    min: 85,
    max: 100,
    lowLabel: '85 • Cháy vừa',
    highLabel: '100 • Đỉnh nóc',
    badgeClass: 'from-rose-500 via-fuchsia-500 to-amber-400 text-white',
    rowBorder: 'border-rose-400/40 bg-rose-500/[0.06]',
    spectrumBg: 'from-amber-400/50 via-rose-500/70 to-fuchsia-500/85',
    dotColor: 'bg-rose-400 border-white',
  },
  {
    tier: 'A',
    label: 'A',
    title: 'Mạnh / Cao Trào',
    min: 68,
    max: 84,
    lowLabel: '68 • Nhịp nhanh',
    highLabel: '84 • Gần S',
    badgeClass: 'from-amber-400 to-orange-500 text-black',
    rowBorder: 'border-amber-400/35 bg-amber-500/[0.05]',
    spectrumBg: 'from-yellow-400/40 via-amber-500/65 to-orange-500/80',
    dotColor: 'bg-amber-400 border-white',
  },
  {
    tier: 'B',
    label: 'B',
    title: 'Vừa / Groove',
    min: 48,
    max: 67,
    lowLabel: '48 • Thoải mái',
    highLabel: '67 • Hơi sung',
    badgeClass: 'from-emerald-400 to-teal-400 text-black',
    rowBorder: 'border-emerald-400/30 bg-emerald-500/[0.04]',
    spectrumBg: 'from-teal-400/35 via-emerald-400/55 to-lime-400/70',
    dotColor: 'bg-emerald-400 border-white',
  },
  {
    tier: 'C',
    label: 'C',
    title: 'Nhẹ Nhàng',
    min: 28,
    max: 47,
    lowLabel: '28 • Êm dịu',
    highLabel: '47 • Nhịp nhẹ',
    badgeClass: 'from-cyan-400 to-sky-500 text-black',
    rowBorder: 'border-cyan-400/25 bg-cyan-500/[0.04]',
    spectrumBg: 'from-sky-500/35 via-cyan-400/55 to-teal-400/65',
    dotColor: 'bg-cyan-400 border-white',
  },
  {
    tier: 'D',
    label: 'D',
    title: 'Siêu Chill / Trầm',
    min: 0,
    max: 27,
    lowLabel: '0 • Tĩnh lặng',
    highLabel: '27 • Chill nhẹ',
    badgeClass: 'from-indigo-400 to-violet-500 text-white',
    rowBorder: 'border-indigo-400/25 bg-indigo-500/[0.04]',
    spectrumBg: 'from-slate-500/35 via-indigo-500/55 to-violet-500/65',
    dotColor: 'bg-indigo-400 border-white',
  },
];

function energyToIntensityTier(energy: number): TrackTier {
  if (energy >= 85) return 'S';
  if (energy >= 68) return 'A';
  if (energy >= 48) return 'B';
  if (energy >= 28) return 'C';
  return 'D';
}

function tierMidEnergy(tier: TrackTier): number {
  const cfg = INTENSITY_TIERS.find((c) => c.tier === tier);
  return cfg ? Math.round((cfg.min + cfg.max) / 2) : 55;
}

function clampEnergy(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function TierListView({
  topTracks,
  likedTracks,
  playingTrack,
  historyStats,
  artistGenresMap,
  onPlayTrack,
  onPlayTrackList,
}: TierListViewProps) {
  const [subTab, setSubTab] = useState<'tier' | 'duel'>('tier');
  const [search, setSearch] = useState('');
  const [sourcePool, setSourcePool] = useState<'all' | 'top' | 'liked'>('all');
  const [filterMode, setFilterMode] = useState<'all' | 'calibrated'>('all');
  const [selectedUri, setSelectedUri] = useState<string | null>(null);
  const [duelPair, setDuelPair] = useState<[number, number]>([0, 1]);
  const [duelCount, setDuelCount] = useState(0);

  const userMetaMap = useTrackUserMetaMap();
  const audioCache = useAudioAnalysisCache();

  // Deduplicated pool of candidate tracks
  const poolTracks = useMemo(() => {
    const raw =
      sourcePool === 'top'
        ? topTracks
        : sourcePool === 'liked'
          ? likedTracks
          : [...topTracks, ...likedTracks];
    const seen = new Set<string>();
    const list: SpotifyTrackItem[] = [];
    if (playingTrack?.uri && !seen.has(playingTrack.uri)) {
      seen.add(playingTrack.uri);
      list.push(playingTrack);
    }
    for (const tr of raw) {
      if (tr?.uri && !seen.has(tr.uri)) {
        seen.add(tr.uri);
        list.push(tr);
      }
    }
    return list;
  }, [sourcePool, topTracks, likedTracks, playingTrack]);

  const enrichedPool = useMemo(() => {
    return poolTracks.map((track) => {
      const meta = getTrackUserMeta(track, userMetaMap);
      const audio = audioCache[getTrackAudioKey(track)];
      const skip = getSkipMetrics(track, historyStats);
      const mood = estimateTrackMood(
        track,
        getTrackTags(track, artistGenresMap, meta),
        skip,
        { audio, userMeta: meta }
      );
      const effectiveEnergy =
        typeof meta?.manualEnergy === 'number' ? clampEnergy(meta.manualEnergy) : mood.energy;
      const intensityTier = energyToIntensityTier(effectiveEnergy);
      const isCalibrated = typeof meta?.manualEnergy === 'number';
      return { track, meta, mood, skip, effectiveEnergy, intensityTier, isCalibrated };
    });
  }, [poolTracks, userMetaMap, audioCache, historyStats, artistGenresMap]);

  const filteredPool = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedPool.filter((it) => {
      if (filterMode === 'calibrated' && !it.isCalibrated) return false;
      if (!q) return true;
      return (
        it.track.name.toLowerCase().includes(q) ||
        (it.track.artists ?? []).some((a) => a.name.toLowerCase().includes(q))
      );
    });
  }, [enrichedPool, filterMode, search]);

  const tieredMap = useMemo(() => {
    const map: Record<TrackTier, typeof filteredPool> = {
      S: [],
      A: [],
      B: [],
      C: [],
      D: [],
    };
    for (const item of filteredPool) {
      map[item.intensityTier].push(item);
    }
    // Sort left-to-right along each tier's spectrum (low -> high intensity within the tier)
    for (const t of ['S', 'A', 'B', 'C', 'D'] as const) {
      map[t].sort((a, b) => a.effectiveEnergy - b.effectiveEnergy);
    }
    return map;
  }, [filteredPool]);

  const calibratedCount = useMemo(
    () => enrichedPool.filter((x) => x.isCalibrated).length,
    [enrichedPool]
  );

  const selectedItem = useMemo(() => {
    if (!selectedUri) return null;
    return enrichedPool.find((x) => x.track.uri === selectedUri) ?? null;
  }, [enrichedPool, selectedUri]);

  function setTrackEnergy(track: SpotifyTrackItem, nextEnergy: number) {
    const clamped = clampEnergy(nextEnergy);
    const tier = energyToIntensityTier(clamped);
    saveTrackUserMeta(track, {
      manualEnergy: clamped,
      manualMood: clamped >= 68 ? 'peak' : clamped >= 42 ? 'mid' : 'chill',
      tier,
    });
  }

  function pickNextPair(preferPlaying = false) {
    if (enrichedPool.length < 2) return;
    const cap = Math.min(enrichedPool.length, 80);
    let idxA = 0;
    if (preferPlaying && playingTrack?.uri) {
      const found = enrichedPool.findIndex((x) => x.track.uri === playingTrack.uri);
      idxA = found >= 0 ? found : Math.floor(Math.random() * cap);
    } else {
      idxA = Math.floor(Math.random() * cap);
    }
    let idxB = Math.floor(Math.random() * cap);
    if (idxB === idxA) idxB = (idxA + 1) % enrichedPool.length;
    setDuelPair([idxA, idxB]);
  }

  const itemA = enrichedPool[duelPair[0] % Math.max(1, enrichedPool.length)];
  const itemB = enrichedPool[duelPair[1] % Math.max(1, enrichedPool.length)];

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-black/35 p-1 rounded-full border border-white/10 text-xs">
          <button
            type="button"
            onClick={() => setSubTab('tier')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              subTab === 'tier'
                ? 'bg-[var(--accent-primary)] text-black'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            Tier List Độ Mạnh + Spectrum ({calibratedCount} đã cân)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('duel')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              subTab === 'duel'
                ? 'bg-cyan-400 text-black'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Swords className="w-3.5 h-3.5" />
            So sánh Độ Mạnh 2 bài ({duelCount})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-black/35 p-1 rounded-full text-[11px]">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'top', label: 'Top Tracks' },
                { id: 'liked', label: 'Liked Songs' },
              ] as const
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => setSourcePool(src.id)}
                className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                  sourcePool === src.id ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>

          {subTab === 'tier' && (
            <>
              <div className="flex items-center gap-1 bg-black/35 p-1 rounded-full text-[11px]">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                    filterMode === 'all' ? 'bg-amber-400 text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Cả tự động ({enrichedPool.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('calibrated')}
                  className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                    filterMode === 'calibrated'
                      ? 'bg-amber-400 text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Chỉ bài đã chấm ({calibratedCount})
                </button>
              </div>

              <div className="relative w-48">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm bài / nghệ sĩ..."
                  className="w-full bg-black/40 border border-white/10 rounded-full pl-8 pr-3 py-1 text-xs text-white focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {subTab === 'tier' ? (
        <div className="space-y-3">
          {/* Selected Track Fine-Tune Spectrum Bar */}
          {selectedItem && (
            <div className="p-3 rounded-2xl bg-white/[0.06] border border-white/15 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {selectedItem.track.album?.images?.[0]?.url && (
                  <img
                    src={selectedItem.track.album.images[0].url}
                    alt={selectedItem.track.name}
                    className="w-9 h-9 rounded-lg object-cover shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">
                    Đang chỉnh Spectrum: {selectedItem.track.name}
                  </div>
                  <div className="text-[10px] text-zinc-400 truncate">
                    Tier {selectedItem.intensityTier} • Vị trí hiện tại:{' '}
                    <span className="text-amber-300 font-bold">{selectedItem.effectiveEnergy}/100</span> •
                    Bấm trực tiếp lên thanh Spectrum ở bất kỳ Tier nào để đặt lại vị trí!
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTrackEnergy(selectedItem.track, selectedItem.effectiveEnergy - 3)}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 text-[11px] font-bold cursor-pointer"
                >
                  -3 Nhẹ hơn
                </button>
                <button
                  type="button"
                  onClick={() => setTrackEnergy(selectedItem.track, selectedItem.effectiveEnergy + 3)}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[11px] font-bold cursor-pointer"
                >
                  +3 Mạnh hơn
                </button>
                {(['S', 'A', 'B', 'C', 'D'] as TrackTier[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTrackEnergy(selectedItem.track, tierMidEnergy(t))}
                    className={`w-6 h-6 rounded-md text-[11px] font-black cursor-pointer ${
                      selectedItem.intensityTier === t
                        ? 'bg-amber-400 text-black'
                        : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Intensity Tiers S..D with Intra-Tier Spectrum */}
          <div className="space-y-3">
            {INTENSITY_TIERS.map((cfg) => {
              const rows = tieredMap[cfg.tier];
              const span = Math.max(1, cfg.max - cfg.min);
              return (
                <div
                  key={cfg.tier}
                  className={`rounded-2xl border p-3.5 flex flex-col lg:flex-row gap-3.5 ${cfg.rowBorder}`}
                >
                  {/* Tier Badge & Play Button */}
                  <div className="lg:w-40 shrink-0 flex lg:flex-col items-center lg:items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-11 h-11 rounded-xl bg-gradient-to-br ${cfg.badgeClass} flex items-center justify-center text-xl font-black shadow-md shrink-0`}
                      >
                        {cfg.label}
                      </div>
                      <div>
                        <div className="text-xs font-black text-white">{cfg.title}</div>
                        <div className="text-[10px] text-zinc-400 font-mono">
                          {cfg.min}–{cfg.max} • {rows.length} bài
                        </div>
                      </div>
                    </div>

                    {rows.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onPlayTrackList(
                            [...rows].reverse().map((r) => r.track.uri),
                            `Tier ${cfg.tier} (${cfg.title})`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white cursor-pointer"
                      >
                        <Play className="w-2.5 h-2.5 fill-current" />
                        Phát Tier {cfg.tier}
                      </button>
                    )}
                  </div>

                  {/* Right side: Intra-Tier Spectrum Bar + Sorted Chips */}
                  <div className="flex-1 min-w-0 space-y-2.5">
                    {/* Interactive Spectrum inside this Tier */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-zinc-400 font-medium">
                        <span>{cfg.lowLabel}</span>
                        <span className="text-zinc-500">
                          {selectedItem
                            ? `Click vào thanh để đặt "${selectedItem.track.name}" vào vị trí trên Spectrum ${cfg.tier}`
                            : `Dải Spectrum trong Tier ${cfg.tier} (Trái = nhẹ hơn, Phải = mạnh hơn)`}
                        </span>
                        <span>{cfg.highLabel}</span>
                      </div>
                      <div
                        onClick={(e) => {
                          if (!selectedItem) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                          const targetEnergy = Math.round(cfg.min + ratio * span);
                          setTrackEnergy(selectedItem.track, targetEnergy);
                        }}
                        className={`relative h-8 rounded-xl bg-gradient-to-r ${cfg.spectrumBg} border border-white/15 overflow-hidden ${
                          selectedItem ? 'cursor-crosshair' : ''
                        }`}
                      >
                        {/* Subtle center & quarter ticks */}
                        <div className="absolute inset-y-0 left-1/4 w-px bg-white/15 pointer-events-none" />
                        <div className="absolute inset-y-0 left-1/2 w-px bg-white/25 pointer-events-none" />
                        <div className="absolute inset-y-0 left-3/4 w-px bg-white/15 pointer-events-none" />

                        {rows.slice(0, 60).map((item) => {
                          const pct = Math.max(
                            3,
                            Math.min(97, ((item.effectiveEnergy - cfg.min) / span) * 100)
                          );
                          const isSel = selectedUri === item.track.uri;
                          return (
                            <button
                              key={item.track.uri}
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setSelectedUri(item.track.uri);
                              }}
                              style={{ left: `${pct}%` }}
                              title={`${item.track.name} — Độ mạnh ${item.effectiveEnergy}/100 (Click để chọn & chỉnh vị trí)`}
                              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full transition cursor-pointer ${
                                isSel
                                  ? 'w-5 h-5 ring-2 ring-white scale-110 z-20 shadow-lg'
                                  : 'w-3.5 h-3.5 opacity-90 hover:opacity-100 hover:scale-125 z-10'
                              } ${cfg.dotColor} border`}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* Track Chips ordered along Spectrum (low -> high within tier) */}
                    {rows.length === 0 ? (
                      <div className="text-[11px] text-zinc-500 italic">
                        Chưa có bài nào trong khoảng {cfg.min}–{cfg.max}.
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
                        {rows.map((item) => {
                          const isSel = selectedUri === item.track.uri;
                          return (
                            <div
                              key={item.track.uri}
                              onClick={() => setSelectedUri(item.track.uri)}
                              className={`px-2 py-1 rounded-xl border flex items-center gap-1.5 max-w-[260px] cursor-pointer transition ${
                                isSel
                                  ? 'bg-white/15 border-white/50'
                                  : 'bg-black/45 border-white/10 hover:border-white/25'
                              }`}
                            >
                              {item.track.album?.images?.[0]?.url && (
                                <img
                                  src={item.track.album.images[0].url}
                                  alt={item.track.name}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    onPlayTrack(item.track.uri);
                                  }}
                                  className="w-7 h-7 rounded-md object-cover shrink-0"
                                  title="Click ảnh để phát bài"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-bold text-white truncate">
                                  {item.track.name}
                                </div>
                                <div className="flex items-center gap-1 text-[9px] text-zinc-400">
                                  <span className="font-mono font-bold text-amber-300">
                                    {item.effectiveEnergy}
                                  </span>
                                  {item.isCalibrated && (
                                    <span className="px-1 rounded bg-emerald-500/20 text-emerald-300">
                                      Đã cân
                                    </span>
                                  )}
                                  <span className="truncate">
                                    {(item.track.artists ?? [])[0]?.name}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setTrackEnergy(item.track, item.effectiveEnergy - 2);
                                  }}
                                  className="p-0.5 rounded bg-white/10 hover:bg-cyan-500/30 text-zinc-300 cursor-pointer"
                                  title="Dịch trái trên Spectrum (-2)"
                                >
                                  <Minus className="w-2.5 h-2.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setTrackEnergy(item.track, item.effectiveEnergy + 2);
                                  }}
                                  className="p-0.5 rounded bg-white/10 hover:bg-rose-500/30 text-zinc-300 cursor-pointer"
                                  title="Dịch phải trên Spectrum (+2)"
                                >
                                  <Plus className="w-2.5 h-2.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* TAB 2: INTENSITY PAIRWISE DUEL */
        <div className="p-5 rounded-2xl glass-card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-black text-white flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-cyan-300" />
                So sánh Độ Mạnh 2 bài hát ({duelCount} lượt đã cân)
              </h3>
              <p className="text-xs text-zinc-400">
                Chọn bài nào mạnh/cháy hơn hay nhẹ/chill hơn — hệ thống tự xếp vào Tier S/A/B/C/D và định vị chính xác trên dải Spectrum bên trong từng Tier.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {playingTrack && (
                <button
                  type="button"
                  onClick={() => pickNextPair(true)}
                  className="px-3 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-xs font-semibold cursor-pointer"
                >
                  Đưa bài đang phát vào so sánh
                </button>
              )}
              <button
                type="button"
                onClick={() => pickNextPair(false)}
                className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
              >
                Đổi cặp ngẫu nhiên
              </button>
            </div>
          </div>

          {itemA && itemB && itemA.track.uri !== itemB.track.uri ? (
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                {[
                  { label: 'BÀI A', item: itemA, accent: 'border-cyan-400/35 bg-cyan-500/[0.05]' },
                  { label: 'BÀI B', item: itemB, accent: 'border-rose-400/35 bg-rose-500/[0.05]' },
                ].map(({ label, item, accent }) => (
                  <div
                    key={label}
                    className={`p-4 rounded-2xl border ${accent} flex items-center gap-4`}
                  >
                    {item.track.album?.images?.[0]?.url && (
                      <img
                        src={item.track.album.images[0].url}
                        alt={item.track.name}
                        className="w-20 h-20 rounded-xl object-cover shadow-lg shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-zinc-400">
                          {label}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-400 text-black text-[10px] font-black">
                          Tier {item.intensityTier} • {item.effectiveEnergy}/100
                        </span>
                        {item.isCalibrated && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-semibold">
                            Đã cân
                          </span>
                        )}
                      </div>
                      <div className="text-base font-black text-white truncate">
                        {item.track.name}
                      </div>
                      <div className="text-xs text-zinc-300 truncate">
                        {(item.track.artists ?? []).map((a) => a.name).join(', ')}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => onPlayTrack(item.track.uri)}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white text-black font-bold cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Nghe thử
                        </button>
                        {(['S', 'A', 'B', 'C', 'D'] as TrackTier[]).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setTrackEnergy(item.track, tierMidEnergy(t))}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black cursor-pointer ${
                              item.intensityTier === t
                                ? 'bg-amber-400 text-black'
                                : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                            }`}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Độ Mạnh của Bài A so với Bài B như thế nào?
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  {[
                    {
                      label: 'A mạnh hơn hẳn',
                      sub: '+15 năng lượng',
                      icon: Flame,
                      delta: 15,
                      cls: 'bg-rose-500/20 border-rose-400/40 text-rose-200',
                    },
                    {
                      label: 'A nhỉnh hơn',
                      sub: '+7 năng lượng',
                      icon: Flame,
                      delta: 7,
                      cls: 'bg-amber-500/20 border-amber-400/40 text-amber-200',
                    },
                    {
                      label: 'Ngang lực nhau',
                      sub: 'Bằng mức B',
                      icon: Waves,
                      delta: 0,
                      cls: 'bg-white/10 border-white/20 text-white',
                    },
                    {
                      label: 'A nhẹ hơn chút',
                      sub: '-7 năng lượng',
                      icon: Moon,
                      delta: -7,
                      cls: 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200',
                    },
                    {
                      label: 'A nhẹ hơn hẳn',
                      sub: '-15 năng lượng',
                      icon: Moon,
                      delta: -15,
                      cls: 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200',
                    },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        applyRelativeEnergyComparison(
                          itemA.track,
                          itemA.effectiveEnergy,
                          itemB.effectiveEnergy,
                          opt.delta
                        );
                        setDuelCount((c) => c + 1);
                        pickNextPair(false);
                      }}
                      className={`py-2.5 px-3 rounded-xl border font-bold hover:brightness-125 cursor-pointer flex flex-col items-center gap-0.5 ${opt.cls}`}
                    >
                      <span>{opt.label}</span>
                      <span className="text-[10px] opacity-75 font-normal">{opt.sub}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-zinc-400 py-8 text-center">
              Cần ít nhất 2 bài trong kho để bắt đầu so sánh.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
