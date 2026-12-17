import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Crosshair,
  Flame,
  GitBranch,
  GripVertical,
  ListPlus,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Sparkles,
  Star,
  Trophy,
  Waves,
  X,
} from 'lucide-react';
import type { HistoryStats } from '../types/history';
import type { SpotifyTrackItem } from '../types/recap';
import { estimateTrackMood, formatMmSs, getSkipMetrics, getTrackTags } from '../lib/mixAnalysis';
import {
  analyzeSingleTrackAudio,
  analyzeTracksBatchAudio,
  getTrackAudioKey,
  useAudioAnalysisCache,
} from '../lib/audioWaveform';
import {
  analyzeTrackClassificationHealth,
  CANONICAL_GENRES,
  computeArtistGenreShares,
  getGenreParents,
  isGenreMetaKey,
  isNonMusicalIdentityTag,
  loadGenreParentMap,
  normalizeGenreName,
  saveGenreParentMap,
  suggestTrackGenresFromMetadata,
  type GenreParentValue,
} from '../lib/genreOntology';
import {
  loadArtistGenreWeights,
  loadGenreAllocationMode,
  loadGenreWeights,
  saveArtistGenreWeightOverride,
  saveGenreWeights,
  type GenreWeightPart,
} from '../lib/spotifyApi';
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
  onQueueTrack?: (uri: string, trackName?: string) => void;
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
    max: 84.99,
    lowLabel: '68 • Nhịp nhanh',
    highLabel: '84.99 • Gần S',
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
    max: 67.99,
    lowLabel: '48 • Thoải mái',
    highLabel: '67.99 • Hơi sung',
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
    max: 47.99,
    lowLabel: '28 • Êm dịu',
    highLabel: '47.99 • Nhịp nhẹ',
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
    max: 27.99,
    lowLabel: '0 • Tĩnh lặng',
    highLabel: '27.99 • Chill nhẹ',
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
  return cfg ? Math.round(((cfg.min + cfg.max) / 2) * 100) / 100 : 55;
}

function clampEnergy(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v * 100) / 100));
}

