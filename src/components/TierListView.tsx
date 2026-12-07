import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Flame,
  Moon,
  Play,
  Search,
  Sparkles,
  Star,
  Swords,
  Trophy,
  Waves,
  X,
} from 'lucide-react';
import type { HistoryStats } from '../types/history';
import type { SpotifyTrackItem } from '../types/recap';
import { estimateTrackMood, getSkipMetrics, getTrackTags } from '../lib/mixAnalysis';
import { getTrackAudioKey, useAudioAnalysisCache } from '../lib/audioWaveform';
import {
  applyPairwisePreference,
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

const TIER_CONFIG: Array<{
  tier: TrackTier;
  label: string;
  desc: string;
  badgeClass: string;
  rowBorder: string;
}> = [
  {
    tier: 'S',
    label: 'S',
    desc: 'Tuyệt phẩm / Nghe mãi không chán',
    badgeClass: 'from-amber-400 to-yellow-300 text-black',
    rowBorder: 'border-amber-400/35 bg-amber-500/[0.06]',
  },
  {
    tier: 'A',
    label: 'A',
    desc: 'Rất thích / Điểm nhấn',
    badgeClass: 'from-rose-400 to-pink-400 text-black',
    rowBorder: 'border-rose-400/30 bg-rose-500/[0.05]',
  },
  {
    tier: 'B',
    label: 'B',
    desc: 'Ổn áp / Hợp playlist',
    badgeClass: 'from-cyan-400 to-sky-400 text-black',
    rowBorder: 'border-cyan-400/25 bg-cyan-500/[0.04]',
  },
  {
    tier: 'C',
    label: 'C',
    desc: 'Tùy mood mới nghe',
    badgeClass: 'from-emerald-400 to-teal-400 text-black',
    rowBorder: 'border-emerald-400/20 bg-emerald-500/[0.03]',
  },
  {
    tier: 'D',
    label: 'D',
    desc: 'Hay skip / Ít hợp gu',
    badgeClass: 'from-zinc-500 to-zinc-400 text-black',
    rowBorder: 'border-white/10 bg-white/[0.02]',
  },
];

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
      return { track, meta, mood, skip };
    });
  }, [poolTracks, userMetaMap, audioCache, historyStats, artistGenresMap]);

  const tieredMap = useMemo(() => {
    const map: Record<TrackTier, typeof enrichedPool> = {
      S: [],
      A: [],
      B: [],
      C: [],
      D: [],
    };
    for (const item of enrichedPool) {
      if (item.meta?.tier) {
        map[item.meta.tier].push(item);
      }
    }
    for (const t of ['S', 'A', 'B', 'C', 'D'] as const) {
      map[t].sort((a, b) => (b.meta?.ratingScore ?? 1000) - (a.meta?.ratingScore ?? 1000));
    }
    return map;
  }, [enrichedPool]);

  const unrankedList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedPool
      .filter((it) => !it.meta?.tier)
      .filter(
        (it) =>
          !q ||
          it.track.name.toLowerCase().includes(q) ||
          (it.track.artists ?? []).some((a) => a.name.toLowerCase().includes(q))
      );
  }, [enrichedPool, search]);

  function pickNextPair(preferPlaying = false) {
    if (enrichedPool.length < 2) return;
    let idxA = 0;
    if (preferPlaying && playingTrack?.uri) {
      const found = enrichedPool.findIndex((x) => x.track.uri === playingTrack.uri);
      idxA = found >= 0 ? found : Math.floor(Math.random() * enrichedPool.length);
    } else {
      idxA = Math.floor(Math.random() * Math.min(enrichedPool.length, 60));
    }
    let idxB = Math.floor(Math.random() * Math.min(enrichedPool.length, 60));
    if (idxB === idxA) idxB = (idxA + 1) % enrichedPool.length;
    setDuelPair([idxA, idxB]);
  }

  const itemA = enrichedPool[duelPair[0] % Math.max(1, enrichedPool.length)];
  const itemB = enrichedPool[duelPair[1] % Math.max(1, enrichedPool.length)];

  const topSATracks = [...tieredMap.S, ...tieredMap.A].map((x) => x.track.uri);

  return (
    <div className="space-y-5">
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
            <Trophy className="w-3.5 h-3.5" />
            Music Tier List ({enrichedPool.length - unrankedList.length} đã xếp)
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
            So sánh 2 bài (Hay hơn & Mạnh/Nhẹ hơn)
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

          {topSATracks.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTrackList(topSATracks, 'Tier S & A')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-400 text-black text-xs font-bold hover:brightness-110 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Phát Tier S & A ({topSATracks.length})
            </button>
          )}
        </div>
      </div>

      {subTab === 'tier' ? (
        <div className="space-y-4">
          {/* Tier S..D Rows */}
          <div className="space-y-2.5">
            {TIER_CONFIG.map((cfg) => {
              const rows = tieredMap[cfg.tier];
              return (
                <div
                  key={cfg.tier}
                  className={`rounded-2xl border p-3 flex flex-col sm:flex-row gap-3 ${cfg.rowBorder}`}
                >
                  <div className="sm:w-32 shrink-0 flex sm:flex-col items-center sm:items-start justify-between sm:justify-center gap-2">
                    <div
                      className={`w-10 h-10 rounded-xl bg-gradient-to-br ${cfg.badgeClass} flex items-center justify-center text-lg font-black shadow-md`}
                    >
                      {cfg.label}
                    </div>
                    <div className="text-[10px] text-zinc-400 leading-tight">{cfg.desc}</div>
                  </div>

                  <div className="flex-1 flex flex-wrap gap-2 items-center">
                    {rows.length === 0 ? (
                      <span className="text-xs text-zinc-500 italic">
                        Chưa có bài nào ở Tier {cfg.tier} — chọn ở danh sách bên dưới hoặc qua tab So sánh 2 bài.
                      </span>
                    ) : (
                      rows.map(({ track, meta, mood }) => (
                        <div
                          key={track.uri}
                          className="p-2 rounded-xl bg-black/45 border border-white/10 flex items-center gap-2 max-w-[260px]"
                        >
                          {track.album?.images?.[0]?.url && (
                            <img
                              src={track.album.images[0].url}
                              alt={track.name}
                              onClick={() => onPlayTrack(track.uri)}
                              className="w-9 h-9 rounded-lg object-cover shrink-0 cursor-pointer"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-white truncate">{track.name}</div>
                            <div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                              <span className="truncate">
                                {(track.artists ?? []).map((a) => a.name).join(', ')}
                              </span>
                              <span className="text-cyan-300 font-semibold shrink-0">
                                E:{mood.energy}
                              </span>
                            </div>
                            <div className="flex items-center gap-0.5 mt-0.5">
                              {[1, 2, 3, 4, 5].map((s) => (
                                <button
                                  key={s}
                                  type="button"
                                  onClick={() => saveTrackUserMeta(track, { stars: s })}
                                  className="cursor-pointer"
                                >
                                  <Star
                                    className={`w-2.5 h-2.5 ${
                                      (meta?.stars ?? 0) >= s
                                        ? 'text-amber-300 fill-amber-300'
                                        : 'text-zinc-600'
                                    }`}
                                  />
                                </button>
                              ))}
                              {meta?.ratingScore && (
                                <span className="ml-1 text-[9px] text-zinc-400 font-mono">
                                  {meta.ratingScore}pt
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => saveTrackUserMeta(track, { tier: null })}
                            className="p-1 text-zinc-500 hover:text-rose-300 cursor-pointer shrink-0"
                            title="Bỏ khỏi Tier"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Unranked Pool for Quick Assignment */}
          <div className="p-4 rounded-2xl glass-card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                Chưa xếp hạng ({unrankedList.length} bài) — Bấm S / A / B / C / D để xếp nhanh
              </div>
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm bài để xếp Tier..."
                  className="w-full bg-black/40 border border-white/10 rounded-full pl-8 pr-3 py-1 text-xs text-white focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.04]">
              {unrankedList.slice(0, 60).map(({ track, mood, meta }) => (
                <div
                  key={track.uri}
                  className="py-2 px-2 flex flex-wrap items-center justify-between gap-2 hover:bg-white/[0.03] text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {track.album?.images?.[0]?.url && (
                      <img
                        src={track.album.images[0].url}
                        alt={track.name}
                        onClick={() => onPlayTrack(track.uri)}
                        className="w-8 h-8 rounded object-cover shrink-0 cursor-pointer"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">{track.name}</div>
                      <div className="text-[10px] text-zinc-400 truncate">
                        {(track.artists ?? []).map((a) => a.name).join(', ')} • Năng lượng{' '}
                        {mood.energy}/100
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => saveTrackUserMeta(track, { stars: s })}
                          className="cursor-pointer"
                        >
                          <Star
                            className={`w-3 h-3 ${
                              (meta?.stars ?? 0) >= s
                                ? 'text-amber-300 fill-amber-300'
                                : 'text-zinc-600'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      {(['S', 'A', 'B', 'C', 'D'] as const).map((tier) => (
                        <button
                          key={tier}
                          type="button"
                          onClick={() => saveTrackUserMeta(track, { tier })}
                          className="w-6 h-6 rounded-md bg-white/10 hover:bg-[var(--accent-primary)] hover:text-black font-black text-[11px] text-white cursor-pointer"
                        >
                          {tier}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* TAB 2: PAIRWISE DUEL (BETTER + STRONGER/LIGHTER) */
        <div className="p-5 rounded-2xl glass-card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-black text-white flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-cyan-300" />
                So sánh 2 bài hát ({duelCount} lượt đã chấm)
              </h3>
              <p className="text-xs text-zinc-400">
                So sánh trực tiếp để app tự tính điểm Tier List (Elo) và hiệu chỉnh độ mạnh/nhẹ (Energy) chuẩn theo cảm nhận của bạn.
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
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-zinc-400">
                          {label}
                        </span>
                        {item.meta?.tier && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-400 text-black text-[10px] font-black">
                            Tier {item.meta.tier}
                          </span>
                        )}
                      </div>
                      <div className="text-base font-black text-white truncate">
                        {item.track.name}
                      </div>
                      <div className="text-xs text-zinc-300 truncate">
                        {(item.track.artists ?? []).map((a) => a.name).join(', ')}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                        <span className="px-2 py-0.5 rounded-full bg-black/40 text-cyan-300 font-bold">
                          Mood: {item.mood.label} ({item.mood.energy}/100)
                        </span>
                        <button
                          type="button"
                          onClick={() => onPlayTrack(item.track.uri)}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white text-black font-bold cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Nghe thử
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* 1) Which track is better? */}
              <div className="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  1. Bài nào hay hơn? (Cập nhật Tier List & Elo)
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      applyPairwisePreference(itemA.track, itemB.track, 'A');
                      setDuelCount((c) => c + 1);
                      pickNextPair(false);
                    }}
                    className="py-2.5 px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/40 text-xs font-bold text-cyan-100 cursor-pointer"
                  >
                    ← Bài A hay hơn
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      applyPairwisePreference(itemA.track, itemB.track, 'tie');
                      setDuelCount((c) => c + 1);
                      pickNextPair(false);
                    }}
                    className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
                  >
                    Ngang nhau
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      applyPairwisePreference(itemA.track, itemB.track, 'B');
                      setDuelCount((c) => c + 1);
                      pickNextPair(false);
                    }}
                    className="py-2.5 px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-xs font-bold text-rose-100 cursor-pointer"
                  >
                    Bài B hay hơn →
                  </button>
                </div>
              </div>

              {/* 2) Which track is stronger/heavier vs lighter/chiller? */}
              <div className="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                  <Waves className="w-3.5 h-3.5" />
                  2. So sánh độ Mạnh / Nhẹ (Hiệu chỉnh Mood Energy của A so với B)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
                  {[
                    { label: 'A mạnh hơn hẳn', icon: Flame, delta: 16, cls: 'bg-rose-500/20 border-rose-400/40 text-rose-200' },
                    { label: 'A nhỉnh hơn', icon: Flame, delta: 7, cls: 'bg-amber-500/20 border-amber-400/40 text-amber-200' },
                    { label: 'Ngang lực nhau', icon: Waves, delta: 0, cls: 'bg-white/10 border-white/20 text-white' },
                    { label: 'A nhẹ hơn chút', icon: Moon, delta: -7, cls: 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200' },
                    { label: 'A nhẹ hơn hẳn', icon: Moon, delta: -16, cls: 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200' },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        applyRelativeEnergyComparison(
                          itemA.track,
                          itemA.mood.energy,
                          itemB.mood.energy,
                          opt.delta
                        );
                        setDuelCount((c) => c + 1);
                      }}
                      className={`py-2 px-2.5 rounded-xl border font-bold hover:brightness-125 cursor-pointer ${opt.cls}`}
                    >
                      {opt.label}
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
