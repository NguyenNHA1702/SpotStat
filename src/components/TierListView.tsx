import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Flame,
  GripVertical,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Star,
  Trophy,
  X,
} from 'lucide-react';
import type { HistoryStats } from '../types/history';
import type { SpotifyTrackItem } from '../types/recap';
import { estimateTrackMood, formatMmSs, getSkipMetrics, getTrackTags } from '../lib/mixAnalysis';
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
  onUpdateArtistGenres?: (artistKeys: string[], genres: string[]) => void;
}

const QUALITY_TIERS: Array<{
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
  onUpdateArtistGenres,
}: TierListViewProps) {
  const [subTab, setSubTab] = useState<'quality' | 'intensity' | 'survey'>('quality');
  const [search, setSearch] = useState('');
  const [sourcePool, setSourcePool] = useState<'all' | 'top' | 'liked'>('all');
  const [filterMode, setFilterMode] = useState<'all' | 'calibrated'>('all');
  const [selectedUri, setSelectedUri] = useState<string | null>(null);
  const [tierChipLimit, setTierChipLimit] = useState<Record<string, number>>({});

  // Relative Anchor Placement states (no raw numbers needed)
  const [anchorLowUri, setAnchorLowUri] = useState<string>('');
  const [anchorHighUri, setAnchorHighUri] = useState<string>('');
  const [anchorSameUri, setAnchorSameUri] = useState<string>('');

  // Song Survey states (URI-based so changing playing track never shifts anchors!)
  const [surveyTargetUri, setSurveyTargetUri] = useState<string>('');
  const [surveyRefQualityUri, setSurveyRefQualityUri] = useState<string>('');
  const [surveyRefIntensityUri, setSurveyRefIntensityUri] = useState<string>('');
  const [surveyCount, setSurveyCount] = useState(0);
  const [surveyQualityStep, setSurveyQualityStep] = useState(0);
  const [surveyIntensityStep, setSurveyIntensityStep] = useState(0);
  const [surveyQualityBounds, setSurveyQualityBounds] = useState<[number, number] | null>(null);
  const [surveyIntensityBounds, setSurveyIntensityBounds] = useState<[number, number] | null>(null);
  const [surveyQualityDone, setSurveyQualityDone] = useState(false);
  const [surveyIntensityDone, setSurveyIntensityDone] = useState(false);
  const [surveyNotice, setSurveyNotice] = useState<string | null>(null);
  const [surveyGenreInput, setSurveyGenreInput] = useState('');
  const surveySeenTargetsRef = useRef<Set<string>>(new Set());
  const surveySeenQualityRefsRef = useRef<Set<string>>(new Set());
  const surveySeenIntensityRefsRef = useRef<Set<string>>(new Set());

  // Drag-and-drop state
  const [draggedUri, setDraggedUri] = useState<string | null>(null);
  const [dragOverZone, setDragOverZone] = useState<string | null>(null);
  const draggingSpectrumRef = useRef<{
    track: SpotifyTrackItem;
    min: number;
    max: number;
  } | null>(null);

  const userMetaMap = useTrackUserMetaMap();
  const audioCache = useAudioAnalysisCache();

  // Deduplicated pool of candidate tracks (by URI AND normalized title+artist so linked playingTrack never duplicates!)
  const poolTracks = useMemo(() => {
    const raw =
      sourcePool === 'top'
        ? topTracks
        : sourcePool === 'liked'
          ? likedTracks
          : [...topTracks, ...likedTracks];
    const seen = new Set<string>();
    const seenSig = new Set<string>();
    const list: SpotifyTrackItem[] = [];
    const sigOf = (tr: SpotifyTrackItem) =>
      `${tr.name.trim().toLowerCase()}::${(tr.artists?.[0]?.name ?? '').trim().toLowerCase()}`;
    for (const tr of raw) {
      if (!tr?.uri) continue;
      const sig = sigOf(tr);
      if (!seen.has(tr.uri) && !seenSig.has(sig)) {
        seen.add(tr.uri);
        seenSig.add(sig);
        list.push(tr);
      }
    }
    if (playingTrack?.uri) {
      const pSig = sigOf(playingTrack);
      if (!seen.has(playingTrack.uri) && !seenSig.has(pSig)) {
        seen.add(playingTrack.uri);
        seenSig.add(pSig);
        list.push(playingTrack);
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

  const trackByUri = useMemo(() => {
    const map = new Map<string, (typeof enrichedPool)[number]>();
    for (const item of enrichedPool) {
      map.set(item.track.uri, item);
    }
    return map;
  }, [enrichedPool]);

  // Initialize Song Survey URIs once so changing playingTrack never shifts active target/anchors
  useEffect(() => {
    if (enrichedPool.length < 3) return;
    if (
      surveyTargetUri &&
      trackByUri.has(surveyTargetUri) &&
      surveyRefQualityUri &&
      trackByUri.has(surveyRefQualityUri) &&
      surveyRefIntensityUri &&
      trackByUri.has(surveyRefIntensityUri)
    ) {
      return;
    }
    const candidates = enrichedPool.filter(
      (x) => !playingTrack?.uri || x.track.uri !== playingTrack.uri || enrichedPool.length <= 4
    );
    const uncal = candidates.filter((x) => !x.isCalibrated || !x.meta?.tier);
    const pool = uncal.length > 0 ? uncal : candidates;
    const t = pool[Math.floor(Math.random() * pool.length)] ?? enrichedPool[0];
    const others = enrichedPool.filter((x) => x.track.uri !== t.track.uri);
    const q = others[Math.floor(Math.random() * others.length)] ?? enrichedPool[1];
    const others2 = others.filter((x) => x.track.uri !== q.track.uri);
    const i = others2[Math.floor(Math.random() * others2.length)] ?? enrichedPool[2];
    if (!surveyTargetUri || !trackByUri.has(surveyTargetUri)) setSurveyTargetUri(t.track.uri);
    if (!surveyRefQualityUri || !trackByUri.has(surveyRefQualityUri)) setSurveyRefQualityUri(q.track.uri);
    if (!surveyRefIntensityUri || !trackByUri.has(surveyRefIntensityUri)) setSurveyRefIntensityUri(i.track.uri);
  }, [enrichedPool, trackByUri, surveyTargetUri, surveyRefQualityUri, surveyRefIntensityUri, playingTrack?.uri]);

  // Quality Tier Maps (S..D by personal preference meta.tier)
  const qualityTierMap = useMemo(() => {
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

  const qualityRankedCount = useMemo(
    () => enrichedPool.filter((it) => Boolean(it.meta?.tier)).length,
    [enrichedPool]
  );

  const unrankedQualityList = useMemo(() => {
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

  // Intensity Tier Maps (S..D by energy 0..100 + intra-tier spectrum)
  const filteredIntensityPool = useMemo(() => {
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

  const intensityTierMap = useMemo(() => {
    const map: Record<TrackTier, typeof filteredIntensityPool> = {
      S: [],
      A: [],
      B: [],
      C: [],
      D: [],
    };
    for (const item of filteredIntensityPool) {
      map[item.intensityTier].push(item);
    }
    for (const t of ['S', 'A', 'B', 'C', 'D'] as const) {
      map[t].sort((a, b) => a.effectiveEnergy - b.effectiveEnergy);
    }
    return map;
  }, [filteredIntensityPool]);

  const calibratedCount = useMemo(
    () => enrichedPool.filter((x) => x.isCalibrated).length,
    [enrichedPool]
  );

  const selectedItem = useMemo(() => {
    if (!selectedUri) return null;
    return enrichedPool.find((x) => x.track.uri === selectedUri) ?? null;
  }, [enrichedPool, selectedUri]);

  // Note: Only updates manualEnergy + manualMood so Quality Tier (meta.tier) stays independent!
  function setTrackEnergy(track: SpotifyTrackItem, nextEnergy: number) {
    const clamped = clampEnergy(nextEnergy);
    saveTrackUserMeta(track, {
      manualEnergy: clamped,
      manualMood: clamped >= 68 ? 'peak' : clamped >= 42 ? 'mid' : 'chill',
    });
  }

  function handleQualityDrop(targetTier: TrackTier | null, uriFromEvent?: string) {
    const uri = uriFromEvent || draggedUri;
    setDraggedUri(null);
    setDragOverZone(null);
    if (!uri) return;
    const found = trackByUri.get(uri);
    if (!found) return;
    if (targetTier === null) {
      saveTrackUserMeta(found.track, { tier: null });
      return;
    }
    // Append to end of targetTier if moved from another tier / unranked
    const targetList = qualityTierMap[targetTier].filter((it) => it.track.uri !== uri);
    const minScore =
      targetList.length > 0
        ? Math.min(...targetList.map((it, idx) => it.meta?.ratingScore ?? 2000 - idx * 10)) - 10
        : 2000;
    saveTrackUserMeta(found.track, { tier: targetTier, ratingScore: minScore });
  }

  function reorderWithinQualityTier(tier: TrackTier, movingUri: string, targetIndex: number) {
    const current = qualityTierMap[tier].map((it) => it.track);
    const filtered = current.filter((t) => t.uri !== movingUri);
    const movingTrack = trackByUri.get(movingUri)?.track;
    if (!movingTrack) return;
    const clampedIdx = Math.max(0, Math.min(filtered.length, targetIndex));
    filtered.splice(clampedIdx, 0, movingTrack);
    filtered.forEach((tr, idx) => {
      saveTrackUserMeta(tr, { tier, ratingScore: 2000 - idx * 10 });
    });
  }

  function handleIntensityDrop(
    cfg: IntensityTierConfig,
    clientX?: number,
    barEl?: HTMLDivElement | null,
    uriFromEvent?: string
  ) {
    const uri = uriFromEvent || draggedUri;
    setDraggedUri(null);
    setDragOverZone(null);
    if (!uri) return;
    const found = trackByUri.get(uri);
    if (!found) return;
    if (typeof clientX === 'number' && barEl) {
      const rect = barEl.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const targetEnergy = Math.round(cfg.min + ratio * (cfg.max - cfg.min));
      setTrackEnergy(found.track, targetEnergy);
    } else {
      setTrackEnergy(found.track, tierMidEnergy(cfg.tier));
    }
    setSelectedUri(found.track.uri);
  }

  const topSATracks = [...qualityTierMap.S, ...qualityTierMap.A].map((x) => x.track.uri);

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-black/35 p-1 rounded-full border border-white/10 text-xs">
          <button
            type="button"
            onClick={() => setSubTab('quality')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              subTab === 'quality'
                ? 'bg-[var(--accent-primary)] text-black'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            Tier List S/A/B/C/D ({qualityRankedCount} đã xếp)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('intensity')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              subTab === 'intensity'
                ? 'bg-amber-400 text-black'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            Độ Mạnh + Spectrum ({calibratedCount} đã cân)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('survey')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              subTab === 'survey'
                ? 'bg-cyan-400 text-black'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            Song Survey ({surveyCount})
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

          {subTab === 'quality' && topSATracks.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTrackList(topSATracks, 'Tier S & A')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-400 text-black text-xs font-bold hover:brightness-110 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Phát Tier S & A ({topSATracks.length})
            </button>
          )}

          {subTab === 'intensity' && (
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
          )}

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
        </div>
      </div>

      {subTab === 'quality' ? (
        /* TAB 1: CLASSIC QUALITY TIER LIST S/A/B/C/D WITH DRAG & DROP */
        <div className="space-y-4">
          <div className="space-y-2.5">
            {QUALITY_TIERS.map((cfg) => {
              const rows = qualityTierMap[cfg.tier];
              const isOver = dragOverZone === `quality-${cfg.tier}`;
              return (
                <div
                  key={cfg.tier}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverZone(`quality-${cfg.tier}`);
                  }}
                  onDragLeave={() => {
                    if (isOver) setDragOverZone(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const uri = e.dataTransfer.getData('text/plain');
                    handleQualityDrop(cfg.tier, uri);
                  }}
                  className={`rounded-2xl border p-3 flex flex-col sm:flex-row gap-3 transition ${cfg.rowBorder} ${
                    isOver ? 'ring-2 ring-[var(--accent-primary)] brightness-125' : ''
                  }`}
                >
                  <div className="sm:w-36 shrink-0 flex sm:flex-col items-center sm:items-start justify-between sm:justify-center gap-2">
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-10 h-10 rounded-xl bg-gradient-to-br ${cfg.badgeClass} flex items-center justify-center text-lg font-black shadow-md`}
                      >
                        {cfg.label}
                      </div>
                      {rows.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onPlayTrackList(
                              rows.map((r) => r.track.uri),
                              `Tier ${cfg.tier}`
                            )
                          }
                          className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                          title={`Phát toàn bộ Tier ${cfg.tier}`}
                        >
                          <Play className="w-3 h-3 fill-current" />
                        </button>
                      )}
                    </div>
                    <div className="text-[10px] text-zinc-400 leading-tight">{cfg.desc}</div>
                  </div>

                  <div className="flex-1 flex flex-wrap gap-2 items-center min-h-[48px]">
                    {rows.length === 0 ? (
                      <span className="text-xs text-zinc-500 italic">
                        Kéo thả bài hát vào đây hoặc bấm nút S/A/B/C/D bên dưới để xếp Tier {cfg.tier}.
                      </span>
                    ) : (
                      rows.map(({ track, meta, effectiveEnergy }, idx) => (
                        <div
                          key={track.uri}
                          draggable
                          onDragStart={(e) => {
                            setDraggedUri(track.uri);
                            e.dataTransfer.setData('text/plain', track.uri);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOverZone(`quality-card-${track.uri}`);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const uri = e.dataTransfer.getData('text/plain') || draggedUri;
                            setDraggedUri(null);
                            setDragOverZone(null);
                            if (uri && uri !== track.uri) {
                              reorderWithinQualityTier(cfg.tier, uri, idx);
                            }
                          }}
                          onDragEnd={() => {
                            setDraggedUri(null);
                            setDragOverZone(null);
                          }}
                          className={`p-2 rounded-xl bg-black/45 border flex items-center gap-1.5 max-w-[295px] cursor-grab active:cursor-grabbing transition ${
                            dragOverZone === `quality-card-${track.uri}`
                              ? 'border-amber-400 ring-2 ring-amber-400/60'
                              : 'border-white/10 hover:border-white/30'
                          }`}
                        >
                          <span className="text-[10px] font-black text-amber-300/90 w-4 text-center shrink-0">
                            #{idx + 1}
                          </span>
                          <GripVertical className="w-3 h-3 text-zinc-500 shrink-0" />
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
                                E:{effectiveEnergy}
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
                            </div>
                          </div>
                          <div className="flex flex-col gap-0.5 shrink-0">
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => reorderWithinQualityTier(cfg.tier, track.uri, idx - 1)}
                                className="p-0.5 rounded bg-white/10 hover:bg-white/25 disabled:opacity-25 text-zinc-300 cursor-pointer"
                                title="Đưa lên trước (hay hơn)"
                              >
                                <ChevronLeft className="w-2.5 h-2.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === rows.length - 1}
                                onClick={() => reorderWithinQualityTier(cfg.tier, track.uri, idx + 1)}
                                className="p-0.5 rounded bg-white/10 hover:bg-white/25 disabled:opacity-25 text-zinc-300 cursor-pointer"
                                title="Đẩy xuống sau"
                              >
                                <ChevronRight className="w-2.5 h-2.5" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => saveTrackUserMeta(track, { tier: null })}
                              className="p-0.5 text-zinc-500 hover:text-rose-300 cursor-pointer self-center"
                              title="Bỏ khỏi Tier"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Unranked Pool (Draggable + Clickable) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverZone('quality-unranked');
            }}
            onDragLeave={() => {
              if (dragOverZone === 'quality-unranked') setDragOverZone(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const uri = e.dataTransfer.getData('text/plain');
              handleQualityDrop(null, uri);
            }}
            className={`p-4 rounded-2xl glass-card space-y-3 transition ${
              dragOverZone === 'quality-unranked' ? 'ring-2 ring-rose-400/60' : ''
            }`}
          >
            <div className="text-xs font-bold uppercase tracking-wider text-zinc-300">
              Chưa xếp hạng ({unrankedQualityList.length} bài) — Kéo thả lên ô Tier S/A/B/C/D hoặc bấm nút
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.04]">
              {unrankedQualityList.slice(0, 60).map(({ track, effectiveEnergy, meta }) => (
                <div
                  key={track.uri}
                  draggable
                  onDragStart={(e) => {
                    setDraggedUri(track.uri);
                    e.dataTransfer.setData('text/plain', track.uri);
                  }}
                  onDragEnd={() => {
                    setDraggedUri(null);
                    setDragOverZone(null);
                  }}
                  className="py-2 px-2 flex flex-wrap items-center justify-between gap-2 hover:bg-white/[0.03] text-xs cursor-grab active:cursor-grabbing"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <GripVertical className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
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
                        {(track.artists ?? []).map((a) => a.name).join(', ')} • Độ mạnh{' '}
                        {effectiveEnergy}/100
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
      ) : subTab === 'intensity' ? (
        /* TAB 2: INTENSITY TIERS S..D WITH DRAGGABLE SPECTRUM + RELATIVE ANCHORS */
        <div className="space-y-3">
          {playingTrack && (() => {
            const pItem = trackByUri.get(playingTrack.uri);
            if (!pItem) return null;
            return (
              <div
                draggable
                onDragStart={(e) => {
                  setDraggedUri(pItem.track.uri);
                  e.dataTransfer.setData('text/plain', pItem.track.uri);
                }}
                onDragEnd={() => {
                  setDraggedUri(null);
                  setDragOverZone(null);
                }}
                className="p-3 rounded-2xl bg-emerald-500/[0.08] border border-emerald-400/30 flex flex-wrap items-center justify-between gap-3 cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <GripVertical className="w-3.5 h-3.5 text-emerald-300/70 shrink-0" />
                  {pItem.track.album?.images?.[0]?.url && (
                    <img
                      src={pItem.track.album.images[0].url}
                      alt={pItem.track.name}
                      className="w-9 h-9 rounded-lg object-cover shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] uppercase tracking-wider font-black text-emerald-300">
                        Đang phát
                      </span>
                      <span className="text-xs font-bold text-white truncate max-w-[200px]">
                        {pItem.track.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-400 text-black text-[10px] font-black">
                        Tier {pItem.intensityTier} • {pItem.effectiveEnergy}/100
                      </span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${
                          pItem.isCalibrated
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-white/10 text-zinc-300'
                        }`}
                      >
                        {pItem.isCalibrated ? '✓ Đã cân' : 'Tự động'}
                      </span>
                    </div>
                    <div className="text-[10px] text-zinc-400 truncate">
                      Kéo thẻ này thả thẳng lên thanh Spectrum S/A/B/C/D hoặc chỉnh nhanh độ mạnh ở bên phải
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={pItem.effectiveEnergy}
                    onChange={(e) => setTrackEnergy(pItem.track, Number(e.target.value))}
                    className="w-24 accent-[var(--accent-primary)] cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => setTrackEnergy(pItem.track, pItem.effectiveEnergy - 5)}
                    className="px-2 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 text-[10px] font-bold cursor-pointer"
                  >
                    -5 Nhẹ
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrackEnergy(pItem.track, pItem.effectiveEnergy + 5)}
                    className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[10px] font-bold cursor-pointer"
                  >
                    +5 Mạnh
                  </button>
                  {(['S', 'A', 'B', 'C', 'D'] as TrackTier[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setTrackEnergy(pItem.track, tierMidEnergy(t));
                        setSelectedUri(pItem.track.uri);
                      }}
                      className={`w-6 h-6 rounded-md text-[10px] font-black cursor-pointer ${
                        pItem.intensityTier === t
                          ? 'bg-amber-400 text-black'
                          : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                  {!pItem.isCalibrated && (
                    <button
                      type="button"
                      onClick={() => {
                        setTrackEnergy(pItem.track, pItem.effectiveEnergy);
                        setSelectedUri(pItem.track.uri);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-400 text-black text-[10px] font-black hover:brightness-110 cursor-pointer"
                    >
                      + Chấm vào Spectrum
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {selectedItem && selectedItem.track.uri !== playingTrack?.uri && (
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
                    Tier {selectedItem.intensityTier} • Vị trí:{' '}
                    <span className="text-amber-300 font-bold">{selectedItem.effectiveEnergy}/100</span> •
                    Kéo chấm tròn trên thanh Spectrum hoặc kéo thả thẻ bài vào bất kỳ Tier nào!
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

          {/* Relative Anchor Placement ("Mạnh hơn bài A, Nhẹ hơn bài B, Ngang bài C") */}
          {(() => {
            const activeTarget = selectedItem ?? (playingTrack ? trackByUri.get(playingTrack.uri) ?? null : null);
            if (!activeTarget) return null;
            const refOptions = enrichedPool
              .filter((x) => x.track.uri !== activeTarget.track.uri)
              .slice(0, 80);
            const lowRef = anchorLowUri ? trackByUri.get(anchorLowUri) : null;
            const highRef = anchorHighUri ? trackByUri.get(anchorHighUri) : null;

            return (
              <div className="p-3 rounded-2xl bg-black/35 border border-white/10 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-bold text-cyan-300 flex items-center gap-1.5">
                    <Scale className="w-3.5 h-3.5" />
                    <span>
                      Định vị theo bài mẫu cho <span className="text-white">{activeTarget.track.name}</span> (không cần đoán số):
                    </span>
                  </div>
                  {activeTarget.isCalibrated && (
                    <button
                      type="button"
                      onClick={() =>
                        saveTrackUserMeta(activeTarget.track, {
                          manualEnergy: null,
                          manualMood: null,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 hover:bg-rose-500/25 text-[10px] text-zinc-300 hover:text-rose-200 cursor-pointer"
                      title="Xóa điểm đã cân để đưa về tự động"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Bỏ cân bài này
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                  {/* Stronger than X */}
                  <div className="flex items-center gap-1.5 bg-white/[0.04] rounded-xl px-2.5 py-1.5 border border-white/10">
                    <span className="text-rose-300 font-bold shrink-0">Mạnh hơn:</span>
                    <select
                      value={anchorLowUri}
                      onChange={(e) => setAnchorLowUri(e.target.value)}
                      className="flex-1 min-w-0 bg-transparent text-white focus:outline-none truncate"
                    >
                      <option value="" className="bg-zinc-900">
                        Chọn bài nhẹ hơn...
                      </option>
                      {refOptions.map((r) => (
                        <option key={r.track.uri} value={r.track.uri} className="bg-zinc-900">
                          {r.track.name} ({r.intensityTier} • {r.effectiveEnergy})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Lighter than Y */}
                  <div className="flex items-center gap-1.5 bg-white/[0.04] rounded-xl px-2.5 py-1.5 border border-white/10">
                    <span className="text-cyan-300 font-bold shrink-0">Nhẹ hơn:</span>
                    <select
                      value={anchorHighUri}
                      onChange={(e) => setAnchorHighUri(e.target.value)}
                      className="flex-1 min-w-0 bg-transparent text-white focus:outline-none truncate"
                    >
                      <option value="" className="bg-zinc-900">
                        Chọn bài mạnh hơn...
                      </option>
                      {refOptions.map((r) => (
                        <option key={r.track.uri} value={r.track.uri} className="bg-zinc-900">
                          {r.track.name} ({r.intensityTier} • {r.effectiveEnergy})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Equal to Z or Apply Bracket */}
                  <div className="flex items-center gap-1.5">
                    {lowRef || highRef ? (
                      <button
                        type="button"
                        onClick={() => {
                          let targetE = activeTarget.effectiveEnergy;
                          if (lowRef && highRef) {
                            targetE = Math.round((lowRef.effectiveEnergy + highRef.effectiveEnergy) / 2);
                          } else if (lowRef) {
                            targetE = Math.min(100, lowRef.effectiveEnergy + 6);
                          } else if (highRef) {
                            targetE = Math.max(0, highRef.effectiveEnergy - 6);
                          }
                          setTrackEnergy(activeTarget.track, targetE);
                          setSelectedUri(activeTarget.track.uri);
                        }}
                        className="flex-1 py-1.5 px-3 rounded-xl bg-amber-400 text-black font-black text-[11px] hover:brightness-110 cursor-pointer"
                      >
                        {lowRef && highRef
                          ? `Đặt giữa ${lowRef.effectiveEnergy}–${highRef.effectiveEnergy}`
                          : lowRef
                            ? `Đặt mạnh hơn (${Math.min(100, lowRef.effectiveEnergy + 6)})`
                            : `Đặt nhẹ hơn (${Math.max(0, (highRef?.effectiveEnergy ?? 50) - 6)})`}
                      </button>
                    ) : (
                      <div className="flex-1 flex items-center gap-1.5 bg-white/[0.04] rounded-xl px-2.5 py-1.5 border border-white/10">
                        <span className="text-emerald-300 font-bold shrink-0">Ngang bài:</span>
                        <select
                          value={anchorSameUri}
                          onChange={(e) => {
                            const uri = e.target.value;
                            setAnchorSameUri(uri);
                            const ref = trackByUri.get(uri);
                            if (ref) {
                              setTrackEnergy(activeTarget.track, ref.effectiveEnergy);
                              setSelectedUri(activeTarget.track.uri);
                            }
                          }}
                          className="flex-1 min-w-0 bg-transparent text-white focus:outline-none truncate"
                        >
                          <option value="" className="bg-zinc-900">
                            Chọn bài ngang lực...
                          </option>
                          {refOptions.map((r) => (
                            <option key={r.track.uri} value={r.track.uri} className="bg-zinc-900">
                              {r.track.name} ({r.intensityTier} • {r.effectiveEnergy})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="space-y-3">
            {INTENSITY_TIERS.map((cfg) => {
              const rows = intensityTierMap[cfg.tier];
              const span = Math.max(1, cfg.max - cfg.min);
              const isOver = dragOverZone === `intensity-${cfg.tier}`;
              return (
                <div
                  key={cfg.tier}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverZone(`intensity-${cfg.tier}`);
                  }}
                  onDragLeave={() => {
                    if (isOver) setDragOverZone(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const uri = e.dataTransfer.getData('text/plain');
                    handleIntensityDrop(cfg, undefined, null, uri);
                  }}
                  className={`rounded-2xl border p-3.5 flex flex-col lg:flex-row gap-3.5 transition ${cfg.rowBorder} ${
                    isOver ? 'ring-2 ring-amber-400 brightness-125' : ''
                  }`}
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
                            `Độ mạnh Tier ${cfg.tier} (${cfg.title})`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white cursor-pointer"
                      >
                        <Play className="w-2.5 h-2.5 fill-current" />
                        Phát Tier {cfg.tier}
                      </button>
                    )}
                  </div>

                  {/* Intra-Tier Spectrum Bar (Pointer-Draggable + Drop Target) */}
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-zinc-400 font-medium">
                        <span>{cfg.lowLabel}</span>
                        <span className="text-zinc-500">
                          Kéo chấm tròn hoặc kéo thả thẻ bài vào vị trí bất kỳ trên Spectrum {cfg.tier}
                        </span>
                        <span>{cfg.highLabel}</span>
                      </div>
                      <div
                        onPointerMove={(e) => {
                          const active = draggingSpectrumRef.current;
                          if (!active || active.min !== cfg.min) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = Math.max(
                            0,
                            Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                          );
                          setTrackEnergy(active.track, Math.round(cfg.min + ratio * span));
                        }}
                        onPointerUp={() => {
                          draggingSpectrumRef.current = null;
                        }}
                        onPointerLeave={() => {
                          draggingSpectrumRef.current = null;
                        }}
                        onClick={(e) => {
                          if (!selectedItem) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = Math.max(
                            0,
                            Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                          );
                          setTrackEnergy(selectedItem.track, Math.round(cfg.min + ratio * span));
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDragOverZone(`intensity-${cfg.tier}`);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const uri = e.dataTransfer.getData('text/plain');
                          handleIntensityDrop(cfg, e.clientX, e.currentTarget, uri);
                        }}
                        className={`relative h-8 rounded-xl bg-gradient-to-r ${cfg.spectrumBg} border border-white/15 overflow-hidden select-none ${
                          selectedItem ? 'cursor-crosshair' : ''
                        }`}
                      >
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
                              onPointerDown={(ev) => {
                                ev.stopPropagation();
                                setSelectedUri(item.track.uri);
                                draggingSpectrumRef.current = {
                                  track: item.track,
                                  min: cfg.min,
                                  max: cfg.max,
                                };
                              }}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setSelectedUri(item.track.uri);
                              }}
                              style={{ left: `${pct}%` }}
                              title={`${item.track.name} — Độ mạnh ${item.effectiveEnergy}/100 (Kéo trái/phải để chỉnh vị trí)`}
                              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full transition-transform cursor-grab active:cursor-grabbing ${
                                isSel
                                  ? 'w-5 h-5 ring-2 ring-white scale-110 z-20 shadow-lg'
                                  : 'w-3.5 h-3.5 opacity-90 hover:opacity-100 hover:scale-125 z-10'
                              } ${cfg.dotColor} border`}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* Draggable Track Chips sorted along Spectrum */}
                    {rows.length === 0 ? (
                      <div className="text-[11px] text-zinc-500 italic">
                        Kéo thả bài hát vào đây hoặc lên thanh Spectrum ({cfg.min}–{cfg.max}).
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
                        {rows.slice(0, tierChipLimit[cfg.tier] ?? 36).map((item) => {
                          const isSel = selectedUri === item.track.uri;
                          return (
                            <div
                              key={item.track.uri}
                              draggable
                              onDragStart={(e) => {
                                setDraggedUri(item.track.uri);
                                e.dataTransfer.setData('text/plain', item.track.uri);
                              }}
                              onDragEnd={() => {
                                setDraggedUri(null);
                                setDragOverZone(null);
                              }}
                              onClick={() => setSelectedUri(item.track.uri)}
                              className={`px-2 py-1 rounded-xl border flex items-center gap-1.5 max-w-[270px] cursor-grab active:cursor-grabbing transition ${
                                isSel
                                  ? 'bg-white/15 border-white/50'
                                  : 'bg-black/45 border-white/10 hover:border-white/25'
                              }`}
                            >
                              <GripVertical className="w-3 h-3 text-zinc-500 shrink-0" />
                              {item.track.album?.images?.[0]?.url && (
                                <img
                                  src={item.track.album.images[0].url}
                                  alt={item.track.name}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    onPlayTrack(item.track.uri);
                                  }}
                                  loading="lazy"
                              decoding="async"
                              className="w-7 h-7 rounded-md object-cover shrink-0 cursor-pointer"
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
                                {item.isCalibrated && (
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      saveTrackUserMeta(item.track, {
                                        manualEnergy: null,
                                        manualMood: null,
                                      });
                                    }}
                                    className="p-0.5 rounded bg-white/10 hover:bg-rose-500/30 text-zinc-400 hover:text-rose-200 cursor-pointer"
                                    title="Bỏ cân chỉnh (về tự động)"
                                  >
                                    <RotateCcw className="w-2.5 h-2.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        {rows.length > (tierChipLimit[cfg.tier] ?? 36) && (
                          <button
                            type="button"
                            onClick={() =>
                              setTierChipLimit((prev) => ({
                                ...prev,
                                [cfg.tier]: (prev[cfg.tier] ?? 36) + 60,
                              }))
                            }
                            className="px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 text-[10px] font-bold text-amber-300 cursor-pointer"
                          >
                            + Xem thêm ({rows.length - (tierChipLimit[cfg.tier] ?? 36)} bài)
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Uncalibrated Pool: Add directly to Mood list without Survey */}
          {(() => {
            const q = search.trim().toLowerCase();
            const uncalibratedList = enrichedPool.filter(
              (it) =>
                !it.isCalibrated &&
                (!q ||
                  it.track.name.toLowerCase().includes(q) ||
                  (it.track.artists ?? []).some((a) => a.name.toLowerCase().includes(q)))
            );
            if (uncalibratedList.length === 0) return null;
            return (
              <div className="p-4 rounded-2xl glass-card space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                    Chưa cân Độ mạnh ({uncalibratedList.length} bài) — Kéo thả lên thanh Spectrum S/A/B/C/D hoặc bấm nút để thêm thẳng vào list Mood
                  </div>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.04]">
                  {uncalibratedList.slice(0, 60).map(({ track, effectiveEnergy }) => (
                    <div
                      key={track.uri}
                      draggable
                      onDragStart={(e) => {
                        setDraggedUri(track.uri);
                        e.dataTransfer.setData('text/plain', track.uri);
                      }}
                      onDragEnd={() => {
                        setDraggedUri(null);
                        setDragOverZone(null);
                      }}
                      className="py-2 px-2 flex flex-wrap items-center justify-between gap-2 hover:bg-white/[0.03] text-xs cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <GripVertical className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                        {track.album?.images?.[0]?.url && (
                          <img
                            src={track.album.images[0].url}
                            alt={track.name}
                            loading="lazy"
                            decoding="async"
                            onClick={() => onPlayTrack(track.uri)}
                            className="w-8 h-8 rounded object-cover shrink-0 cursor-pointer"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{track.name}</div>
                          <div className="text-[10px] text-zinc-400 truncate">
                            {(track.artists ?? []).map((a) => a.name).join(', ')} • Tự động:{' '}
                            {effectiveEnergy}/100
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setTrackEnergy(track, effectiveEnergy);
                            setSelectedUri(track.uri);
                          }}
                          className="px-2 py-1 rounded-md bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 text-[10px] font-bold cursor-pointer"
                          title="Chấm nhanh theo mức tự động hiện tại"
                        >
                          ✓ E:{effectiveEnergy}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTrackEnergy(track, 82);
                            setSelectedUri(track.uri);
                          }}
                          className="px-2 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[10px] font-bold cursor-pointer"
                        >
                          Cháy (82)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTrackEnergy(track, 58);
                            setSelectedUri(track.uri);
                          }}
                          className="px-2 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 text-[10px] font-bold cursor-pointer"
                        >
                          Vừa (58)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTrackEnergy(track, 28);
                            setSelectedUri(track.uri);
                          }}
                          className="px-2 py-1 rounded-md bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-200 text-[10px] font-bold cursor-pointer"
                        >
                          Chill (28)
                        </button>
                        {(['S', 'A', 'B', 'C', 'D'] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              setTrackEnergy(track, tierMidEnergy(t));
                              setSelectedUri(track.uri);
                            }}
                            className="w-6 h-6 rounded-md bg-white/10 hover:bg-amber-400 hover:text-black font-black text-[10px] text-white cursor-pointer"
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      ) : (
        /* TAB 3: SONG SURVEY (BINARY SEARCH BOUNDARY SURVEY ON SURVEYED ANCHORS ONLY, 1..5 STEPS) */
        (() => {
          const surveyPool = enrichedPool;
          const pickFrom = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

          const resolvedTarget =
            (surveyTargetUri ? trackByUri.get(surveyTargetUri) : undefined) ??
            surveyPool.find((x) => x.track.uri !== playingTrack?.uri) ??
            surveyPool[0];
          const targetUri = resolvedTarget?.track.uri ?? '';

          // ONLY use already-surveyed / already-calibrated tracks as anchors (sorted low -> high for binary search)
          const tierWeight = (t?: TrackTier | null) =>
            t === 'S' ? 5000 : t === 'A' ? 4000 : t === 'B' ? 3000 : t === 'C' ? 2000 : t === 'D' ? 1000 : 0;

          const qualityAnchors = surveyPool
            .filter((x) => x.track.uri !== targetUri && Boolean(x.meta?.tier))
            .sort(
              (a, b) =>
                (tierWeight(a.meta?.tier) + (a.meta?.ratingScore ?? 1000)) -
                (tierWeight(b.meta?.tier) + (b.meta?.ratingScore ?? 1000))
            );

          const intensityAnchors = surveyPool
            .filter((x) => x.track.uri !== targetUri && x.isCalibrated)
            .sort((a, b) => a.effectiveEnergy - b.effectiveEnergy);

          const maxQSteps = Math.min(5, qualityAnchors.length);
          const maxISteps = Math.min(5, intensityAnchors.length);

          const qLo = surveyQualityBounds ? Math.max(0, surveyQualityBounds[0]) : 0;
          const qHi = surveyQualityBounds
            ? Math.min(qualityAnchors.length - 1, surveyQualityBounds[1])
            : qualityAnchors.length - 1;
          const qMid = qualityAnchors.length > 0 && qLo <= qHi ? Math.floor((qLo + qHi) / 2) : -1;

          const iLo = surveyIntensityBounds ? Math.max(0, surveyIntensityBounds[0]) : 0;
          const iHi = surveyIntensityBounds
            ? Math.min(intensityAnchors.length - 1, surveyIntensityBounds[1])
            : intensityAnchors.length - 1;
          const iMid = intensityAnchors.length > 0 && iLo <= iHi ? Math.floor((iLo + iHi) / 2) : -1;

          const refQuality =
            (surveyRefQualityUri &&
            surveyRefQualityUri !== targetUri &&
            qualityAnchors.some((x) => x.track.uri === surveyRefQualityUri)
              ? trackByUri.get(surveyRefQualityUri)
              : undefined) ?? (qMid >= 0 ? qualityAnchors[qMid] : undefined);

          const refIntensity =
            (surveyRefIntensityUri &&
            surveyRefIntensityUri !== targetUri &&
            intensityAnchors.some((x) => x.track.uri === surveyRefIntensityUri)
              ? trackByUri.get(surveyRefIntensityUri)
              : undefined) ?? (iMid >= 0 ? intensityAnchors[iMid] : undefined);

          const target = resolvedTarget;

          const pickWeightedSurveyIndices = () => {
            if (surveyPool.length < 2) return;
            if (targetUri) surveySeenTargetsRef.current.add(targetUri);

            let candidates = surveyPool.filter(
              (x) =>
                !surveySeenTargetsRef.current.has(x.track.uri) &&
                (!playingTrack?.uri || x.track.uri !== playingTrack.uri || surveyPool.length <= 4)
            );
            if (candidates.length === 0) {
              surveySeenTargetsRef.current.clear();
              candidates = surveyPool.filter(
                (x) =>
                  x.track.uri !== targetUri &&
                  (!playingTrack?.uri || x.track.uri !== playingTrack.uri || surveyPool.length <= 4)
              );
            }
            const uncalibrated = candidates.filter((x) => !x.isCalibrated || !x.meta?.tier);
            const calibrated = candidates.filter((x) => x.isCalibrated && Boolean(x.meta?.tier));

            let chosen: (typeof enrichedPool)[number];
            if (uncalibrated.length > 0 && (Math.random() < 0.8 || calibrated.length === 0)) {
              chosen = pickFrom(uncalibrated);
            } else if (calibrated.length > 0) {
              chosen = pickFrom(calibrated);
            } else {
              chosen = pickFrom(candidates);
            }

            surveySeenTargetsRef.current.add(chosen.track.uri);
            surveySeenQualityRefsRef.current.clear();
            surveySeenIntensityRefsRef.current.clear();

            const nextQAnchors = surveyPool
              .filter((x) => x.track.uri !== chosen.track.uri && Boolean(x.meta?.tier))
              .sort(
                (a, b) =>
                  (tierWeight(a.meta?.tier) + (a.meta?.ratingScore ?? 1000)) -
                  (tierWeight(b.meta?.tier) + (b.meta?.ratingScore ?? 1000))
              );
            const nextIAnchors = surveyPool
              .filter((x) => x.track.uri !== chosen.track.uri && x.isCalibrated)
              .sort((a, b) => a.effectiveEnergy - b.effectiveEnergy);

            const qMidNext = nextQAnchors.length > 0 ? Math.floor((nextQAnchors.length - 1) / 2) : -1;
            const iMidNext = nextIAnchors.length > 0 ? Math.floor((nextIAnchors.length - 1) / 2) : -1;

            setSurveyTargetUri(chosen.track.uri);
            setSurveyRefQualityUri(qMidNext >= 0 ? nextQAnchors[qMidNext].track.uri : '');
            setSurveyRefIntensityUri(iMidNext >= 0 ? nextIAnchors[iMidNext].track.uri : '');
            setSurveyQualityBounds(
              nextQAnchors.length > 0 ? [0, nextQAnchors.length - 1] : null
            );
            setSurveyIntensityBounds(
              nextIAnchors.length > 0 ? [0, nextIAnchors.length - 1] : null
            );
            setSurveyQualityStep(0);
            setSurveyIntensityStep(0);
            setSurveyQualityDone(nextQAnchors.length === 0);
            setSurveyIntensityDone(nextIAnchors.length === 0);
          };

          const stepBinaryQuality = (win: 'A' | 'B' | 'tie') => {
            if (!refQuality) return;
            const curIdx = qualityAnchors.findIndex((x) => x.track.uri === refQuality.track.uri);
            const nextStep = surveyQualityStep + 1;
            let nextLo = qLo;
            let nextHi = qHi;
            if (curIdx >= 0) {
              if (win === 'A') nextLo = curIdx + 1; // target > ref -> search upper half
              else if (win === 'B') nextHi = curIdx - 1; // target < ref -> search lower half
              else {
                nextLo = curIdx;
                nextHi = curIdx - 1; // tie -> converged
              }
            }
            const converged = win === 'tie' || nextLo > nextHi || nextStep >= maxQSteps;
            setSurveyQualityStep(Math.min(maxQSteps, nextStep));
            setSurveyQualityBounds([nextLo, nextHi]);

            // Auto-assign Tier from converged boundary if target didn't have one yet
            if (converged && refQuality.meta?.tier && !target.meta?.tier) {
              saveTrackUserMeta(target.track, { tier: refQuality.meta.tier });
            }

            if (converged) {
              setSurveyQualityDone(true);
              if (surveyIntensityDone || maxISteps === 0) {
                setSurveyNotice('Đã tìm xong biên → Chuyển sang bài mới!');
                pickWeightedSurveyIndices();
                return;
              }
            } else {
              const nextMid = Math.floor((nextLo + nextHi) / 2);
              if (qualityAnchors[nextMid]) {
                setSurveyRefQualityUri(qualityAnchors[nextMid].track.uri);
              }
            }
          };

          const stepBinaryIntensity = (delta: number) => {
            if (!refIntensity) return;
            const curIdx = intensityAnchors.findIndex((x) => x.track.uri === refIntensity.track.uri);
            const nextStep = surveyIntensityStep + 1;
            let nextLo = iLo;
            let nextHi = iHi;
            if (curIdx >= 0) {
              if (delta > 0) nextLo = curIdx + 1; // target stronger -> upper half
              else if (delta < 0) nextHi = curIdx - 1; // target lighter -> lower half
              else {
                nextLo = curIdx;
                nextHi = curIdx - 1; // equal -> converged
              }
            }
            const converged = delta === 0 || nextLo > nextHi || nextStep >= maxISteps;
            setSurveyIntensityStep(Math.min(maxISteps, nextStep));
            setSurveyIntensityBounds([nextLo, nextHi]);

            // Place target precisely at midpoint of remaining [nextLo, nextHi] bounds if bracketed!
            if (nextLo > 0 && nextHi < intensityAnchors.length - 1 && nextLo <= nextHi) {
              const midBracket = Math.round(
                (intensityAnchors[Math.max(0, nextLo - 1)].effectiveEnergy +
                  intensityAnchors[Math.min(intensityAnchors.length - 1, nextHi + 1)].effectiveEnergy) /
                  2
              );
              setTrackEnergy(target.track, midBracket);
            }

            if (converged) {
              setSurveyIntensityDone(true);
              if (surveyQualityDone || maxQSteps === 0) {
                setSurveyNotice('Đã tìm xong biên → Chuyển sang bài mới!');
                pickWeightedSurveyIndices();
                return;
              }
            } else {
              const nextMid = Math.floor((nextLo + nextHi) / 2);
              if (intensityAnchors[nextMid]) {
                setSurveyRefIntensityUri(intensityAnchors[nextMid].track.uri);
              }
            }
          };

          if (!target || surveyPool.length < 2) {
            return (
              <div className="p-6 rounded-2xl glass-card text-xs text-zinc-400 text-center">
                Cần ít nhất 2 bài hát trong thư viện để mở Song Survey.
              </div>
            );
          }

          const renderTrackBadges = (item: (typeof enrichedPool)[number]) => {
            const burnout =
              item.skip.recentPct !== null &&
              item.skip.allTimePct !== null &&
              item.skip.recentPct > item.skip.allTimePct + 8;
            return (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="px-1.5 py-0.5 rounded bg-black/45 border border-white/10 text-zinc-300">
                  {formatMmSs(item.track.duration_ms)}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-black/45 border border-white/10 text-zinc-200">
                  {item.skip.allTimePlays} lượt nghe
                </span>
                {item.skip.allTimePct !== null && (
                  <span className="px-1.5 py-0.5 rounded bg-black/45 border border-white/10 text-zinc-300">
                    Skip AT: {item.skip.allTimePct}%
                  </span>
                )}
                {item.skip.recentPct !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded border ${
                      burnout
                        ? 'bg-rose-500/20 border-rose-400/35 text-rose-200 font-bold'
                        : 'bg-black/45 border-white/10 text-zinc-300'
                    }`}
                  >
                    Skip 90d: {item.skip.recentPct}%{burnout ? ' ↑' : ''}
                  </span>
                )}
                {item.mood.bpm && (
                  <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/25 text-cyan-200">
                    {item.mood.bpm} BPM
                  </span>
                )}
                {item.mood.tags.slice(0, 3).map((tag) => (
                  <span
                    key={tag}
                    className="px-1.5 py-0.5 rounded bg-purple-500/15 border border-purple-400/25 text-purple-200"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            );
          };

          return (
            <div className="p-5 rounded-2xl glass-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-black text-white flex items-center gap-2 flex-wrap">
                    <ClipboardList className="w-4 h-4 text-cyan-300" />
                    Song Survey • Tìm biên ({surveyCount} câu)
                    <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/35 text-amber-200 text-[11px] font-mono">
                      Tier {surveyQualityStep}/{maxQSteps}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-cyan-400/20 border border-cyan-300/35 text-cyan-200 text-[11px] font-mono">
                      Mood {surveyIntensityStep}/{maxISteps}
                    </span>
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Chỉ lấy các bài đã survey/đã cân làm mốc để tìm biên nhị phân (tối thiểu 1, tối đa 5 bài). Nếu chưa có bài mốc nào, xếp Tier trực tiếp ở mục 3 rồi Skip!
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {surveyNotice && (
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold">
                      {surveyNotice}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSurveyNotice('Đã Skip sang bài khác');
                      pickWeightedSurveyIndices();
                    }}
                    className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 text-xs font-semibold cursor-pointer"
                    title="Bỏ qua bài này và lấy bài ngẫu nhiên khác"
                  >
                    Skip bài này
                  </button>
                  <button
                    type="button"
                    onClick={pickWeightedSurveyIndices}
                    className="px-3.5 py-1.5 rounded-full bg-cyan-400 text-black text-xs font-black hover:brightness-110 cursor-pointer"
                  >
                    Bài ngẫu nhiên tiếp theo →
                  </button>
                </div>
              </div>

              {/* Target Track Spotlight with Full Stats */}
              <div className="p-4 rounded-2xl bg-white/[0.05] border border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  {target.track.album?.images?.[0]?.url && (
                    <img
                      src={target.track.album.images[0].url}
                      alt={target.track.name}
                      className="w-16 h-16 rounded-xl object-cover shadow-lg shrink-0"
                    />
                  )}
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] uppercase tracking-widest font-bold text-amber-300">
                        Bài ngẫu nhiên
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          target.meta?.tier
                            ? 'bg-amber-400 text-black'
                            : 'bg-white/10 text-zinc-300'
                        }`}
                      >
                        {target.meta?.tier ? `Tier ${target.meta.tier}` : 'Chưa xếp Tier'}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          target.isCalibrated
                            ? 'bg-emerald-500/25 text-emerald-200'
                            : 'bg-cyan-500/20 text-cyan-200'
                        }`}
                      >
                        Độ mạnh {target.intensityTier} ({target.effectiveEnergy}/100 •{' '}
                        {target.isCalibrated ? 'Đã cân' : 'Tự động'})
                      </span>
                    </div>
                    <div className="text-lg font-black text-white truncate">{target.track.name}</div>
                    <div className="text-xs text-zinc-300 truncate">
                      {(target.track.artists ?? []).map((a) => a.name).join(', ')} •{' '}
                      <span className="text-zinc-400">{target.track.album?.name}</span>
                    </div>
                    {renderTrackBadges(target)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onPlayTrack(target.track.uri)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-black text-xs font-bold hover:brightness-90 cursor-pointer shrink-0 self-start sm:self-center"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Nghe thử
                </button>
              </div>

              {/* 2 Survey Questions with Rich Reference Context */}
              <div className="grid lg:grid-cols-2 gap-4">
                {/* Question 1: Quality (Binary Search on Surveyed Tier Anchors) */}
                <div className="p-4 rounded-2xl bg-black/35 border border-amber-400/25 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-amber-300">
                      1. Có HAY HƠN bài mốc này? ({surveyQualityStep}/{maxQSteps})
                    </span>
                    {refQuality && !surveyQualityDone && (
                      <button
                        type="button"
                        onClick={() => {
                          const others = qualityAnchors.filter((x) => x.track.uri !== refQuality.track.uri);
                          if (others.length > 0) {
                            setSurveyRefQualityUri(pickFrom(others).track.uri);
                          }
                        }}
                        className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-zinc-200 font-semibold cursor-pointer"
                      >
                        Skip mốc →
                      </button>
                    )}
                  </div>

                  {!refQuality || maxQSteps === 0 ? (
                    <div className="p-4 rounded-xl bg-white/[0.03] border border-dashed border-amber-400/30 text-xs text-zinc-300 space-y-1">
                      <div className="font-bold text-amber-200">
                        Chưa có bài mốc nào đã xếp Tier!
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Hãy chọn nhanh Tier <span className="text-white font-bold">S / A / B / C / D</span> ở mục 3 bên dưới rồi bấm <span className="text-white font-bold">Skip bài này</span> để tạo bài mốc đầu tiên.
                      </div>
                    </div>
                  ) : surveyQualityDone ? (
                    <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-xs text-emerald-200 font-bold">
                      ✓ Đã tìm xong biên bên Tier ({surveyQualityStep}/{maxQSteps})! Hoàn tất bên Mood hoặc bấm Skip để sang bài mới.
                    </div>
                  ) : (
                    <>
                      <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {refQuality.track.album?.images?.[0]?.url && (
                              <img
                                src={refQuality.track.album.images[0].url}
                                alt={refQuality.track.name}
                                className="w-11 h-11 rounded-lg object-cover shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {refQuality.track.name}
                              </div>
                              <div className="text-[10px] text-zinc-400 truncate">
                                {(refQuality.track.artists ?? []).map((a) => a.name).join(', ')} •{' '}
                                <span className="text-amber-300 font-bold">
                                  Tier {refQuality.meta?.tier}
                                </span>
                                {refQuality.meta?.stars ? ` • ${refQuality.meta.stars}★` : ''}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onPlayTrack(refQuality.track.uri)}
                            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
                          >
                            <Play className="w-3 h-3 fill-current" />
                          </button>
                        </div>
                        {renderTrackBadges(refQuality)}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        {[
                          { label: 'Hay hơn hẳn', win: 'A' as const, cls: 'bg-amber-400/25 border-amber-300/50 text-amber-100' },
                          { label: 'Hay hơn chút', win: 'A' as const, cls: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200' },
                          { label: 'Ngang nhau', win: 'tie' as const, cls: 'bg-white/10 border-white/20 text-white' },
                          { label: 'Kém hơn', win: 'B' as const, cls: 'bg-rose-500/20 border-rose-400/40 text-rose-200' },
                        ].map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => {
                              applyPairwisePreference(target.track, refQuality.track, opt.win, false);
                              setSurveyCount((c) => c + 1);
                              setSurveyNotice(`Đã chấm Độ hay: ${opt.label}`);
                              stepBinaryQuality(opt.win);
                            }}
                            className={`py-2 px-2 rounded-xl border font-bold hover:brightness-125 cursor-pointer ${opt.cls}`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Question 2: Intensity (Binary Search on Calibrated Mood Anchors) */}
                <div className="p-4 rounded-2xl bg-black/35 border border-cyan-400/25 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-cyan-300">
                      2. Độ Mạnh / Cháy so với mốc này? ({surveyIntensityStep}/{maxISteps})
                    </span>
                    {refIntensity && !surveyIntensityDone && (
                      <button
                        type="button"
                        onClick={() => {
                          const others = intensityAnchors.filter(
                            (x) => x.track.uri !== refIntensity.track.uri
                          );
                          if (others.length > 0) {
                            setSurveyRefIntensityUri(pickFrom(others).track.uri);
                          }
                        }}
                        className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-zinc-200 font-semibold cursor-pointer"
                      >
                        Skip mốc →
                      </button>
                    )}
                  </div>

                  {!refIntensity || maxISteps === 0 ? (
                    <div className="p-3.5 rounded-xl bg-white/[0.03] border border-dashed border-cyan-400/35 text-xs text-zinc-300 space-y-3">
                      <div>
                        <div className="font-bold text-cyan-200">
                          Chưa có bài mốc nào đã cân Độ mạnh — chọn nhanh ngay tại đây cho bài này:
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          Chọn theo Mood chung hoặc Tag bên dưới để đặt mốc đầu tiên (sau đó các bài sau sẽ tự động tìm biên).
                        </div>
                      </div>

                      {/* 1) Pick by General Mood */}
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          Chọn theo Mood chung:
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
                          {[
                            { label: '🔥 Cao trào', energy: 82, cls: 'bg-rose-500/20 border-rose-400/40 text-rose-200' },
                            { label: '🎵 Nhịp vừa', energy: 58, cls: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200' },
                            { label: '🌙 Chill / Trầm', energy: 28, cls: 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200' },
                            {
                              label: `✓ Tự động (${target.effectiveEnergy})`,
                              energy: target.effectiveEnergy,
                              cls: 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200',
                            },
                          ].map((opt) => (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() => {
                                setTrackEnergy(target.track, opt.energy);
                                setSurveyCount((c) => c + 1);
                                setSurveyIntensityDone(true);
                                setSurveyNotice(`Đã đặt mốc Mood đầu tiên (${opt.energy}/100)!`);
                                if (surveyQualityDone || maxQSteps === 0) {
                                  pickWeightedSurveyIndices();
                                }
                              }}
                              className={`py-2 px-2 rounded-xl border font-bold hover:brightness-125 cursor-pointer ${opt.cls}`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 2) Rate by Mood Tag */}
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          Hoặc đánh giá nhanh theo Tag (tự gán Tag + Mood):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {[
                            { tag: 'hard rock', energy: 86 },
                            { tag: 'edm', energy: 82 },
                            { tag: 'anime', energy: 74 },
                            { tag: 'pop', energy: 60 },
                            { tag: 'indie', energy: 44 },
                            { tag: 'chill', energy: 26 },
                          ].map((preset) => (
                            <button
                              key={preset.tag}
                              type="button"
                              onClick={() => {
                                const curTags = target.meta?.customTags ?? [];
                                saveTrackUserMeta(target.track, {
                                  customTags: curTags.includes(preset.tag)
                                    ? curTags
                                    : [...curTags, preset.tag],
                                  manualEnergy: preset.energy,
                                  manualMood:
                                    preset.energy >= 68
                                      ? 'peak'
                                      : preset.energy >= 42
                                        ? 'mid'
                                        : 'chill',
                                });
                                setSurveyCount((c) => c + 1);
                                setSurveyIntensityDone(true);
                                setSurveyNotice(
                                  `Đã gán tag "${preset.tag}" & Mood ${preset.energy}/100!`
                                );
                                if (surveyQualityDone || maxQSteps === 0) {
                                  pickWeightedSurveyIndices();
                                }
                              }}
                              className="px-2.5 py-1 rounded-full bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/35 text-[10px] font-bold text-purple-200 cursor-pointer"
                            >
                              + {preset.tag} (E:{preset.energy})
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : surveyIntensityDone ? (
                    <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-xs text-emerald-200 font-bold">
                      ✓ Đã tìm xong biên Độ mạnh ({surveyIntensityStep}/{maxISteps})! Hoàn tất bên Tier hoặc bấm Skip để sang bài mới.
                    </div>
                  ) : (
                    <>
                      <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {refIntensity.track.album?.images?.[0]?.url && (
                              <img
                                src={refIntensity.track.album.images[0].url}
                                alt={refIntensity.track.name}
                                className="w-11 h-11 rounded-lg object-cover shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {refIntensity.track.name}
                              </div>
                              <div className="text-[10px] text-zinc-400 truncate">
                                {(refIntensity.track.artists ?? []).map((a) => a.name).join(', ')} •{' '}
                                <span className="text-cyan-300 font-bold">
                                  Tier {refIntensity.intensityTier} ({refIntensity.effectiveEnergy}/100)
                                </span>{' '}
                                • {refIntensity.mood.label}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onPlayTrack(refIntensity.track.uri)}
                            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
                          >
                            <Play className="w-3 h-3 fill-current" />
                          </button>
                        </div>
                        {renderTrackBadges(refIntensity)}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[11px]">
                        {[
                          { label: 'Mạnh hơn hẳn', delta: 15, cls: 'bg-rose-500/20 border-rose-400/40 text-rose-200' },
                          { label: 'Mạnh hơn', delta: 7, cls: 'bg-amber-500/20 border-amber-400/40 text-amber-200' },
                          { label: 'Ngang lực', delta: 0, cls: 'bg-white/10 border-white/20 text-white' },
                          { label: 'Nhẹ hơn', delta: -7, cls: 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200' },
                          { label: 'Nhẹ hơn hẳn', delta: -15, cls: 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200' },
                        ].map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => {
                              applyRelativeEnergyComparison(
                                target.track,
                                target.effectiveEnergy,
                                refIntensity.effectiveEnergy,
                                opt.delta
                              );
                              setSurveyCount((c) => c + 1);
                              setSurveyNotice(`Đã cân Độ mạnh: ${opt.label}`);
                              stepBinaryIntensity(opt.delta);
                            }}
                            className={`py-2 px-1.5 rounded-xl border font-bold hover:brightness-125 cursor-pointer ${opt.cls}`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Question 3: Direct Check-in / Lower Tier if getting tired of a song */}
              <div className="p-3 rounded-2xl bg-black/30 border border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-zinc-300 font-semibold">
                  3. Chốt nhanh hoặc hạ/tăng Tier trực tiếp (nếu dạo này nghe chán hơn trước):
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => saveTrackUserMeta(target.track, { stars: s })}
                        className="cursor-pointer p-0.5"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            (target.meta?.stars ?? 0) >= s
                              ? 'text-amber-300 fill-amber-300'
                              : 'text-zinc-600'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    {(['S', 'A', 'B', 'C', 'D'] as TrackTier[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          saveTrackUserMeta(target.track, { tier: t });
                          setSurveyCount((c) => c + 1);
                          setSurveyNotice(`Đã xếp Tier ${t}`);
                        }}
                        className={`w-7 h-7 rounded-lg text-xs font-black cursor-pointer ${
                          target.meta?.tier === t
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
              {/* Question 4: Edit Artist Genres (Existing tags, Recommended tags, or New tag -> propagates to Bar Chart Race) */}
              {onUpdateArtistGenres && (() => {
                const primary = target.track.artists?.[0];
                const keys = (target.track.artists ?? [])
                  .flatMap((a) => [a.name.toLowerCase(), a.id ?? ''])
                  .filter(Boolean);
                const curGenres =
                  (primary?.name ? artistGenresMap[primary.name.toLowerCase()] : undefined) ??
                  (primary?.id ? artistGenresMap[primary.id] : undefined) ??
                  [];

                // Count existing genres across library
                const freq = new Map<string, number>();
                Object.entries(artistGenresMap).forEach(([k, arr]) => {
                  if (k === '__genre_weights__') return;
                  (arr ?? []).forEach((g) => {
                    const gl = g.trim().toLowerCase();
                    if (gl) freq.set(gl, (freq.get(gl) ?? 0) + 1);
                  });
                });
                const existingLibraryTags = Array.from(freq.entries())
                  .sort((a, b) => b[1] - a[1])
                  .map(([g]) => g)
                  .filter((g) => !curGenres.includes(g));

                // Recommend related genres from current genres / BPM / mood
                const recSet = new Set<string>();
                const has = (kw: string) => curGenres.some((g) => g.includes(kw));
                if (has('j-pop') || has('anime') || has('vocaloid')) {
                  ['vocaloid', 'j-pop', 'j-rock', 'anime', 'electronic'].forEach((x) => recSet.add(x));
                }
                if (has('rock') || has('metal')) {
                  ['rock', 'hard rock', 'alternative', 'metal', 'indie rock'].forEach((x) => recSet.add(x));
                }
                if (has('pop') || has('v-pop')) {
                  ['pop', 'v-pop', 'indie pop', 'synthpop', 'r&b'].forEach((x) => recSet.add(x));
                }
                if ((target.mood.bpm ?? 0) >= 132 || target.effectiveEnergy >= 72) {
                  ['edm', 'electronic', 'dance', 'hyperpop', 'drum and bass'].forEach((x) => recSet.add(x));
                } else if (target.effectiveEnergy <= 45) {
                  ['indie', 'lo-fi', 'acoustic', 'r&b', 'ballad'].forEach((x) => recSet.add(x));
                }
                for (const t of target.mood.tags) recSet.add(t);
                // Full list of all known genres, scored: recommended first, then by library frequency
                const allCandidates = Array.from(new Set([...recSet, ...existingLibraryTags])).filter(
                  (g) => !curGenres.includes(g)
                );
                const genreFilter = surveyGenreInput.trim().toLowerCase();
                const scoredGenres = allCandidates
                  .map((g) => ({
                    g,
                    rec: recSet.has(g),
                    score: (recSet.has(g) ? 1000 : 0) + (freq.get(g) ?? 0),
                  }))
                  .filter((x) => !genreFilter || x.g.includes(genreFilter))
                  .sort((a, b) => b.score - a.score || a.g.localeCompare(b.g));

                return (
                  <div className="p-3.5 rounded-2xl bg-black/30 border border-purple-400/25 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-purple-300 font-bold">
                          4. Sửa Thể loại Nghệ sĩ (ảnh hưởng cả Bar Chart Race):
                        </span>
                        {target.isCalibrated && (
                          <button
                            type="button"
                            onClick={() => {
                              saveTrackUserMeta(target.track, {
                                manualEnergy: null,
                                manualMood: null,
                              });
                              setSurveyNotice('Đã mở khóa để công thức tự tính lại Mood theo Tag!');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-[10px] text-cyan-200 font-semibold cursor-pointer"
                            title="Bài này đang khóa Mood đã cân tay; bấm để công thức tự tính lại dựa theo Thể loại/Tag mới"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            Tính lại Mood theo Tag mới
                          </button>
                        )}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const val = surveyGenreInput.trim().toLowerCase();
                          if (!val) return;
                          onUpdateArtistGenres(keys, [...curGenres, val]);
                          setSurveyGenreInput('');
                          setSurveyNotice(`Đã thêm thể loại "${val}" (đồng bộ Race)`);
                        }}
                        className="inline-flex items-center gap-1"
                      >
                        <input
                          type="text"
                          value={surveyGenreInput}
                          onChange={(e) => setSurveyGenreInput(e.target.value)}
                          placeholder="+ nhập tag mới..."
                          className="w-40 bg-black/50 border border-white/15 rounded-full px-2.5 py-0.5 text-[11px] text-white focus:outline-none focus:border-purple-400"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-0.5 rounded-full bg-purple-400 text-black text-[10px] font-black cursor-pointer"
                        >
                          Thêm mới
                        </button>
                      </form>
                    </div>

                    {/* Current Genres */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-zinc-400">Hiện tại:</span>
                      {curGenres.length === 0 ? (
                        <span className="text-[10px] text-zinc-500 italic">Chưa có</span>
                      ) : (
                        curGenres.map((g) => (
                          <span
                            key={g}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/25 border border-purple-400/45 text-[10px] text-purple-100 font-semibold"
                          >
                            {g}
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateArtistGenres(
                                  keys,
                                  curGenres.filter((x) => x !== g)
                                )
                              }
                              className="hover:text-rose-300 cursor-pointer"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))
                      )}
                    </div>

                    {/* ALL genres (recommended first, then by usage count) */}
                    <div className="space-y-1">
                      <div className="text-[10px] text-zinc-400">
                        Tất cả thể loại ({scoredGenres.length}) — <span className="text-amber-300">★ gợi ý</span> xếp trước, sau đó theo số nghệ sĩ đang dùng. Gõ vào ô trên để lọc.
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                        {scoredGenres.map(({ g, rec }) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => {
                              onUpdateArtistGenres(keys, [...curGenres, g]);
                              setSurveyNotice(`Đã thêm "${g}" (đồng bộ Race)`);
                            }}
                            className={`px-2 py-0.5 rounded-full text-[10px] cursor-pointer border ${
                              rec
                                ? 'bg-amber-400/15 hover:bg-amber-400/30 border-amber-400/35 text-amber-200 font-semibold'
                                : 'bg-white/5 hover:bg-white/15 border-white/10 text-zinc-300'
                            }`}
                          >
                            {rec ? '★ ' : '+ '}
                            {g}
                            <span className="ml-1 opacity-60">{freq.get(g) ?? 0}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          );
        })()
      )}
    </div>
  );
}
