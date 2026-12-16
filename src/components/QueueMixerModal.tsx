import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Film,
  Flame,
  Heart,
  Layers,
  ListMusic,
  ListPlus,
  Moon,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Swords,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Waves,
  X,
} from 'lucide-react';
import type { AuthTokens } from '../types/spotify';
import type { HistoryStats } from '../types/history';
import type { SpotifyArtistItem, SpotifyPlaylistItem, SpotifyTrackItem } from '../types/recap';
import {
  addTracksToPlaylist,
  createPlaylist,
  fetchArtistsTopTracksBatch,
  fetchCurrentUser,
  fetchPlaylistTracks,
  playTrackUris,
  queueTracksBatch,
} from '../lib/spotifyApi';
import {
  computeMixAnalytics,
  estimateTrackMood,
  formatDurationLong,
  formatMmSs,
  getSkipMetrics,
  getTrackTags,
  orderTracksByMoodFlow,
  type AnalyzedMixTrack,
  type MixMode,
  type MoodFlowMode,
  type SkipFilterScope,
  type TagMatchMode,
} from '../lib/mixAnalysis';
import {
  analyzeSingleTrackAudio,
  getTrackAudioKey,
  useAudioAnalysisCache,
} from '../lib/audioWaveform';
import {
  applyRelativeEnergyComparison,
  getTrackMetaKey,
  getTrackUserMeta,
  saveTrackUserMeta,
  useTrackUserMetaMap,
  type ManualMoodBucket,
  type TrackTier,
} from '../lib/userTrackMeta';

import {
  DEFAULT_STORY_BLUEPRINT,
  suggestStoryPlaylistName,
  type StoryBlueprint,
  type StorySlotState,
} from '../lib/storyBuilder';
import { StoryQueueBuilder } from './StoryQueueBuilder';

interface QueueMixerModalProps {
  open: boolean;
  embedded?: boolean;
  onClose: () => void;
  clientId: string;
  tokens: AuthTokens;
  playlists: SpotifyPlaylistItem[];
  topTracks: SpotifyTrackItem[];
  topArtists?: SpotifyArtistItem[];
  likedTracks?: SpotifyTrackItem[];
  playingTrack?: SpotifyTrackItem | null;
  pinnedPlaylistIds?: Set<string>;
  historyStats?: HistoryStats | null;
  artistGenresMap?: Record<string, string[]>;
  onLoadLikedSongs?: () => Promise<SpotifyTrackItem[]>;
  onTokensUpdated: (tokens: AuthTokens) => void;
  onSuccessNotice: (msg: string) => void;
  onCreatedPlaylist?: (pl: SpotifyPlaylistItem) => void;
  onUpdateArtistGenres?: (artistKeys: string[], genres: string[]) => void;
}