export function TierListView({
  topTracks,
  likedTracks,
  playingTrack,
  historyStats,
  artistGenresMap,
  onPlayTrack,
  onQueueTrack,
  onPlayTrackList,
  onUpdateArtistGenres,
}: TierListViewProps) {
  const [subTab, setSubTab] = useState<'quality' | 'intensity' | 'matrix' | 'survey'>('quality');
  const [search, setSearch] = useState('');
  const [sourcePool, setSourcePool] = useState<'all' | 'top' | 'liked'>('all');
  const [filterMode, setFilterMode] = useState<'all' | 'calibrated'>('all');
  const [selectedUri, setSelectedUri] = useState<string | null>(null);
  const [tierChipLimit, setTierChipLimit] = useState<Record<string, number>>({});

  // 2D Coordinate Matrix (Mood x Tier) states
  const [matrixFilter, setMatrixFilter] = useState<'all' | 'ranked' | 'calibrated'>('all');
  const [matrixTierFocus, setMatrixTierFocus] = useState<'all' | TrackTier | 'none'>('all');
  const [matrixShowUnranked, setMatrixShowUnranked] = useState<boolean>(false);
  const [matrixCardMode, setMatrixCardMode] = useState<'auto' | 'pills' | 'dots'>('auto');
  const [matrixZoom, setMatrixZoom] = useState<1 | 1.5 | 2.2>(1);
  const [matrixGenreFilter, setMatrixGenreFilter] = useState<string>('');
  const [matrixHoveredUri, setMatrixHoveredUri] = useState<string | null>(null);
  const [matrixDraggingUri, setMatrixDraggingUri] = useState<string | null>(null);

  // Relative Anchor Placement states (no raw numbers needed)
  const [anchorLowUri, setAnchorLowUri] = useState<string>('');
  const [anchorHighUri, setAnchorHighUri] = useState<string>('');
  const [anchorSameUri, setAnchorSameUri] = useState<string>('');

  // Song Survey states (URI-based so changing playing track never shifts anchors!)
  const [surveyTargetUri, setSurveyTargetUri] = useState<string>('');
  const [surveyRefQualityUri, setSurveyRefQualityUri] = useState<string>('');
  const [surveyRefIntensityUri, setSurveyRefIntensityUri] = useState<string>('');
  const [surveyCount, setSurveyCount] = useState(0);
  const [surveyMaxSteps, setSurveyMaxSteps] = useState<number>(7);
  const [surveyQualityStep, setSurveyQualityStep] = useState(0);
  const [surveyIntensityStep, setSurveyIntensityStep] = useState(0);
  const [surveyQualityBounds, setSurveyQualityBounds] = useState<[number, number] | null>(null);
  const [surveyIntensityBounds, setSurveyIntensityBounds] = useState<[number, number] | null>(null);
  const [surveyQualityDone, setSurveyQualityDone] = useState(false);
  const [surveyIntensityDone, setSurveyIntensityDone] = useState(false);
  const [surveyNotice, setSurveyNotice] = useState<string | null>(null);
  const [surveyGenreInput, setSurveyGenreInput] = useState('');
  const [surveyFocusVerify, setSurveyFocusVerify] = useState(false);
  const [showArtistPctEditor, setShowArtistPctEditor] = useState(false);
  const [artistWeightsState, setArtistWeightsState] = useState<Record<string, GenreWeightPart[]>>(
    () => loadArtistGenreWeights()
  );
  const [fullScanState, setFullScanState] = useState<{
    running: boolean;
    phase: 'genres' | 'audio' | 'done';
    mode: 'both' | 'genres' | 'audio';
    done: number;
    total: number;
    currentLabel: string;
    genresAssigned: number;
    audioScanned: number;
  } | null>(null);
  const fullScanAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      fullScanAbortRef.current?.abort();
    };
  }, []);
  const [quickConfigGenre, setQuickConfigGenre] = useState<string | null>(null);
  const [genreParentMap, setGenreParentMap] = useState<Record<string, GenreParentValue>>(() =>
    loadGenreParentMap()
  );
  const [genreWeightMap, setGenreWeightMap] = useState(() => loadGenreWeights());
  const [liveMetadataByUri, setLiveMetadataByUri] = useState<
    Record<
      string,
      { signals: Array<{ genre: string; reason: string; weight: number }>; country: string | null }
    >
  >({});
  const [loadingLiveMetaUri, setLoadingLiveMetaUri] = useState<string | null>(null);
  const surveySeenTargetsRef = useRef<Set<string>>(new Set());
  const surveyKeyHandlerRef = useRef<((e: KeyboardEvent) => void) | null>(null);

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

  // Auto-inspect MusicBrainz country/tags + iTunes Song metadata for the active Song Survey target
  const activeSurveyTarget =
    subTab === 'survey'
      ? (surveyTargetUri ? trackByUri.get(surveyTargetUri) : undefined) ?? enrichedPool[0]
      : undefined;

  const inspectActiveSurveyOnline = (tr: SpotifyTrackItem, force = false) => {
    const inspectFn = window.spotifyBridge?.inspectTrackGenres;
    if (!inspectFn || !tr?.uri) return;
    if (!force && liveMetadataByUri[tr.uri]) return;
    let cancelled = false;
    setLoadingLiveMetaUri(tr.uri);
    inspectFn({
      trackName: tr.name,
      artistName: tr.artists?.[0]?.name ?? '',
      artistNames: (tr.artists ?? []).map((a) => a.name),
    })
      .then((res) => {
        if (!cancelled && res) {
          setLiveMetadataByUri((prev) => ({ ...prev, [tr.uri]: res }));
        }
      })
      .catch(() => {
        // Ignore network errors cleanly
      })
      .finally(() => {
        if (!cancelled) setLoadingLiveMetaUri((cur) => (cur === tr.uri ? null : cur));
      });
    return () => {
      cancelled = true;
    };
  };

  useEffect(() => {
    if (subTab !== 'survey' || !activeSurveyTarget?.track?.uri) return;
    const key = getTrackAudioKey(activeSurveyTarget.track);
    if (!audioCache[key]) {
      void analyzeSingleTrackAudio(activeSurveyTarget.track).catch(() => null);
    }
    return inspectActiveSurveyOnline(activeSurveyTarget.track, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, activeSurveyTarget?.track?.uri]);

  useEffect(() => {
    if (subTab !== 'survey') return;
    const onKeyDown = (e: KeyboardEvent) => {
      surveyKeyHandlerRef.current?.(e);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [subTab]);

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
      const targetEnergy = clampEnergy(cfg.min + ratio * (cfg.max - cfg.min));
      setTrackEnergy(found.track, targetEnergy);
    } else {
      setTrackEnergy(found.track, tierMidEnergy(cfg.tier));
    }
    setSelectedUri(found.track.uri);
  }

  const topSATracks = [...qualityTierMap.S, ...qualityTierMap.A].map((x) => x.track.uri);

  const libraryScanStats = useMemo(() => {
    const coarseGeneric = new Set(['ambient', 'pop', 'rock', 'alternative', 'music']);
    let audioV2Count = 0;
    const seenArtists = new Set<string>();
    const artistsNeedingGenres: Array<{
      artistKey: string;
      artistName: string;
      artistKeys: string[];
      repTrack: (typeof enrichedPool)[number];
      curGenres: string[];
    }> = [];

    for (const item of enrichedPool) {
      const aEntry = audioCache[getTrackAudioKey(item.track)];
      if (aEntry && aEntry.dspVersion === 2) audioV2Count += 1;

      const primary = item.track.artists?.[0];
      if (!primary?.name) continue;
      const artistKey = primary.name.trim().toLowerCase();
      if (!artistKey || seenArtists.has(artistKey)) continue;
      seenArtists.add(artistKey);

      const curRaw =
        artistGenresMap[artistKey] ??
        (primary.id ? artistGenresMap[primary.id] ?? artistGenresMap[primary.id.toLowerCase()] : undefined) ??
        [];
      const curGenres = Array.from(
        new Set(curRaw.map((g) => g.trim().toLowerCase()).filter(Boolean))
      );
      const musical = curGenres.filter((g) => !isNonMusicalIdentityTag(g));
      const needsGenre =
        musical.length === 0 ||
        (musical.length === 1 &&
          coarseGeneric.has(musical[0]) &&
          item.meta?.genreVerify !== 'verified');

      if (needsGenre) {
        artistsNeedingGenres.push({
          artistKey,
          artistName: primary.name,
          artistKeys: (item.track.artists ?? [])
            .flatMap((a) => [a.name.toLowerCase(), a.id ?? ''])
            .filter(Boolean),
          repTrack: item,
          curGenres,
        });
      }
    }

    return {
      totalTracks: enrichedPool.length,
      audioV2Count,
      audioNeedsScan: Math.max(0, enrichedPool.length - audioV2Count),
      totalUniqueArtists: seenArtists.size,
      artistsNeedingGenres,
    };
  }, [enrichedPool, audioCache, artistGenresMap]);

  async function runFullLibraryScan(mode: 'both' | 'genres' | 'audio') {
    if (fullScanState?.running) return;
    const ctrl = new AbortController();
    fullScanAbortRef.current = ctrl;

    const artistTargets =
      mode === 'both' || mode === 'genres' ? [...libraryScanStats.artistsNeedingGenres] : [];
    const existingGenreSet = new Set<string>();
    for (const gs of Object.values(artistGenresMap)) {
      for (const g of gs) existingGenreSet.add(g.trim().toLowerCase());
    }

    let genresAssigned = 0;
    let audioScanned = 0;

    if (artistTargets.length > 0) {
      setFullScanState({
        running: true,
        phase: 'genres',
        mode,
        done: 0,
        total: artistTargets.length,
        currentLabel: artistTargets[0].artistName,
        genresAssigned: 0,
        audioScanned: 0,
      });

      const coarseGeneric = new Set(['ambient', 'pop', 'rock', 'alternative', 'music']);
      const inspectFn = window.spotifyBridge?.inspectTrackGenres;
      let nextIdx = 0;
      let doneCount = 0;

      const genreWorker = async () => {
        while (!ctrl.signal.aborted) {
          const i = nextIdx++;
          if (i >= artistTargets.length) break;
          const target = artistTargets[i];
          setFullScanState((prev) =>
            prev
              ? { ...prev, done: doneCount, currentLabel: target.artistName }
              : prev
          );

          try {
            let onlineSignals: Array<{ genre: string; reason: string; weight: number }> = [];
            if (inspectFn) {
              const res = await Promise.race([
                inspectFn({
                  trackName: target.repTrack.track.name,
                  artistName: target.artistName,
                  artistNames: (target.repTrack.track.artists ?? []).map((a) => a.name),
                }),
                new Promise<null>((r) => setTimeout(() => r(null), 7000)),
              ]);
              if (res && Array.isArray(res.signals)) onlineSignals = res.signals;
            }

            const onlineMusical = Array.from(
              new Set(
                onlineSignals
                  .map((s) => normalizeGenreName(s.genre) || s.genre.trim().toLowerCase())
                  .filter((g) => Boolean(g) && g !== 'music' && !isNonMusicalIdentityTag(g))
              )
            ).slice(0, 3);

            let picked = onlineMusical;
            if (picked.length === 0) {
              const metaSugs = suggestTrackGenresFromMetadata(
                target.repTrack.track,
                artistGenresMap,
                {
                  bpm: target.repTrack.mood.bpm ?? null,
                  energy: target.repTrack.effectiveEnergy,
                  existingSystemGenres: existingGenreSet,
                }
              );
              picked = metaSugs
                .filter((s) => s.score >= 2.5 && !isNonMusicalIdentityTag(s.genre))
                .map((s) => normalizeGenreName(s.genre) || s.genre.toLowerCase())
                .slice(0, 2);
            }

            if (picked.length > 0 && onUpdateArtistGenres && target.artistKeys.length > 0) {
              const preserved = target.curGenres.filter(
                (g) => isNonMusicalIdentityTag(g) || !coarseGeneric.has(g)
              );
              const merged = Array.from(new Set([...picked, ...preserved])).slice(0, 5);
              onUpdateArtistGenres(target.artistKeys, merged);
              genresAssigned += 1;
            }
          } catch {
            // Skip artist on lookup error
          }

          doneCount += 1;
          setFullScanState((prev) =>
            prev
              ? {
                  ...prev,
                  done: doneCount,
                  genresAssigned,
                }
              : prev
          );
          if (!ctrl.signal.aborted && nextIdx < artistTargets.length) {
            await new Promise((r) => setTimeout(r, 120));
          }
        }
      };

      await Promise.all([genreWorker(), genreWorker()]);
    }

    if (!ctrl.signal.aborted && (mode === 'both' || mode === 'audio')) {
      const tracksToScan = enrichedPool.map((x) => x.track);
      const estNeed = libraryScanStats.audioNeedsScan;
      if (estNeed > 0) {
        setFullScanState({
          running: true,
          phase: 'audio',
          mode,
          done: 0,
          total: estNeed,
          currentLabel: '',
          genresAssigned,
          audioScanned: 0,
        });
        const res = await analyzeTracksBatchAudio(tracksToScan, {
          maxTracks: tracksToScan.length,
          concurrency: 3,
          signal: ctrl.signal,
          onProgress: (info) => {
            audioScanned = info.done;
            setFullScanState({
              running: true,
              phase: 'audio',
              mode,
              done: info.done,
              total: info.total,
              currentLabel: info.trackName,
              genresAssigned,
              audioScanned: info.done,
            });
          },
        });
        audioScanned = res.analyzed;
      }
    }

    fullScanAbortRef.current = null;
    setFullScanState({
      running: false,
      phase: 'done',
      mode,
      done: 1,
      total: 1,
      currentLabel: '',
      genresAssigned,
      audioScanned,
    });
  }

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
            onClick={() => setSubTab('matrix')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-bold cursor-pointer ${
              subTab === 'matrix'
                ? 'bg-purple-400 text-black'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            Hệ trục Mood × Tier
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

      {/* Full-Library Auto-Scanner Bar (Genres + Audio DSP v2) */}
      <div className="p-3 rounded-2xl glass-card border border-cyan-400/25 bg-gradient-to-r from-cyan-500/[0.08] via-purple-500/[0.06] to-amber-500/[0.06] space-y-2">
        {fullScanState?.running ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Waves className="w-4 h-4 text-cyan-300 animate-pulse shrink-0" />
                <span className="font-bold text-white">
                  {fullScanState.phase === 'genres'
                    ? 'Bước 1/2: Đang quét & tự gán Thể loại nghệ sĩ...'
                    : 'Bước 2/2: Đang đo sóng âm DSP v2 & chấm Mood...'}
                </span>
                <span className="text-cyan-200 font-mono font-bold">
                  {fullScanState.done}/{fullScanState.total}
                </span>
                {fullScanState.currentLabel && (
                  <span className="text-zinc-400 truncate max-w-[240px]">
                    ({fullScanState.currentLabel})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => fullScanAbortRef.current?.abort()}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/45 text-rose-200 text-xs font-bold cursor-pointer"
              >
                <Pause className="w-3 h-3" />
                Dừng (giữ tiến độ)
              </button>
            </div>
            <div className="h-1.5 w-full rounded-full bg-black/50 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-purple-400 transition-all duration-200"
                style={{
                  width: `${
                    fullScanState.total > 0
                      ? Math.min(100, Math.round((fullScanState.done / fullScanState.total) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-cyan-200 flex items-center gap-1.5">
                <Waves className="w-3.5 h-3.5" />
                Quét &amp; Chấm toàn bộ nhạc:
              </span>
              <span className="text-zinc-300 text-[11px]">
                Sóng DSP v2:{' '}
                <strong className="text-cyan-300">
                  {libraryScanStats.audioV2Count}/{libraryScanStats.totalTracks}
                </strong>{' '}
                bài • Nghệ sĩ thiếu/lệch tag:{' '}
                <strong className="text-purple-300">
                  {libraryScanStats.artistsNeedingGenres.length}/{libraryScanStats.totalUniqueArtists}
                </strong>
              </span>
              {fullScanState?.phase === 'done' && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-[10px] font-semibold">
                  ✓ Đã gán tag cho {fullScanState.genresAssigned} nghệ sĩ • đo sóng{' '}
                  {fullScanState.audioScanned} bài
                  <button
                    type="button"
                    onClick={() => setFullScanState(null)}
                    className="hover:text-white cursor-pointer font-bold"
                  >
                    ×
                  </button>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(libraryScanStats.artistsNeedingGenres.length > 0 ||
                libraryScanStats.audioNeedsScan > 0) ? (
                <>
                  <button
                    type="button"
                    onClick={() => void runFullLibraryScan('both')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-400 text-black text-[11px] font-black hover:brightness-110 cursor-pointer"
                    title="Tự động tra & gán thể loại thiếu rồi đo sóng âm DSP v2 cho toàn bộ thư viện để bạn chỉ cần dùng Survey để duyệt"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Quét toàn bộ (Thể loại + Sóng)
                  </button>
                  {libraryScanStats.artistsNeedingGenres.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void runFullLibraryScan('genres')}
                      className="px-2.5 py-1 rounded-full bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/35 text-purple-200 text-[11px] font-bold cursor-pointer"
                    >
                      Chỉ quét Thể loại ({libraryScanStats.artistsNeedingGenres.length})
                    </button>
                  )}
                  {libraryScanStats.audioNeedsScan > 0 && (
                    <button
                      type="button"
                      onClick={() => void runFullLibraryScan('audio')}
                      className="px-2.5 py-1 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/35 text-cyan-200 text-[11px] font-bold cursor-pointer"
                    >
                      Chỉ đo Sóng ({libraryScanStats.audioNeedsScan})
                    </button>
                  )}
                </>
              ) : (
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold">
                  ✓ Toàn bộ thư viện đã quét xong — sẵn sàng duyệt trong Survey!
                </span>
              )}
            </div>
          </div>
        )}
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
                  <div
                    className="relative w-24 h-2 rounded-full bg-black/55 border border-white/10 overflow-hidden"
                    title="Thanh Mood tham khảo — kéo thả trên dải Spectrum hoặc bấm -2.5 / +2.5"
                  >
                    <div
                      className="h-full bg-gradient-to-r from-indigo-400 via-cyan-400 via-amber-400 to-rose-500 rounded-full transition-all"
                      style={{
                        width: `${Math.max(2, Math.min(100, pItem.effectiveEnergy))}%`,
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setTrackEnergy(pItem.track, pItem.effectiveEnergy - 2.5)}
                    className="px-2 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 text-[10px] font-bold cursor-pointer"
                  >
                    -2.5 Nhẹ
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrackEnergy(pItem.track, pItem.effectiveEnergy + 2.5)}
                    className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[10px] font-bold cursor-pointer"
                  >
                    +2.5 Mạnh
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
                  onClick={() => setTrackEnergy(selectedItem.track, selectedItem.effectiveEnergy - 1.5)}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 text-[11px] font-bold cursor-pointer"
                >
                  -1.5 Nhẹ hơn
                </button>
                <button
                  type="button"
                  onClick={() => setTrackEnergy(selectedItem.track, selectedItem.effectiveEnergy + 1.5)}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[11px] font-bold cursor-pointer"
                >
                  +1.5 Mạnh hơn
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
                            targetE = clampEnergy((lowRef.effectiveEnergy + highRef.effectiveEnergy) / 2);
                          } else if (lowRef) {
                            targetE = clampEnergy(lowRef.effectiveEnergy + 4);
                          } else if (highRef) {
                            targetE = clampEnergy(highRef.effectiveEnergy - 4);
                          }
                          setTrackEnergy(activeTarget.track, targetE);
                          setSelectedUri(activeTarget.track.uri);
                        }}
                        className="flex-1 py-1.5 px-3 rounded-xl bg-amber-400 text-black font-black text-[11px] hover:brightness-110 cursor-pointer"
                      >
                        {lowRef && highRef
                          ? `Đặt giữa ${lowRef.effectiveEnergy}–${highRef.effectiveEnergy} (${clampEnergy((lowRef.effectiveEnergy + highRef.effectiveEnergy) / 2)})`
                          : lowRef
                            ? `Đặt mạnh hơn (${clampEnergy(lowRef.effectiveEnergy + 4)})`
                            : `Đặt nhẹ hơn (${clampEnergy((highRef?.effectiveEnergy ?? 50) - 4)})`}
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
                          setTrackEnergy(active.track, clampEnergy(cfg.min + ratio * span));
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
                          setTrackEnergy(selectedItem.track, clampEnergy(cfg.min + ratio * span));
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
                                    setTrackEnergy(item.track, item.effectiveEnergy - 0.5);
                                  }}
                                  className="p-0.5 rounded bg-white/10 hover:bg-cyan-500/30 text-zinc-300 cursor-pointer"
                                  title="Dịch trái trên Spectrum (-0.5)"
                                >
                                  <Minus className="w-2.5 h-2.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setTrackEnergy(item.track, item.effectiveEnergy + 0.5);
                                  }}
                                  className="p-0.5 rounded bg-white/10 hover:bg-rose-500/30 text-zinc-300 cursor-pointer"
                                  title="Dịch phải trên Spectrum (+0.5)"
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
      ) : subTab === 'matrix' ? (
        /* TAB 2D MATRIX: HỆ TRỤC TỌA ĐỘ MOOD (X: 0..100) × TIER (Y: D..S) */
        (() => {
          const allLibraryGenres = Array.from(
            new Set(
              Object.entries(artistGenresMap)
                .filter(([k]) => !isGenreMetaKey(k))
                .flatMap(([, arr]) => (arr ?? []).map((g) => g.trim().toLowerCase()).filter(Boolean))
            )
          ).sort();

          const q = search.trim().toLowerCase();
          const matrixItems = enrichedPool.filter((it) => {
            if (matrixFilter === 'ranked' && !it.meta?.tier) return false;
            if (matrixFilter === 'calibrated' && !it.isCalibrated) return false;
            if (matrixTierFocus !== 'all') {
              if (matrixTierFocus === 'none' && it.meta?.tier) return false;
              if (matrixTierFocus !== 'none' && it.meta?.tier !== matrixTierFocus) return false;
            }
            if (matrixGenreFilter && !it.mood.tags.includes(matrixGenreFilter)) return false;
            if (!q) return true;
            return (
              it.track.name.toLowerCase().includes(q) ||
              (it.track.artists ?? []).some((a) => a.name.toLowerCase().includes(q))
            );
          });

          // Build exact 1-based intra-tier rank (#1, #2, #3...) directly from qualityTierMap
          const tierRankByUri = new Map<string, { rank: number; total: number }>();
          for (const t of ['S', 'A', 'B', 'C', 'D'] as const) {
            const list = qualityTierMap[t];
            list.forEach((item, rIdx) => {
              tierRankByUri.set(item.track.uri, { rank: rIdx + 1, total: list.length });
            });
          }

          // Smart unranked display: don't dump 220 overlapping unranked tracks onto one crushed strip
          // unless user explicitly enables them or has zero ranked tracks
          const hasAnyRanked = matrixItems.some((it) => Boolean(it.meta?.tier));
          const shouldShowUnrankedOnAxis =
            matrixTierFocus === 'none' || matrixShowUnranked || !hasAnyRanked;

          const rankedItems = matrixItems.filter((it) => Boolean(it.meta?.tier));
          const unrankedItems = shouldShowUnrankedOnAxis
            ? matrixItems
                .filter((it) => !it.meta?.tier)
                .sort((a, b) => (b.skip.allTimePlays || 0) - (a.skip.allTimePlays || 0))
                .slice(0, matrixTierFocus === 'none' ? 120 : 48)
            : [];
          const hiddenUnrankedCount =
            matrixItems.filter((it) => !it.meta?.tier).length - unrankedItems.length;

          const activeBands: Array<{
            key: TrackTier | 'none';
            label: string;
            sub: string;
            top: number;
            height: number;
            borderCls: string;
            labelCls: string;
          }> =
            matrixTierFocus !== 'all'
              ? [
                  {
                    key: matrixTierFocus,
                    label: matrixTierFocus === 'none' ? '—' : matrixTierFocus,
                    sub: matrixTierFocus === 'none' ? 'Chưa xếp Tier' : `Chỉ Tier ${matrixTierFocus}`,
                    top: 2,
                    height: 94,
                    borderCls: 'border-white/15 bg-white/[0.02]',
                    labelCls:
                      matrixTierFocus === 'S'
                        ? 'text-amber-300'
                        : matrixTierFocus === 'A'
                          ? 'text-rose-300'
                          : matrixTierFocus === 'B'
                            ? 'text-cyan-300'
                            : matrixTierFocus === 'C'
                              ? 'text-emerald-300'
                              : 'text-zinc-300',
                  },
                ]
              : shouldShowUnrankedOnAxis
                ? [
                    { key: 'S', label: 'S', sub: 'Tuyệt phẩm', top: 0, height: 16, borderCls: 'border-amber-400/25 bg-amber-500/[0.04]', labelCls: 'text-amber-300' },
                    { key: 'A', label: 'A', sub: 'Rất thích', top: 16, height: 16, borderCls: 'border-rose-400/20 bg-rose-500/[0.025]', labelCls: 'text-rose-300' },
                    { key: 'B', label: 'B', sub: 'Ổn áp', top: 32, height: 16, borderCls: 'border-cyan-400/20 bg-cyan-500/[0.025]', labelCls: 'text-cyan-300' },
                    { key: 'C', label: 'C', sub: 'Tùy mood', top: 48, height: 16, borderCls: 'border-emerald-400/15 bg-emerald-500/[0.02]', labelCls: 'text-emerald-300' },
                    { key: 'D', label: 'D', sub: 'Ít hợp gu', top: 64, height: 14, borderCls: 'border-white/10 bg-white/[0.015]', labelCls: 'text-zinc-400' },
                    { key: 'none', label: '—', sub: 'Top chưa xếp', top: 78, height: 22, borderCls: 'border-white/10 bg-black/30', labelCls: 'text-zinc-500' },
                  ]
                : [
                    { key: 'S', label: 'S', sub: 'Tuyệt phẩm', top: 0, height: 20, borderCls: 'border-amber-400/25 bg-amber-500/[0.04]', labelCls: 'text-amber-300' },
                    { key: 'A', label: 'A', sub: 'Rất thích', top: 20, height: 20, borderCls: 'border-rose-400/20 bg-rose-500/[0.025]', labelCls: 'text-rose-300' },
                    { key: 'B', label: 'B', sub: 'Ổn áp', top: 40, height: 20, borderCls: 'border-cyan-400/20 bg-cyan-500/[0.025]', labelCls: 'text-cyan-300' },
                    { key: 'C', label: 'C', sub: 'Tùy mood', top: 60, height: 20, borderCls: 'border-emerald-400/15 bg-emerald-500/[0.02]', labelCls: 'text-emerald-300' },
                    { key: 'D', label: 'D', sub: 'Ít hợp gu', top: 80, height: 20, borderCls: 'border-white/10 bg-white/[0.015]', labelCls: 'text-zinc-400' },
                  ];

          const bandByKey = new Map(activeBands.map((b) => [b.key, b]));
          const combinedPlotSource = [...rankedItems.slice(0, 180), ...unrankedItems];

          const usePills =
            matrixCardMode === 'pills' ||
            (matrixCardMode === 'auto' &&
              (combinedPlotSource.length <= 36 || (matrixTierFocus !== 'all' && combinedPlotSource.length <= 55)));

          // Position items by Mood (X) & Tier/#Rank (Y), then run deterministic repulsion inside each Tier band
          const rawPoints = combinedPlotSource.map((it, idx) => {
            const tierKey = it.meta?.tier ?? 'none';
            const band = bandByKey.get(tierKey) ?? activeBands[activeBands.length - 1];
            const rankInfo = tierRankByUri.get(it.track.uri);
            let yPct: number;
            const padTop = 3.2;
            const padBot = 3.2;
            const usableH = Math.max(4, band.height - padTop - padBot);
            if (it.meta?.tier && rankInfo) {
              const rankFrac =
                rankInfo.total <= 1 ? 0.5 : (rankInfo.rank - 1) / (rankInfo.total - 1);
              yPct = band.top + padTop + rankFrac * usableH;
            } else {
              const rowSlots = Math.max(3, Math.min(6, Math.floor(band.height / 3.4)));
              const slot = idx % rowSlots;
              yPct = band.top + padTop + (slot / Math.max(1, rowSlots - 1)) * usableH;
            }
            const xPct = Math.max(3, Math.min(97, it.effectiveEnergy));
            return { ...it, band, xPct, yPct, tierRank: rankInfo?.rank ?? null };
          });

          // 2-pass collision spread within the same Tier band so items never stack invisibly
          const minDx = (usePills ? 11.5 : 3.4) / matrixZoom;
          const minDy = usePills ? 4.8 : 4.2;
          for (let pass = 0; pass < 3; pass++) {
            for (let i = 0; i < rawPoints.length; i++) {
              for (let j = i + 1; j < rawPoints.length; j++) {
                const a = rawPoints[i];
                const b = rawPoints[j];
                if (a.band.key !== b.band.key) continue;
                const dx = b.xPct - a.xPct;
                const dy = b.yPct - a.yPct;
                if (Math.abs(dx) < minDx && Math.abs(dy) < minDy) {
                  const pushY = (dy >= 0 ? 1 : -1) * Math.max(1.1, (minDy - Math.abs(dy)) * 0.55);
                  const pushX = (dx >= 0 ? 1 : -1) * Math.max(0.6, (minDx - Math.abs(dx)) * 0.35);
                  const minB = a.band.top + 2.6;
                  const maxB = a.band.top + a.band.height - 2.6;
                  a.yPct = Math.max(minB, Math.min(maxB, a.yPct - pushY));
                  b.yPct = Math.max(minB, Math.min(maxB, b.yPct + pushY));
                  a.xPct = Math.max(2.5, Math.min(97.5, a.xPct - pushX));
                  b.xPct = Math.max(2.5, Math.min(97.5, b.xPct + pushX));
                }
              }
            }
          }
          const plotted = rawPoints;

          const quadrants = [
            {
              id: 'top-left',
              title: '🌙 Kiệt tác Sâu lắng',
              desc: 'Tier S/A • Mood < 58',
              cls: 'text-indigo-200 bg-indigo-500/15 border-indigo-400/30',
              list: matrixItems.filter(
                (x) => (x.meta?.tier === 'S' || x.meta?.tier === 'A') && x.effectiveEnergy < 58
              ),
            },
            {
              id: 'top-right',
              title: '🔥 Siêu phẩm Bùng nổ',
              desc: 'Tier S/A • Mood ≥ 58',
              cls: 'text-rose-200 bg-rose-500/15 border-rose-400/30',
              list: matrixItems.filter(
                (x) => (x.meta?.tier === 'S' || x.meta?.tier === 'A') && x.effectiveEnergy >= 58
              ),
            },
            {
              id: 'bot-left',
              title: '🫧 Nhạc nền / Thư giãn',
              desc: 'Tier B/C/D • Mood < 58',
              cls: 'text-cyan-200 bg-cyan-500/15 border-cyan-400/30',
              list: matrixItems.filter(
                (x) => (!x.meta?.tier || ['B', 'C', 'D'].includes(x.meta.tier)) && x.effectiveEnergy < 58
              ),
            },
            {
              id: 'bot-right',
              title: '⚡ Cháy / Khuấy động',
              desc: 'Tier B/C/D • Mood ≥ 58',
              cls: 'text-amber-200 bg-amber-500/15 border-amber-400/30',
              list: matrixItems.filter(
                (x) => (!x.meta?.tier || ['B', 'C', 'D'].includes(x.meta.tier)) && x.effectiveEnergy >= 58
              ),
            },
          ];

          const applyCanvasCoordinates = (uri: string, rect: DOMRect, clientX: number, clientY: number) => {
            const found = trackByUri.get(uri);
            if (!found) return;
            const xRatio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
            const yRatio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
            const yPct = yRatio * 100;
            const nextEnergy = clampEnergy(xRatio * 100);

            let nextTier: TrackTier = found.meta?.tier ?? 'B';
            let bandFrac = 0.5;
            if (matrixTierFocus !== 'all' && matrixTierFocus !== 'none') {
              nextTier = matrixTierFocus;
              bandFrac = 1 - yRatio;
            } else {
              const hitBand =
                activeBands.find((b) => yPct >= b.top && yPct < b.top + b.height) ??
                activeBands[activeBands.length - 1];
              if (hitBand && hitBand.key !== 'none') {
                nextTier = hitBand.key;
                bandFrac = 1 - (yPct - hitBand.top) / Math.max(1, hitBand.height);
              } else {
                nextTier = 'D';
                bandFrac = 0.1;
              }
            }
            const targetListLen = qualityTierMap[nextTier].filter(
              (x) => x.track.uri !== found.track.uri
            ).length;
            const targetIdx = Math.max(
              0,
              Math.min(targetListLen, Math.round((1 - Math.max(0, Math.min(1, bandFrac))) * targetListLen))
            );
            reorderWithinQualityTier(nextTier, found.track.uri, targetIdx);
            setTrackEnergy(found.track, nextEnergy);
            setSelectedUri(found.track.uri);
          };

          const hoveredItem = matrixHoveredUri ? trackByUri.get(matrixHoveredUri) : null;
          const hoveredRank = hoveredItem ? tierRankByUri.get(hoveredItem.track.uri)?.rank : null;
          const selectedRank = selectedItem ? tierRankByUri.get(selectedItem.track.uri)?.rank : null;

          return (
            <div className="space-y-3.5">
              {/* Top Filter, Tier Focus & Zoom Controls */}
              <div className="p-3 rounded-2xl glass-card flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 bg-black/40 p-1 rounded-full">
                    {(
                      [
                        { id: 'all', label: `Tất cả (${enrichedPool.length})` },
                        { id: 'ranked', label: `Đã xếp Tier (${qualityRankedCount})` },
                        { id: 'calibrated', label: `Đã cân Mood (${calibratedCount})` },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMatrixFilter(m.id)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                          matrixFilter === m.id
                            ? 'bg-purple-400 text-black'
                            : 'text-zinc-300 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* Single-Tier Focus Selector */}
                  <div className="flex items-center gap-1 bg-black/40 p-1 rounded-full">
                    {(['all', 'S', 'A', 'B', 'C', 'D', 'none'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setMatrixTierFocus(t)}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black cursor-pointer ${
                          matrixTierFocus === t
                            ? 'bg-amber-400 text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                        title={t === 'all' ? 'Hiện đủ các Tier S..D' : t === 'none' ? 'Chỉ bài chưa xếp Tier' : `Phóng to riêng Tier ${t}`}
                      >
                        {t === 'all' ? 'Mọi Tier' : t === 'none' ? 'Chưa xếp' : t}
                      </button>
                    ))}
                  </div>

                  <select
                    value={matrixGenreFilter}
                    onChange={(e) => setMatrixGenreFilter(e.target.value)}
                    className="bg-black/50 border border-white/15 rounded-full px-3 py-1 text-[11px] text-white"
                  >
                    <option value="">Tất cả thể loại</option>
                    {allLibraryGenres.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Readability Controls: Show Unranked Toggle + Card Mode + Horizontal Zoom */}
                <div className="flex flex-wrap items-center gap-2">
                  {hasAnyRanked && matrixTierFocus === 'all' && matrixFilter !== 'ranked' && (
                    <button
                      type="button"
                      onClick={() => setMatrixShowUnranked((v) => !v)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer ${
                        matrixShowUnranked
                          ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                          : 'bg-white/5 border-white/15 text-zinc-400 hover:text-white'
                      }`}
                      title="Ẩn/hiện thêm Top bài chưa xếp Tier ở hàng dưới cùng để dễ nhìn các bài đã xếp"
                    >
                      {matrixShowUnranked ? '✓ Đang hiện bài chưa xếp' : `+ Hiện chưa xếp (${enrichedPool.length - qualityRankedCount})`}
                    </button>
                  )}

                  <div className="flex items-center gap-0.5 bg-black/40 p-0.5 rounded-full text-[10px]">
                    {(
                      [
                        { id: 'auto', label: 'Tự động' },
                        { id: 'pills', label: 'Có tên bài' },
                        { id: 'dots', label: 'Ảnh tròn' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMatrixCardMode(m.id)}
                        className={`px-2 py-0.5 rounded-full font-semibold cursor-pointer ${
                          matrixCardMode === m.id ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-0.5 bg-black/40 p-0.5 rounded-full text-[10px]">
                    {([1, 1.5, 2.2] as const).map((z) => (
                      <button
                        key={z}
                        type="button"
                        onClick={() => setMatrixZoom(z)}
                        className={`px-2 py-0.5 rounded-full font-bold cursor-pointer ${
                          matrixZoom === z ? 'bg-purple-400 text-black' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {z}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Quick Quadrant Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                {quadrants.map((qInfo) => (
                  <div
                    key={qInfo.id}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${qInfo.cls}`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-black truncate">{qInfo.title}</div>
                      <div className="text-[10px] opacity-80">
                        {qInfo.desc} • {qInfo.list.length} bài
                      </div>
                    </div>
                    {qInfo.list.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onPlayTrackList(
                            qInfo.list.map((x) => x.track.uri),
                            qInfo.title
                          )
                        }
                        className="p-1.5 rounded-full bg-black/30 hover:bg-black/50 text-white cursor-pointer shrink-0"
                        title={`Phát ${qInfo.list.length} bài góc này`}
                      >
                        <Play className="w-3 h-3 fill-current" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* 2D Coordinate Plane */}
              <div className="p-4 rounded-2xl glass-card space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs min-h-[26px]">
                  <span className="font-bold text-purple-300">
                    Đang hiển thị {plotted.length} bài
                    {hiddenUnrankedCount > 0 ? ` (đang ẩn ${hiddenUnrankedCount} bài chưa xếp Tier để đồ thị thoáng hơn)` : ''}
                  </span>
                  {hoveredItem ? (
                    <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/70 border border-purple-400/40 text-white font-semibold max-w-xl truncate">
                      <span className="truncate">{hoveredItem.track.name}</span>
                      <span className="text-zinc-400 truncate text-[11px]">
                        {(hoveredItem.track.artists ?? [])[0]?.name}
                      </span>
                      <span className="text-amber-300 font-black shrink-0">
                        Tier {hoveredItem.meta?.tier ?? '—'}
                        {hoveredRank ? ` #${hoveredRank}` : ''}
                      </span>
                      <span className="text-cyan-300 font-bold shrink-0">
                        Mood {hoveredItem.effectiveEnergy}/100
                      </span>
                    </span>
                  ) : (
                    <span className="text-zinc-400 text-[11px]">
                      Click vào bài để chọn • Double-click để phát • Kéo thả hoặc <span className="text-purple-300 font-semibold">Shift + Click</span> để đổi tọa độ
                    </span>
                  )}
                </div>

                <div className="relative flex gap-2">
                  {/* Y Axis Labels (Tier S -> D) */}
                  <div className="w-16 shrink-0 relative h-[560px] select-none">
                    {activeBands.map((band) => (
                      <button
                        key={band.key}
                        type="button"
                        onClick={() =>
                          setMatrixTierFocus((prev) => (prev === band.key ? 'all' : band.key))
                        }
                        style={{ top: `${band.top}%`, height: `${band.height}%` }}
                        className="absolute inset-x-0 flex flex-col items-center justify-center rounded-lg hover:bg-white/[0.05] transition cursor-pointer px-1"
                        title={
                          matrixTierFocus === band.key
                            ? 'Bấm để xem lại tất cả các Tier'
                            : `Bấm để phóng to riêng ${band.label === '—' ? 'Chưa xếp' : `Tier ${band.label}`}`
                        }
                      >
                        <span className={`text-sm font-black ${band.labelCls}`}>{band.label}</span>
                        <span className="text-[9px] text-zinc-500 leading-tight text-center">
                          {band.sub}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Interactive Horizontally-Zoomable 2D Plot Viewport */}
                  <div className="flex-1 overflow-x-auto custom-scrollbar rounded-2xl border border-white/15 bg-gradient-to-tr from-indigo-950/35 via-black/50 to-rose-950/35">
                    <div
                      style={{ width: `${matrixZoom * 100}%` }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const uri = e.dataTransfer.getData('text/plain') || matrixDraggingUri;
                        setMatrixDraggingUri(null);
                        if (!uri) return;
                        applyCanvasCoordinates(
                          uri,
                          e.currentTarget.getBoundingClientRect(),
                          e.clientX,
                          e.clientY
                        );
                      }}
                      onClick={(e) => {
                        if (e.shiftKey && selectedUri) {
                          applyCanvasCoordinates(
                            selectedUri,
                            e.currentTarget.getBoundingClientRect(),
                            e.clientX,
                            e.clientY
                          );
                        }
                      }}
                      className="relative h-[560px] select-none"
                    >
                      {/* Tier Horizontal Grid Bands */}
                      {activeBands.map((band) => (
                        <div
                          key={band.key}
                          style={{ top: `${band.top}%`, height: `${band.height}%` }}
                          className={`absolute inset-x-0 border-b border-dashed pointer-events-none ${band.borderCls}`}
                        />
                      ))}

                      {/* Mood Vertical Zone Lines & Top Headers */}
                      {[
                        { pct: 28, label: '28 • C' },
                        { pct: 48, label: '48 • B' },
                        { pct: 58, label: '58 (Trung tâm)' },
                        { pct: 68, label: '68 • Cao trào' },
                        { pct: 85, label: '85 • S' },
                      ].map((z) => (
                        <div
                          key={z.pct}
                          style={{ left: `${z.pct}%` }}
                          className={`absolute inset-y-0 border-l pointer-events-none ${
                            z.pct === 58 ? 'border-white/25' : 'border-dashed border-white/[0.08]'
                          }`}
                        >
                          <span className="ml-1.5 mt-1.5 inline-block text-[9px] font-bold text-zinc-400/75 bg-black/50 px-1.5 py-0.5 rounded">
                            {z.label}
                          </span>
                        </div>
                      ))}

                      {/* Subtle Corner Watermarks */}
                      <div className="sticky left-3 top-2 inline-block ml-3 mt-2 text-[10px] font-bold text-indigo-300/60 pointer-events-none">
                        🌙 Kiệt tác Sâu lắng
                      </div>
                      <div className="absolute top-2 right-3 text-[10px] font-bold text-rose-300/70 pointer-events-none">
                        🔥 Siêu phẩm Bùng nổ
                      </div>

                      {/* Plotted Track Nodes */}
                      {plotted.map((it) => {
                        const isSel = selectedUri === it.track.uri;
                        const isHovered = matrixHoveredUri === it.track.uri;
                        const isPlaying = playingTrack?.uri === it.track.uri;
                        const img = it.track.album?.images?.[0]?.url;
                        const tierCls =
                          it.meta?.tier === 'S'
                            ? 'border-amber-300/90'
                            : it.meta?.tier === 'A'
                              ? 'border-rose-300/90'
                              : it.meta?.tier === 'B'
                                ? 'border-cyan-300/90'
                                : it.meta?.tier === 'C'
                                  ? 'border-emerald-300/80'
                                  : it.meta?.tier === 'D'
                                    ? 'border-zinc-400/80'
                                    : 'border-white/35';

                        if (usePills) {
                          return (
                            <button
                              key={it.track.uri}
                              type="button"
                              draggable
                              onDragStart={(e) => {
                                setMatrixDraggingUri(it.track.uri);
                                e.dataTransfer.setData('text/plain', it.track.uri);
                              }}
                              onDragEnd={() => setMatrixDraggingUri(null)}
                              onMouseEnter={() => setMatrixHoveredUri(it.track.uri)}
                              onMouseLeave={() => setMatrixHoveredUri(null)}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedUri(it.track.uri);
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                onPlayTrack(it.track.uri);
                              }}
                              style={{ left: `${it.xPct}%`, top: `${it.yPct}%` }}
                              title={`${it.track.name} — Tier ${it.meta?.tier ?? '—'}${it.tierRank ? ` #${it.tierRank}` : ''} • Mood ${it.effectiveEnergy}/100`}
                              className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full border bg-zinc-950/90 shadow-lg transition cursor-grab active:cursor-grabbing max-w-[175px] ${
                                isSel
                                  ? 'scale-110 border-white ring-2 ring-purple-400 z-40'
                                  : isPlaying
                                    ? 'border-emerald-400 ring-1 ring-emerald-400/50 z-30'
                                    : isHovered
                                      ? 'scale-105 border-white z-40'
                                      : `${tierCls} hover:scale-105 hover:z-30 z-10`
                              }`}
                            >
                              {img ? (
                                <img
                                  src={img}
                                  alt={it.track.name}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-6 h-6 rounded-full object-cover shrink-0 pointer-events-none"
                                />
                              ) : (
                                <span className="w-6 h-6 rounded-full bg-zinc-800 flex items-center justify-center text-[9px] font-black text-white shrink-0">
                                  {it.track.name.slice(0, 2)}
                                </span>
                              )}
                              <span className="text-[10px] font-bold text-white truncate">
                                {it.track.name}
                              </span>
                              {it.tierRank && (
                                <span className="text-[9px] font-black text-amber-300 shrink-0">
                                  #{it.tierRank}
                                </span>
                              )}
                            </button>
                          );
                        }

                        return (
                          <button
                            key={it.track.uri}
                            type="button"
                            draggable
                            onDragStart={(e) => {
                              setMatrixDraggingUri(it.track.uri);
                              e.dataTransfer.setData('text/plain', it.track.uri);
                            }}
                            onDragEnd={() => setMatrixDraggingUri(null)}
                            onMouseEnter={() => setMatrixHoveredUri(it.track.uri)}
                            onMouseLeave={() => setMatrixHoveredUri(null)}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedUri(it.track.uri);
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              onPlayTrack(it.track.uri);
                            }}
                            style={{ left: `${it.xPct}%`, top: `${it.yPct}%` }}
                            title={`${it.track.name} — Tier ${it.meta?.tier ?? '—'}${it.tierRank ? ` #${it.tierRank}` : ''} • Mood ${it.effectiveEnergy}/100`}
                            className={`group absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 shadow-lg transition-transform cursor-grab active:cursor-grabbing ${
                              isSel
                                ? 'scale-125 border-white ring-2 ring-purple-400 z-40'
                                : isPlaying
                                  ? 'scale-110 border-emerald-400 z-30'
                                  : isHovered
                                    ? 'scale-125 border-white z-40'
                                    : `${tierCls} hover:scale-125 hover:z-30 z-10`
                            }`}
                          >
                            {img ? (
                              <img
                                src={img}
                                alt={it.track.name}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full rounded-full object-cover pointer-events-none"
                              />
                            ) : (
                              <span className="bg-zinc-800 w-full h-full rounded-full flex items-center justify-center text-[9px] font-black text-white">
                                {it.track.name.slice(0, 2)}
                              </span>
                            )}
                            {it.tierRank && (
                              <span className="absolute -top-1.5 -right-1.5 px-1 py-0 rounded-full bg-black/90 border border-amber-300/70 text-[8px] font-black text-amber-300 leading-tight pointer-events-none">
                                #{it.tierRank}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* X Axis Scale Legend */}
                <div className="pl-16 flex items-center justify-between text-[10px] text-zinc-400 font-semibold">
                  <span>0 (Siêu trầm)</span>
                  <span>28 (Nhẹ)</span>
                  <span>48 (Nhịp tươi)</span>
                  <span>68 (Cao trào)</span>
                  <span>85–100 (Cực cháy)</span>
                </div>
              </div>

              {/* Selected Track Quick Axis Inspector */}
              {selectedItem && (
                <div className="p-3.5 rounded-2xl glass-card border border-purple-400/35 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    {selectedItem.track.album?.images?.[0]?.url && (
                      <img
                        src={selectedItem.track.album.images[0].url}
                        alt={selectedItem.track.name}
                        className="w-11 h-11 rounded-lg object-cover shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">{selectedItem.track.name}</div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        {(selectedItem.track.artists ?? []).map((a) => a.name).join(', ')} •{' '}
                        <span className="text-amber-300 font-bold">
                          Tier {selectedItem.meta?.tier ?? '—'}
                          {selectedRank ? ` #${selectedRank}` : ''}
                        </span>{' '}
                        • <span className="text-cyan-300 font-bold">Mood {selectedItem.effectiveEnergy}/100</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(selectedItem.track.uri)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white text-black font-bold cursor-pointer"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      Phát
                    </button>
                    {onQueueTrack && (
                      <button
                        type="button"
                        onClick={() => onQueueTrack(selectedItem.track.uri, selectedItem.track.name)}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white font-bold cursor-pointer"
                        title="Thêm bài này vào hàng đợi (Queue) Spotify"
                      >
                        <ListPlus className="w-3 h-3" />
                        + Queue
                      </button>
                    )}
                    <div className="flex items-center gap-1">
                      {(['S', 'A', 'B', 'C', 'D'] as TrackTier[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => saveTrackUserMeta(selectedItem.track, { tier: t })}
                          className={`w-6 h-6 rounded-md font-black text-[10px] cursor-pointer ${
                            selectedItem.meta?.tier === t
                              ? 'bg-amber-400 text-black'
                              : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setTrackEnergy(selectedItem.track, selectedItem.effectiveEnergy - 4)}
                        className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 text-[10px] font-bold cursor-pointer hover:bg-cyan-500/30"
                        title="Nhẹ hơn (-4)"
                      >
                        Nhẹ
                      </button>
                      <div
                        className="relative w-20 h-2 rounded-full bg-black/55 border border-white/10 overflow-hidden"
                        title="Thanh Mood tham khảo — kéo chấm tròn trên hệ trục hoặc bấm Nhẹ / Mạnh"
                      >
                        <div
                          className="h-full bg-gradient-to-r from-indigo-400 via-cyan-400 via-amber-400 to-rose-500 rounded-full transition-all"
                          style={{
                            width: `${Math.max(2, Math.min(100, selectedItem.effectiveEnergy))}%`,
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setTrackEnergy(selectedItem.track, selectedItem.effectiveEnergy + 4)}
                        className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 text-[10px] font-bold cursor-pointer hover:bg-rose-500/30"
                        title="Mạnh hơn (+4)"
                      >
                        Mạnh
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()
      ) : (
        /* TAB 4: SONG SURVEY (BINARY SEARCH BOUNDARY SURVEY, 7 LEVELS & METADATA GENRE CONFIG) */
        (() => {
          const surveyPool = enrichedPool;
          const pickFrom = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

          const suspectSet = new Set<string>();
          for (const x of surveyPool) {
            const h = analyzeTrackClassificationHealth(x.track, artistGenresMap, {
              energy: x.effectiveEnergy,
              isCalibrated: x.isCalibrated,
              bpm: x.mood.bpm,
              genreVerify: x.meta?.genreVerify,
              onlineSignals: liveMetadataByUri[x.track.uri]?.signals,
            });
            if (h.status === 'uncertain' || h.status === 'warning') {
              suspectSet.add(x.track.uri);
            }
          }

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

          const maxQSteps = Math.min(surveyMaxSteps, qualityAnchors.length);
          const maxISteps = Math.min(surveyMaxSteps, intensityAnchors.length);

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

          // An active target with >= 1 available anchor cannot be "done" while step is still 0
          const effectiveQualityDone =
            surveyQualityDone && (surveyQualityStep > 0 || maxQSteps === 0);
          const effectiveIntensityDone =
            surveyIntensityDone && (surveyIntensityStep > 0 || maxISteps === 0);

          // Coverage across 5 Mood bands (S/A/B/C/D intensity) and 5 Quality Tiers (S/A/B/C/D)
          const allFiveTiers: TrackTier[] = ['S', 'A', 'B', 'C', 'D'];
          const coveredMoodCounts: Record<TrackTier, number> = { S: 0, A: 0, B: 0, C: 0, D: 0 };
          const coveredQualityCounts: Record<TrackTier, number> = { S: 0, A: 0, B: 0, C: 0, D: 0 };
          const calibratedArtists = new Set<string>();
          const calibratedTags = new Set<string>();
          for (const item of surveyPool) {
            if (item.isCalibrated) {
              coveredMoodCounts[item.intensityTier] += 1;
              for (const a of item.track.artists ?? []) calibratedArtists.add(a.name.trim().toLowerCase());
              for (const t of item.mood.tags) calibratedTags.add(t);
            }
            if (item.meta?.tier) {
              coveredQualityCounts[item.meta.tier] += 1;
            }
          }

          const estimateLikelyQualityTier = (x: (typeof enrichedPool)[number]): TrackTier => {
            const plays = x.skip.allTimePlays;
            const skipPct = x.skip.recentPct ?? x.skip.allTimePct ?? 20;
            if (plays >= 22 && skipPct < 14) return 'S';
            if (plays >= 12 && skipPct < 22) return 'A';
            if (skipPct >= 42 || (plays <= 2 && skipPct >= 28)) return 'D';
            if (skipPct >= 30 || plays <= 4) return 'C';
            return 'B';
          };

          const pickWeightedSurveyIndices = (opts?: {
            justRankedUri?: string;
            justRankedTier?: TrackTier;
            justCalibratedUri?: string;
            justCalibratedEnergy?: number;
            preferredMoodBand?: TrackTier;
            preferredQualityTier?: TrackTier;
          }) => {
            if (surveyPool.length < 2) return;
            if (targetUri) surveySeenTargetsRef.current.add(targetUri);

            const isNowRanked = (x: (typeof enrichedPool)[number]) =>
              Boolean(x.meta?.tier) ||
              Boolean(getTrackUserMeta(x.track)?.tier) ||
              opts?.justRankedUri === x.track.uri;
            const isNowCalibrated = (x: (typeof enrichedPool)[number]) =>
              x.isCalibrated ||
              typeof getTrackUserMeta(x.track)?.manualEnergy === 'number' ||
              opts?.justCalibratedUri === x.track.uri;

            const effMoodCounts = { ...coveredMoodCounts };
            if (opts?.justCalibratedEnergy !== undefined) {
              effMoodCounts[energyToIntensityTier(opts.justCalibratedEnergy)] += 1;
            }
            const effQualityCounts = { ...coveredQualityCounts };
            if (opts?.justRankedTier) {
              effQualityCounts[opts.justRankedTier] += 1;
            }

            const missingMoodBands = new Set<TrackTier>(
              allFiveTiers.filter((t) => effMoodCounts[t] === 0)
            );
            const missingQualityTiers = new Set<TrackTier>(
              allFiveTiers.filter((t) => effQualityCounts[t] === 0)
            );

            let candidates = surveyPool.filter(
              (x) =>
                x.track.uri !== targetUri &&
                !surveySeenTargetsRef.current.has(x.track.uri) &&
                (!surveyFocusVerify || suspectSet.has(x.track.uri)) &&
                (!playingTrack?.uri || x.track.uri !== playingTrack.uri || surveyPool.length <= 4)
            );
            if (candidates.length === 0) {
              surveySeenTargetsRef.current.clear();
              candidates = surveyPool.filter(
                (x) =>
                  x.track.uri !== targetUri &&
                  (!surveyFocusVerify || suspectSet.has(x.track.uri)) &&
                  (!playingTrack?.uri || x.track.uri !== playingTrack.uri || surveyPool.length <= 4)
              );
            }
            if (candidates.length === 0) {
              candidates = surveyPool.filter(
                (x) =>
                  x.track.uri !== targetUri &&
                  (!playingTrack?.uri || x.track.uri !== playingTrack.uri || surveyPool.length <= 4)
              );
            }
            const uncalibrated = candidates.filter((x) => !isNowCalibrated(x) || !isNowRanked(x));
            const calibrated = candidates.filter((x) => isNowCalibrated(x) && isNowRanked(x));

            const scoreCoverageCandidate = (x: (typeof enrichedPool)[number]) => {
              let sc = Math.random() * 8;
              const cal = isNowCalibrated(x);
              const rnk = isNowRanked(x);
              const likelyQ = estimateLikelyQualityTier(x);

              if (opts?.preferredMoodBand && !cal && x.intensityTier === opts.preferredMoodBand) {
                sc += 240;
              }
              if (opts?.preferredQualityTier && !rnk && likelyQ === opts.preferredQualityTier) {
                sc += 220;
              }
              // Prioritize filling 1 anchor in EVERY Mood band & EVERY Tier first!
              if (!cal && missingMoodBands.has(x.intensityTier)) sc += 130;
              if (!rnk && missingQualityTiers.has(likelyQ)) sc += 100;

              // Prefer unseen artists & genres for faster Calibration Learner convergence
              const primaryArt = x.track.artists?.[0]?.name?.trim().toLowerCase() ?? '';
              if (primaryArt && !calibratedArtists.has(primaryArt)) sc += 45;
              if (x.mood.tags.some((t) => !calibratedTags.has(t))) sc += 32;

              // Prefer familiar tracks (plays >= 5) so user recognizes them instantly without re-listening
              if (x.skip.allTimePlays >= 12) sc += 26;
              else if (x.skip.allTimePlays >= 5) sc += 16;

              return sc;
            };

            let chosen: (typeof enrichedPool)[number];
            const forceSpecific = Boolean(opts?.preferredMoodBand || opts?.preferredQualityTier);
            if (
              uncalibrated.length > 0 &&
              (forceSpecific || missingMoodBands.size > 0 || missingQualityTiers.size > 0 || Math.random() < 0.85 || calibrated.length === 0)
            ) {
              const scoredPool = [...uncalibrated]
                .map((x) => ({ x, sc: scoreCoverageCandidate(x) }))
                .sort((a, b) => b.sc - a.sc);
              // Pick randomly among top 4 highest-coverage candidates so repeated skips still explore
              const topPool = scoredPool.slice(0, Math.min(4, scoredPool.length));
              chosen = topPool[Math.floor(Math.random() * topPool.length)].x;
            } else if (calibrated.length > 0) {
              chosen = pickFrom(calibrated);
            } else {
              chosen = pickFrom(candidates);
            }

            surveySeenTargetsRef.current.add(chosen.track.uri);
            setQuickConfigGenre(null);

            const nextQAnchors = surveyPool
              .filter((x) => x.track.uri !== chosen.track.uri && isNowRanked(x))
              .sort(
                (a, b) =>
                  (tierWeight(a.meta?.tier) + (a.meta?.ratingScore ?? 1000)) -
                  (tierWeight(b.meta?.tier) + (b.meta?.ratingScore ?? 1000))
              );
            const nextIAnchors = surveyPool
              .filter((x) => x.track.uri !== chosen.track.uri && isNowCalibrated(x))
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

            // Auto-assign Tier & bracket-exact ratingScore on convergence
            if (converged) {
              if (win === 'tie') {
                const tieScore = (refQuality.meta?.ratingScore ?? 1000) - 1;
                const resolvedTier = refQuality.meta?.tier ?? target.meta?.tier;
                saveTrackUserMeta(target.track, {
                  ratingScore: tieScore,
                  ...(resolvedTier && !target.meta?.tier ? { tier: resolvedTier } : {}),
                });
              } else {
                const lowerAnchor =
                  nextLo > 0 ? qualityAnchors[Math.min(qualityAnchors.length - 1, nextLo - 1)] : null;
                const upperAnchor =
                  nextHi < qualityAnchors.length - 1 ? qualityAnchors[Math.max(0, nextHi + 1)] : null;
                const loScore = lowerAnchor?.meta?.ratingScore ?? null;
                const hiScore = upperAnchor?.meta?.ratingScore ?? null;
                let exactScore = target.meta?.ratingScore ?? refQuality.meta?.ratingScore ?? 1000;
                if (typeof loScore === 'number' && typeof hiScore === 'number') {
                  exactScore = Math.round((loScore + hiScore) / 2);
                } else if (typeof loScore === 'number') {
                  exactScore = loScore + 15;
                } else if (typeof hiScore === 'number') {
                  exactScore = hiScore - 15;
                }
                const resolvedTier =
                  lowerAnchor?.meta?.tier ??
                  upperAnchor?.meta?.tier ??
                  refQuality.meta?.tier ??
                  target.meta?.tier;
                saveTrackUserMeta(target.track, {
                  ratingScore: exactScore,
                  ...(resolvedTier && !target.meta?.tier ? { tier: resolvedTier } : {}),
                });
              }

              setSurveyQualityDone(true);
              if (effectiveIntensityDone || maxISteps === 0) {
                setSurveyNotice('Đã tìm xong biên → Chuyển sang bài mới!');
                pickWeightedSurveyIndices({
                  justRankedUri: target.track.uri,
                  justRankedTier: refQuality.meta?.tier ?? target.meta?.tier ?? undefined,
                });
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

            // Place target precisely at float midpoint of remaining [nextLo, nextHi] bounds if bracketed!
            if (nextLo > 0 && nextHi < intensityAnchors.length - 1 && nextLo <= nextHi) {
              const midBracket = clampEnergy(
                (intensityAnchors[Math.max(0, nextLo - 1)].effectiveEnergy +
                  intensityAnchors[Math.min(intensityAnchors.length - 1, nextHi + 1)].effectiveEnergy) /
                  2
              );
              setTrackEnergy(target.track, midBracket);
            }

            if (converged) {
              setSurveyIntensityDone(true);
              if (effectiveQualityDone || maxQSteps === 0) {
                setSurveyNotice('Đã tìm xong biên → Chuyển sang bài mới!');
                pickWeightedSurveyIndices({
                  justCalibratedUri: target.track.uri,
                  justCalibratedEnergy: target.effectiveEnergy,
                });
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
                    Skip AT: {Math.round(item.skip.allTimePct * 10) / 10}%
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
                    Skip 90d: {Math.round(item.skip.recentPct * 10) / 10}%{burnout ? ' ↑' : ''}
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

          const quickCommitMood = (energyVal: number, msg: string) => {
            const clamped = clampEnergy(energyVal);
            setTrackEnergy(target.track, clamped);
            setSurveyCount((c) => c + 1);
            setSurveyIntensityDone(true);
            setSurveyNotice(msg);
            if (effectiveQualityDone || maxQSteps === 0 || Boolean(target.meta?.tier)) {
              pickWeightedSurveyIndices({
                justCalibratedUri: target.track.uri,
                justCalibratedEnergy: clamped,
              });
            }
          };

          const quickCommitTier = (t: TrackTier) => {
            saveTrackUserMeta(target.track, { tier: t });
            setSurveyCount((c) => c + 1);
            setSurveyQualityDone(true);
            setSurveyNotice(`Đã chốt Tier ${t}`);
            if (effectiveIntensityDone || maxISteps === 0 || target.isCalibrated) {
              pickWeightedSurveyIndices({
                justRankedUri: target.track.uri,
                justRankedTier: t,
              });
            }
          };

          surveyKeyHandlerRef.current = (e: KeyboardEvent) => {
            const tagName = (e.target as HTMLElement | null)?.tagName;
            if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const k = e.key.toLowerCase();
            if (k === 'arrowright') {
              e.preventDefault();
              setSurveyNotice('Đã Skip sang bài khác');
              pickWeightedSurveyIndices();
            } else if (k === 'p') {
              e.preventDefault();
              onPlayTrack(target.track.uri);
            } else if (k === '1' || k === 's') {
              e.preventDefault();
              quickCommitTier('S');
            } else if (k === '2' || k === 'a') {
              e.preventDefault();
              quickCommitTier('A');
            } else if (k === '3' || k === 'b') {
              e.preventDefault();
              quickCommitTier('B');
            } else if (k === '4' || k === 'c') {
              e.preventDefault();
              quickCommitTier('C');
            } else if (k === '5' || k === 'd') {
              e.preventDefault();
              quickCommitTier('D');
            } else if (k === 'q') {
              e.preventDefault();
              quickCommitMood(28, 'Phím tắt Q: Mood Trầm (28/100)');
            } else if (k === 'w') {
              e.preventDefault();
              quickCommitMood(56, 'Phím tắt W: Mood Nhịp vừa (56/100)');
            } else if (k === 'e') {
              e.preventDefault();
              quickCommitMood(76, 'Phím tắt E: Mood Cao trào (76/100)');
            } else if (k === 'r') {
              e.preventDefault();
              quickCommitMood(92, 'Phím tắt R: Mood Cực cháy (92/100)');
            }
          };

          const coveredMoodCount = allFiveTiers.filter((t) => coveredMoodCounts[t] > 0).length;
          const coveredQualityCount = allFiveTiers.filter((t) => coveredQualityCounts[t] > 0).length;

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
                    <span className="inline-flex items-center gap-1 bg-black/40 border border-white/10 rounded-full p-0.5 text-[10px]">
                      <span className="text-zinc-400 px-1.5">Số mốc tối đa:</span>
                      {[3, 5, 7, 10].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setSurveyMaxSteps(n)}
                          className={`px-2 py-0.5 rounded-full font-bold cursor-pointer ${
                            surveyMaxSteps === n
                              ? 'bg-cyan-400 text-black'
                              : 'text-zinc-300 hover:bg-white/10'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSurveyFocusVerify((v) => !v)}
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                        surveyFocusVerify
                          ? 'bg-amber-400 text-black border-amber-300'
                          : 'bg-amber-500/10 border-amber-400/35 text-amber-200 hover:bg-amber-500/20'
                      }`}
                      title="Chỉ lọc ra các bài đang thiếu tag, nghi ngờ, hoặc bị lệch giữa Tag và BPM/Tool để rà soát"
                    >
                      {surveyFocusVerify ? '✓ Đang lọc bài Cần kiểm tra' : `⚠️ Cần kiểm tra (${suspectSet.size})`}
                    </button>
                  </h3>
                  <p className="text-xs text-zinc-400">
                    7 mức độ chấm chi tiết hơn trên từng mốc (tìm biên nhị phân tới tối đa {surveyMaxSteps} vòng).{' '}
                    <span className="text-zinc-500">
                      Phím tắt nhanh: <strong className="text-amber-300">S/A/B/C/D</strong> (hoặc 1–5) xếp Tier •{' '}
                      <strong className="text-cyan-300">Q/W/E/R</strong> chốt Mood •{' '}
                      <strong className="text-white">P</strong> nghe thử • <strong className="text-white">→</strong> Skip
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {surveyNotice && (
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold">
                      {surveyNotice}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const e = target.effectiveEnergy;
                      saveTrackUserMeta(target.track, {
                        manualEnergy: e,
                        manualMood: e >= 68 ? 'peak' : e <= 42 ? 'chill' : 'mid',
                        genreVerify: 'verified',
                      });
                      setSurveyCount((c) => c + 1);
                      setSurveyNotice('✓ Đã duyệt Mood & Thể loại!');
                      pickWeightedSurveyIndices({
                        justCalibratedUri: target.track.uri,
                        justCalibratedEnergy: e,
                      });
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/45 text-emerald-100 text-xs font-black cursor-pointer"
                    title="Nếu điểm Mood và Thể loại tự chấm đã chuẩn, bấm 1 chạm để xác nhận duyệt & chuyển bài tiếp"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Duyệt nhanh &amp; Tiếp
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSurveyNotice('Đã Skip sang bài khác');
                      pickWeightedSurveyIndices();
                    }}
                    className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 text-xs font-semibold cursor-pointer"
                    title="Bỏ qua bài này và lấy bài ngẫu nhiên khác (Phím →)"
                  >
                    Skip bài này
                  </button>
                  <button
                    type="button"
                    onClick={() => pickWeightedSurveyIndices()}
                    className="px-3.5 py-1.5 rounded-full bg-cyan-400 text-black text-xs font-black hover:brightness-110 cursor-pointer"
                  >
                    Bài ngẫu nhiên tiếp theo →
                  </button>
                </div>
              </div>

              {/* Coverage Progress Strip: Ensure >=1 anchor in every Mood band & Tier first */}
              <div className="p-2.5 rounded-xl bg-black/35 border border-white/10 flex flex-wrap items-center justify-between gap-3 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-cyan-300 font-bold">
                    Phủ 5 dải Mood ({coveredMoodCount}/5):
                  </span>
                  {allFiveTiers.map((t) => {
                    const cnt = coveredMoodCounts[t];
                    return (
                      <button
                        key={`cov-m-${t}`}
                        type="button"
                        onClick={() => {
                          pickWeightedSurveyIndices({ preferredMoodBand: t });
                          setSurveyNotice(`Đang lấy bài thuộc dải Mood ${t} để phủ mốc!`);
                        }}
                        title={
                          cnt > 0
                            ? `Đã có ${cnt} bài mốc dải Mood ${t} — bấm để cân thêm`
                            : `Chưa có bài nào dải Mood ${t} — bấm để lấy ngay 1 bài!`
                        }
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold cursor-pointer ${
                          cnt > 0
                            ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                            : 'bg-rose-500/15 border-rose-400/45 text-rose-200 hover:bg-rose-500/30 animate-pulse'
                        }`}
                      >
                        Mood {t} {cnt > 0 ? `✓(${cnt})` : '✗'}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-amber-300 font-bold">
                    Phủ 5 bậc Tier ({coveredQualityCount}/5):
                  </span>
                  {allFiveTiers.map((t) => {
                    const cnt = coveredQualityCounts[t];
                    return (
                      <button
                        key={`cov-q-${t}`}
                        type="button"
                        onClick={() => {
                          pickWeightedSurveyIndices({ preferredQualityTier: t });
                          setSurveyNotice(`Đang ưu tiên gợi ý bài dự đoán Tier ${t} để phủ mốc!`);
                        }}
                        title={
                          cnt > 0
                            ? `Đã có ${cnt} bài Tier ${t}`
                            : `Chưa có bài nào Tier ${t} — bấm để tìm bài có khả năng thuộc Tier ${t}`
                        }
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold cursor-pointer ${
                          cnt > 0
                            ? 'bg-amber-400/15 border-amber-300/45 text-amber-200'
                            : 'bg-white/5 border-white/20 text-zinc-300 hover:border-amber-300/50'
                        }`}
                      >
                        Tier {t} {cnt > 0 ? `✓(${cnt})` : '✗'}
                      </button>
                    );
                  })}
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
                <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                  {onQueueTrack && (
                    <button
                      type="button"
                      onClick={() => {
                        onQueueTrack(target.track.uri, target.track.name);
                        setSurveyNotice(`Đã thêm "${target.track.name}" vào Queue!`);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-bold cursor-pointer"
                      title="Thêm bài này vào Queue Spotify (không cắt bài đang nghe)"
                    >
                      <ListPlus className="w-3.5 h-3.5" />
                      + Queue
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onPlayTrack(target.track.uri)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-black text-xs font-bold hover:brightness-90 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Nghe thử
                  </button>
                </div>
              </div>

              {/* 2 Survey Questions with Rich Reference Context */}
              <div className="grid lg:grid-cols-2 gap-4">
                {/* Question 1: Quality (Binary Search on Surveyed Tier Anchors) */}
                <div className="p-4 rounded-2xl bg-black/35 border border-amber-400/25 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-amber-300">
                      1. Có HAY HƠN bài mốc này? ({surveyQualityStep}/{maxQSteps})
                    </span>
                    {refQuality && !effectiveQualityDone && (
                      <button
                        type="button"
                        onClick={() => {
                          const others = qualityAnchors
                            .slice(qLo, qHi + 1)
                            .filter((x) => x.track.uri !== refQuality.track.uri);
                          if (others.length > 0) {
                            setSurveyRefQualityUri(pickFrom(others).track.uri);
                            setSurveyNotice('Đã đổi bài mốc khác (giữ nguyên thứ hạng)');
                          } else {
                            setSurveyQualityDone(true);
                            setSurveyNotice('Đã bỏ qua so sánh Độ hay');
                          }
                        }}
                        className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-zinc-200 font-semibold cursor-pointer"
                        title="Không rõ bài nào hay hơn — đổi bài mốc khác hoặc bỏ qua mà không làm lệch thứ hạng"
                      >
                        🤷 Chưa rõ / Đổi mốc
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
                  ) : effectiveQualityDone ? (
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
                          <div className="flex items-center gap-1 shrink-0">
                            {onQueueTrack && (
                              <button
                                type="button"
                                onClick={() => {
                                  onQueueTrack(refQuality.track.uri, refQuality.track.name);
                                  setSurveyNotice(`Đã thêm "${refQuality.track.name}" vào Queue!`);
                                }}
                                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 cursor-pointer"
                                title="Thêm bài mốc này vào Queue Spotify"
                              >
                                <ListPlus className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onPlayTrack(refQuality.track.uri)}
                              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                            >
                              <Play className="w-3 h-3 fill-current" />
                            </button>
                          </div>
                        </div>
                        {renderTrackBadges(refQuality)}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-1.5 text-[11px]">
                        {[
                          { label: 'Hay hơn hẳn', win: 'A' as const, margin: 3 as const, cls: 'bg-amber-400/30 border-amber-300/60 text-amber-100' },
                          { label: 'Hay hơn', win: 'A' as const, margin: 2 as const, cls: 'bg-amber-500/20 border-amber-400/40 text-amber-200' },
                          { label: 'Nhỉnh chút', win: 'A' as const, margin: 1 as const, cls: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200' },
                          { label: 'Ngang nhau', win: 'tie' as const, margin: 2 as const, cls: 'bg-white/10 border-white/25 text-white' },
                          { label: 'Kém chút', win: 'B' as const, margin: 1 as const, cls: 'bg-sky-500/15 border-sky-400/35 text-sky-200' },
                          { label: 'Kém hơn', win: 'B' as const, margin: 2 as const, cls: 'bg-rose-500/20 border-rose-400/40 text-rose-200' },
                          { label: 'Kém hẳn', win: 'B' as const, margin: 3 as const, cls: 'bg-rose-600/30 border-rose-400/60 text-rose-100' },
                        ].map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => {
                              applyPairwisePreference(
                                target.track,
                                refQuality.track,
                                opt.win,
                                false,
                                opt.margin,
                                { freezeAnchorB: true }
                              );
                              setSurveyCount((c) => c + 1);
                              setSurveyNotice(`Đã chấm Độ hay: ${opt.label}`);
                              stepBinaryQuality(opt.win);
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

                {/* Question 2: Intensity (Binary Search on Calibrated Mood Anchors) */}
                <div className="p-4 rounded-2xl bg-black/35 border border-cyan-400/25 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-cyan-300">
                      2. Độ Mạnh / Cháy so với mốc này? ({surveyIntensityStep}/{maxISteps})
                    </span>
                    {refIntensity && !effectiveIntensityDone && (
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
                                if (effectiveQualityDone || maxQSteps === 0) {
                                  pickWeightedSurveyIndices({ justCalibratedUri: target.track.uri });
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
                                if (effectiveQualityDone || maxQSteps === 0) {
                                  pickWeightedSurveyIndices({ justCalibratedUri: target.track.uri });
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
                  ) : effectiveIntensityDone ? (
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
                          <div className="flex items-center gap-1 shrink-0">
                            {onQueueTrack && (
                              <button
                                type="button"
                                onClick={() => {
                                  onQueueTrack(refIntensity.track.uri, refIntensity.track.name);
                                  setSurveyNotice(`Đã thêm "${refIntensity.track.name}" vào Queue!`);
                                }}
                                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 cursor-pointer"
                                title="Thêm bài mốc này vào Queue Spotify"
                              >
                                <ListPlus className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onPlayTrack(refIntensity.track.uri)}
                              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                            >
                              <Play className="w-3 h-3 fill-current" />
                            </button>
                          </div>
                        </div>
                        {renderTrackBadges(refIntensity)}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-1.5 text-[11px]">
                        {[
                          { label: 'Cực mạnh (+24)', delta: 24, cls: 'bg-fuchsia-500/25 border-fuchsia-400/50 text-fuchsia-100' },
                          { label: 'Mạnh hơn (+14)', delta: 14, cls: 'bg-rose-500/20 border-rose-400/45 text-rose-200' },
                          { label: 'Nhỉnh hơn (+6)', delta: 6, cls: 'bg-amber-500/20 border-amber-400/40 text-amber-200' },
                          { label: 'Ngang lực (0)', delta: 0, cls: 'bg-white/10 border-white/25 text-white' },
                          { label: 'Nhẹ chút (-6)', delta: -6, cls: 'bg-teal-500/20 border-teal-400/40 text-teal-200' },
                          { label: 'Nhẹ hơn (-14)', delta: -14, cls: 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200' },
                          { label: 'Nhẹ hẳn (-24)', delta: -24, cls: 'bg-indigo-500/25 border-indigo-400/50 text-indigo-200' },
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
                            className={`py-2 px-1 rounded-xl border font-bold hover:brightness-125 cursor-pointer ${opt.cls}`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {/* 1-Click Fast Mood Commit (skip remaining binary steps when you already know the vibe) */}
                      <div className="pt-1.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                        <span className="text-zinc-400 font-semibold">⚡ Chốt nhanh 1 chạm:</span>
                        <div className="flex flex-wrap items-center gap-1">
                          {[
                            { label: '🌙 Trầm (28) [Q]', e: 28, cls: 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200' },
                            { label: '🎵 Vừa (56) [W]', e: 56, cls: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200' },
                            { label: '🔥 Mạnh (76) [E]', e: 76, cls: 'bg-amber-500/20 border-amber-400/40 text-amber-200' },
                            { label: '⚡ Cháy (92) [R]', e: 92, cls: 'bg-rose-500/20 border-rose-400/40 text-rose-200' },
                            { label: `✓ Giữ tự động (${target.effectiveEnergy})`, e: target.effectiveEnergy, cls: 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200' },
                          ].map((qOpt) => (
                            <button
                              key={qOpt.label}
                              type="button"
                              onClick={() =>
                                quickCommitMood(qOpt.e, `Chốt nhanh Mood ${qOpt.e}/100!`)
                              }
                              className={`px-2 py-1 rounded-lg border font-bold hover:brightness-125 cursor-pointer ${qOpt.cls}`}
                            >
                              {qOpt.label}
                            </button>
                          ))}
                        </div>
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
                        onClick={() => quickCommitTier(t)}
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
              {/* Question 4: Metadata-backed Genre Suggestions (including New Genres) & Quick Branch Config */}
              {onUpdateArtistGenres && (() => {
                const primary = target.track.artists?.[0];
                const keys = (target.track.artists ?? [])
                  .flatMap((a) => [a.name.toLowerCase(), a.id ?? ''])
                  .filter(Boolean);
                const curGenres =
                  (primary?.name ? artistGenresMap[primary.name.toLowerCase()] : undefined) ??
                  (primary?.id ? artistGenresMap[primary.id] : undefined) ??
                  [];

                const freq = new Map<string, number>();
                Object.entries(artistGenresMap).forEach(([k, arr]) => {
                  if (isGenreMetaKey(k)) return;
                  (arr ?? []).forEach((g) => {
                    const gl = g.trim().toLowerCase();
                    if (gl) freq.set(gl, (freq.get(gl) ?? 0) + 1);
                  });
                });
                const existingSystemSet = new Set(freq.keys());
                const existingLibraryTags = Array.from(freq.entries())
                  .sort((a, b) => b[1] - a[1])
                  .map(([g]) => g)
                  .filter((g) => !curGenres.includes(g));

                // Collect sibling tracks & calibrated count for this artist (gate heuristic suggestions behind >= 5 calibrated tracks OR online tools)
                const primaryLower = (primary?.name ?? '').trim().toLowerCase();
                const siblingPieces: string[] = [];
                let artistCalibratedCount = 0;
                let artistCalibratedSumE = 0;
                if (primaryLower) {
                  for (const x of enrichedPool) {
                    if ((x.track.artists ?? []).some((a) => a.name.trim().toLowerCase() === primaryLower)) {
                      if (x.isCalibrated || Boolean(x.meta?.tier)) {
                        artistCalibratedCount += 1;
                        artistCalibratedSumE += x.effectiveEnergy;
                      }
                      if (x.track.uri !== target.track.uri && siblingPieces.length < 60) {
                        siblingPieces.push(
                          x.track.name,
                          x.track.album?.name ?? '',
                          ...(x.track.artists ?? []).map((a) => a.name)
                        );
                      }
                    }
                  }
                  for (const st of historyStats?.topTracks ?? []) {
                    if (siblingPieces.length >= 90) break;
                    if (st.artist.toLowerCase().includes(primaryLower)) {
                      siblingPieces.push(st.name, st.artist, st.album ?? '');
                    }
                  }
                }
                const artistCalibratedAvgEnergy =
                  artistCalibratedCount > 0
                    ? Math.round((artistCalibratedSumE / artistCalibratedCount) * 10) / 10
                    : null;
                const liveInfo = liveMetadataByUri[target.track.uri];

                const metadataSuggestions = suggestTrackGenresFromMetadata(
                  target.track,
                  artistGenresMap,
                  {
                    bpm: target.mood.bpm,
                    energy: target.effectiveEnergy,
                    existingSystemGenres: existingSystemSet,
                    parentOverrides: genreParentMap,
                    artistTracksText: siblingPieces.join(' '),
                    onlineSignals: liveInfo?.signals,
                    artistCalibratedCount,
                    artistCalibratedAvgEnergy,
                  }
                );
                const metaRecMap = new Map(metadataSuggestions.map((s) => [s.genre, s]));

                const allParentOptions = Array.from(
                  new Set([
                    ...CANONICAL_GENRES.filter((c) => c.parent === null).map((c) => c.id),
                    ...existingSystemSet,
                  ])
                )
                  .filter((g) => g !== quickConfigGenre)
                  .sort();

                const topSuggestions = metadataSuggestions.slice(0, 10);
                const shownSuggestionSet = new Set(topSuggestions.map((s) => s.genre));

                const genreFilter = surveyGenreInput.trim().toLowerCase();
                const combinedGenres = existingLibraryTags
                  .filter((g) => !curGenres.includes(g) && (!genreFilter ? !shownSuggestionSet.has(g) : true))
                  .map((g) => {
                    const m = metaRecMap.get(g);
                    return {
                      g,
                      rec: Boolean(m),
                      isNew: Boolean(m?.isNewToSystem ?? !existingSystemSet.has(g)),
                      reason: m?.reason ?? '',
                      score: freq.get(g) ?? 0,
                    };
                  })
                  .filter((x) => !genreFilter || x.g.includes(genreFilter))
                  .sort((a, b) => b.score - a.score || a.g.localeCompare(b.g));

                const addAndOptionallyConfigBranch = (rawTag: string) => {
                  const val = normalizeGenreName(rawTag) || rawTag.trim().toLowerCase();
                  if (!val) return;
                  if (!curGenres.includes(val)) {
                    onUpdateArtistGenres(keys, [...curGenres, val]);
                  }
                  const wasNew = !existingSystemSet.has(val);
                  if (wasNew) {
                    setQuickConfigGenre(val);
                    setSurveyNotice(`Đã thêm thể loại MỚI "${val}" — cấu hình nhánh nhanh bên dưới!`);
                  } else {
                    setSurveyNotice(`Đã thêm "${val}" (đồng bộ Race)`);
                  }
                };

                const health = analyzeTrackClassificationHealth(target.track, artistGenresMap, {
                  energy: target.effectiveEnergy,
                  isCalibrated: target.isCalibrated,
                  bpm: target.mood.bpm,
                  genreVerify: target.meta?.genreVerify,
                  onlineSignals: liveInfo?.signals,
                });

                const artistKey = primary?.name?.trim().toLowerCase() ?? '';
                const customArtistParts =
                  (artistKey ? artistWeightsState[artistKey] : undefined) ?? null;

                return (
                  <div className="p-3.5 rounded-2xl bg-black/30 border border-purple-400/25 space-y-2.5 text-xs">
                    {/* Classification Confidence / Doubt Check Bar */}
                    <div
                      className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                        health.status === 'verified'
                          ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                          : health.status === 'uncertain' || health.status === 'warning'
                            ? 'bg-amber-500/10 border-amber-400/40 text-amber-100'
                            : 'bg-white/[0.04] border-white/10 text-zinc-300'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="font-bold flex items-center gap-1.5 flex-wrap">
                          <span>
                            {health.status === 'verified'
                              ? '✓ Đã xác nhận phân loại đúng'
                              : health.status === 'uncertain'
                                ? '? Đánh dấu Chưa chắc / Cần xem lại'
                                : health.status === 'warning'
                                  ? '⚠️ Nghi ngờ lệch phân loại thể loại'
                                  : '✓ Tag khớp với bài hát & dữ liệu hiện có'}
                          </span>
                        </div>
                        {health.reasons.length > 0 && (
                          <div className="text-[10px] opacity-90">{health.reasons.join(' • ')}</div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            saveTrackUserMeta(target.track, {
                              genreVerify: health.status === 'verified' ? null : 'verified',
                            });
                            setSurveyNotice(
                              health.status === 'verified'
                                ? 'Đã bỏ trạng thái xác nhận'
                                : 'Đã chốt phân loại Đúng ✓'
                            );
                          }}
                          className={`px-2 py-1 rounded-full text-[10px] font-bold border cursor-pointer ${
                            health.status === 'verified'
                              ? 'bg-emerald-400 text-black border-emerald-300'
                              : 'bg-white/10 border-white/15 text-emerald-200 hover:bg-emerald-500/20'
                          }`}
                        >
                          ✓ Đúng rồi
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            saveTrackUserMeta(target.track, {
                              genreVerify: health.status === 'uncertain' ? null : 'uncertain',
                            });
                            setSurveyNotice(
                              health.status === 'uncertain'
                                ? 'Đã bỏ cờ Nghi ngờ'
                                : 'Đã đánh dấu Chưa chắc (?) để lọc xem lại sau'
                            );
                          }}
                          className={`px-2 py-1 rounded-full text-[10px] font-bold border cursor-pointer ${
                            health.status === 'uncertain'
                              ? 'bg-amber-400 text-black border-amber-300'
                              : 'bg-white/10 border-white/15 text-amber-200 hover:bg-amber-500/20'
                          }`}
                        >
                          ? Chưa chắc
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-purple-300 font-bold">
                          4. Thể loại &amp; Nhánh (★ Chính 60% / Phụ 40% • Đồng bộ Race):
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
                          addAndOptionallyConfigBranch(surveyGenreInput);
                          setSurveyGenreInput('');
                        }}
                        className="inline-flex items-center gap-1"
                      >
                        <input
                          type="text"
                          value={surveyGenreInput}
                          onChange={(e) => setSurveyGenreInput(e.target.value)}
                          placeholder="+ nhập tag mới hoặc lọc..."
                          className="w-44 bg-black/50 border border-white/15 rounded-full px-2.5 py-0.5 text-[11px] text-white focus:outline-none focus:border-purple-400"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-0.5 rounded-full bg-purple-400 text-black text-[10px] font-black cursor-pointer"
                        >
                          Thêm mới
                        </button>
                      </form>
                    </div>

                    {/* Current Genres (Tag #1 musical = ★ Primary 60%; non-musical identity tags get 0% Race weight) */}
                    {(() => {
                      const genreShares = computeArtistGenreShares(
                        curGenres,
                        customArtistParts ?? undefined,
                        loadGenreAllocationMode()
                      );
                      const musicalGenres = curGenres.filter((g) => !isNonMusicalIdentityTag(g));
                      return (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] text-zinc-400">Hiện tại:</span>
                            {genreShares.length === 0 ? (
                              <span className="text-[10px] text-zinc-500 italic">Chưa có</span>
                            ) : (
                              <>
                                {genreShares.map((sh) => {
                                  const g = sh.genre;
                                  return (
                                    <span
                                      key={g}
                                      title={
                                        sh.isIdentity
                                          ? 'Nhãn danh tính nghệ sĩ (không tính % vào Bar Chart Race / Mood)'
                                          : sh.isPrimary
                                            ? `Thể loại Chính (${sh.pct}% Race)`
                                            : `Thể loại phụ (${sh.pct}% Race)`
                                      }
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                                        sh.isIdentity
                                          ? 'bg-zinc-800/75 border-white/15 text-zinc-400'
                                          : sh.isPrimary
                                            ? 'bg-amber-400/20 border-amber-300/60 text-amber-100'
                                            : 'bg-purple-500/25 border-purple-400/45 text-purple-100'
                                      }`}
                                    >
                                      {!sh.isIdentity && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (!sh.isPrimary) {
                                              const nextOrder = [
                                                g,
                                                ...curGenres.filter((x) => x !== g),
                                              ];
                                              onUpdateArtistGenres(keys, nextOrder);
                                              setSurveyNotice(
                                                `Đã đặt "${g}" làm Thể loại Chính (Primary ★ 60%)`
                                              );
                                            }
                                          }}
                                          title={
                                            sh.isPrimary
                                              ? 'Thể loại Chính (Primary #1)'
                                              : 'Bấm ★ để đẩy lên làm Thể loại Chính'
                                          }
                                          className={`cursor-pointer ${
                                            sh.isPrimary
                                              ? 'text-amber-300'
                                              : 'text-zinc-400 hover:text-amber-300'
                                          }`}
                                        >
                                          ★
                                        </button>
                                      )}
                                      <span>{g}</span>
                                      <span className="text-[9px] opacity-75 font-mono">
                                        {sh.isIdentity ? 'Danh tính • 0%' : `${sh.pct}%`}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setQuickConfigGenre((prev) => (prev === g ? null : g))
                                        }
                                        className="hover:text-cyan-300 cursor-pointer"
                                        title="Cấu hình nhánh cha & tỉ lệ % cho thể loại này"
                                      >
                                        <GitBranch className="w-2.5 h-2.5" />
                                      </button>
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
                                  );
                                })}
                                {musicalGenres.length >= 2 && (
                                  <button
                                    type="button"
                                    onClick={() => setShowArtistPctEditor((v) => !v)}
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                                      customArtistParts || showArtistPctEditor
                                        ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                                        : 'bg-white/5 border-white/15 text-zinc-300 hover:bg-white/15'
                                    }`}
                                  >
                                    {customArtistParts ? '✎ Đang chia % riêng' : '⚙ Chỉnh % cho nghệ sĩ này'}
                                  </button>
                                )}
                              </>
                            )}
                          </div>

                          {/* Inline Per-Artist Custom % Editor (musical genres only) */}
                          {showArtistPctEditor && musicalGenres.length >= 2 && artistKey && (() => {
                            const activeParts: GenreWeightPart[] = musicalGenres.map((g, idx) => {
                              const hit = customArtistParts?.find((p) => p.target === g);
                              if (hit) return hit;
                              return {
                                target: g,
                                pct: idx === 0 ? 60 : Math.round(40 / (musicalGenres.length - 1)),
                              };
                            });
                            const total = activeParts.reduce((s, p) => s + p.pct, 0) || 1;
                            return (
                              <div className="p-2.5 rounded-xl bg-emerald-500/[0.06] border border-emerald-400/30 space-y-2 text-[11px]">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-emerald-200">
                                    Tỉ lệ % riêng cho {primary?.name} (Bar Chart Race &amp; Screen Time):
                                  </span>
                                  {customArtistParts && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        saveArtistGenreWeightOverride(keys, []);
                                        setArtistWeightsState(loadArtistGenreWeights());
                                        onUpdateArtistGenres(keys, curGenres);
                                        setSurveyNotice('Đã đưa về mặc định Primary 60% / Phụ 40%');
                                      }}
                                      className="text-[10px] text-zinc-400 hover:text-rose-300 underline cursor-pointer"
                                    >
                                      Về mặc định 60/40
                                    </button>
                                  )}
                                </div>
                                {activeParts.map((part, idx) => (
                                  <div key={part.target} className="flex items-center gap-2">
                                    <span className="w-28 truncate font-semibold text-white">
                                      {idx === 0 ? '★ ' : ''}
                                      {part.target}
                                    </span>
                                    <input
                                      type="range"
                                      min={5}
                                      max={95}
                                      step={5}
                                      value={part.pct}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        const updated = activeParts.map((x, i) =>
                                          i === idx ? { ...x, pct: v } : x
                                        );
                                        saveArtistGenreWeightOverride(keys, updated);
                                        setArtistWeightsState(loadArtistGenreWeights());
                                        onUpdateArtistGenres(keys, curGenres);
                                      }}
                                      className="flex-1 accent-emerald-400 cursor-pointer"
                                    />
                                    <span className="w-16 text-right font-mono text-emerald-300 font-bold">
                                      {Math.round((part.pct / total) * 100)}%
                                    </span>
                                  </div>
                                ))}
                              </div>
                            );
                          })()}
                        </>
                      );
                    })()}

                    {/* Unified Single Genre Suggestion List */}
                    <div className="p-2.5 rounded-xl bg-emerald-500/[0.06] border border-emerald-400/25 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                        <div className="font-bold text-emerald-300 flex items-center gap-1.5 flex-wrap">
                          <Sparkles className="w-3 h-3 shrink-0" />
                          <span>Đề xuất thể loại</span>
                          <span
                            className={`px-1.5 py-0.2 rounded-full text-[9px] font-bold border ${
                              artistCalibratedCount >= 5
                                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                                : 'bg-white/5 border-white/10 text-zinc-400'
                            }`}
                          >
                            Cân tay nghệ sĩ: {artistCalibratedCount}/5 bài{' '}
                            {artistCalibratedCount >= 5 ? '✓ Mở gợi ý theo gu' : '(chỉ từ Tool Online)'}
                          </span>
                          <span className="text-zinc-400 font-normal">
                            •{' '}
                            {liveInfo?.country
                              ? `MusicBrainz [${liveInfo.country}] / VocaDB / iTunes`
                              : loadingLiveMetaUri === target.track.uri
                                ? 'đang quét MusicBrainz/VocaDB/iTunes...'
                                : 'VocaDB / MusicBrainz / iTunes'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {topSuggestions.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                const topTags = topSuggestions.slice(0, 3).map((s) => s.genre);
                                const merged = Array.from(new Set([...curGenres, ...topTags]));
                                onUpdateArtistGenres(keys, merged);
                                setSurveyNotice(
                                  `Đã thêm ${topTags.length} thể loại đề xuất: ${topTags.join(', ')}`
                                );
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-400 text-black text-[10px] font-black hover:brightness-110 cursor-pointer"
                            >
                              + Áp dụng top ({Math.min(3, topSuggestions.length)})
                            </button>
                          )}
                          {window.spotifyBridge?.inspectTrackGenres && (
                            <button
                              type="button"
                              onClick={() => inspectActiveSurveyOnline(target.track, true)}
                              disabled={loadingLiveMetaUri === target.track.uri}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-emerald-200 font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-2.5 h-2.5" />
                              {loadingLiveMetaUri === target.track.uri ? 'Đang quét...' : 'Quét Online'}
                            </button>
                          )}
                        </div>
                      </div>
                      {topSuggestions.length === 0 ? (
                        <div className="text-[10px] text-zinc-400 italic">
                          Chưa có gợi ý mới ngoài các thẻ đã gắn cho nghệ sĩ này.
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {topSuggestions.map((s) => (
                            <button
                              key={s.genre}
                              type="button"
                              onClick={() => addAndOptionallyConfigBranch(s.genre)}
                              title={s.reason}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border cursor-pointer ${
                                s.isNewToSystem
                                  ? 'bg-emerald-500/20 hover:bg-emerald-500/35 border-emerald-400/50 text-emerald-100 font-bold'
                                  : 'bg-amber-400/15 hover:bg-amber-400/30 border-amber-400/40 text-amber-200 font-semibold'
                              }`}
                            >
                              <span>+ {s.genre}</span>
                              {s.isNewToSystem && (
                                <span className="px-1 rounded bg-emerald-400 text-black text-[9px] font-black">
                                  MỚI
                                </span>
                              )}
                              <span className="opacity-70 font-normal hidden sm:inline">
                                ({s.reason.split('•')[0].trim()})
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Inline Quick Branch Config for Newly Added or Selected Genre (supports 1 OR 2 fused parents!) */}
                    {quickConfigGenre && (() => {
                      const activeParents = getGenreParents(quickConfigGenre, genreParentMap);
                      const parent1 = activeParents[0] ?? '';
                      const parent2 = activeParents[1] ?? '';
                      const curWeights = genreWeightMap[quickConfigGenre];
                      const saveQuickParents = (p1: string, p2: string) => {
                        const list = Array.from(
                          new Set([p1, p2].map((x) => x.trim()).filter((x) => x && x !== quickConfigGenre))
                        );
                        const nextVal: GenreParentValue =
                          list.length === 0 ? null : list.length === 1 ? list[0] : list;
                        const nextMap = { ...genreParentMap, [quickConfigGenre]: nextVal };
                        setGenreParentMap(nextMap);
                        saveGenreParentMap(nextMap);
                        setSurveyNotice(
                          list.length >= 2
                            ? `Đã ghép "${quickConfigGenre}" từ [${list.join(' + ')}]`
                            : list.length === 1
                              ? `Đã gắn "${quickConfigGenre}" vào nhánh "${list[0]}"`
                              : `Đã đặt "${quickConfigGenre}" làm nhánh Gốc (Root)`
                        );
                      };
                      const applyQuickWeights = (parts: Array<{ target: string; pct: number }> | null, msg: string) => {
                        const nextW = { ...genreWeightMap };
                        if (!parts || parts.length === 0) {
                          delete nextW[quickConfigGenre];
                        } else {
                          nextW[quickConfigGenre] = parts;
                        }
                        setGenreWeightMap(nextW);
                        saveGenreWeights(nextW);
                        onUpdateArtistGenres(keys, curGenres);
                        setSurveyNotice(msg);
                      };

                      return (
                        <div className="p-2.5 rounded-xl bg-cyan-500/[0.08] border border-cyan-400/35 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-black text-cyan-200 flex items-center gap-1">
                              <GitBranch className="w-3.5 h-3.5" />
                              Cấu hình nhanh: &quot;{quickConfigGenre}&quot;
                            </span>

                            <label className="inline-flex items-center gap-1 text-zinc-300">
                              <span>Cha 1:</span>
                              <select
                                value={parent1}
                                onChange={(e) => saveQuickParents(e.target.value, parent2)}
                                className="bg-black/60 border border-white/15 rounded-full px-2 py-0.5 text-[11px] text-white"
                              >
                                <option value="">Nhánh Gốc (Root)</option>
                                {allParentOptions.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label className="inline-flex items-center gap-1 text-purple-200">
                              <span>+ Ghép Cha 2:</span>
                              <select
                                value={parent2}
                                onChange={(e) => saveQuickParents(parent1, e.target.value)}
                                className="bg-black/60 border border-purple-400/35 rounded-full px-2 py-0.5 text-[11px] text-white"
                              >
                                <option value="">(Không ghép)</option>
                                {allParentOptions
                                  .filter((p) => p !== parent1)
                                  .map((p) => (
                                    <option key={p} value={p}>
                                      {p}
                                    </option>
                                  ))}
                              </select>
                            </label>

                            {parent1 && (
                              <div className="inline-flex flex-wrap items-center gap-1">
                                <span className="text-zinc-400 text-[10px]">Tỉ lệ Race:</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    applyQuickWeights(null, `"${quickConfigGenre}" tính 100% độc lập`)
                                  }
                                  className={`px-2 py-0.5 rounded-full text-[10px] border cursor-pointer ${
                                    !curWeights
                                      ? 'bg-cyan-400 text-black border-cyan-300 font-bold'
                                      : 'bg-white/5 border-white/10 text-zinc-300'
                                  }`}
                                >
                                  100% riêng
                                </button>

                                {parent2 ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        applyQuickWeights(
                                          [
                                            { target: parent1, pct: 50 },
                                            { target: parent2, pct: 50 },
                                          ],
                                          `Ghép "${quickConfigGenre}" = 50% ${parent1} + 50% ${parent2}!`
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded-full text-[10px] border cursor-pointer ${
                                        curWeights?.length === 2 &&
                                        curWeights[0].target === parent1 &&
                                        curWeights[0].pct === 50
                                          ? 'bg-purple-400 text-black border-purple-300 font-bold'
                                          : 'bg-white/5 border-white/10 text-zinc-200'
                                      }`}
                                    >
                                      50% {parent1} + 50% {parent2}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        applyQuickWeights(
                                          [
                                            { target: parent1, pct: 60 },
                                            { target: parent2, pct: 40 },
                                          ],
                                          `Ghép "${quickConfigGenre}" = 60% ${parent1} + 40% ${parent2}!`
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded-full text-[10px] border cursor-pointer ${
                                        curWeights?.length === 2 &&
                                        curWeights[0].target === parent1 &&
                                        curWeights[0].pct === 60
                                          ? 'bg-emerald-400 text-black border-emerald-300 font-bold'
                                          : 'bg-white/5 border-white/10 text-zinc-200'
                                      }`}
                                    >
                                      60% {parent1} / 40% {parent2}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        applyQuickWeights(
                                          [
                                            { target: quickConfigGenre, pct: 40 },
                                            { target: parent1, pct: 30 },
                                            { target: parent2, pct: 30 },
                                          ],
                                          `Chia 3: 40% ${quickConfigGenre} + 30% ${parent1} + 30% ${parent2}!`
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded-full text-[10px] border cursor-pointer ${
                                        curWeights?.length === 3
                                          ? 'bg-amber-400 text-black border-amber-300 font-bold'
                                          : 'bg-white/5 border-white/10 text-zinc-200'
                                      }`}
                                    >
                                      40% chính + 30/30
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        applyQuickWeights(
                                          [
                                            { target: quickConfigGenre, pct: 60 },
                                            { target: parent1, pct: 40 },
                                          ],
                                          `Đã chia "${quickConfigGenre}" = 60% + 40% ${parent1}!`
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded-full text-[10px] border cursor-pointer ${
                                        curWeights?.[0]?.pct === 60
                                          ? 'bg-emerald-400 text-black border-emerald-300 font-bold'
                                          : 'bg-white/5 border-white/10 text-zinc-300'
                                      }`}
                                    >
                                      60% + 40% {parent1}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        applyQuickWeights(
                                          [
                                            { target: quickConfigGenre, pct: 50 },
                                            { target: parent1, pct: 50 },
                                          ],
                                          `Đã chia "${quickConfigGenre}" = 50% + 50% ${parent1}!`
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded-full text-[10px] border cursor-pointer ${
                                        curWeights?.[0]?.pct === 50
                                          ? 'bg-emerald-400 text-black border-emerald-300 font-bold'
                                          : 'bg-white/5 border-white/10 text-zinc-300'
                                      }`}
                                    >
                                      50% / 50%
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setQuickConfigGenre(null)}
                            className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })()}

                    {/* Other genres in library (excluding ones already in Unified Suggestions unless filtering) */}
                    <div className="space-y-1">
                      <div className="text-[10px] text-zinc-400">
                        Kho thể loại khác ({combinedGenres.length}) — xếp theo số nghệ sĩ đang dùng. Gõ vào ô trên để lọc.
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                        {combinedGenres.map(({ g, rec, isNew }) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => addAndOptionallyConfigBranch(g)}
                            className={`px-2 py-0.5 rounded-full text-[10px] cursor-pointer border ${
                              isNew
                                ? 'bg-emerald-500/15 hover:bg-emerald-500/30 border-emerald-400/35 text-emerald-200 font-semibold'
                                : rec
                                  ? 'bg-amber-400/15 hover:bg-amber-400/30 border-amber-400/35 text-amber-200 font-semibold'
                                  : 'bg-white/5 hover:bg-white/15 border-white/10 text-zinc-300'
                            }`}
                          >
                            {rec ? '★ ' : '+ '}
                            {g}
                            {isNew ? (
                              <span className="ml-1 text-[9px] text-emerald-300 font-bold">MỚI</span>
                            ) : (
                              <span className="ml-1 opacity-60">{freq.get(g) ?? 0}</span>
                            )}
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