export function QueueMixerModal({
  open,
  embedded = false,
  onClose,
  clientId,
  tokens,
  playlists,
  topTracks,
  topArtists = [],
  likedTracks = [],
  playingTrack = null,
  pinnedPlaylistIds,
  historyStats,
  artistGenresMap,
  onLoadLikedSongs,
  onTokensUpdated,
  onSuccessNotice,
  onCreatedPlaylist,
  onUpdateArtistGenres,
}: QueueMixerModalProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [includeTopTracks, setIncludeTopTracks] = useState(false);
  const [includeArtistTopSongs, setIncludeArtistTopSongs] = useState(false);
  const [fetchedArtistTopSongs, setFetchedArtistTopSongs] = useState<SpotifyTrackItem[]>([]);
  const [loadingArtistTopSongs, setLoadingArtistTopSongs] = useState(false);
  const [includeLikedSongs, setIncludeLikedSongs] = useState(false);
  const [plFilter, setPlFilter] = useState('');

  // Mix & Behavior Controls
  const [mixMode, setMixMode] = useState<MixMode>('shuffle');
  const [moodFlow, setMoodFlow] = useState<MoodFlowMode>('free');
  const [threeActMode, setThreeActMode] = useState<'auto' | 'story'>('auto');
  const [storyBlueprint, setStoryBlueprint] = useState<StoryBlueprint>(DEFAULT_STORY_BLUEPRINT);
  const [storySlots, setStorySlots] = useState<StorySlotState[]>(() =>
    Array.from({ length: DEFAULT_STORY_BLUEPRINT.trackCount }, (_, i) => ({
      id: `story-slot-${i}`,
      trackUri: null,
      locked: false,
    }))
  );

  useEffect(() => {
    setStorySlots((prev) => {
      const target = Math.max(3, Math.round(storyBlueprint.trackCount));
      if (prev.length === target) return prev;
      if (prev.length > target) return prev.slice(0, target);
      const added = Array.from({ length: target - prev.length }, (_, i) => ({
        id: `story-slot-${Date.now()}-${prev.length + i}`,
        trackUri: null,
        locked: false,
      }));
      return [...prev, ...added];
    });
  }, [storyBlueprint.trackCount]);
  const [limitMode, setLimitMode] = useState<'count' | 'duration'>('count');
  const [maxCount, setMaxCount] = useState<number>(60);
  const [targetDurationMins, setTargetDurationMins] = useState<number>(60);
  const [queueBatchLimit, setQueueBatchLimit] = useState<number>(0); // 0 = Add ALL mixed tracks
  const [targetVibe, setTargetVibe] = useState<'auto' | 'high' | 'balanced' | 'chill'>('auto');
  const [manualFillTracks, setManualFillTracks] = useState<SpotifyTrackItem[]>([]);
  const [nowTagInput, setNowTagInput] = useState('');
  const [judgePanelMode, setJudgePanelMode] = useState<'compact' | 'now' | 'duel'>('compact');
  const [remeasuringNow, setRemeasuringNow] = useState(false);
  const [prevPlayingTrack, setPrevPlayingTrack] = useState<SpotifyTrackItem | null>(null);
  const lastPlayingRef = useRef<SpotifyTrackItem | null>(null);
  const [duelPair, setDuelPair] = useState<[number, number]>([0, 1]);
  const [duelCount, setDuelCount] = useState(0);
  const [previewLimit, setPreviewLimit] = useState(80);

  useEffect(() => {
    if (
      lastPlayingRef.current &&
      playingTrack?.uri &&
      lastPlayingRef.current.uri !== playingTrack.uri
    ) {
      setPrevPlayingTrack(lastPlayingRef.current);
    }
    if (playingTrack) {
      lastPlayingRef.current = playingTrack;
    }
  }, [playingTrack]);

  const [skipCapPct, setSkipCapPct] = useState<number | null>(null);
  const [skipScope, setSkipScope] = useState<SkipFilterScope>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<TagMatchMode>('or');
  const [tagSearch, setTagSearch] = useState('');
  const [seedNonce, setSeedNonce] = useState(1);
  const [excludedUris, setExcludedUris] = useState<Set<string>>(new Set());
  const [hoveredCurveIdx, setHoveredCurveIdx] = useState<number | null>(null);

  const [sourceTracksCache, setSourceTracksCache] = useState<Record<string, SpotifyTrackItem[]>>({});
  const [inspectingSourceId, setInspectingSourceId] = useState<string | null>(null);
  const [customSourceUris, setCustomSourceUris] = useState<Record<string, Set<string>>>({});
  const [pickerFilter, setPickerFilter] = useState('');
  const [pickerRangeFrom, setPickerRangeFrom] = useState('1');
  const [pickerRangeTo, setPickerRangeTo] = useState('20');
  const lastClickedPickerIdxRef = useRef<number | null>(null);

  const [extraGenresMap, setExtraGenresMap] = useState<Record<string, string[]>>({});
  const attemptedArtistsRef = useRef<Set<string>>(new Set());
  const [enrichingTags, setEnrichingTags] = useState(false);

  const audioCache = useAudioAnalysisCache();
  const userMetaMap = useTrackUserMetaMap();
  const [waveformProgress, setWaveformProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [editingMoodUri, setEditingMoodUri] = useState<string | null>(null);
  const [inlineTagInput, setInlineTagInput] = useState('');

  const [loadingSources, setLoadingSources] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;

  const mergedGenresMap = useMemo(() => {
    if (!artistGenresMap) return extraGenresMap;
    return { ...artistGenresMap, ...extraGenresMap };
  }, [artistGenresMap, extraGenresMap]);

  useEffect(() => {
    if (!open || embedded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, embedded, onClose]);

  const sortedPlaylists = useMemo(() => {
    const q = plFilter.trim().toLowerCase();
    return playlists
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const pa = pinnedPlaylistIds?.has(a.id) ? 0 : 1;
        const pb = pinnedPlaylistIds?.has(b.id) ? 0 : 1;
        return pa - pb;
      });
  }, [playlists, plFilter, pinnedPlaylistIds]);

  const ensureSourcesLoaded = useCallback(
    async (idsToLoad: string[], loadLiked: boolean) => {
      const missingIds = idsToLoad.filter((id) => !sourceTracksCache[id]);
      const needLiked = loadLiked && likedTracks.length === 0 && Boolean(onLoadLikedSongs);
      if (missingIds.length === 0 && !needLiked) return;

      setLoadingSources(true);
      setError(null);
      let current = tokensRef.current;
      const nextCache: Record<string, SpotifyTrackItem[]> = {};
      const skippedNames: string[] = [];

      try {
        if (needLiked && onLoadLikedSongs) {
          await onLoadLikedSongs();
        }
        for (const id of missingIds) {
          const pl = playlists.find((p) => p.id === id);
          try {
            const res = await fetchPlaylistTracks(clientId, current, id);
            current = res.tokens;
            nextCache[id] = res.items;
          } catch {
            skippedNames.push(pl?.name ?? id);
            nextCache[id] = [];
          }
        }
        onTokensUpdated(current);
        if (Object.keys(nextCache).length > 0) {
          setSourceTracksCache((prev) => ({ ...prev, ...nextCache }));
        }
        if (skippedNames.length > 0) {
          setError(
            `Spotify Dev Mode hạn chế đọc: ${skippedNames.join(', ')} (vẫn mix các nguồn còn lại).`
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Không tải được nguồn nhạc');
      } finally {
        setLoadingSources(false);
      }
    },
    [clientId, likedTracks.length, onLoadLikedSongs, onTokensUpdated, playlists, sourceTracksCache]
  );

  function togglePlaylist(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        void ensureSourcesLoaded([id], false);
      }
      return next;
    });
  }

  function toggleLiked() {
    setIncludeLikedSongs((prev) => {
      const next = !prev;
      if (next) void ensureSourcesLoaded([], true);
      return next;
    });
  }

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  }

  const effectiveTopArtists = useMemo(() => {
    if (topArtists.length > 0) return topArtists.slice(0, 20);
    // Fallback derive from topTracks + historyStats if topArtists prop empty
    return (historyStats?.topArtists ?? []).slice(0, 20).map((a, idx) => ({
      id: `local-artist-${idx}`,
      uri: '',
      name: a.name,
      genres: [],
      popularity: 0,
      followers: { total: 0 },
      external_urls: { spotify: '' },
      images: [],
    })) as SpotifyArtistItem[];
  }, [topArtists, historyStats?.topArtists]);

  const artistTopSongsList = useMemo(() => {
    const artistOrder = new Map<string, number>();
    effectiveTopArtists.forEach((a, idx) => {
      artistOrder.set(a.name.trim().toLowerCase(), idx);
    });
    const perArtistCount = new Map<string, number>();
    const seenUri = new Set<string>();
    const seenSig = new Set<string>();
    const out: Array<{ item: SpotifyTrackItem; rank: number; score: number }> = [];

    const addCandidate = (tr: SpotifyTrackItem, boost = 0) => {
      if (!tr?.uri || seenUri.has(tr.uri)) return;
      const matchedArtist = (tr.artists ?? []).find((a) =>
        artistOrder.has(a.name.trim().toLowerCase())
      );
      if (!matchedArtist) return;
      const aKey = matchedArtist.name.trim().toLowerCase();
      const sig = `${tr.name.trim().toLowerCase()}::${aKey}`;
      if (seenSig.has(sig)) return;
      if ((perArtistCount.get(aKey) ?? 0) >= 4) return;
      seenUri.add(tr.uri);
      seenSig.add(sig);
      perArtistCount.set(aKey, (perArtistCount.get(aKey) ?? 0) + 1);
      const rank = artistOrder.get(aKey) ?? 99;
      const hist = getSkipMetrics(tr, historyStats);
      const score = (hist.allTimePlays || 0) * 10 + boost;
      out.push({ item: tr, rank, score });
    };

    for (const tr of fetchedArtistTopSongs) addCandidate(tr, 50);
    for (const tr of topTracks) addCandidate(tr, 40);
    for (const tr of likedTracks) addCandidate(tr, 20);
    for (const list of Object.values(sourceTracksCache)) {
      for (const tr of list) addCandidate(tr, 10);
    }

    // Fallback: mine top tracks per top artist directly from local history when playable Spotify URI exists
    for (const st of historyStats?.topTracks ?? []) {
      if (!st.uri?.startsWith('spotify:track:')) continue;
      const aLower = st.artist.trim().toLowerCase();
      if (!artistOrder.has(aLower)) continue;
      addCandidate(
        {
          id: st.uri.split(':')[2] || st.uri,
          uri: st.uri,
          name: st.name,
          duration_ms: 200_000,
          popularity: 0,
          explicit: false,
          external_urls: { spotify: '' },
          album: {
            id: `hist-${st.uri}`,
            name: st.album || 'Lịch sử nghe',
            release_date: '',
            images: [],
          },
          artists: [{ id: `hist-art-${aLower}`, name: st.artist }],
        },
        st.plays
      );
    }

    return out
      .sort((a, b) => a.rank - b.rank || b.score - a.score)
      .map((x) => x.item);
  }, [effectiveTopArtists, fetchedArtistTopSongs, topTracks, likedTracks, sourceTracksCache, historyStats]);

  const loadOnlineArtistTopSongs = useCallback(async () => {
    if (loadingArtistTopSongs || effectiveTopArtists.length === 0) return;
    setLoadingArtistTopSongs(true);
    try {
      const res = await fetchArtistsTopTracksBatch(clientId, tokensRef.current, effectiveTopArtists, 3);
      onTokensUpdated(res.tokens);
      if (res.items.length > 0) {
        setFetchedArtistTopSongs(res.items);
      }
    } catch {
      // Fall back to local/cached matches cleanly
    } finally {
      setLoadingArtistTopSongs(false);
    }
  }, [clientId, effectiveTopArtists, loadingArtistTopSongs, onTokensUpdated]);

  function openSourcePicker(sourceId: string) {
    setInspectingSourceId(sourceId);
    setPickerFilter('');
    lastClickedPickerIdxRef.current = null;
    if (sourceId === '__liked__') {
      void ensureSourcesLoaded([], true);
    } else if (sourceId === '__artist_top__') {
      if (fetchedArtistTopSongs.length === 0) void loadOnlineArtistTopSongs();
    } else if (sourceId !== '__top__') {
      void ensureSourcesLoaded([sourceId], false);
    }
  }

  function getSourceTrackList(sourceId: string): SpotifyTrackItem[] {
    if (sourceId === '__liked__') return likedTracks;
    if (sourceId === '__top__') return topTracks;
    if (sourceId === '__artist_top__') return artistTopSongsList;
    return sourceTracksCache[sourceId] ?? [];
  }

  function getSourceLabel(sourceId: string): string {
    if (sourceId === '__liked__') return 'Liked Songs (Đã thích)';
    if (sourceId === '__top__') return 'Top Tracks hiện tại';
    if (sourceId === '__artist_top__') return "Top Artist's Top Songs";
    return playlists.find((p) => p.id === sourceId)?.name ?? 'Playlist';
  }

  function isSourceEnabled(sourceId: string): boolean {
    if (sourceId === '__liked__') return includeLikedSongs;
    if (sourceId === '__top__') return includeTopTracks;
    if (sourceId === '__artist_top__') return includeArtistTopSongs;
    return selectedIds.has(sourceId);
  }

  function setSourceEnabled(sourceId: string, enabled: boolean) {
    if (sourceId === '__liked__') {
      setIncludeLikedSongs(enabled);
    } else if (sourceId === '__top__') {
      setIncludeTopTracks(enabled);
    } else if (sourceId === '__artist_top__') {
      setIncludeArtistTopSongs(enabled);
      if (enabled && fetchedArtistTopSongs.length === 0) void loadOnlineArtistTopSongs();
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (enabled) next.add(sourceId);
        else next.delete(sourceId);
        return next;
      });
    }
  }

  function togglePickerTrack(sourceId: string, list: SpotifyTrackItem[], idx: number, shiftKey: boolean) {
    const uri = list[idx]?.uri;
    if (!uri) return;
    const allUris = list.map((t) => t.uri).filter(Boolean);
    const currentSet = customSourceUris[sourceId]
      ? new Set(customSourceUris[sourceId])
      : isSourceEnabled(sourceId)
        ? new Set(allUris)
        : new Set<string>();

    if (shiftKey && lastClickedPickerIdxRef.current !== null) {
      const start = Math.min(lastClickedPickerIdxRef.current, idx);
      const end = Math.max(lastClickedPickerIdxRef.current, idx);
      const targetCheck = !currentSet.has(uri);
      for (let i = start; i <= end; i++) {
        const u = list[i]?.uri;
        if (u) {
          if (targetCheck) currentSet.add(u);
          else currentSet.delete(u);
        }
      }
    } else {
      if (currentSet.has(uri)) currentSet.delete(uri);
      else currentSet.add(uri);
    }
    lastClickedPickerIdxRef.current = idx;

    setCustomSourceUris((prev) => ({ ...prev, [sourceId]: currentSet }));
    setSourceEnabled(sourceId, currentSet.size > 0);
  }

  function applyPickerRange(sourceId: string, list: SpotifyTrackItem[]) {
    const from = Math.max(1, Number(pickerRangeFrom) || 1);
    const to = Math.min(list.length, Math.max(from, Number(pickerRangeTo) || from));
    const currentSet = new Set(customSourceUris[sourceId] ?? []);
    for (let i = from - 1; i < to; i++) {
      if (list[i]?.uri) currentSet.add(list[i].uri);
    }
    setCustomSourceUris((prev) => ({ ...prev, [sourceId]: currentSet }));
    setSourceEnabled(sourceId, currentSet.size > 0);
  }

  function selectAllInPicker(sourceId: string) {
    setCustomSourceUris((prev) => {
      const next = { ...prev };
      delete next[sourceId];
      return next;
    });
    setSourceEnabled(sourceId, true);
  }

  function clearPickerSelection(sourceId: string) {
    setCustomSourceUris((prev) => ({ ...prev, [sourceId]: new Set() }));
    setSourceEnabled(sourceId, false);
  }

  function filterSourceTracks(sourceId: string, list: SpotifyTrackItem[]): SpotifyTrackItem[] {
    const custom = customSourceUris[sourceId];
    if (!custom) return list;
    return list.filter((t) => custom.has(t.uri));
  }

  // Raw deduplicated candidate pool (all selected sources combined before tag/skip filters)
  const rawCandidateTracks = useMemo(() => {
    const pools: SpotifyTrackItem[][] = [];
    if (includeLikedSongs && likedTracks.length > 0) {
      const sub = filterSourceTracks('__liked__', likedTracks);
      if (sub.length > 0) pools.push(sub);
    }
    if (includeTopTracks && topTracks.length > 0) {
      const sub = filterSourceTracks('__top__', topTracks);
      if (sub.length > 0) pools.push(sub);
    }
    if (includeArtistTopSongs && artistTopSongsList.length > 0) {
      const sub = filterSourceTracks('__artist_top__', artistTopSongsList);
      if (sub.length > 0) pools.push(sub);
    }
    for (const id of selectedIds) {
      const list = sourceTracksCache[id];
      if (list && list.length > 0) {
        const sub = filterSourceTracks(id, list);
        if (sub.length > 0) pools.push(sub);
      }
    }
    if (pools.length === 0 && manualFillTracks.length === 0) {
      return { pools, flat: [] as SpotifyTrackItem[] };
    }

    const seen = new Set<string>();
    const flat: SpotifyTrackItem[] = [];
    if (mixMode === 'interleave' && pools.length > 0) {
      const maxLen = Math.max(...pools.map((l) => l.length));
      for (let i = 0; i < maxLen; i++) {
        for (const list of pools) {
          const tr = list[i];
          if (tr?.uri && !seen.has(tr.uri) && !excludedUris.has(tr.uri)) {
            seen.add(tr.uri);
            flat.push(tr);
          }
        }
      }
    } else {
      for (const list of pools) {
        for (const tr of list) {
          if (tr?.uri && !seen.has(tr.uri) && !excludedUris.has(tr.uri)) {
            seen.add(tr.uri);
            flat.push(tr);
          }
        }
      }
    }
    for (const tr of manualFillTracks) {
      if (tr?.uri && !seen.has(tr.uri) && !excludedUris.has(tr.uri)) {
        seen.add(tr.uri);
        flat.push(tr);
      }
    }
    return { pools, flat };
  }, [
    includeLikedSongs,
    likedTracks,
    includeTopTracks,
    topTracks,
    includeArtistTopSongs,
    artistTopSongsList,
    selectedIds,
    sourceTracksCache,
    customSourceUris,
    manualFillTracks,
    mixMode,
    excludedUris,
  ]);

  // Enrich genre tags for newly loaded playlist/liked artists missing from artistGenresMap
  useEffect(() => {
    if ((!embedded && !open) || rawCandidateTracks.flat.length === 0) return;
    const bridge = window.spotifyBridge;
    if (!bridge?.enrichArtistGenres) return;

    const missing: string[] = [];
    const seenBatch = new Set<string>();
    for (const tr of rawCandidateTracks.flat) {
      for (const a of tr.artists ?? []) {
        const lower = a.name?.trim().toLowerCase();
        if (!lower || seenBatch.has(lower)) continue;
        if (mergedGenresMap[lower]?.length || (a.id && mergedGenresMap[a.id]?.length)) continue;
        if (attemptedArtistsRef.current.has(lower)) continue;
        seenBatch.add(lower);
        attemptedArtistsRef.current.add(lower);
        missing.push(a.name.trim());
        if (missing.length >= 60) break;
      }
      if (missing.length >= 60) break;
    }

    if (missing.length === 0) return;
    let cancelled = false;
    setEnrichingTags(true);
    bridge
      .enrichArtistGenres(missing)
      .then((res) => {
        if (cancelled || !res) return;
        const clean: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(res)) {
          if (Array.isArray(v) && v.length > 0) clean[k.toLowerCase()] = v;
        }
        if (Object.keys(clean).length > 0) {
          setExtraGenresMap((prev) => ({ ...prev, ...clean }));
        }
      })
      .catch(() => {
        // Ignore enrichment errors
      })
      .finally(() => {
        if (!cancelled) setEnrichingTags(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, embedded, rawCandidateTracks.flat, mergedGenresMap]);

  // Precompute skip + mood + tags for raw pool so tag cloud & filters stay responsive
  const analyzedPool: AnalyzedMixTrack[] = useMemo(() => {
    return rawCandidateTracks.flat.map((track) => {
      const skip = getSkipMetrics(track, historyStats);
      const userMeta = getTrackUserMeta(track, userMetaMap);
      const audio = audioCache[getTrackAudioKey(track)];
      const tags = getTrackTags(track, mergedGenresMap, userMeta);
      const mood = estimateTrackMood(track, tags, skip, { audio, userMeta });
      return { track, skip, mood };
    });
  }, [rawCandidateTracks.flat, historyStats, mergedGenresMap, userMetaMap, audioCache]);

  // Build Tag Cloud counts from the analyzed pool BEFORE tag filtering
  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of analyzedPool) {
      for (const tag of item.mood.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    const q = tagSearch.trim().toLowerCase();
    return Array.from(counts.entries())
      .filter(([tag]) => !q || tag.includes(q))
      .sort((a, b) => {
        const aSel = selectedTags.includes(a[0]) ? 0 : 1;
        const bSel = selectedTags.includes(b[0]) ? 0 : 1;
        if (aSel !== bSel) return aSel - bSel;
        return b[1] - a[1] || a[0].localeCompare(b[0]);
      });
  }, [analyzedPool, tagSearch, selectedTags]);

  // Filtered Pool after Multi-Tag Filter + Dual Skip Filter (used by both Auto Mix & Story Builder)
  const filteredPool = useMemo(() => {
    let filtered = analyzedPool;

    // 1) Multi-tag genre filtering (a track can have multiple tags)
    if (selectedTags.length > 0) {
      filtered = filtered.filter((item) => {
        if (item.mood.tags.length === 0) return false;
        if (tagMatchMode === 'and') {
          return selectedTags.every((t) => item.mood.tags.includes(t));
        }
        return selectedTags.some((t) => item.mood.tags.includes(t));
      });
    }

    // 2) Dual Skip Behavior filter (All-Time vs Recent 90d vs Both)
    if (skipCapPct !== null) {
      filtered = filtered.filter((item) => {
        const { allTimePct, recentPct } = item.skip;
        if (skipScope === 'all') {
          return allTimePct === null || allTimePct <= skipCapPct;
        }
        if (skipScope === 'recent') {
          return recentPct === null || recentPct <= skipCapPct;
        }
        const passAll = allTimePct === null || allTimePct <= skipCapPct;
        const passRecent = recentPct === null || recentPct <= skipCapPct;
        return passAll && passRecent;
      });
    }

    return filtered;
  }, [analyzedPool, selectedTags, tagMatchMode, skipCapPct, skipScope]);

  // Apply Mix Mode + Mood Flow + Max Count for Auto Mix
  const mixStats = useMemo(() => {
    // 3) Base ordering from mixMode
    let arranged = [...filteredPool];
    if (mixMode === 'low_skip') {
      arranged.sort((a, b) => {
        const pick = (m: AnalyzedMixTrack) => {
          if (skipScope === 'recent') return m.skip.recentPct ?? m.skip.allTimePct ?? 18;
          if (skipScope === 'both') {
            if (m.skip.recentPct !== null && m.skip.allTimePct !== null) {
              return m.skip.recentPct * 0.6 + m.skip.allTimePct * 0.4;
            }
            return m.skip.recentPct ?? m.skip.allTimePct ?? 18;
          }
          return m.skip.allTimePct ?? 18;
        };
        return pick(a) - pick(b);
      });
    } else if (mixMode === 'shuffle') {
      let s = seedNonce * 2654435761 + arranged.length;
      const rand = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
      for (let i = arranged.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [arranged[i], arranged[j]] = [arranged[j], arranged[i]];
      }
    }

    // Slice by count OR target duration BEFORE shaping mood wave/arc so full arc spans the final mix!
    let sliced = arranged;
    if (limitMode === 'duration') {
      const targetMs = targetDurationMins * 60_000;
      const picked: AnalyzedMixTrack[] = [];
      let accMs = 0;
      for (const item of arranged) {
        picked.push(item);
        accMs += item.track.duration_ms || 180_000;
        if (accMs >= targetMs) break;
      }
      sliced = picked;
    } else if (maxCount > 0) {
      sliced = arranged.slice(0, maxCount);
    }

    // 4) Mood Flow shaping (Free | Continuous | Wave Peak/Valley | Contrast)
    const flowOrdered = orderTracksByMoodFlow(sliced, moodFlow, seedNonce);

    return computeMixAnalytics(flowOrdered);
  }, [
    filteredPool,
    skipScope,
    mixMode,
    limitMode,
    maxCount,
    targetDurationMins,
    moodFlow,
    seedNonce,
  ]);

  const mixedTracks = useMemo(
    () => mixStats.perTrack.map((it) => it.track),
    [mixStats.perTrack]
  );

  const isStoryBuilderActive = moodFlow === 'three_act' && threeActMode === 'story';

  const storyPlacedItems = useMemo(() => {
    const byUri = new Map(filteredPool.map((x) => [x.track.uri, x]));
    return storySlots
      .map((s) => (s.trackUri ? byUri.get(s.trackUri) ?? null : null))
      .filter(Boolean) as AnalyzedMixTrack[];
  }, [filteredPool, storySlots]);

  const storyAnalytics = useMemo(
    () => computeMixAnalytics(storyPlacedItems),
    [storyPlacedItems]
  );

  const activeExportTracks = useMemo(
    () => (isStoryBuilderActive ? storyPlacedItems.map((it) => it.track) : mixedTracks),
    [isStoryBuilderActive, storyPlacedItems, mixedTracks]
  );

  const activeExportStats = isStoryBuilderActive ? storyAnalytics : mixStats;

  // Smart Mood Fill Suggestions (if Mix is skewed or user sets Target Vibe)
  const fillSuggestionState = useMemo(() => {
    const total = mixStats.totalTracks;
    const peakRatio = total > 0 ? mixStats.peakCount / total : 0;
    const chillRatio = total > 0 ? mixStats.chillCount / total : 0;

    let needDirection: 'peak' | 'chill' | null = null;
    let reason = '';
    if (targetVibe === 'high' && (mixStats.avgEnergy < 62 || chillRatio > 0.25)) {
      needDirection = 'peak';
      reason = `Đang có ${Math.round(chillRatio * 100)}% Trầm lắng (năng lượng TB ${mixStats.avgEnergy}/100) — Đề xuất thêm nhạc mạnh:`;
    } else if (targetVibe === 'chill' && (mixStats.avgEnergy > 48 || peakRatio > 0.25)) {
      needDirection = 'chill';
      reason = `Đang có ${Math.round(peakRatio * 100)}% Cao trào (năng lượng TB ${mixStats.avgEnergy}/100) — Đề xuất thêm nhạc nhẹ/chill:`;
    } else if (targetVibe === 'balanced' && total >= 4) {
      if (chillRatio > peakRatio + 0.22) {
        needDirection = 'peak';
        reason = `Mix hơi thiên Chill (${mixStats.chillCount} trầm vs ${mixStats.peakCount} cao) — Gợi ý fill thêm nhạc mạnh:`;
      } else if (peakRatio > chillRatio + 0.22) {
        needDirection = 'chill';
        reason = `Mix hơi căng (${mixStats.peakCount} cao vs ${mixStats.chillCount} trầm) — Gợi ý fill thêm nhạc chill:`;
      }
    } else if (targetVibe === 'auto' && total >= 6) {
      if (chillRatio >= 0.55) {
        needDirection = 'peak';
        reason = `Mix đang nhiều nhạc chill (${Math.round(chillRatio * 100)}%) — Gợi ý thêm bài Cao trào để cân bằng:`;
      } else if (peakRatio >= 0.6) {
        needDirection = 'chill';
        reason = `Mix đang rất nhiều bài mạnh (${Math.round(peakRatio * 100)}%) — Gợi ý thêm bài Trầm để hạ nhiệt:`;
      }
    }

    if (!needDirection) return { needDirection: null, reason: '', candidates: [] as AnalyzedMixTrack[] };

    const inMix = new Set(mixedTracks.map((t) => t.uri));
    const seenCand = new Set<string>();
    const allPools = [
      ...topTracks,
      ...likedTracks,
      ...Object.values(sourceTracksCache).flat(),
    ];

    const candidates: AnalyzedMixTrack[] = [];
    for (const track of allPools) {
      if (!track?.uri || inMix.has(track.uri) || excludedUris.has(track.uri) || seenCand.has(track.uri)) {
        continue;
      }
      seenCand.add(track.uri);
      const skip = getSkipMetrics(track, historyStats);
      const userMeta = getTrackUserMeta(track, userMetaMap);
      const audio = audioCache[getTrackAudioKey(track)];
      const tags = getTrackTags(track, mergedGenresMap, userMeta);
      const mood = estimateTrackMood(track, tags, skip, { audio, userMeta });

      if (
        (needDirection === 'peak' && mood.energy >= 66) ||
        (needDirection === 'chill' && mood.energy <= 44)
      ) {
        candidates.push({ track, skip, mood });
      }
    }

    candidates.sort((a, b) =>
      needDirection === 'peak'
        ? b.mood.energy - a.mood.energy
        : a.mood.energy - b.mood.energy
    );

    return { needDirection, reason, candidates: candidates.slice(0, 12) };
  }, [
    mixStats,
    targetVibe,
    mixedTracks,
    topTracks,
    likedTracks,
    sourceTracksCache,
    excludedUris,
    historyStats,
    userMetaMap,
    audioCache,
    mergedGenresMap,
  ]);

  // SVG Mood Curve Geometry
  const curveData = useMemo(() => {
    const items = mixStats.perTrack;
    if (items.length < 2) return null;
    const width = 560;
    const height = 64;
    const padX = 8;
    const padY = 8;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const points = items.map((it, idx) => {
      const x = padX + (idx / (items.length - 1)) * innerW;
      const y = padY + (1 - it.mood.energy / 100) * innerH;
      return { x, y, idx, item: it };
    });

    const linePath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${height} L ${points[0].x.toFixed(1)} ${height} Z`;

    return { width, height, points, linePath, areaPath };
  }, [mixStats.perTrack]);

  async function handlePreviewSingleTrack(uri: string) {
    setError(null);
    try {
      const updated = await playTrackUris(clientId, tokensRef.current, [uri]);
      onTokensUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi phát thử bài hát');
    }
  }

  async function handlePlayNow() {
    if (activeExportTracks.length === 0) return;
    setBusyAction('Đang gửi lệnh phát...');
    setError(null);
    try {
      const uris = activeExportTracks.slice(0, 500).map((t) => t.uri);
      const updated = await playTrackUris(clientId, tokensRef.current, uris);
      onTokensUpdated(updated);
      onSuccessNotice(
        `Đã phát ${isStoryBuilderActive ? 'Câu chuyện 3 Hồi' : 'Mix'} ${uris.length} bài (${formatDurationLong(activeExportStats.totalDurationMs)} • Skip AT ${activeExportStats.avgAllTimeSkipPct ?? 0}%)!`
      );
      if (!embedded) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi phát Mix');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddToQueue() {
    if (activeExportTracks.length === 0) return;
    const batch =
      queueBatchLimit > 0 ? activeExportTracks.slice(0, queueBatchLimit) : activeExportTracks;
    setBusyAction(`Đang thêm Queue (0/${batch.length})...`);
    setError(null);
    try {
      const res = await queueTracksBatch(
        clientId,
        tokensRef.current,
        batch.map((t) => t.uri),
        (done, total) => setBusyAction(`Đang thêm Queue (${done}/${total})...`)
      );
      onTokensUpdated(res.tokens);
      onSuccessNotice(
        `Đã nối ${res.queued} bài từ ${isStoryBuilderActive ? 'Câu chuyện 3 Hồi' : 'bản Mix'} vào Queue!`
      );
      if (!embedded) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi thêm vào Queue');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveNewPlaylist() {
    if (activeExportTracks.length === 0 || !newPlaylistName.trim()) return;
    setBusyAction('Đang lưu playlist mới...');
    setError(null);
    try {
      const { user: me, tokens: t0 } = await fetchCurrentUser(clientId, tokensRef.current);
      const { playlist, tokens: t1 } = await createPlaylist(
        clientId,
        t0,
        me.id,
        newPlaylistName.trim()
      );
      const t2 = await addTracksToPlaylist(
        clientId,
        t1,
        playlist.id,
        activeExportTracks.map((t) => t.uri)
      );
      onTokensUpdated(t2);
      onCreatedPlaylist?.(playlist);
      setShowSaveInput(false);
      setNewPlaylistName('');
      onSuccessNotice(
        `Đã tạo playlist "${playlist.name}" (${activeExportTracks.length} bài • ${formatDurationLong(activeExportStats.totalDurationMs)})!`
      );
      if (!embedded) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo playlist mới');
    } finally {
      setBusyAction(null);
    }
  }

  const sourcesCount =
    selectedIds.size + (includeTopTracks ? 1 : 0) + (includeLikedSongs ? 1 : 0);

  const hoveredItem =
    hoveredCurveIdx !== null && mixStats.perTrack[hoveredCurveIdx]
      ? { idx: hoveredCurveIdx, ...mixStats.perTrack[hoveredCurveIdx] }
      : null;

  const studioBody = (
    <div
      className={
        embedded
          ? 'w-full h-full rounded-2xl glass-panel flex flex-col overflow-hidden border border-white/10'
          : 'w-full max-w-6xl h-[91vh] rounded-3xl glass-panel flex flex-col overflow-hidden'
      }
      onClick={(e) => {
        if (!embedded) e.stopPropagation();
      }}
    >
      {/* Header */}
      <div
        className={`${
          embedded ? 'px-4 py-2.5' : 'px-5 py-3.5'
        } border-b border-white/10 flex items-center justify-between gap-3 shrink-0`}
      >
        <div>
          <h3 className="text-base font-bold text-white chromatic-text flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--accent-primary)]" />
            Mix Playlist Studio • Hành vi Skip, Mood Flow & Lọc đa Tag
          </h3>
          <p className="text-[11px] text-zinc-400">
            So sánh tỉ lệ Skip All-Time vs 90 ngày gần đây, dẫn luồng Mood (Liên tục / Cao trào / Trầm), bù Mood thông minh và lọc theo nhiều tag.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {moodFlow === 'three_act' && (
            <div className="flex items-center gap-1 bg-black/45 p-1 rounded-full border border-white/10 text-[11px]">
              <button
                type="button"
                onClick={() => setThreeActMode('auto')}
                className={`px-2.5 py-1 rounded-full font-bold cursor-pointer transition ${
                  threeActMode === 'auto'
                    ? 'bg-cyan-400 text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                ⚡ Auto 3-Act
              </button>
              <button
                type="button"
                onClick={() => setThreeActMode('story')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-bold cursor-pointer transition ${
                  threeActMode === 'story'
                    ? 'bg-gradient-to-r from-cyan-400 to-purple-400 text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Film className="w-3 h-3" />
                Story Builder 3-Act
              </button>
            </div>
          )}
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

            {error && (
              <div className="mx-5 mt-2.5 p-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-red-200 text-xs flex items-center justify-between gap-2 shrink-0">
                <span>{error}</span>
                <button type="button" onClick={() => setError(null)} className="cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {isStoryBuilderActive ? (
              <StoryQueueBuilder
                pool={filteredPool}
                userMetaMap={userMetaMap}
                audioCache={audioCache}
                artistGenresMap={mergedGenresMap}
                playingTrack={playingTrack}
                blueprint={storyBlueprint}
                onBlueprintChange={setStoryBlueprint}
                slots={storySlots}
                onSlotsChange={setStorySlots}
                onPreviewTrack={(uri) => void handlePreviewSingleTrack(uri)}
                onBackToMixSetup={() => setThreeActMode('auto')}
                onUpdateArtistGenres={onUpdateArtistGenres}
              />
            ) : (
              /* 2-Column Body */
              <div className="flex-1 grid lg:grid-cols-12 min-h-0 overflow-hidden">
              {/* LEFT: Sources + Mix/Mood/Skip/Tag Controls OR Source Track Picker */}
              <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-white/10 p-3.5 flex flex-col gap-2.5 min-h-0 overflow-y-auto">
                {inspectingSourceId ? (
                  (() => {
                    const list = getSourceTrackList(inspectingSourceId);
                    const q = pickerFilter.trim().toLowerCase();
                    const filteredWithIdx = list
                      .map((tr, origIdx) => ({ tr, origIdx }))
                      .filter(
                        ({ tr }) =>
                          !q ||
                          tr.name.toLowerCase().includes(q) ||
                          (tr.artists ?? []).some((a) => a.name.toLowerCase().includes(q))
                      );
                    const customSet = customSourceUris[inspectingSourceId];
                    const enabled = isSourceEnabled(inspectingSourceId);
                    const selectedCount = customSet
                      ? list.filter((t) => customSet.has(t.uri)).length
                      : enabled
                        ? list.length
                        : 0;

                    return (
                      <div className="flex flex-col gap-2.5 h-full min-h-0">
                        <div className="flex items-center justify-between gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setInspectingSourceId(null)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            Quay lại
                          </button>
                          <div className="text-right min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {getSourceLabel(inspectingSourceId)}
                            </div>
                            <div className="text-[10px] text-emerald-300 font-semibold">
                              Đã chọn {selectedCount}/{list.length} bài
                            </div>
                          </div>
                        </div>

                        <div className="relative shrink-0">
                          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={pickerFilter}
                            onChange={(e) => setPickerFilter(e.target.value)}
                            placeholder="Tìm tên bài hoặc nghệ sĩ trong list..."
                            className="w-full bg-black/40 border border-white/10 rounded-full pl-8 pr-3 py-1.5 text-xs text-white focus:border-[var(--accent-primary)] focus:outline-none"
                          />
                        </div>

                        {/* Range & Bulk Actions */}
                        <div className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.07] flex flex-wrap items-center justify-between gap-1.5 text-[11px] shrink-0">
                          <div className="flex items-center gap-1">
                            <span className="text-zinc-400">Từ #</span>
                            <input
                              type="number"
                              min={1}
                              max={Math.max(1, list.length)}
                              value={pickerRangeFrom}
                              onChange={(e) => setPickerRangeFrom(e.target.value)}
                              className="w-12 bg-black/50 border border-white/15 rounded px-1.5 py-0.5 text-center text-white text-[11px]"
                            />
                            <span className="text-zinc-400">đến</span>
                            <input
                              type="number"
                              min={1}
                              max={Math.max(1, list.length)}
                              value={pickerRangeTo}
                              onChange={(e) => setPickerRangeTo(e.target.value)}
                              className="w-12 bg-black/50 border border-white/15 rounded px-1.5 py-0.5 text-center text-white text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={() => applyPickerRange(inspectingSourceId, list)}
                              disabled={list.length === 0}
                              className="px-2 py-0.5 rounded bg-[var(--accent-primary)] text-black font-bold text-[10px] cursor-pointer disabled:opacity-40"
                            >
                              Chọn khoảng
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => selectAllInPicker(inspectingSourceId)}
                              className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              Chọn hết
                            </button>
                            <button
                              type="button"
                              onClick={() => clearPickerSelection(inspectingSourceId)}
                              className="px-2 py-0.5 rounded bg-white/10 hover:bg-rose-500/25 text-zinc-300 text-[10px] font-semibold cursor-pointer"
                            >
                              Bỏ hết
                            </button>
                          </div>
                        </div>

                        <div className="text-[10px] text-zinc-400 px-1 shrink-0">
                          Mẹo: Giữ <kbd className="px-1 py-0.2 rounded bg-white/10 text-zinc-200">Shift</kbd> + Click để chọn nhanh một dải bài.
                        </div>

                        <div className="flex-1 min-h-0 rounded-2xl bg-black/25 border border-white/[0.06] overflow-y-auto divide-y divide-white/[0.04]">
                          {list.length === 0 ? (
                            <div className="p-6 text-center text-xs text-zinc-400">
                              {loadingSources ? 'Đang tải danh sách bài...' : 'Không có bài hát nào trong nguồn này.'}
                            </div>
                          ) : (
                            filteredWithIdx.map(({ tr, origIdx }) => {
                              const checked = customSet ? customSet.has(tr.uri) : enabled;
                              return (
                                <button
                                  key={`${tr.uri}-${origIdx}`}
                                  type="button"
                                  onClick={(e) =>
                                    togglePickerTrack(inspectingSourceId, list, origIdx, e.shiftKey)
                                  }
                                  className={`w-full px-2.5 py-1.5 flex items-center gap-2 text-left text-xs transition cursor-pointer ${
                                    checked ? 'bg-[var(--accent-primary)]/10' : 'hover:bg-white/[0.04]'
                                  }`}
                                >
                                  <span className="w-6 text-center text-[10px] text-zinc-500 tabular-nums shrink-0">
                                    {origIdx + 1}
                                  </span>
                                  <div
                                    className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                      checked
                                        ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-black'
                                        : 'border-white/25'
                                    }`}
                                  >
                                    {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                  </div>
                                  {tr.album?.images?.[0]?.url && (
                                    <img
                                      src={tr.album.images[0].url}
                                      alt={tr.name}
                                      className="w-7 h-7 rounded object-cover shrink-0"
                                    />
                                  )}
                                  <div className="flex-1 min-w-0">
                                    <div className="font-semibold text-white truncate">{tr.name}</div>
                                    <div className="text-[10px] text-zinc-400 truncate">
                                      {(tr.artists ?? []).map((a) => a.name).join(', ')}
                                    </div>
                                  </div>
                                  <span className="text-[10px] text-zinc-500 tabular-nums shrink-0">
                                    {formatMmSs(tr.duration_ms)}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <>
                {/* Liked Songs & Top Tracks */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={toggleLiked}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') toggleLiked(); }}
                    className={`w-full flex items-center justify-between gap-2 p-2 rounded-xl border text-left transition cursor-pointer ${
                      includeLikedSongs
                        ? 'bg-pink-500/15 border-pink-400/50'
                        : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-600 via-purple-500 to-pink-500 flex items-center justify-center shrink-0">
                        <Heart className="w-3.5 h-3.5 text-white fill-white" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white">Liked Songs (Đã thích)</div>
                        <div className="text-[10px] text-zinc-400">
                          {customSourceUris['__liked__']
                            ? `Đã chọn ${customSourceUris['__liked__'].size}/${likedTracks.length} bài`
                            : likedTracks.length > 0
                              ? `${likedTracks.length.toLocaleString('vi-VN')} bài đã tải`
                              : 'Bấm để tải từ Spotify'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openSourcePicker('__liked__');
                        }}
                        className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-zinc-200 inline-flex items-center gap-0.5 cursor-pointer"
                        title="Vào list chọn từng bài hoặc chọn khoảng"
                      >
                        Chọn bài
                        <ChevronRight className="w-3 h-3" />
                      </button>
                      <div
                        className={`w-4 h-4 rounded-full flex items-center justify-center border shrink-0 ${
                          includeLikedSongs
                            ? 'bg-pink-400 border-pink-400 text-black'
                            : 'border-white/25'
                        }`}
                      >
                        {includeLikedSongs && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                    </div>
                  </div>

                  {topTracks.length > 0 && (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setIncludeTopTracks((v) => !v)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setIncludeTopTracks((v) => !v); }}
                      className={`w-full flex items-center justify-between gap-2 p-2 rounded-xl border text-left transition cursor-pointer ${
                        includeTopTracks
                          ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)]/50'
                          : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-600 flex items-center justify-center shrink-0">
                          <Sparkles className="w-3.5 h-3.5 text-white" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white">Top Tracks hiện tại</div>
                          <div className="text-[10px] text-zinc-400">
                            {customSourceUris['__top__']
                              ? `Đã chọn ${customSourceUris['__top__'].size}/${topTracks.length} bài`
                              : `${topTracks.length} bài`}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openSourcePicker('__top__');
                          }}
                          className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-zinc-200 inline-flex items-center gap-0.5 cursor-pointer"
                          title="Vào list chọn từng bài hoặc chọn khoảng"
                        >
                          Chọn bài
                          <ChevronRight className="w-3 h-3" />
                        </button>
                        <div
                          className={`w-4 h-4 rounded-full flex items-center justify-center border shrink-0 ${
                            includeTopTracks
                              ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-black'
                              : 'border-white/25'
                          }`}
                        >
                          {includeTopTracks && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </div>
                      </div>
                    </div>
                  )}

                  {effectiveTopArtists.length > 0 && (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setSourceEnabled('__artist_top__', !includeArtistTopSongs)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          setSourceEnabled('__artist_top__', !includeArtistTopSongs);
                        }
                      }}
                      className={`w-full flex items-center justify-between gap-2 p-2 rounded-xl border text-left transition cursor-pointer ${
                        includeArtistTopSongs
                          ? 'bg-amber-400/15 border-amber-400/50'
                          : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-rose-500 flex items-center justify-center shrink-0">
                          <Flame className="w-3.5 h-3.5 text-white" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white">Top Artist&apos;s Top Songs</div>
                          <div className="text-[10px] text-zinc-400 truncate">
                            {loadingArtistTopSongs
                              ? 'Đang lấy bài hit nghệ sĩ...'
                              : customSourceUris['__artist_top__']
                                ? `Đã chọn ${customSourceUris['__artist_top__'].size}/${artistTopSongsList.length} bài`
                                : `${artistTopSongsList.length} bài từ Top ${effectiveTopArtists.length} nghệ sĩ`}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openSourcePicker('__artist_top__');
                          }}
                          className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-zinc-200 inline-flex items-center gap-0.5 cursor-pointer"
                          title="Chọn từng bài trong Top Artist's Top Songs"
                        >
                          Chọn bài
                          <ChevronRight className="w-3 h-3" />
                        </button>
                        <div
                          className={`w-4 h-4 rounded-full flex items-center justify-center border shrink-0 ${
                            includeArtistTopSongs
                              ? 'bg-amber-400 border-amber-400 text-black'
                              : 'border-white/25'
                          }`}
                        >
                          {includeArtistTopSongs && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Mix, Mood Flow & Dual Skip Controls */}
                <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] space-y-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400 font-semibold">Kiểu trộn:</span>
                    <div className="flex items-center gap-1 bg-black/40 p-0.5 rounded-full">
                      {(
                        [
                          { id: 'shuffle', label: 'Xáo trộn' },
                          { id: 'interleave', label: 'Đan xen' },
                          { id: 'low_skip', label: 'Ít skip' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setMixMode(opt.id)}
                          className={`px-2 py-0.5 rounded-full font-semibold cursor-pointer ${
                            mixMode === opt.id
                              ? 'bg-[var(--accent-primary)] text-black'
                              : 'text-zinc-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Mood Flow Mode */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-zinc-400 font-semibold">
                      <span className="flex items-center gap-1">
                        <Waves className="w-3 h-3 text-cyan-300" />
                        Luồng Mood & Cao trào:
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 bg-black/40 p-1 rounded-xl">
                      {(
                        [
                          { id: 'free', label: 'Tự do' },
                          { id: 'continuous', label: 'Liên tục mượt' },
                          { id: 'wave', label: 'Sóng Cao-Trầm' },
                          { id: 'three_act', label: '3 Hồi (3-Act)' },
                          { id: 'contrast', label: 'Xen Cao/Trầm' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setMoodFlow(opt.id)}
                          title={
                            opt.id === 'three_act'
                              ? 'Three Act Structure: Act 1 Khởi đầu (0-25%) → Act 2 Cao trào (25-78%) → Act 3 Dư âm hạ nhiệt (78-100%)'
                              : undefined
                          }
                          className={`px-1.5 py-1 rounded-lg font-semibold text-[10px] transition cursor-pointer ${
                            moodFlow === opt.id
                              ? 'bg-cyan-400 text-black'
                              : 'text-zinc-300 hover:bg-white/5'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {moodFlow === 'three_act' && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setThreeActMode('auto')}
                          className={`py-1.5 px-2 rounded-xl border text-[10px] font-bold cursor-pointer ${
                            threeActMode === 'auto'
                              ? 'bg-cyan-400/20 border-cyan-400/60 text-cyan-200'
                              : 'bg-black/30 border-white/10 text-zinc-400 hover:text-white'
                          }`}
                        >
                          ⚡ Tự xếp nhanh (Auto 3-Act)
                        </button>
                        <button
                          type="button"
                          onClick={() => setThreeActMode('story')}
                          className={`py-1.5 px-2 rounded-xl border text-[10px] font-bold cursor-pointer inline-flex items-center justify-center gap-1 ${
                            threeActMode === 'story'
                              ? 'bg-purple-400/25 border-purple-400/70 text-purple-100'
                              : 'bg-purple-500/10 border-purple-400/30 text-purple-200 hover:bg-purple-500/20'
                          }`}
                        >
                          <Film className="w-3 h-3" />
                          Dựng Câu Chuyện từng bài →
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Dual Skip Filter Scope + Threshold */}
                  <div className="space-y-1 pt-0.5 border-t border-white/[0.06]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400 font-semibold">Lọc Skip theo:</span>
                      <div className="flex items-center gap-1 bg-black/40 p-0.5 rounded-full">
                        {(
                          [
                            { id: 'all', label: 'All-Time' },
                            { id: 'recent', label: '90 ngày' },
                            { id: 'both', label: 'Cả 2' },
                          ] as const
                        ).map((sc) => (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => setSkipScope(sc.id)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                              skipScope === sc.id
                                ? 'bg-amber-300 text-black'
                                : 'text-zinc-300'
                            }`}
                          >
                            {sc.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400 font-semibold">Ngưỡng Skip:</span>
                      <div className="flex items-center gap-1">
                        {[
                          { val: null, label: 'Tất cả' },
                          { val: 50, label: '≤50%' },
                          { val: 30, label: '≤30%' },
                          { val: 15, label: '≤15%' },
                        ].map((opt) => (
                          <button
                            key={String(opt.val)}
                            type="button"
                            onClick={() => setSkipCapPct(opt.val)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                              skipCapPct === opt.val
                                ? 'bg-emerald-400 text-black'
                                : 'bg-white/10 text-zinc-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400 font-semibold">Giới hạn Mix:</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setLimitMode('count')}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                            limitMode === 'count' ? 'bg-white text-black' : 'bg-white/10 text-zinc-300'
                          }`}
                        >
                          Theo bài
                        </button>
                        <button
                          type="button"
                          onClick={() => setLimitMode('duration')}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                            limitMode === 'duration'
                              ? 'bg-cyan-400 text-black'
                              : 'bg-white/10 text-zinc-300'
                          }`}
                        >
                          Theo thời lượng
                        </button>
                      </div>
                    </div>

                    {limitMode === 'count' ? (
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        {[30, 60, 100, 150, 200, 0].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setMaxCount(n)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                              maxCount === n ? 'bg-white text-black' : 'bg-white/10 text-zinc-300'
                            }`}
                          >
                            {n === 0 ? 'Hết' : n}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        {[
                          { mins: 30, label: '30p' },
                          { mins: 60, label: '1 giờ' },
                          { mins: 120, label: '2 giờ' },
                          { mins: 180, label: '3 giờ' },
                        ].map((opt) => (
                          <button
                            key={opt.mins}
                            type="button"
                            onClick={() => setTargetDurationMins(opt.mins)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                              targetDurationMins === opt.mins
                                ? 'bg-cyan-400 text-black'
                                : 'bg-white/10 text-zinc-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Target Vibe selector for Smart Fill */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                    <span className="text-zinc-400 font-semibold">Mục tiêu Vibe:</span>
                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        [
                          { id: 'auto', label: 'Tự nhiên' },
                          { id: 'high', label: 'Thiên Mạnh' },
                          { id: 'balanced', label: 'Cân bằng' },
                          { id: 'chill', label: 'Thiên Chill' },
                        ] as const
                      ).map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setTargetVibe(v.id)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                            targetVibe === v.id
                              ? 'bg-amber-400 text-black'
                              : 'bg-white/10 text-zinc-300'
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Multi-Tag Genre Filter Cloud */}
                <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] space-y-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-300 font-bold flex items-center gap-1.5">
                      <Tag className="w-3 h-3 text-purple-300" />
                      Lọc theo Tag ({availableTags.length})
                      {enrichingTags && (
                        <span className="text-[10px] text-amber-300 font-normal animate-pulse">
                          • Đang tải tag...
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setTagMatchMode((m) => (m === 'or' ? 'and' : 'or'))}
                        className="px-2 py-0.5 rounded-full bg-purple-500/20 border border-purple-400/35 text-[10px] font-semibold text-purple-200 cursor-pointer"
                        title="OR: khớp bất kỳ tag nào đã chọn • AND: bài phải có đủ các tag đã chọn"
                      >
                        {tagMatchMode === 'or' ? 'Khớp 1 tag (OR)' : 'Đủ tất cả (AND)'}
                      </button>
                      {selectedTags.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedTags([])}
                          className="text-[10px] text-zinc-400 hover:text-white underline cursor-pointer"
                        >
                          Xóa ({selectedTags.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {availableTags.length > 6 && (
                    <input
                      type="text"
                      value={tagSearch}
                      onChange={(e) => setTagSearch(e.target.value)}
                      placeholder="Tìm tag (vd: j-pop, rock, edm, vocaloid)..."
                      className="w-full bg-black/40 border border-white/10 rounded-lg px-2.5 py-1 text-[11px] text-white focus:border-purple-400 focus:outline-none"
                    />
                  )}

                  {availableTags.length === 0 ? (
                    <div className="text-[10px] text-zinc-500">
                      {rawCandidateTracks.flat.length === 0
                        ? 'Chọn nguồn nhạc để hiện danh sách tag thể loại.'
                        : 'Chưa có tag thể loại cho các bài đang chọn.'}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pr-1">
                      {availableTags.slice(0, 48).map(([tag, count]) => {
                        const active = selectedTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleTag(tag)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-medium transition cursor-pointer inline-flex items-center gap-1 ${
                              active
                                ? 'bg-purple-400 text-black font-bold'
                                : 'bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300'
                            }`}
                          >
                            <span>{tag}</span>
                            <span className={active ? 'text-black/70' : 'text-zinc-500'}>
                              {count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Playlist Filter & Checklist */}
                <div className="space-y-1.5 flex-1 min-h-[150px] flex flex-col">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={plFilter}
                      onChange={(e) => setPlFilter(e.target.value)}
                      placeholder={`Tìm trong ${playlists.length} playlists...`}
                      className="w-full bg-black/40 border border-white/10 rounded-full pl-8 pr-3 py-1.5 text-xs text-white focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1 overflow-y-auto pr-1 flex-1">
                    {sortedPlaylists.map((pl) => {
                      const selected = selectedIds.has(pl.id);
                      const pinned = pinnedPlaylistIds?.has(pl.id);
                      const count = pl.tracks?.total ?? pl.items?.total;
                      const customCount = customSourceUris[pl.id]?.size;
                      return (
                        <div
                          key={pl.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => togglePlaylist(pl.id)}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') togglePlaylist(pl.id); }}
                          className={`w-full flex items-center justify-between gap-2 p-1.5 rounded-xl border text-left transition cursor-pointer ${
                            selected
                              ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)]/50'
                              : 'bg-white/[0.02] border-white/[0.06] hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {pl.images?.[0]?.url ? (
                              <img
                                src={pl.images[0].url}
                                alt={pl.name}
                                className="w-8 h-8 rounded-lg object-cover shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center shrink-0">
                                <ListMusic className="w-3.5 h-3.5 text-zinc-500" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                                {pinned && <Pin className="w-3 h-3 text-amber-300 shrink-0" />}
                                <span className="truncate">{pl.name}</span>
                              </div>
                              <div className="text-[10px] text-zinc-400">
                                {typeof customCount === 'number'
                                  ? `Đã chọn ${customCount}${typeof count === 'number' && count > 0 ? `/${count}` : ''} bài`
                                  : typeof count === 'number' && count > 0
                                    ? `${count} bài`
                                    : 'Playlist'}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openSourcePicker(pl.id);
                              }}
                              className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-zinc-200 inline-flex items-center gap-0.5 cursor-pointer"
                              title="Vào playlist chọn từng bài hoặc chọn khoảng"
                            >
                              Chọn bài
                              <ChevronRight className="w-3 h-3" />
                            </button>
                            <div
                              className={`w-4 h-4 rounded-full flex items-center justify-center border shrink-0 ${
                                selected
                                  ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-black'
                                  : 'border-white/25'
                              }`}
                            >
                              {selected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                  </>
                )}
              </div>

              {/* RIGHT: Dual Skip + Mood Analytics + Energy Curve + Preview Tracklist */}
              <div className="lg:col-span-7 p-3.5 flex flex-col gap-2.5 min-h-0 overflow-hidden">
                {/* 4 Analytics Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
                  {/* Card 1: Track count & duration */}
                  <div className="p-2.5 rounded-2xl glass-card flex flex-col justify-between">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-cyan-300" />
                      Thời lượng Mix
                    </div>
                    <div className="text-lg font-black text-white tabular-nums leading-tight">
                      {mixStats.totalTracks} bài
                    </div>
                    <div className="text-[10px] text-cyan-300 font-semibold truncate">
                      {mixStats.totalTracks > 0
                        ? `${formatDurationLong(mixStats.totalDurationMs)} • TB ${formatMmSs(mixStats.avgDurationMs)}`
                        : `${sourcesCount} nguồn đã chọn`}
                    </div>
                  </div>

                  {/* Card 2: Dual Skip All-Time vs Recent 90d */}
                  <div className="p-2.5 rounded-2xl glass-card flex flex-col justify-between">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 text-amber-300" />
                      Skip All-Time / 90d
                    </div>
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span
                        className={`text-base font-black tabular-nums ${
                          mixStats.avgAllTimeSkipPct === null
                            ? 'text-zinc-400'
                            : mixStats.avgAllTimeSkipPct < 15
                              ? 'text-emerald-300'
                              : mixStats.avgAllTimeSkipPct < 30
                                ? 'text-amber-300'
                                : 'text-rose-300'
                        }`}
                        title="Skip trung bình All-Time"
                      >
                        {mixStats.avgAllTimeSkipPct !== null ? `${mixStats.avgAllTimeSkipPct}%` : '—'}
                      </span>
                      <span className="text-[10px] text-zinc-500">/</span>
                      <span
                        className={`text-sm font-black tabular-nums ${
                          mixStats.avgRecentSkipPct === null
                            ? 'text-zinc-500'
                            : mixStats.avgRecentSkipPct < 15
                              ? 'text-emerald-300'
                              : mixStats.avgRecentSkipPct < 30
                                ? 'text-amber-300'
                                : 'text-rose-300'
                        }`}
                        title="Skip trung bình 90 ngày gần đây"
                      >
                        {mixStats.avgRecentSkipPct !== null ? `${mixStats.avgRecentSkipPct}%` : '—'}
                      </span>
                    </div>
                    <div className="text-[10px] text-zinc-400 flex items-center gap-1 truncate">
                      {mixStats.skipDeltaPct !== null ? (
                        mixStats.skipDeltaPct <= -3 ? (
                          <span className="text-emerald-300 inline-flex items-center gap-0.5 font-semibold">
                            <TrendingDown className="w-3 h-3" />
                            {mixStats.skipDeltaPct}% gần đây ít skip hơn
                          </span>
                        ) : mixStats.skipDeltaPct >= 3 ? (
                          <span className="text-rose-300 inline-flex items-center gap-0.5 font-semibold">
                            <TrendingUp className="w-3 h-3" />+
                            {mixStats.skipDeltaPct}% gần đây hay skip hơn
                          </span>
                        ) : (
                          <span>Ổn định ({mixStats.knownRecentCount} bài có log 90d)</span>
                        )
                      ) : (
                        <span>
                          {mixStats.weightedAllTimeSkipPct !== null
                            ? `Theo lượt AT: ${mixStats.weightedAllTimeSkipPct}%`
                            : 'Chưa có log skip'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card 3: Mood Distribution */}
                  <div className="p-2.5 rounded-2xl glass-card flex flex-col justify-between">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                      <Flame className="w-3 h-3 text-rose-300" />
                      Phân bổ Mood
                    </div>
                    <div className="text-base font-black text-white tabular-nums">
                      Năng lượng {mixStats.avgEnergy}/100
                    </div>
                    <div className="text-[10px] text-zinc-300 flex items-center gap-1.5 flex-wrap">
                      <span className="text-rose-300 font-semibold">{mixStats.peakCount} cao</span>
                      <span>•</span>
                      <span className="text-cyan-300 font-semibold">{mixStats.midCount} vừa</span>
                      <span>•</span>
                      <span className="text-indigo-300 font-semibold">{mixStats.chillCount} trầm</span>
                    </div>
                  </div>

                  {/* Card 4: Mood Flow Smoothness */}
                  <div className="p-2.5 rounded-2xl glass-card flex flex-col justify-between">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                      <Activity className="w-3 h-3 text-emerald-300" />
                      Mạch cảm xúc
                    </div>
                    <div className="text-xs font-bold text-white leading-snug">
                      {mixStats.flowCharacterLabel}
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      Δ chuyển bài: {mixStats.avgStepDelta} • {mixStats.peakMoments} đỉnh cao trào
                    </div>
                  </div>
                </div>

                {/* Live Mood Energy Flow Curve */}
                {curveData && (
                  <div className="px-3 py-2 rounded-2xl bg-black/35 border border-white/[0.07] shrink-0">
                    <div className="flex items-center justify-between gap-2 mb-1 text-[10px]">
                      <span className="text-zinc-300 font-semibold flex items-center gap-1.5">
                        <Waves className="w-3 h-3 text-cyan-300" />
                        Đường cong Mood ({mixStats.totalTracks} bài • <span className="text-amber-200/90 font-normal">ước lượng tương đối</span>, bấm vào số Mood từng bài để chỉnh)
                      </span>
                      {hoveredItem ? (
                        <span className="text-white font-semibold truncate max-w-[300px]">
                          #{hoveredItem.idx + 1} {hoveredItem.track.name} • {hoveredItem.mood.label} ({hoveredItem.mood.energy})
                        </span>
                      ) : (
                        <span className="text-zinc-500">Rê chuột lên điểm để soi bài</span>
                      )}
                    </div>
                    <svg
                      viewBox={`0 0 ${curveData.width} ${curveData.height}`}
                      className="w-full h-14 overflow-visible"
                      onMouseLeave={() => setHoveredCurveIdx(null)}
                    >
                      <defs>
                        <linearGradient id="moodCurveLineGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                          <stop offset="0%" stopColor="#fb7185" />
                          <stop offset="50%" stopColor="#22d3ee" />
                          <stop offset="100%" stopColor="#818cf8" />
                        </linearGradient>
                        <linearGradient id="moodCurveAreaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.28" />
                          <stop offset="100%" stopColor="#818cf8" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>

                      {/* Threshold lines */}
                      <line
                        x1="0"
                        y1={8 + (1 - 0.68) * (curveData.height - 16)}
                        x2={curveData.width}
                        y2={8 + (1 - 0.68) * (curveData.height - 16)}
                        stroke="rgba(251,113,133,0.18)"
                        strokeDasharray="3 3"
                      />
                      <line
                        x1="0"
                        y1={8 + (1 - 0.4) * (curveData.height - 16)}
                        x2={curveData.width}
                        y2={8 + (1 - 0.4) * (curveData.height - 16)}
                        stroke="rgba(129,140,248,0.18)"
                        strokeDasharray="3 3"
                      />

                      {/* Three Act Structure stage overlays */}
                      {moodFlow === 'three_act' && (
                        <>
                          <line
                            x1={curveData.width * 0.25}
                            y1="0"
                            x2={curveData.width * 0.25}
                            y2={curveData.height}
                            stroke="rgba(34,211,238,0.35)"
                            strokeDasharray="3 3"
                          />
                          <line
                            x1={curveData.width * 0.78}
                            y1="0"
                            x2={curveData.width * 0.78}
                            y2={curveData.height}
                            stroke="rgba(251,191,36,0.4)"
                            strokeDasharray="3 3"
                          />
                          <text x={4} y={10} fontSize="8" fill="#67e8f9" fontWeight="bold">
                            ACT 1: MỞ ĐẦU
                          </text>
                          <text x={curveData.width * 0.26} y={10} fontSize="8" fill="#fda4af" fontWeight="bold">
                            ACT 2: CAO TRÀO
                          </text>
                          <text x={curveData.width * 0.8} y={10} fontSize="8" fill="#c7d2fe" fontWeight="bold">
                            ACT 3: HẠ MÀN
                          </text>
                        </>
                      )}

                      <path d={curveData.areaPath} fill="url(#moodCurveAreaGrad)" />
                      <path
                        d={curveData.linePath}
                        fill="none"
                        stroke="url(#moodCurveLineGrad)"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />

                      {curveData.points.map((pt) => {
                        const color =
                          pt.item.mood.bucket === 'peak'
                            ? '#fb7185'
                            : pt.item.mood.bucket === 'chill'
                              ? '#818cf8'
                              : '#22d3ee';
                        const isHovered = hoveredCurveIdx === pt.idx;
                        return (
                          <g key={pt.idx}>
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={isHovered ? 4.5 : curveData.points.length > 75 ? 1.8 : 2.6}
                              fill={color}
                              className="transition-all"
                            />
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={7}
                              fill="transparent"
                              className="cursor-pointer"
                              onMouseEnter={() => setHoveredCurveIdx(pt.idx)}
                            />
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}

                {/* Quick Controls Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSeedNonce((s) => s + 1)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      <Shuffle className="w-3 h-3 text-[var(--accent-primary)]" />
                      {moodFlow === 'continuous' ? 'Đổi điểm khởi đầu' : 'Xáo lại thứ tự'}
                    </button>
                    {mixStats.highSkipCount > 0 && skipCapPct !== 30 && (
                      <button
                        type="button"
                        onClick={() => setSkipCapPct(30)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-[11px] font-semibold text-rose-200 cursor-pointer"
                      >
                        Lọc bỏ {mixStats.highSkipCount} bài skip &gt; 30%
                      </button>
                    )}
                    {excludedUris.size > 0 && (
                      <button
                        type="button"
                        onClick={() => setExcludedUris(new Set())}
                        className="text-[11px] text-zinc-400 hover:text-white underline cursor-pointer"
                      >
                        Khôi phục {excludedUris.size} bài đã xóa
                      </button>
                    )}
                    {mixStats.perTrack.length > 0 && (() => {
                      const uncached = mixStats.perTrack
                        .map((it) => it.track)
                        .filter((t) => !audioCache[getTrackAudioKey(t)]);
                      if (uncached.length === 0 && !waveformProgress) {
                        return (
                          <span className="text-[10px] text-emerald-300 font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20">
                            ✓ Đã đo Waveform
                          </span>
                        );
                      }
                      return (
                        <button
                          type="button"
                          disabled={Boolean(waveformProgress)}
                          onClick={async () => {
                            const batch = uncached.slice(0, 30);
                            if (batch.length === 0) return;
                            setWaveformProgress({ done: 0, total: batch.length });
                            let done = 0;
                            for (let i = 0; i < batch.length; i += 2) {
                              await Promise.all(
                                batch.slice(i, i + 2).map((tr) =>
                                  analyzeSingleTrackAudio(tr).catch(() => null)
                                )
                              );
                              done = Math.min(batch.length, i + 2);
                              setWaveformProgress({ done, total: batch.length });
                            }
                            setWaveformProgress(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-[11px] font-semibold text-cyan-200 disabled:opacity-60 cursor-pointer"
                          title="Tải 30s preview & phân tích BPM + độ lớn sóng âm thật (lưu cache để dùng lại)"
                        >
                          <Waves className="w-3 h-3" />
                          {waveformProgress
                            ? `Đang đo sóng âm (${waveformProgress.done}/${waveformProgress.total})...`
                            : `Đo Waveform (${uncached.length} bài chưa đo)`}
                        </button>
                      );
                    })()}
                  </div>
                  {loadingSources && (
                    <span className="text-xs text-amber-300 animate-pulse">
                      Đang tải danh sách bài...
                    </span>
                  )}
                </div>

                {/* Now-Playing Mood Check ("Nghĩ sao về bài này?") + Prev Track Compare + Mix Duel */}
                {(playingTrack || analyzedPool.length >= 2) && (() => {
                  const targetTrack = playingTrack ?? analyzedPool[0]?.track ?? null;
                  const nowSkip = targetTrack ? getSkipMetrics(targetTrack, historyStats) : null;
                  const nowMeta = targetTrack ? getTrackUserMeta(targetTrack, userMetaMap) : undefined;
                  const nowAudio = targetTrack ? audioCache[getTrackAudioKey(targetTrack)] : undefined;
                  const nowTags = targetTrack ? getTrackTags(targetTrack, mergedGenresMap, nowMeta) : [];
                  const nowMood =
                    targetTrack && nowSkip
                      ? estimateTrackMood(targetTrack, nowTags, nowSkip, {
                          audio: nowAudio,
                          userMeta: nowMeta,
                        })
                      : null;

                  const prevRefTrack =
                    prevPlayingTrack && prevPlayingTrack.uri !== targetTrack?.uri
                      ? prevPlayingTrack
                      : analyzedPool.find((x) => x.track.uri !== targetTrack?.uri)?.track ?? null;
                  const prevRefMood = prevRefTrack
                    ? estimateTrackMood(
                        prevRefTrack,
                        getTrackTags(
                          prevRefTrack,
                          mergedGenresMap,
                          getTrackUserMeta(prevRefTrack, userMetaMap)
                        ),
                        getSkipMetrics(prevRefTrack, historyStats),
                        {
                          audio: audioCache[getTrackAudioKey(prevRefTrack)],
                          userMeta: getTrackUserMeta(prevRefTrack, userMetaMap),
                        }
                      )
                    : null;

                  const tagOverlap =
                    selectedTags.length === 0 ||
                    (tagMatchMode === 'and'
                      ? selectedTags.every((t) => nowTags.includes(t))
                      : selectedTags.some((t) => nowTags.includes(t)));
                  const vibeGap =
                    nowMood && targetVibe === 'high' && nowMood.energy < 55
                      ? 'Hơi nhẹ so với Vibe Thiên Mạnh'
                      : nowMood && targetVibe === 'chill' && nowMood.energy > 58
                        ? 'Hơi mạnh so với Vibe Thiên Chill'
                        : !tagOverlap
                          ? 'Chưa khớp Tag đang lọc'
                          : null;

                  const duelPool = analyzedPool.length >= 2 ? analyzedPool : [];
                  const duelA = duelPool[duelPair[0] % Math.max(1, duelPool.length)];
                  const duelB = duelPool[duelPair[1] % Math.max(1, duelPool.length)];
                  const pickMixDuelPair = (preferCurrent = false) => {
                    if (duelPool.length < 2) return;
                    const cap = Math.min(duelPool.length, 60);
                    let a = Math.floor(Math.random() * cap);
                    if (preferCurrent && targetTrack) {
                      const idx = duelPool.findIndex((x) => x.track.uri === targetTrack.uri);
                      if (idx >= 0) a = idx;
                    }
                    let b = Math.floor(Math.random() * cap);
                    if (b === a) b = (a + 1) % duelPool.length;
                    setDuelPair([a, b]);
                  };

                  return (
                    <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 space-y-2 shrink-0">
                      {/* Compact Top Row (Full Mood Judge & Duel moved to Right Sidebar "Đang phát & Stat") */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {targetTrack && nowMood ? (
                          <div className="flex items-center gap-2 min-w-0">
                            {targetTrack.album?.images?.[0]?.url && (
                              <img
                                src={targetTrack.album.images[0].url}
                                alt={targetTrack.name}
                                className="w-6 h-6 rounded object-cover shrink-0"
                              />
                            )}
                            <span className="text-[10px] uppercase tracking-wider font-bold text-emerald-300 shrink-0">
                              Đang phát:
                            </span>
                            <span className="text-xs font-bold text-white truncate max-w-[180px]">
                              {targetTrack.name}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold shrink-0 ${
                                vibeGap
                                  ? 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                                  : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                              }`}
                            >
                              {vibeGap ? `⚠ ${vibeGap}` : '✓ Hợp Mix'}
                            </span>
                          </div>
                        ) : (
                          <div className="text-xs text-zinc-400">Chưa có bài đang phát</div>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5">
                          {duelPool.length >= 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                setJudgePanelMode((m) => (m === 'duel' ? 'compact' : 'duel'))
                              }
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                                judgePanelMode === 'duel'
                                  ? 'bg-cyan-400 text-black border-cyan-300'
                                  : 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border-cyan-500/30'
                              }`}
                            >
                              <Swords className="w-3 h-3" />
                              So sánh 2 bài ({duelCount})
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Expanded: "Nghĩ sao về bài này?" — Mood Calibration, Compare vs Prev Track & Recalculate */}
                      {judgePanelMode === 'now' && targetTrack && nowMood && (
                        <div className="pt-2 border-t border-white/10 space-y-2.5 text-xs">
                          {/* Reason & Mood Validity Check + Recalculate */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-[11px] text-zinc-300 flex flex-wrap items-center gap-1.5">
                              <span className="text-zinc-400">Lý do chấm:</span>
                              {(nowMood.reasons.length > 0 ? nowMood.reasons : ['Ước lượng mặc định']).map((r) => (
                                <span
                                  key={r}
                                  className="px-1.5 py-0.5 rounded bg-black/40 border border-white/10 text-[10px]"
                                >
                                  {r}
                                </span>
                              ))}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  saveTrackUserMeta(targetTrack, {
                                    manualEnergy: nowMood.energy,
                                    manualMood:
                                      nowMood.energy >= 68
                                        ? 'peak'
                                        : nowMood.energy >= 42
                                          ? 'mid'
                                          : 'chill',
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-[10px] font-bold border border-emerald-400/30 cursor-pointer"
                                title="Xác nhận Mood hiện tại là hợp lý và khóa lại"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Mood hợp lý (Khóa)
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  saveTrackUserMeta(targetTrack, {
                                    manualEnergy: null,
                                    manualMood: null,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-200 text-[10px] font-semibold cursor-pointer"
                                title="Xóa chỉnh tay để app tính lại từ đầu theo Genre/BPM/Audio"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Tính lại tự động
                              </button>
                              <button
                                type="button"
                                disabled={remeasuringNow}
                                onClick={async () => {
                                  setRemeasuringNow(true);
                                  await analyzeSingleTrackAudio(targetTrack).catch(() => null);
                                  setRemeasuringNow(false);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 text-[10px] font-bold border border-cyan-400/30 disabled:opacity-50 cursor-pointer"
                                title="Tải lại preview 30s để đo chính xác BPM & độ lớn dBFS"
                              >
                                <Waves className="w-3 h-3" />
                                {remeasuringNow ? 'Đang đo...' : 'Đo lại Sóng âm'}
                              </button>
                            </div>
                          </div>

                          {/* Read-only Visual Meter + Relative Nudges + Tier + Tag */}
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                              <span className="text-[10px] text-zinc-400 shrink-0">Độ mạnh:</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const v = Math.max(0, Math.round((nowMood.energy - 6) * 10) / 10);
                                  saveTrackUserMeta(targetTrack, {
                                    manualEnergy: v,
                                    manualMood: v >= 68 ? 'peak' : v >= 42 ? 'mid' : 'chill',
                                  });
                                }}
                                className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 text-[10px] font-bold cursor-pointer hover:bg-cyan-500/30"
                                title="Nhẹ hơn (-6)"
                              >
                                Nhẹ
                              </button>
                              <div
                                className="relative flex-1 h-2 rounded-full bg-black/55 border border-white/10 overflow-hidden"
                                title="Thanh Mood tham khảo — so sánh bằng bài trước hoặc nút Nhẹ / Mạnh"
                              >
                                <div
                                  className="h-full bg-gradient-to-r from-indigo-400 via-cyan-400 via-amber-400 to-rose-500 rounded-full transition-all"
                                  style={{ width: `${Math.max(2, Math.min(100, nowMood.energy))}%` }}
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const v = Math.min(100, Math.round((nowMood.energy + 6) * 10) / 10);
                                  saveTrackUserMeta(targetTrack, {
                                    manualEnergy: v,
                                    manualMood: v >= 68 ? 'peak' : v >= 42 ? 'mid' : 'chill',
                                  });
                                }}
                                className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 text-[10px] font-bold cursor-pointer hover:bg-rose-500/30"
                                title="Mạnh hơn (+6)"
                              >
                                Mạnh
                              </button>
                              <span className="text-xs font-mono font-bold text-amber-300 w-9 text-right">
                                {nowMood.energy}
                              </span>
                            </div>

                            <div className="flex items-center gap-1">
                              {(['S', 'A', 'B', 'C', 'D'] as TrackTier[]).map((tier) => (
                                <button
                                  key={tier}
                                  type="button"
                                  onClick={() => saveTrackUserMeta(targetTrack, { tier })}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-black cursor-pointer ${
                                    nowMeta?.tier === tier
                                      ? 'bg-amber-400 text-black'
                                      : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                                  }`}
                                >
                                  {tier}
                                </button>
                              ))}
                            </div>

                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                const t = nowTagInput.trim().toLowerCase();
                                if (!t) return;
                                const existing = nowMeta?.customTags ?? [];
                                if (!existing.includes(t)) {
                                  saveTrackUserMeta(targetTrack, { customTags: [...existing, t] });
                                }
                                setNowTagInput('');
                              }}
                              className="flex items-center gap-1"
                            >
                              <input
                                type="text"
                                value={nowTagInput}
                                onChange={(e) => setNowTagInput(e.target.value)}
                                placeholder="+ tag bài..."
                                className="w-24 bg-black/50 border border-white/10 rounded-md px-2 py-0.5 text-[10px] text-white focus:outline-none focus:border-white/30"
                              />
                            </form>
                          </div>

                          {/* Compare vs Previous Track */}
                          {prevRefTrack && prevRefMood && (
                            <div className="p-2 rounded-lg bg-black/30 border border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
                              <div className="text-[11px] text-zinc-300">
                                So với bài trước:{' '}
                                <span className="font-bold text-white">{prevRefTrack.name}</span>{' '}
                                <span className="text-cyan-300 font-mono">
                                  ({prevRefMood.energy}/100)
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1">
                                {[
                                  { label: 'Mạnh hơn hẳn', delta: 15, cls: 'bg-rose-500/20 text-rose-200 border-rose-400/35' },
                                  { label: 'Mạnh hơn', delta: 7, cls: 'bg-amber-500/20 text-amber-200 border-amber-400/35' },
                                  { label: 'Ngang lực', delta: 0, cls: 'bg-white/10 text-white border-white/20' },
                                  { label: 'Nhẹ hơn', delta: -7, cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/35' },
                                  { label: 'Nhẹ hơn hẳn', delta: -15, cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/35' },
                                ].map((opt) => (
                                  <button
                                    key={opt.label}
                                    type="button"
                                    onClick={() =>
                                      applyRelativeEnergyComparison(
                                        targetTrack,
                                        nowMood.energy,
                                        prevRefMood.energy,
                                        opt.delta
                                      )
                                    }
                                    className={`px-2 py-0.5 rounded-md border text-[10px] font-bold cursor-pointer hover:brightness-125 ${opt.cls}`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Expanded: Pairwise Intensity Duel right inside Mix Studio */}
                      {judgePanelMode === 'duel' && duelA && duelB && duelA.track.uri !== duelB.track.uri && (
                        <div className="pt-2 border-t border-white/10 space-y-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-cyan-300 flex items-center gap-1.5">
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                              So sánh Độ Mạnh 2 bài trong Mix để cân lại Mood Flow ({duelCount} lượt)
                            </span>
                            <div className="flex items-center gap-1.5">
                              {targetTrack && (
                                <button
                                  type="button"
                                  onClick={() => pickMixDuelPair(true)}
                                  className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 text-[10px] font-semibold cursor-pointer"
                                >
                                  Đưa bài đang phát vào
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => pickMixDuelPair(false)}
                                className="px-2 py-0.5 rounded-full bg-white/10 text-zinc-200 text-[10px] font-semibold cursor-pointer"
                              >
                                Đổi cặp khác
                              </button>
                            </div>
                          </div>

                          <div className="grid sm:grid-cols-2 gap-2">
                            {[
                              { tag: 'BÀI A', item: duelA, cls: 'border-cyan-400/35 bg-cyan-500/[0.06]' },
                              { tag: 'BÀI B', item: duelB, cls: 'border-rose-400/35 bg-rose-500/[0.06]' },
                            ].map(({ tag, item, cls }) => (
                              <div
                                key={tag}
                                className={`p-2 rounded-xl border ${cls} flex items-center gap-2.5`}
                              >
                                {item.track.album?.images?.[0]?.url && (
                                  <img
                                    src={item.track.album.images[0].url}
                                    alt={item.track.name}
                                    className="w-10 h-10 rounded-lg object-cover shrink-0"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="text-[10px] text-zinc-400 font-bold">
                                    {tag} • <span className="text-amber-300">E:{item.mood.energy}/100</span>
                                  </div>
                                  <div className="text-xs font-bold text-white truncate">
                                    {item.track.name}
                                  </div>
                                  <div className="text-[10px] text-zinc-400 truncate">
                                    {(item.track.artists ?? []).map((a) => a.name).join(', ')}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                            {[
                              { label: 'A mạnh hơn hẳn (+15)', delta: 15, cls: 'bg-rose-500/20 text-rose-200 border-rose-400/35' },
                              { label: 'A nhỉnh hơn (+7)', delta: 7, cls: 'bg-amber-500/20 text-amber-200 border-amber-400/35' },
                              { label: 'Ngang lực', delta: 0, cls: 'bg-white/10 text-white border-white/20' },
                              { label: 'A nhẹ hơn chút (-7)', delta: -7, cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/35' },
                              { label: 'A nhẹ hơn hẳn (-15)', delta: -15, cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/35' },
                            ].map((opt) => (
                              <button
                                key={opt.label}
                                type="button"
                                onClick={() => {
                                  applyRelativeEnergyComparison(
                                    duelA.track,
                                    duelA.mood.energy,
                                    duelB.mood.energy,
                                    opt.delta
                                  );
                                  setDuelCount((c) => c + 1);
                                  pickMixDuelPair(false);
                                }}
                                className={`py-1.5 px-2 rounded-lg border text-[10px] font-bold cursor-pointer hover:brightness-125 ${opt.cls}`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Smart Mood Fill Suggestions */}
                {fillSuggestionState.candidates.length > 0 && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 px-3 py-2 space-y-1.5 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] text-amber-200 font-semibold">
                        <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span>{fillSuggestionState.reason}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const toAdd = fillSuggestionState.candidates
                            .slice(0, 5)
                            .map((c) => c.track);
                          setManualFillTracks((prev) => {
                            const seen = new Set(prev.map((x) => x.uri));
                            return [...prev, ...toAdd.filter((x) => !seen.has(x.uri))];
                          });
                        }}
                        className="px-2.5 py-1 rounded-full bg-amber-400 text-black text-[10px] font-bold hover:brightness-110 cursor-pointer"
                      >
                        Auto-Fill +5 bài ({fillSuggestionState.needDirection === 'chill' ? 'Chill' : 'Mạnh'})
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {fillSuggestionState.candidates.slice(0, 6).map(({ track, mood }) => (
                        <button
                          key={track.uri}
                          type="button"
                          onClick={() => {
                            setManualFillTracks((prev) =>
                              prev.some((x) => x.uri === track.uri) ? prev : [...prev, track]
                            );
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/40 hover:bg-amber-400/20 border border-white/10 text-[10px] text-zinc-200 cursor-pointer"
                          title={`Bù bài ${track.name} (${mood.energy}/100) vào Mix`}
                        >
                          <Plus className="w-2.5 h-2.5 text-amber-300" />
                          <span className="truncate max-w-[140px]">{track.name}</span>
                          <span className="text-[9px] text-amber-300 font-bold">
                            E:{mood.energy}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Preview Tracklist */}
                <div className="flex-1 min-h-0 rounded-2xl bg-black/25 border border-white/[0.06] overflow-y-auto divide-y divide-white/[0.04]">
                  {mixStats.perTrack.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center p-6 text-xs text-zinc-400 space-y-1.5">
                      <Layers className="w-7 h-7 text-zinc-500" />
                      <div>
                        {rawCandidateTracks.flat.length > 0
                          ? 'Không có bài nào khớp đồng thời các Tag & ngưỡng Skip đang lọc.'
                          : 'Chọn ít nhất 1 nguồn bên trái (Liked Songs, Top Tracks hoặc Playlists)'}
                      </div>
                      {selectedTags.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTags([]);
                            setSkipCapPct(null);
                          }}
                          className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white text-[11px] cursor-pointer"
                        >
                          Đặt lại bộ lọc Tag & Skip
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                    {mixStats.perTrack.slice(0, previewLimit).map(({ track, skip, mood }, idx) => {
                      const isRowHovered = hoveredCurveIdx === idx;
                      const trackMetaKey = getTrackMetaKey(track);
                      const isEditingMood = editingMoodUri === trackMetaKey;
                      const userMeta = getTrackUserMeta(track, userMetaMap);
                      const moodBadgeClass =
                        mood.bucket === 'peak'
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/25'
                          : mood.bucket === 'chill'
                            ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25'
                            : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25';

                      return (
                        <div
                          key={`${track.uri}-${idx}`}
                          onMouseEnter={() => setHoveredCurveIdx(idx)}
                          onMouseLeave={() => setHoveredCurveIdx(null)}
                          className={`transition ${
                            isRowHovered ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="px-3 py-2 flex items-center gap-2 text-xs">
                          <span className="w-5 text-center text-[10px] text-zinc-500 tabular-nums shrink-0">
                            {idx + 1}
                          </span>
                          {track.album?.images?.[0]?.url && (
                            <img
                              src={track.album.images[0].url}
                              alt={track.name}
                              loading="lazy"
                              decoding="async"
                              className="w-8 h-8 rounded object-cover shrink-0"
                            />
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="font-semibold text-white truncate">{track.name}</div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] text-zinc-400 truncate max-w-[170px]">
                                {(track.artists ?? []).map((a) => a.name).join(', ')}
                              </span>
                              {mood.tags.slice(0, 3).map((tag) => {
                                const active = selectedTags.includes(tag);
                                return (
                                  <button
                                    key={tag}
                                    type="button"
                                    onClick={() => toggleTag(tag)}
                                    className={`px-1.5 py-0.2 rounded text-[9px] cursor-pointer ${
                                      active
                                        ? 'bg-purple-400 text-black font-bold'
                                        : 'bg-white/[0.06] hover:bg-purple-500/25 text-zinc-300'
                                    }`}
                                    title={`Bấm để lọc tag "${tag}"`}
                                  >
                                    {tag}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Mood Badge (click to edit Mood & personal tags inline) */}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMoodUri((cur) =>
                                cur === trackMetaKey ? null : trackMetaKey
                              );
                              setInlineTagInput('');
                            }}
                            className={`px-1.5 py-0.5 rounded-full border text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer hover:brightness-125 ${moodBadgeClass}`}
                            title={`${mood.isManual ? '★ Tự chỉnh • ' : 'Tương đối • '}${mood.label} (${mood.energy}/100)\n${mood.reasons.join(' • ')}\nBấm để chỉnh Mood / Tag ngay`}
                          >
                            {mood.bucket === 'peak' ? (
                              <Flame className="w-2.5 h-2.5" />
                            ) : mood.bucket === 'chill' ? (
                              <Moon className="w-2.5 h-2.5" />
                            ) : (
                              <Waves className="w-2.5 h-2.5" />
                            )}
                            {mood.isManual ? '★' : ''}
                            {mood.energy}
                          </button>

                          {/* Duration */}
                          <span className="text-[10px] text-zinc-400 tabular-nums shrink-0 w-9 text-right">
                            {formatMmSs(track.duration_ms)}
                          </span>

                          {/* Dual Skip Pill: All-Time & Recent 90d */}
                          <div
                            className="flex items-center gap-1 shrink-0"
                            title={`All-Time: ${
                              skip.allTimePct !== null
                                ? `${skip.allTimeSkipped}/${skip.allTimePlays} skip (${Math.round(skip.allTimePct)}%)`
                                : 'chưa có log'
                            } • 90 ngày gần đây: ${
                              skip.recentPct !== null
                                ? `${skip.recentSkipped}/${skip.recentPlays} skip (${Math.round(skip.recentPct)}%)`
                                : 'chưa nghe 90d qua'
                            }`}
                          >
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                                skip.allTimePct === null
                                  ? 'bg-white/[0.05] text-zinc-500'
                                  : skip.allTimePct < 15
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : skip.allTimePct < 30
                                      ? 'bg-amber-500/15 text-amber-300'
                                      : 'bg-rose-500/15 text-rose-300'
                              }`}
                            >
                              {skip.allTimePct !== null ? `AT ${Math.round(skip.allTimePct)}%` : 'Mới'}
                            </span>
                            {skip.recentPct !== null && (
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                                  skip.recentPct < 15
                                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                                    : skip.recentPct < 30
                                      ? 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                                      : 'bg-rose-500/20 text-rose-200 border border-rose-400/30'
                                }`}
                              >
                                90d {Math.round(skip.recentPct)}%
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExcludedUris((prev) => new Set(prev).add(track.uri))
                            }
                            className="p-1 rounded hover:bg-rose-500/20 text-zinc-500 hover:text-rose-300 cursor-pointer shrink-0"
                            title="Bỏ bài này khỏi bản Mix"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          </div>

                          {isEditingMood && (
                            <div className="px-3 pb-2.5 pt-1.5 bg-white/[0.04] border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-zinc-400 font-semibold">Chỉnh Mood:</span>
                                {(
                                  [
                                    { id: null, label: 'Tự động' },
                                    { id: 'peak', label: 'Cao trào' },
                                    { id: 'mid', label: 'Nhịp tươi' },
                                    { id: 'chill', label: 'Trầm lắng' },
                                  ] as const
                                ).map((opt) => {
                                  const active = (userMeta?.manualMood ?? null) === opt.id;
                                  return (
                                    <button
                                      key={String(opt.id)}
                                      type="button"
                                      onClick={() => {
                                        const nextMood = opt.id as ManualMoodBucket | null;
                                        const defaultE =
                                          nextMood === 'peak'
                                            ? 84
                                            : nextMood === 'mid'
                                              ? 54
                                              : nextMood === 'chill'
                                                ? 28
                                                : null;
                                        saveTrackUserMeta(track, {
                                          manualMood: nextMood,
                                          manualEnergy: defaultE,
                                        });
                                      }}
                                      className={`px-2 py-0.5 rounded-full font-semibold text-[10px] cursor-pointer ${
                                        active
                                          ? 'bg-[var(--accent-primary)] text-black'
                                          : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                                {userMeta?.manualMood && (
                                  <div
                                    className="flex items-center gap-1.5 ml-1"
                                    title="Mức Mood tham khảo"
                                  >
                                    <div className="relative w-20 h-1.5 rounded-full bg-black/55 border border-white/10 overflow-hidden">
                                      <div
                                        className="h-full bg-gradient-to-r from-indigo-400 via-cyan-400 via-amber-400 to-rose-500 rounded-full"
                                        style={{
                                          width: `${Math.max(2, Math.min(100, userMeta.manualEnergy ?? mood.energy))}%`,
                                        }}
                                      />
                                    </div>
                                    <span className="text-[10px] font-bold text-white tabular-nums w-6">
                                      {userMeta.manualEnergy ?? mood.energy}
                                    </span>
                                  </div>
                                )}
                              </div>

                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const t = inlineTagInput.trim().toLowerCase();
                                  if (!t) return;
                                  saveTrackUserMeta(track, {
                                    customTags: [...(userMeta?.customTags ?? []), t],
                                  });
                                  setInlineTagInput('');
                                }}
                                className="flex items-center gap-1"
                              >
                                <input
                                  type="text"
                                  value={inlineTagInput}
                                  onChange={(e) => setInlineTagInput(e.target.value)}
                                  placeholder="+ Tag cá nhân..."
                                  className="w-28 bg-black/50 border border-white/15 rounded-full px-2 py-0.5 text-[10px] text-white focus:border-purple-400 focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  disabled={!inlineTagInput.trim()}
                                  className="px-2 py-0.5 rounded-full bg-purple-400 text-black text-[10px] font-bold disabled:opacity-40 cursor-pointer"
                                >
                                  Thêm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingMoodUri(null)}
                                  className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                                  title="Đóng"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </form>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {mixStats.perTrack.length > previewLimit && (
                      <div className="px-3 py-2.5 flex items-center justify-between gap-2 text-[11px] text-zinc-400 bg-black/30">
                        <span>
                          Đang hiển thị {Math.min(previewLimit, mixStats.perTrack.length)} /{' '}
                          {mixStats.perTrack.length} bài trong Mix (tránh lag UI)
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewLimit((l) => l + 120)}
                            className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white font-semibold cursor-pointer"
                          >
                            +120 bài
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewLimit(mixStats.perTrack.length)}
                            className="px-2.5 py-1 rounded-full bg-[var(--accent-primary)]/20 text-[var(--accent-primary)] font-semibold cursor-pointer"
                          >
                            Hiện hết
                          </button>
                        </div>
                      </div>
                    )}
                    </>
                  )}
                </div>
              </div>
            </div>
            )}

            {/* Footer Actions */}
            <div className="px-5 py-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 bg-black/30 shrink-0">
              <div className="flex items-center gap-2">
                {showSaveInput ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newPlaylistName}
                      onChange={(e) => setNewPlaylistName(e.target.value)}
                      placeholder="Tên playlist mới..."
                      className="bg-black/60 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[var(--accent-primary)]"
                    />
                    <button
                      type="button"
                      disabled={Boolean(busyAction) || !newPlaylistName.trim() || activeExportTracks.length === 0}
                      onClick={() => void handleSaveNewPlaylist()}
                      className="px-3 py-1.5 rounded-lg bg-white text-black text-xs font-bold disabled:opacity-40 cursor-pointer"
                    >
                      Lưu
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSaveInput(false)}
                      className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={activeExportTracks.length === 0 || Boolean(busyAction)}
                    onClick={() => {
                      if (isStoryBuilderActive && !newPlaylistName.trim()) {
                        setNewPlaylistName(suggestStoryPlaylistName(storyBlueprint));
                      }
                      setShowSaveInput(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Lưu thành Playlist mới
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {busyAction && <span className="text-xs text-emerald-300 font-semibold">{busyAction}</span>}
                <div className="flex items-center gap-1 bg-white/5 border border-white/10 rounded-full px-2 py-1 text-[10px]">
                  <span className="text-zinc-400">Queue:</span>
                  {[100, 200, 0].map((lim) => (
                    <button
                      key={lim}
                      type="button"
                      onClick={() => setQueueBatchLimit(lim)}
                      className={`px-1.5 py-0.5 rounded-full font-bold cursor-pointer ${
                        queueBatchLimit === lim ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {lim === 0 ? 'Hết' : lim}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || activeExportTracks.length === 0}
                  onClick={() => void handleAddToQueue()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                  title="Thêm hàng loạt vào cuối Queue hiện tại"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  + Add to Queue ({queueBatchLimit === 0 ? activeExportTracks.length : Math.min(queueBatchLimit, activeExportTracks.length)})
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || activeExportTracks.length === 0}
                  onClick={() => void handlePlayNow()}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[var(--accent-primary)] text-black text-xs font-bold hover:brightness-110 disabled:opacity-40 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {isStoryBuilderActive ? 'Phát Câu chuyện ngay' : 'Phát Mix ngay'} ({activeExportTracks.length})
                </button>
              </div>
            </div>
    </div>
  );

  if (embedded) {
    return studioBody;
  }

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full flex items-center justify-center"
          >
            {studioBody}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
