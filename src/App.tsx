import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Disc3,
  ExternalLink,
  Heart,
  KeyRound,
  Layers,
  Library,
  ListMusic,
  ListPlus,
  LogOut,
  Minimize2,
  Minus,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  User as UserIcon,
  Users,
  Wand2,
  Waves,
  X,
} from 'lucide-react';
import type { ArtistStatEntry, HistoryStats, ScreenTimeStats, TrackStatEntry, YearlySummaryItem } from './types/history';
import type {
  SpotifyArtistItem,
  SpotifyPlaybackState,
  SpotifyPlaylistItem,
  SpotifyTrackItem,
  ThemeConfig,
  TimeRange,
} from './types/recap';
import type { AuthTokens, BuiltInPlayerStatus, SpotifyUser } from './types/spotify';
import {
  buildSpotifyAuthUrl,
  exchangeCodeForTokens,
  SPOTIFY_REDIRECT_URI,
} from './lib/spotifyAuth';
import {
  addSingleTrackToQueue,
  addTracksToPlaylist,
  controlPlayback,
  createPlaylist,
  fetchAllKnownArtistGenres,
  fetchArtistImage,
  fetchCurrentUser,
  fetchLikedSongs,
  fetchPlaybackState,
  fetchPlaylistTracks,
  fetchRecentlyPlayed,
  fetchSmartRecommendations,
  fetchTopArtists,
  fetchTopTracks,
  fetchUserPlaylists,
  getValidTokens,
  loadArtistGenreWeights,
  loadCachedArtistGenres,
  loadGenreAllocationMode,
  playTrackUris,
  queueTracksBatch,
  removeTrackFromPlaylist,
  reorderPlaylistTrack,
  saveArtistGenresOverride,
  saveBatchArtistGenresOverride,
  saveCachedArtistGenres,
  setBuiltInSpotifyDeviceId,
  transferPlaybackToDevice,
} from './lib/spotifyApi';
import {
  CANONICAL_GENRES,
  computeArtistGenreShares,
  normalizeGenreName,
} from './lib/genreOntology';
import { formatMinutes, formatRelativeDays, formatShortDate } from './lib/statFormat';
import { DataSyncPanel } from './components/DataSyncPanel';
import { PlayerBar } from './components/PlayerBar';
import { BarChartRace } from './components/BarChartRace';
import { StoryMode } from './components/StoryMode';
import { MiniMode } from './components/MiniMode';
import { THEME_PRESETS, ThemeSettingsPanel } from './components/ThemeSettingsPanel';
import { InspectorModal, type InspectorModalTarget } from './components/InspectorModal';
import { QueueMixerModal } from './components/QueueMixerModal';
import { TierListView } from './components/TierListView';
import { GenreManagerView } from './components/GenreManagerView';
import { LyricsView } from './components/LyricsView';
import {
  buildMoodCalibrationProfile,
  estimateTrackMood,
  findNearestCalibratedAnchors,
  getSkipMetrics,
  getTrackTags,
  setActiveMoodCalibration,
} from './lib/mixAnalysis';
import {
  buildEmotionCalibrationProfile,
  inferTrackStoryProfile,
  setActiveEmotionCalibration,
  STORY_EMOTION_OPTIONS,
  STORY_ROLE_OPTIONS,
} from './lib/storyBuilder';
import {
  analyzeSingleTrackAudio,
  getTrackAudioKey,
  useAudioAnalysisCache,
} from './lib/audioWaveform';
import {
  getTrackMetaKey,
  getTrackUserMeta,
  MOOD_COMPARE_REASONS,
  recordSmartRelativeMood,
  removeRelativeMoodNote,
  saveTrackUserMeta,
  useTrackUserMetaMap,
  type StoryEmotion,
  type StoryRole,
  type TrackTier,
} from './lib/userTrackMeta';

type ActiveView =
  | 'tracks'
  | 'artists'
  | 'playlists'
  | 'mixer'
  | 'tierlist'
  | 'genres'
  | 'story'
  | 'race'
  | 'data'
  | 'playlist'
  | 'themes';
type TrackSortKey = 'rank' | 'title' | 'plays' | 'minutes' | 'first' | 'last' | 'duration';
type ArtistSortKey = 'rank' | 'name' | 'tracksCount' | 'minutes' | 'first' | 'last';

const RANGE_LABELS: Record<TimeRange, string> = {
  short_term: '4 Tuần',
  medium_term: '6 Tháng',
  long_term: '1 Năm',
  all_time: 'Lifetime',
};

const LIKED_PLAYLIST_ID = '__liked_songs__';
const PINNED_PLAYLISTS_KEY = 'spotify_recap_pinned_playlists';
const LIKED_CACHE_KEY = 'spotify_recap_liked_cache';
const PLAYLIST_SNAPSHOT_KEY = 'spotify_recap_playlist_snapshots';

function formatHoursConsistent(ms: number | undefined | null): string {
  if (!ms || ms <= 0) return '0.0 giờ';
  return `${(ms / 3_600_000).toFixed(1)} giờ`;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function formatTrackDuration(ms: number): string {
  const sec = Math.floor(ms / 1000);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

export function App() {
  const [clientId, setClientId] = useState('');
  const [tokens, setTokens] = useState<AuthTokens | null>(null);
  const [user, setUser] = useState<SpotifyUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  // Navigation & Recap state
  const [view, setView] = useState<ActiveView>('tracks');
  const [timeRange, setTimeRange] = useState<TimeRange>('short_term');
  const [searchQuery, setSearchQuery] = useState('');
  const [topTracks, setTopTracks] = useState<SpotifyTrackItem[]>([]);
  const [topArtists, setTopArtists] = useState<SpotifyArtistItem[]>([]);
  const [playlists, setPlaylists] = useState<SpotifyPlaylistItem[]>([]);
  const [historyStats, setHistoryStats] = useState<HistoryStats | null>(null);
  const [playback, setPlayback] = useState<SpotifyPlaybackState | null>(null);
  const [builtInPlayer, setBuiltInPlayer] = useState<BuiltInPlayerStatus>({
    status: 'idle',
    deviceId: null,
  });

  useEffect(() => {
    const off = window.spotifyBridge?.onBuiltInPlayerStatus?.((st) => {
      setBuiltInPlayer(st);
      setBuiltInSpotifyDeviceId(st.status === 'ready' ? st.deviceId : null);
    });
    return () => {
      off?.();
    };
  }, []);

  useEffect(() => {
    const accessToken = tokens?.access_token;
    if (!accessToken) {
      setBuiltInPlayer({ status: 'idle', deviceId: null });
      setBuiltInSpotifyDeviceId(null);
      return;
    }
    if (tokens.scope && !tokens.scope.split(/\s+/).includes('streaming')) {
      setBuiltInPlayer({
        status: 'needs_reauth',
        deviceId: null,
        message: 'Cần đăng nhập lại 1 lần để bật quyền phát nhạc trực tiếp trong app.',
      });
      setBuiltInSpotifyDeviceId(null);
      return;
    }
    void window.spotifyBridge?.initBuiltInPlayer?.(accessToken).then((st) => {
      if (st) {
        setBuiltInPlayer(st);
        setBuiltInSpotifyDeviceId(st.status === 'ready' ? st.deviceId : null);
      }
    });
  }, [tokens?.access_token, tokens?.scope]);
  const [selectedArtist, setSelectedArtist] = useState<SpotifyArtistItem | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<SpotifyTrackItem | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [miniMode, setMiniMode] = useState(false);
  const [lastAutoSyncAt, setLastAutoSyncAt] = useState<string | null>(null);
  const [autoSyncing, setAutoSyncing] = useState(false);
  const [artistGenresMap, setArtistGenresMap] = useState<Record<string, string[]>>(() =>
    loadCachedArtistGenres()
  );
  const audioCache = useAudioAnalysisCache();
  const userMetaMap = useTrackUserMetaMap();
  const [artistImagesCache, setArtistImagesCache] = useState<Record<string, string>>({});
  const [modalTarget, setModalTarget] = useState<InspectorModalTarget>(null);
  const [queueMixerOpen, setQueueMixerOpen] = useState(false);

  // Right-sidebar Now-Playing Mood Judge & Comparison state
  const [prevPlayingTrack, setPrevPlayingTrack] = useState<SpotifyTrackItem | null>(null);
  const lastPlayingTrackRef = useRef<SpotifyTrackItem | null>(null);
  const [nowJudgePanel, setNowJudgePanel] = useState<'none' | 'mood' | 'duel'>('mood');
  const [remeasuringNow, setRemeasuringNow] = useState(false);
  const [nowTagInput, setNowTagInput] = useState('');
  const [nowCompareReason, setNowCompareReason] = useState<string | null>(null);
  const [nowCompareToast, setNowCompareToast] = useState<string | null>(null);
  const [nowScanningGenres, setNowScanningGenres] = useState(false);
  const [nowOnlineGenres, setNowOnlineGenres] = useState<Record<string, string[]>>({});
  const [sidebarDuelPair, setSidebarDuelPair] = useState<[number, number]>([0, 1]);
  const [sidebarDuelCount, setSidebarDuelCount] = useState(0);
  const [trackRenderLimit, setTrackRenderLimit] = useState(100);

  useEffect(() => {
    const cur = playback?.item ?? selectedTrack ?? null;
    if (
      lastPlayingTrackRef.current &&
      cur?.uri &&
      lastPlayingTrackRef.current.uri !== cur.uri
    ) {
      setPrevPlayingTrack(lastPlayingTrackRef.current);
    }
    if (cur) {
      lastPlayingTrackRef.current = cur;
    }
  }, [playback?.item, selectedTrack]);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState<'now' | 'lyrics'>('now');
  const [playlistSearch, setPlaylistSearch] = useState('');
  const [playlistSortBy, setPlaylistSortBy] = useState<'default' | 'name' | 'tracks' | 'owner'>('default');
  const [playlistOrder, setPlaylistOrder] = useState<'asc' | 'desc'>('asc');
  const [trackRankMetric, setTrackRankMetric] = useState<'minutes' | 'plays'>('minutes');
  const [artistRankMetric, setArtistRankMetric] = useState<'minutes' | 'tracksCount'>('minutes');
  const [rankHistoryMode, setRankHistoryMode] = useState<'years' | 'periods'>('years');
  const [selectedTopYear, setSelectedTopYear] = useState<string>('all');
  const [yearlyOverview, setYearlyOverview] = useState<YearlySummaryItem[]>([]);
  const [periodScreenTime, setPeriodScreenTime] = useState<ScreenTimeStats | null>(null);
  const [playlistYearly, setPlaylistYearly] = useState<{
    totalPlays: number;
    totalMsPlayed: number;
    years: Array<{
      year: string;
      plays: number;
      msPlayed: number;
      deltaPercentFromPrevYear: number | null;
    }>;
  } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const tokensRef = useRef<AuthTokens | null>(null);
  tokensRef.current = tokens;

  // Sorting state (Tracks & Artists)
  const [trackSort, setTrackSort] = useState<{ key: TrackSortKey; dir: 'asc' | 'desc' }>({
    key: 'rank',
    dir: 'asc',
  });
  const [artistSort, setArtistSort] = useState<{ key: ArtistSortKey; dir: 'asc' | 'desc' }>({
    key: 'rank',
    dir: 'asc',
  });
  const [artistLayout, setArtistLayout] = useState<'table' | 'grid'>('table');

  // Phase 4: Playlist view, Liked Songs, Pinned lists, Range selection & Recommend
  const [selectedPlaylist, setSelectedPlaylist] = useState<SpotifyPlaylistItem | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<SpotifyTrackItem[]>([]);
  const [likedTracks, setLikedTracks] = useState<SpotifyTrackItem[]>(() => {
    try {
      const raw = localStorage.getItem(LIKED_CACHE_KEY);
      return raw ? (JSON.parse(raw) as SpotifyTrackItem[]) : [];
    } catch {
      return [];
    }
  });
  const [likedLoading, setLikedLoading] = useState(false);
  const [pinnedPlaylistIds, setPinnedPlaylistIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(PINNED_PLAYLISTS_KEY);
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set([LIKED_PLAYLIST_ID]);
    } catch {
      return new Set([LIKED_PLAYLIST_ID]);
    }
  });
  const [playlistDiff, setPlaylistDiff] = useState<{
    addedSinceLast: number;
    removedSinceLast: number;
    prevTs: number | null;
    sessionAdded: number;
    sessionRemoved: number;
  } | null>(null);
  const [playlistGraphMetric, setPlaylistGraphMetric] = useState<'hours' | 'plays' | 'added'>('hours');
  const [recommendedTracks, setRecommendedTracks] = useState<SpotifyTrackItem[]>([]);
  const [recLoading, setRecLoading] = useState(false);
  const [selectedUris, setSelectedUris] = useState<Set<string>>(new Set());
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [bulkShuffle, setBulkShuffle] = useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = useState('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const lastCheckedIdxRef = useRef<number | null>(null);

  // Phase 5: Theme & Custom CSS
  const [theme, setTheme] = useState<ThemeConfig>({ presetId: 'recap-pink', customCss: '' });

  // Learn personal Mood & Emotion calibration offsets from manually calibrated tracks and apply to the whole library
  const moodCalibration = useMemo(() => {
    const libraryTracks = [...topTracks, ...likedTracks, ...playlistTracks];
    const profile = buildMoodCalibrationProfile(
      libraryTracks,
      artistGenresMap,
      historyStats,
      audioCache,
      userMetaMap,
      getTrackUserMeta,
      getTrackAudioKey
    );
    setActiveMoodCalibration(profile);
    const emoProfile = buildEmotionCalibrationProfile(
      libraryTracks,
      artistGenresMap,
      userMetaMap
    );
    setActiveEmotionCalibration(emoProfile);
    return profile;
  }, [topTracks, likedTracks, playlistTracks, artistGenresMap, historyStats, audioCache, userMetaMap]);

  // Apply Theme Presets + Custom CSS live
  useEffect(() => {
    const preset = THEME_PRESETS.find((p) => p.id === theme.presetId) ?? THEME_PRESETS[0];
    const root = document.documentElement;
    root.dataset.theme = preset.id;
    for (const [k, v] of Object.entries(preset.vars)) {
      root.style.setProperty(k, v);
    }

    let styleEl = document.getElementById('custom-user-css') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'custom-user-css';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = theme.customCss || '';
  }, [theme]);

  useEffect(() => {
    async function bootstrap() {
      try {
        if (!window.spotifyBridge) {
          setError('Không tìm thấy Electron Bridge. Hãy chạy app qua `npm run dev`.');
          setLoading(false);
          return;
        }

        const [config, savedTokens, savedTheme] = await Promise.all([
          window.spotifyBridge.getConfig(),
          window.spotifyBridge.getTokens(),
          window.spotifyBridge.getThemeConfig?.().catch(() => null) ?? Promise.resolve(null),
        ]);

        if (savedTheme) setTheme(savedTheme);
        if (config.clientId) setClientId(config.clientId);

        if (config.clientId && savedTokens) {
          const valid = await getValidTokens(config.clientId, savedTokens);
          if (valid) {
            const { user: profile, tokens: refreshed } = await fetchCurrentUser(
              config.clientId,
              valid
            );
            setTokens(refreshed);
            setUser(profile);
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Lỗi khởi tạo ứng dụng');
      } finally {
        setLoading(false);
      }
    }

    void bootstrap();
  }, []);

  // Load Top Tracks, Top Artists, Playlists, and History Stats
  useEffect(() => {
    if (!clientId || !tokens || !user) return;
    let cancelled = false;

    async function loadRecapData() {
      setDataLoading(true);
      try {
        const apiRange = timeRange === 'all_time' ? 'long_term' : timeRange;
        const [tracksRes, artistsRes, playlistsRes, localHist, recentRes] = await Promise.all([
          fetchTopTracks(clientId, tokens!, apiRange, 50),
          fetchTopArtists(clientId, tokens!, apiRange, 50),
          fetchUserPlaylists(clientId, tokens!, 50),
          window.spotifyBridge?.loadHistory(),
          fetchRecentlyPlayed(clientId, tokens!, 50).catch(() => null),
        ]);

        if (cancelled) return;
        setTopTracks(tracksRes.items);
        setTopArtists(artistsRes.items);
        let resolvedPlaylists = playlistsRes.items;
        try {
          const cachedRaw = localStorage.getItem('spotify_recap_playlists_cache');
          const cached: SpotifyPlaylistItem[] = cachedRaw ? JSON.parse(cachedRaw) : [];
          if (resolvedPlaylists.length > 0 && resolvedPlaylists.length >= cached.length) {
            localStorage.setItem('spotify_recap_playlists_cache', JSON.stringify(resolvedPlaylists));
          } else if (cached.length > resolvedPlaylists.length) {
            resolvedPlaylists = cached;
          }
        } catch {
          // ignore storage errors
        }
        setPlaylists(resolvedPlaylists);
        if (resolvedPlaylists[0] && !targetPlaylistId) {
          setTargetPlaylistId(resolvedPlaylists[0].id);
        }
        if (artistsRes.items[0] && !selectedArtist) setSelectedArtist(artistsRes.items[0]);
        if (tracksRes.items[0] && !selectedTrack) setSelectedTrack(tracksRes.items[0]);

        let resolvedStats = localHist?.stats ?? null;
        if (recentRes && window.spotifyBridge) {
          const merged = await window.spotifyBridge.appendRecentHistory(recentRes.records);
          resolvedStats = merged.stats;
          if (!cancelled) setHistoryStats(merged.stats);
        } else if (localHist) {
          setHistoryStats(localHist.stats);
        }
        setTokens(artistsRes.tokens);

        // Background enrichment of artist -> genres (Spotify API + public iTunes Artist Search fallback)
        const trackArtists = tracksRes.items.flatMap((t) => t.artists ?? []);
        const localNames = (resolvedStats?.topArtists ?? []).slice(0, 35).map((a) => a.name);
        const allCandidateNames = Array.from(
          new Set([
            ...artistsRes.items.map((a) => a.name),
            ...trackArtists.map((a) => a.name),
            ...localNames,
          ])
        );

        void (async () => {
          try {
            const { genresMap: spMap } = await fetchAllKnownArtistGenres(
              clientId,
              artistsRes.tokens,
              [...artistsRes.items, ...trackArtists],
              localNames
            );
            const mergedMap: Record<string, string[]> = { ...spMap };
            const missingNames = allCandidateNames.filter((n) => !(mergedMap[n.toLowerCase()]?.length));
            if (missingNames.length > 0 && window.spotifyBridge?.enrichArtistGenres) {
              const publicMap = await window.spotifyBridge.enrichArtistGenres(missingNames);
              for (const [k, v] of Object.entries(publicMap)) {
                if (!(mergedMap[k]?.length) && Array.isArray(v) && v.length > 0) {
                  mergedMap[k] = v;
                }
              }
            }
            saveCachedArtistGenres(mergedMap);
            if (!cancelled) setArtistGenresMap(mergedMap);
          } catch {
            // Keep existing cached genres
          }
        })();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Không tải được dữ liệu Spotify');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    void loadRecapData();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, timeRange]);

  // Poll playback state every 3s (skip unnecessary React re-renders if track/status didn't meaningfully change)
  useEffect(() => {
    if (!clientId || !tokens || !user) return;
    let active = true;

    async function poll() {
      const currentTokens = tokensRef.current;
      if (!currentTokens) return;
      try {
        const { state } = await fetchPlaybackState(clientId, currentTokens);
        if (!active) return;
        setPlayback((prev) => {
          if (
            prev?.item?.id === state?.item?.id &&
            prev?.is_playing === state?.is_playing &&
            prev?.device?.id === state?.device?.id &&
            Math.abs((prev?.progress_ms ?? 0) - (state?.progress_ms ?? 0)) < 6000
          ) {
            return prev;
          }
          return state;
        });
      } catch {
        // Ignore when no active Spotify device
      }
    }

    void poll();
    const id = setInterval(() => void poll(), 3000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [clientId, Boolean(tokens), user?.id]);

  // Background 15-minute Auto-Sync & System Tray manual sync trigger (captures mobile & web plays)
  const runBackgroundSync = useCallback(
    async (showToast = false) => {
      const currentTokens = tokensRef.current;
      if (!clientId || !currentTokens || !user || !window.spotifyBridge) return;
      setAutoSyncing(true);
      try {
        const res = await fetchRecentlyPlayed(clientId, currentTokens, 50);
        setTokens(res.tokens);
        const merged = await window.spotifyBridge.appendRecentHistory(res.records);
        setHistoryStats(merged.stats);
        setLastAutoSyncAt(new Date().toISOString());
        if (showToast) {
          setNotice(
            merged.added > 0
              ? `Auto-Sync hoàn tất: +${merged.added} lượt nghe mới (gồm cả thiết bị khác).`
              : 'Auto-Sync hoàn tất: không có bài mới.'
          );
          setTimeout(() => setNotice(null), 3500);
        }
      } catch {
        // Silent in background unless triggered manually
      } finally {
        setAutoSyncing(false);
      }
    },
    [clientId, user]
  );

  useEffect(() => {
    if (!clientId || !tokens || !user) return;
    setLastAutoSyncAt((prev) => prev ?? new Date().toISOString());
    const intervalId = setInterval(() => {
      void runBackgroundSync(false);
    }, 15 * 60_000);

    const unsubscribeTray = window.spotifyBridge?.onTraySyncNow(() => {
      void runBackgroundSync(true);
    });

    return () => {
      clearInterval(intervalId);
      unsubscribeTray?.();
    };
  }, [clientId, Boolean(tokens), user?.id, runBackgroundSync]);

  const getTrackLocalStat = useCallback(
    (track: SpotifyTrackItem): TrackStatEntry | undefined => {
      if (!historyStats?.trackStatsByKey) return undefined;
      const byUri = historyStats.trackStatsByKey[track.uri];
      if (byUri) return byUri;
      const artistStr = (track.artists ?? []).map((a) => a.name).join(', ').toLowerCase();
      return historyStats.trackStatsByKey[`${track.name.toLowerCase()}::${artistStr}`];
    },
    [historyStats]
  );

  const getArtistLocalStat = useCallback(
    (artistName: string): ArtistStatEntry | undefined => {
      return historyStats?.artistStatsByName?.[artistName.toLowerCase()];
    },
    [historyStats]
  );

  const handlePlayTracks = useCallback(
    async (uris: string[]) => {
      if (!tokens || uris.length === 0) return;
      try {
        setError(null);
        const updated = await playTrackUris(clientId, tokens, uris);
        setTokens(updated);
        setTimeout(async () => {
          const { state } = await fetchPlaybackState(clientId, updated);
          setPlayback(state);
        }, 450);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Chưa có thiết bị Spotify nào đang mở.'
        );
      }
    },
    [clientId, tokens]
  );

  function togglePinPlaylist(id: string) {
    setPinnedPlaylistIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(PINNED_PLAYLISTS_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  function recordPlaylistSnapshot(playlistId: string, items: SpotifyTrackItem[]) {
    const currentUris = items.map((t) => t.uri).filter(Boolean);
    let diff = {
      addedSinceLast: 0,
      removedSinceLast: 0,
      prevTs: null as number | null,
      sessionAdded: 0,
      sessionRemoved: 0,
    };
    try {
      const raw = localStorage.getItem(PLAYLIST_SNAPSHOT_KEY);
      const map: Record<string, { ts: number; uris: string[] }> = raw ? JSON.parse(raw) : {};
      const prev = map[playlistId];
      if (prev && Array.isArray(prev.uris)) {
        const prevSet = new Set(prev.uris);
        const curSet = new Set(currentUris);
        let addedSinceLast = 0;
        let removedSinceLast = 0;
        for (const u of curSet) if (!prevSet.has(u)) addedSinceLast += 1;
        for (const u of prevSet) if (!curSet.has(u)) removedSinceLast += 1;
        diff = {
          addedSinceLast,
          removedSinceLast,
          prevTs: prev.ts,
          sessionAdded: 0,
          sessionRemoved: 0,
        };
      }
      map[playlistId] = { ts: Date.now(), uris: currentUris };
      localStorage.setItem(PLAYLIST_SNAPSHOT_KEY, JSON.stringify(map));
    } catch {
      // ignore storage errors
    }
    setPlaylistDiff(diff);
  }

  const loadLikedSongs = useCallback(
    async (forceRefresh = false): Promise<SpotifyTrackItem[]> => {
      if (!forceRefresh && likedTracks.length > 0) return likedTracks;
      if (!tokens) return likedTracks;
      setLikedLoading(true);
      try {
        const res = await fetchLikedSongs(clientId, tokens, (loaded, total) => {
          setNotice(`Đang tải Liked Songs (${loaded}/${total || '?'})...`);
        });
        setTokens(res.tokens);
        setLikedTracks(res.items);
        try {
          localStorage.setItem(LIKED_CACHE_KEY, JSON.stringify(res.items));
        } catch {
          // cache best effort
        }
        setNotice(null);
        return res.items;
      } catch (err) {
        setNotice(null);
        throw err;
      } finally {
        setLikedLoading(false);
      }
    },
    [clientId, tokens, likedTracks]
  );

  async function handleOpenLikedSongs(forceRefresh = false) {
    if (!tokens) return;
    const syntheticLiked: SpotifyPlaylistItem = {
      id: LIKED_PLAYLIST_ID,
      uri: 'spotify:collection:tracks',
      name: 'Liked Songs (Đã thích)',
      description: 'Toàn bộ bài hát bạn đã thả tim trên Spotify',
      images: [],
      tracks: { total: likedTracks.length },
      owner: { id: user?.id ?? '', display_name: user?.display_name ?? 'Bạn' },
    };
    setSelectedPlaylist(syntheticLiked);
    setRecommendedTracks([]);
    setPlaylistYearly(null);
    setSelectedUris(new Set());
    lastCheckedIdxRef.current = null;
    setView('playlist');

    if (!forceRefresh && likedTracks.length > 0) {
      setPlaylistTracks(likedTracks);
      recordPlaylistSnapshot(LIKED_PLAYLIST_ID, likedTracks);
      if (window.spotifyBridge?.getPlaylistYearly) {
        window.spotifyBridge
          .getPlaylistYearly(likedTracks.map((t) => t.uri))
          .then((res) => setPlaylistYearly(res))
          .catch(() => {});
      }
      return;
    }

    setDataLoading(true);
    try {
      const items = await loadLikedSongs(true);
      setPlaylistTracks(items);
      setSelectedPlaylist({
        ...syntheticLiked,
        tracks: { total: items.length },
      });
      recordPlaylistSnapshot(LIKED_PLAYLIST_ID, items);
      if (items.length > 0 && window.spotifyBridge?.getPlaylistYearly) {
        window.spotifyBridge
          .getPlaylistYearly(items.map((t) => t.uri))
          .then((res) => setPlaylistYearly(res))
          .catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được Liked Songs');
    } finally {
      setDataLoading(false);
    }
  }

  async function handleOpenPlaylist(pl: SpotifyPlaylistItem) {
    if (pl.id === LIKED_PLAYLIST_ID) {
      await handleOpenLikedSongs(false);
      return;
    }
    if (!tokens) return;
    setSelectedPlaylist(pl);
    setRecommendedTracks([]);
    setPlaylistYearly(null);
    setPlaylistDiff(null);
    setSelectedUris(new Set());
    lastCheckedIdxRef.current = null;
    setView('playlist');
    setDataLoading(true);
    try {
      const { items, tokens: updated } = await fetchPlaylistTracks(clientId, tokens, pl.id);
      setPlaylistTracks(items);
      setTokens(updated);
      recordPlaylistSnapshot(pl.id, items);
      if (items.length > 0 && window.spotifyBridge?.getPlaylistYearly) {
        window.spotifyBridge
          .getPlaylistYearly(items.map((t) => t.uri))
          .then((res) => setPlaylistYearly(res))
          .catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được bài hát trong playlist');
    } finally {
      setDataLoading(false);
    }
  }

  async function handleAddSingleToQueue(track: SpotifyTrackItem) {
    if (!tokens) return;
    try {
      setError(null);
      const updated = await addSingleTrackToQueue(clientId, tokens, track.uri);
      setTokens(updated);
      setNotice(`Đã thêm "${track.name}" vào hàng đợi phát!`);
      setTimeout(() => setNotice(null), 2500);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thêm được vào Queue (cần mở Spotify trên 1 thiết bị trước).'
      );
    }
  }

  async function handleRemovePlaylistTrack(track: SpotifyTrackItem) {
    if (!tokens || !selectedPlaylist) return;
    try {
      setError(null);
      const updated = await removeTrackFromPlaylist(
        clientId,
        tokens,
        selectedPlaylist.id,
        track.uri
      );
      setTokens(updated);
      setPlaylistTracks((prev) => {
        const next = prev.filter((t) => t.uri !== track.uri);
        return next;
      });
      setPlaylistDiff((prev) =>
        prev ? { ...prev, sessionRemoved: prev.sessionRemoved + 1 } : prev
      );
      setNotice(`Đã xóa "${track.name}" khỏi ${selectedPlaylist.name}`);
      setTimeout(() => setNotice(null), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xóa được bài khỏi playlist');
    }
  }

  async function handleReorderPlaylistTrack(index: number, direction: 'up' | 'down') {
    if (!tokens || !selectedPlaylist) return;
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= playlistTracks.length) return;
    const insertBefore = direction === 'up' ? index - 1 : index + 2;

    try {
      setError(null);
      const updated = await reorderPlaylistTrack(
        clientId,
        tokens,
        selectedPlaylist.id,
        index,
        insertBefore
      );
      setTokens(updated);
      setPlaylistTracks((prev) => {
        const next = prev.slice();
        const [moved] = next.splice(index, 1);
        next.splice(targetIdx, 0, moved);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đổi được vị trí bài hát');
    }
  }

  async function handleRecommendFromList(seedTracks: SpotifyTrackItem[]) {
    if (!tokens || seedTracks.length === 0) return;
    setRecLoading(true);
    setError(null);
    try {
      const exclude = new Set(seedTracks.map((t) => t.uri));
      const { items, tokens: updated } = await fetchSmartRecommendations(
        clientId,
        tokens,
        seedTracks,
        exclude
      );
      setRecommendedTracks(items);
      setTokens(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gợi ý được nhạc');
    } finally {
      setRecLoading(false);
    }
  }

  function toggleSelectUri(uri: string, rowIdx?: number, shiftKey = false) {
    if (
      shiftKey &&
      typeof rowIdx === 'number' &&
      lastCheckedIdxRef.current !== null &&
      (view === 'tracks' || view === 'playlist')
    ) {
      const lo = Math.min(lastCheckedIdxRef.current, rowIdx);
      const hi = Math.max(lastCheckedIdxRef.current, rowIdx);
      setSelectedUris((prev) => {
        const next = new Set(prev);
        for (let i = lo; i <= hi && i < displayedTracks.length; i++) {
          if (displayedTracks[i]?.track?.uri) next.add(displayedTracks[i].track.uri);
        }
        return next;
      });
      lastCheckedIdxRef.current = rowIdx;
      return;
    }

    if (typeof rowIdx === 'number') lastCheckedIdxRef.current = rowIdx;
    setSelectedUris((prev) => {
      const next = new Set(prev);
      if (next.has(uri)) next.delete(uri);
      else next.add(uri);
      return next;
    });
  }

  function handleSelectRange() {
    const total = displayedTracks.length;
    if (total === 0) return;
    const fromNum = Math.max(1, Number(rangeFrom) || 1);
    const toNum = Math.min(total, Number(rangeTo) || total);
    const lo = Math.min(fromNum, toNum) - 1;
    const hi = Math.max(fromNum, toNum) - 1;
    setSelectedUris((prev) => {
      const next = new Set(prev);
      for (let i = lo; i <= hi; i++) {
        if (displayedTracks[i]?.track?.uri) next.add(displayedTracks[i].track.uri);
      }
      return next;
    });
    setNotice(`Đã chọn dải bài #${lo + 1} → #${hi + 1} (${hi - lo + 1} bài).`);
    setTimeout(() => setNotice(null), 2200);
  }

  function getSelectedOrderedUris(): string[] {
    const ordered = displayedTracks
      .map((r) => r.track.uri)
      .filter((u) => selectedUris.has(u));
    const extras = Array.from(selectedUris).filter((u) => !ordered.includes(u));
    const list = [...ordered, ...extras];
    if (bulkShuffle) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    return list;
  }

  async function handleBulkPlayNow() {
    const list = getSelectedOrderedUris().slice(0, 500);
    if (list.length === 0) return;
    await handlePlayTracks(list);
    setNotice(
      `Đang phát ${list.length} bài đã chọn${bulkShuffle ? ' (đã xáo trộn Shuffle)' : ''}!`
    );
    setTimeout(() => setNotice(null), 3000);
  }

  async function handleBulkAddToQueue() {
    if (!tokens || selectedUris.size === 0) return;
    const list = getSelectedOrderedUris();
    setBulkBusy(true);
    setError(null);
    try {
      const res = await queueTracksBatch(clientId, tokens, list, (done, total) => {
        setNotice(`Đang thêm vào Queue (${done}/${total})...`);
      });
      setTokens(res.tokens);
      setNotice(
        `Đã thêm ${res.queued} bài vào Queue${bulkShuffle ? ' (đã Shuffle)' : ''}!`
      );
      setTimeout(() => setNotice(null), 3200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi thêm hàng loạt vào Queue');
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleQueueTrack(uri: string, trackName?: string) {
    const curTokens = tokensRef.current ?? tokens;
    if (!curTokens) return;
    setError(null);
    try {
      const res = await queueTracksBatch(clientId, curTokens, [uri]);
      setTokens(res.tokens);
      setNotice(`Đã thêm "${trackName ?? 'bài hát'}" vào Queue!`);
      setTimeout(() => setNotice(null), 2800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi thêm bài vào Queue');
    }
  }

  async function handleBulkAddExisting() {
    if (!tokens || !targetPlaylistId || selectedUris.size === 0) return;
    setBulkBusy(true);
    try {
      const updated = await addTracksToPlaylist(
        clientId,
        tokens,
        targetPlaylistId,
        Array.from(selectedUris)
      );
      setTokens(updated);
      setNotice(`Đã thêm ${selectedUris.size} bài vào playlist!`);
      setSelectedUris(new Set());
      setTimeout(() => setNotice(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi thêm bài vào playlist');
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkCreatePlaylist() {
    if (!tokens || !user || !newPlaylistName.trim() || selectedUris.size === 0) return;
    setBulkBusy(true);
    try {
      const { playlist, tokens: t1 } = await createPlaylist(
        clientId,
        tokens,
        user.id,
        newPlaylistName.trim()
      );
      const t2 = await addTracksToPlaylist(
        clientId,
        t1,
        playlist.id,
        Array.from(selectedUris)
      );
      setTokens(t2);
      setPlaylists((prev) => [playlist, ...prev]);
      setTargetPlaylistId(playlist.id);
      setNewPlaylistName('');
      setNotice(`Đã tạo playlist "${playlist.name}" với ${selectedUris.size} bài!`);
      setSelectedUris(new Set());
      setTimeout(() => setNotice(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo playlist mới');
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleCopyRedirectUri() {
    await navigator.clipboard.writeText(SPOTIFY_REDIRECT_URI);
    setCopiedUri(true);
    setTimeout(() => setCopiedUri(false), 1800);
  }

  async function handleConnectSpotify() {
    const trimmedId = clientId.trim();
    if (!trimmedId) {
      setError('Vui lòng nhập Spotify Client ID trước khi đăng nhập.');
      return;
    }
    if (!window.spotifyBridge) return;

    setError(null);
    setAuthLoading(true);
    try {
      await window.spotifyBridge.saveConfig({ clientId: trimmedId });
      const { authUrl, codeVerifier, state } = await buildSpotifyAuthUrl(trimmedId);
      const callback = await window.spotifyBridge.startOAuth(authUrl);

      if (callback.error) {
        throw new Error(`Spotify từ chối xác thực: ${callback.error}`);
      }
      if (!callback.code || callback.state !== state) {
        throw new Error('Mã xác thực hoặc state không khớp. Vui lòng thử lại.');
      }

      const newTokens = await exchangeCodeForTokens(trimmedId, callback.code, codeVerifier);
      await window.spotifyBridge.saveTokens(newTokens);
      const { user: profile, tokens: updated } = await fetchCurrentUser(trimmedId, newTokens);
      setTokens(updated);
      setUser(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await window.spotifyBridge?.clearTokens();
    setTokens(null);
    setUser(null);
  }

  async function handleToggleMiniMode(next: boolean) {
    setMiniMode(next);
    await window.spotifyBridge?.setMiniMode(next);
  }

  const fullTimeTracks = useMemo<SpotifyTrackItem[]>(() => {
    if (!historyStats?.topTracks?.length) return topTracks;
    const byUri = new Map<string, SpotifyTrackItem>();
    const byKey = new Map<string, SpotifyTrackItem>();
    for (const t of topTracks) {
      if (t.uri) byUri.set(t.uri, t);
      const key = `${t.name.toLowerCase()}__${(t.artists?.[0]?.name ?? '').toLowerCase()}`;
      byKey.set(key, t);
    }
    const sorted = [...historyStats.topTracks].sort((a, b) =>
      trackRankMetric === 'plays' ? b.plays - a.plays : b.msPlayed - a.msPlayed
    );
    return sorted.slice(0, 150).map((entry, idx) => {
      const key = `${entry.name.toLowerCase()}__${entry.artist.toLowerCase()}`;
      const matched = (entry.uri ? byUri.get(entry.uri) : undefined) ?? byKey.get(key);
      if (matched) return matched;
      const uri = entry.uri || `local:track:${idx}:${entry.name}`;
      const id = uri.startsWith('spotify:track:') ? uri.slice('spotify:track:'.length) : `local-${idx}`;
      return {
        id,
        uri,
        name: entry.name,
        duration_ms: entry.plays > 0 ? Math.round(entry.msPlayed / entry.plays) : 180_000,
        popularity: 0,
        explicit: false,
        external_urls: { spotify: '' },
        album: {
          id: `local-album-${idx}`,
          name: entry.album || 'Local History',
          release_date: '',
          images: [],
        },
        artists: [{ id: `local-artist-${entry.artist}`, name: entry.artist }],
      };
    });
  }, [historyStats, topTracks, trackRankMetric]);

  const fullTimeArtists = useMemo<SpotifyArtistItem[]>(() => {
    if (!historyStats?.topArtists?.length) return topArtists;
    const byName = new Map<string, SpotifyArtistItem>();
    for (const a of topArtists) {
      byName.set(a.name.toLowerCase(), a);
    }
    const sorted = [...historyStats.topArtists].sort((a, b) =>
      artistRankMetric === 'tracksCount'
        ? b.uniqueTracksCount - a.uniqueTracksCount || b.msPlayed - a.msPlayed || b.plays - a.plays
        : b.msPlayed - a.msPlayed || b.plays - a.plays
    );
    return sorted.slice(0, 150).map((entry, idx) => {
      const lower = entry.name.toLowerCase();
      const matched = byName.get(lower);
      const cachedImg = artistImagesCache[lower];
      const genres = matched?.genres?.length
        ? matched.genres
        : artistGenresMap[lower] ?? [];
      if (matched) {
        return {
          ...matched,
          images: matched.images?.length
            ? matched.images
            : cachedImg
              ? [{ url: cachedImg, height: null, width: null }]
              : [],
          genres,
        };
      }
      return {
        id: `local-artist-${idx}-${lower}`,
        uri: '',
        name: entry.name,
        genres,
        popularity: 0,
        followers: { total: 0 },
        external_urls: { spotify: '' },
        images: cachedImg ? [{ url: cachedImg, height: null, width: null }] : [],
      };
    });
  }, [historyStats, topArtists, artistImagesCache, artistGenresMap, artistRankMetric]);

  useEffect(() => {
    if (!historyStats || !window.spotifyBridge?.getScreenTime) return;
    let cancelled = false;
    window.spotifyBridge
      .getScreenTime('all', artistGenresMap)
      .then((res) => {
        if (!cancelled && res?.yearlyHistory) {
          setYearlyOverview(res.yearlyHistory);
        }
      })
      .catch(() => {});

    const rangeKey =
      timeRange === 'short_term'
        ? '4w'
        : timeRange === 'medium_term'
          ? '6m'
          : timeRange === 'long_term'
            ? '1y'
            : 'all';
    window.spotifyBridge
      .getScreenTime(rangeKey, artistGenresMap)
      .then((res) => {
        if (!cancelled) setPeriodScreenTime(res ?? null);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [historyStats, artistGenresMap, timeRange]);

  // Filter & sort tracks
  const displayedTracks = useMemo(() => {
    const selectedYearObj =
      view === 'tracks' && selectedTopYear !== 'all'
        ? yearlyOverview.find((y) => y.year === selectedTopYear)
        : undefined;
    const expectedRangeKey =
      timeRange === 'short_term'
        ? '4w'
        : timeRange === 'medium_term'
          ? '6m'
          : timeRange === 'long_term'
            ? '1y'
            : 'all';
    const hasPeriodTrackStats =
      view === 'tracks' &&
      selectedTopYear === 'all' &&
      timeRange !== 'all_time' &&
      periodScreenTime?.range === expectedRangeKey &&
      (periodScreenTime?.topTracks?.length ?? 0) > 0;

    let base: SpotifyTrackItem[];
    const overrideStatByUri = new Map<string, { plays: number; msPlayed: number }>();
    const overrideStatByKey = new Map<string, { plays: number; msPlayed: number }>();

    const buildTrackLookup = () => {
      const byUri = new Map<string, SpotifyTrackItem>();
      const byKey = new Map<string, SpotifyTrackItem>();
      for (const t of [...recommendedTracks, ...playlistTracks, ...topTracks]) {
        if (t.uri) byUri.set(t.uri, t);
        byKey.set(`${t.name.toLowerCase()}__${(t.artists?.[0]?.name ?? '').toLowerCase()}`, t);
      }
      return { byUri, byKey };
    };

    const mapShareTracksToSpotify = (
      items: NonNullable<ScreenTimeStats['topTracks']>,
      fallbackPrefix: string
    ): SpotifyTrackItem[] => {
      const { byUri, byKey } = buildTrackLookup();
      const sorted = [...items]
        .sort((a, b) =>
          trackRankMetric === 'plays'
            ? b.plays - a.plays || b.msPlayed - a.msPlayed
            : b.msPlayed - a.msPlayed || b.plays - a.plays
        )
        .slice(0, 150);
      return sorted.map((entry, idx) => {
        const key = `${entry.name.toLowerCase()}__${(entry.subtitle ?? '').toLowerCase()}`;
        const matched = (entry.uri ? byUri.get(entry.uri) : undefined) ?? byKey.get(key);
        const uri = matched?.uri ?? entry.uri ?? `${fallbackPrefix}:${idx}:${entry.name}`;
        overrideStatByUri.set(uri, { plays: entry.plays, msPlayed: entry.msPlayed });
        overrideStatByKey.set(key, { plays: entry.plays, msPlayed: entry.msPlayed });
        if (matched) return matched;
        return {
          id: uri.startsWith('spotify:track:') ? uri.slice('spotify:track:'.length) : `${fallbackPrefix}-${idx}`,
          uri,
          name: entry.name,
          duration_ms: entry.plays > 0 ? Math.round(entry.msPlayed / entry.plays) : 180_000,
          popularity: 0,
          explicit: false,
          external_urls: { spotify: '' },
          album: {
            id: `${fallbackPrefix}-album-${idx}`,
            name: selectedYearObj ? selectedYearObj.year : 'Local History',
            release_date: selectedYearObj ? selectedYearObj.year : '',
            images: [],
          },
          artists: [{ id: `${fallbackPrefix}-artist-${entry.subtitle ?? idx}`, name: entry.subtitle ?? '' }],
        };
      });
    };

    if (selectedYearObj?.topTracksList?.length) {
      base = mapShareTracksToSpotify(selectedYearObj.topTracksList, `year-${selectedYearObj.year}`);
    } else if (hasPeriodTrackStats && periodScreenTime?.topTracks) {
      base = mapShareTracksToSpotify(periodScreenTime.topTracks, `period-${expectedRangeKey}`);
    } else {
      base =
        view === 'playlist'
          ? playlistTracks
          : timeRange === 'all_time'
            ? fullTimeTracks
            : topTracks;
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? base.filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            (t.artists ?? []).some((a) => a.name.toLowerCase().includes(q)) ||
            (t.album?.name ?? '').toLowerCase().includes(q)
        )
      : base;

    const indexed = filtered.map((t, idx) => {
      const globalStat = getTrackLocalStat(t);
      const ov =
        overrideStatByUri.get(t.uri) ??
        overrideStatByKey.get(`${t.name.toLowerCase()}__${(t.artists?.[0]?.name ?? '').toLowerCase()}`);
      const stat =
        ov && globalStat
          ? { ...globalStat, plays: ov.plays, msPlayed: ov.msPlayed }
          : ov
            ? {
                uri: t.uri,
                name: t.name,
                artist: t.artists?.[0]?.name ?? '',
                album: t.album?.name ?? '',
                plays: ov.plays,
                msPlayed: ov.msPlayed,
                firstPlayedTs: globalStat?.firstPlayedTs ?? 0,
                lastPlayedTs: globalStat?.lastPlayedTs ?? 0,
                skippedCount: 0,
              }
            : globalStat;
      return { track: t, rank: idx + 1, stat };
    });
    const factor = trackSort.dir === 'asc' ? 1 : -1;

    return indexed.sort((a, b) => {
      switch (trackSort.key) {
        case 'rank':
          return factor * (a.rank - b.rank);
        case 'title':
          return factor * collator.compare(a.track.name, b.track.name);
        case 'plays':
          return factor * ((a.stat?.plays ?? 0) - (b.stat?.plays ?? 0));
        case 'minutes':
          return factor * ((a.stat?.msPlayed ?? 0) - (b.stat?.msPlayed ?? 0));
        case 'first':
          return factor * ((a.stat?.firstPlayedTs ?? 0) - (b.stat?.firstPlayedTs ?? 0));
        case 'last':
          return factor * ((a.stat?.lastPlayedTs ?? 0) - (b.stat?.lastPlayedTs ?? 0));
        case 'duration':
          return factor * (a.track.duration_ms - b.track.duration_ms);
      }
    });
  }, [
    view,
    playlistTracks,
    recommendedTracks,
    topTracks,
    fullTimeTracks,
    timeRange,
    selectedTopYear,
    yearlyOverview,
    periodScreenTime,
    trackRankMetric,
    searchQuery,
    trackSort,
    getTrackLocalStat,
  ]);

  // Filter & sort artists
  const displayedArtists = useMemo(() => {
    const selectedYearObj =
      view === 'artists' && selectedTopYear !== 'all'
        ? yearlyOverview.find((y) => y.year === selectedTopYear)
        : undefined;
    const expectedRangeKey =
      timeRange === 'short_term'
        ? '4w'
        : timeRange === 'medium_term'
          ? '6m'
          : timeRange === 'long_term'
            ? '1y'
            : 'all';
    const hasPeriodArtistStats =
      view === 'artists' &&
      selectedTopYear === 'all' &&
      timeRange !== 'all_time' &&
      periodScreenTime?.range === expectedRangeKey &&
      (periodScreenTime?.topArtists?.length ?? 0) > 0;

    let baseArtists: SpotifyArtistItem[];
    const artistOverride = new Map<
      string,
      { plays: number; msPlayed: number; uniqueTracksCount?: number }
    >();

    const mapShareArtistsToSpotify = (
      items: Array<{ name: string; plays: number; msPlayed: number; uniqueTracksCount?: number }>,
      prefix: string
    ): SpotifyArtistItem[] => {
      const byName = new Map<string, SpotifyArtistItem>();
      for (const a of topArtists) byName.set(a.name.toLowerCase(), a);
      const sorted = [...items]
        .sort((a, b) =>
          artistRankMetric === 'tracksCount'
            ? (b.uniqueTracksCount ?? 0) - (a.uniqueTracksCount ?? 0) ||
              b.msPlayed - a.msPlayed ||
              b.plays - a.plays
            : b.msPlayed - a.msPlayed || b.plays - a.plays
        )
        .slice(0, 150);
      return sorted.map((entry, idx) => {
        const lower = entry.name.toLowerCase();
        artistOverride.set(lower, {
          plays: entry.plays,
          msPlayed: entry.msPlayed,
          uniqueTracksCount: entry.uniqueTracksCount,
        });
        const matched = byName.get(lower);
        const cachedImg = artistImagesCache[lower];
        const genres = matched?.genres?.length ? matched.genres : artistGenresMap[lower] ?? [];
        if (matched) {
          return {
            ...matched,
            images: matched.images?.length
              ? matched.images
              : cachedImg
                ? [{ url: cachedImg, height: null, width: null }]
                : [],
            genres,
          };
        }
        return {
          id: `${prefix}-${idx}-${lower}`,
          uri: '',
          name: entry.name,
          genres,
          popularity: 0,
          followers: { total: 0 },
          external_urls: { spotify: '' },
          images: cachedImg ? [{ url: cachedImg, height: null, width: null }] : [],
        };
      });
    };

    if (selectedYearObj?.topArtistsList?.length) {
      baseArtists = mapShareArtistsToSpotify(
        selectedYearObj.topArtistsList,
        `year-artist-${selectedYearObj.year}`
      );
    } else if (hasPeriodArtistStats && periodScreenTime?.topArtists) {
      baseArtists = mapShareArtistsToSpotify(
        periodScreenTime.topArtists,
        `period-artist-${expectedRangeKey}`
      );
    } else {
      baseArtists = timeRange === 'all_time' ? fullTimeArtists : topArtists;
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? baseArtists.filter(
          (a) =>
            a.name.toLowerCase().includes(q) ||
            (a.genres ?? []).some((g) => g.toLowerCase().includes(q))
        )
      : baseArtists;

    const indexed = filtered.map((a, idx) => {
      const globalStat = getArtistLocalStat(a.name);
      const ov = artistOverride.get(a.name.toLowerCase());
      const stat =
        ov && globalStat
          ? {
              ...globalStat,
              plays: ov.plays,
              msPlayed: ov.msPlayed,
              uniqueTracksCount: ov.uniqueTracksCount ?? globalStat.uniqueTracksCount,
            }
          : ov
            ? {
                name: a.name.toLowerCase(),
                plays: ov.plays,
                msPlayed: ov.msPlayed,
                uniqueTracksCount: ov.uniqueTracksCount ?? 0,
                firstPlayedTs: globalStat?.firstPlayedTs ?? 0,
                lastPlayedTs: globalStat?.lastPlayedTs ?? 0,
                activeDaysCount: 0,
                skippedCount: 0,
              }
            : globalStat;
      return {
        artist: a,
        rank: idx + 1,
        stat,
      };
    });
    const factor = artistSort.dir === 'asc' ? 1 : -1;

    return indexed.sort((a, b) => {
      switch (artistSort.key) {
        case 'rank':
          return factor * (a.rank - b.rank);
        case 'name':
          return factor * collator.compare(a.artist.name, b.artist.name);
        case 'tracksCount':
          return factor * ((a.stat?.uniqueTracksCount ?? 0) - (b.stat?.uniqueTracksCount ?? 0));
        case 'minutes':
          return factor * ((a.stat?.msPlayed ?? 0) - (b.stat?.msPlayed ?? 0));
        case 'first':
          return factor * ((a.stat?.firstPlayedTs ?? 0) - (b.stat?.firstPlayedTs ?? 0));
        case 'last':
          return factor * ((a.stat?.lastPlayedTs ?? 0) - (b.stat?.lastPlayedTs ?? 0));
      }
    });
  }, [
    view,
    topArtists,
    fullTimeArtists,
    timeRange,
    selectedTopYear,
    yearlyOverview,
    periodScreenTime,
    artistRankMetric,
    artistImagesCache,
    artistGenresMap,
    searchQuery,
    artistSort,
    getArtistLocalStat,
  ]);

  function toggleTrackSort(key: TrackSortKey) {
    if (view === 'tracks' && (key === 'plays' || key === 'minutes')) {
      setTrackRankMetric(key);
    }
    setTrackSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'rank' || key === 'title' ? 'asc' : 'desc' }
    );
  }

  function toggleArtistSort(key: ArtistSortKey) {
    if (view === 'artists' && (key === 'tracksCount' || key === 'minutes')) {
      setArtistRankMetric(key);
    }
    setArtistSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'rank' || key === 'name' ? 'asc' : 'desc' }
    );
  }

  // Fetch accurate portrait for Artist Modal & currently playing artist in Right Bar
  useEffect(() => {
    const candidateName =
      modalTarget?.type === 'artist'
        ? modalTarget.name.trim()
        : playback?.item?.artists?.[0]?.name?.trim() ?? '';
    const candidateId =
      modalTarget?.type === 'artist'
        ? modalTarget.artist?.id
        : playback?.item?.artists?.[0]?.id;
    const currentTokens = tokensRef.current;
    if (!candidateName || !clientId || !currentTokens) return;

    const knownImg =
      (modalTarget?.type === 'artist' ? modalTarget.artist?.images?.[0]?.url : undefined) ??
      topArtists.find((a) => a.name.toLowerCase() === candidateName.toLowerCase())?.images?.[0]?.url;
    if (knownImg || artistImagesCache[candidateName.toLowerCase()]) return;

    let cancelled = false;
    void fetchArtistImage(clientId, currentTokens, candidateName, candidateId).then(({ imageUrl }) => {
      if (!cancelled && imageUrl) {
        setArtistImagesCache((prev) => ({ ...prev, [candidateName.toLowerCase()]: imageUrl }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [modalTarget, playback?.item, topArtists, artistImagesCache, clientId]);

  // Global keyboard shortcuts (Ctrl+K, Ctrl+Q, Ctrl+M, Ctrl+1..7, Space)
  useEffect(() => {
    if (!tokens || !user) return;
    const viewsByDigit: Record<string, ActiveView> = {
      '1': 'tracks',
      '2': 'artists',
      '3': 'playlists',
      '4': 'story',
      '5': 'race',
      '6': 'data',
      '7': 'themes',
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        setView((v) => (v === 'mixer' ? 'playlists' : 'mixer'));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        void handleToggleMiniMode(!miniMode);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && viewsByDigit[e.key]) {
        e.preventDefault();
        setView(viewsByDigit[e.key]);
        return;
      }
      if (e.code === 'Space' && !isTyping && view !== 'story') {
        e.preventDefault();
        const currentTokens = tokensRef.current;
        if (!currentTokens) return;
        const action = playback?.is_playing ? 'pause' : 'play';
        void controlPlayback(clientId, currentTokens, action)
          .then((updated) => {
            setTokens(updated);
            setPlayback((p) => (p ? { ...p, is_playing: action === 'play' } : p));
          })
          .catch(() => {});
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tokens, user, miniMode, view, playback?.is_playing, clientId]);

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-[var(--bg-primary)]">
        <div className="flex items-center gap-3 text-zinc-400">
          <Disc3 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
          <span>Đang tải SpotStats...</span>
        </div>
      </div>
    );
  }

  // Unauthenticated Connect Screen
  if (!user || !tokens) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-primary)] text-white p-6">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-4xl space-y-6"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[var(--accent-primary)] to-[var(--accent-secondary)] flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-black" />
            </div>
            <div>
              <h1 className="text-xl font-bold">SpotStats</h1>
              <p className="text-xs text-zinc-400">Desktop App • OAuth 2.0 PKCE</p>
            </div>
          </div>

          {error && (
            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
              {error}
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-6">
            <div className="p-6 rounded-xl bg-[var(--bg-surface)] border border-white/10 space-y-4">
              <h2 className="text-lg font-semibold">1. Lấy Client ID (chỉ làm 1 lần)</h2>
              <ol className="space-y-3 text-sm text-zinc-400 list-decimal list-inside">
                <li>
                  Mở{' '}
                  <button
                    onClick={() =>
                      window.spotifyBridge?.openExternal('https://developer.spotify.com/dashboard')
                    }
                    className="text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    Spotify Developer Dashboard
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </li>
                <li>
                  Thêm chính xác <strong>Redirect URI</strong> này:
                  <div className="mt-2 flex items-center gap-2 p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-white/10">
                    <code className="text-xs text-pink-300 flex-1 truncate">
                      {SPOTIFY_REDIRECT_URI}
                    </code>
                    <button
                      onClick={handleCopyRedirectUri}
                      className="p-1.5 rounded hover:bg-zinc-700 text-zinc-300 cursor-pointer"
                    >
                      {copiedUri ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </li>
                <li>Copy Client ID dán sang bên phải và đăng nhập.</li>
              </ol>
            </div>

            <div className="p-6 rounded-xl bg-[var(--bg-surface)] border border-white/10 flex flex-col justify-between space-y-5">
              <div className="space-y-4">
                <h2 className="text-lg font-semibold">2. Kết nối tài khoản Spotify</h2>
                <label className="block space-y-2">
                  <span className="text-xs uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" />
                    Spotify Client ID
                  </span>
                  <input
                    type="text"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="Dán Client ID từ Spotify Dashboard..."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--bg-elevated)] border border-white/10 text-sm text-white focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleConnectSpotify}
                  disabled={authLoading}
                  className="flex-1 py-3 px-4 rounded-full font-bold text-sm text-black bg-[var(--accent-primary)] hover:brightness-110 disabled:opacity-60 transition cursor-pointer"
                >
                  {authLoading ? 'Đang chờ xác thực trên trình duyệt...' : 'Đăng nhập với Spotify'}
                </button>
                {authLoading && (
                  <button
                    type="button"
                    onClick={() => setAuthLoading(false)}
                    className="py-3 px-4 rounded-full text-xs font-semibold bg-white/10 hover:bg-white/20 text-zinc-200 cursor-pointer"
                  >
                    Hủy
                  </button>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  if (miniMode) {
    return (
      <MiniMode
        clientId={clientId}
        tokens={tokens}
        playback={playback}
        topTracks={topTracks}
        onPlayTrack={(uri) => void handlePlayTracks([uri])}
        onExitMini={() => void handleToggleMiniMode(false)}
        onTokensUpdated={(updated) => setTokens(updated)}
      />
    );
  }

  const activePeriodLabel =
    selectedTopYear !== 'all' ? `Năm ${selectedTopYear}` : RANGE_LABELS[timeRange];

  const heroMeta: Record<ActiveView, { title: string; subtitle: string; gradient: string }> = {
    tracks: {
      title: 'Top Tracks Stats',
      subtitle: `${displayedTracks.length} bài hát • ${activePeriodLabel} • Số liệu từ lịch sử cá nhân`,
      gradient: 'from-[#881337] via-[#1e1b4b]/80 to-[var(--bg-surface)]',
    },
    artists: {
      title: 'Top Artists Stats',
      subtitle: `${displayedArtists.length} nghệ sĩ • ${activePeriodLabel} • Số bài, tổng phút & ngày nghe`,
      gradient: 'from-[#0f766e] via-[#134e4a]/70 to-[var(--bg-surface)]',
    },
    playlists: {
      title: 'Playlists của bạn',
      subtitle: `${playlists.length} playlists đã tải • Mở Mix Studio để trộn nhiều playlist phát ngay`,
      gradient: 'from-[#1d4ed8] via-[#1e1b4b]/80 to-[var(--bg-surface)]',
    },
    mixer: {
      title: 'Mix Playlist Studio',
      subtitle: 'Trộn nhiều nguồn, giới hạn theo số bài hoặc thời lượng, bù Mood thông minh & lọc đa Tag',
      gradient: 'from-[#9d174d] via-[#1e1b4b]/80 to-[var(--bg-surface)]',
    },
    tierlist: {
      title: 'Intensity Tier List & Spectrum',
      subtitle: 'Phân tầng độ mạnh S / A / B / C / D kèm dải Spectrum trong từng bậc & so sánh độ mạnh 2 bài',
      gradient: 'from-[#b45309] via-[#311042]/80 to-[var(--bg-surface)]',
    },
    genres: {
      title: 'Quản lý Thể loại (Merge / Branch / Fuse)',
      subtitle: 'Xem tất cả thể loại hiện có, gộp thể loại thừa, tách nhánh con hoặc hòa trộn thể loại mới (đồng bộ Bar Chart Race)',
      gradient: 'from-[#6d28d9] via-[#1e1b4b]/80 to-[var(--bg-surface)]',
    },
    story: {
      title: 'Recap Story',
      subtitle: 'Trải nghiệm Wrapped cá nhân + hiệu ứng Explosion & tải Poster PNG',
      gradient: 'from-[#701a75] via-[#311042]/80 to-[var(--bg-surface)]',
    },
    race: {
      title: 'Bar Chart Race',
      subtitle: 'Đua thứ hạng nghệ sĩ & bài hát qua từng tháng từ dữ liệu lịch sử',
      gradient: 'from-[#4c1d95] via-[#1e1b4b]/80 to-[var(--bg-surface)]',
    },
    data: {
      title: 'Screen Time & Listening Clock',
      subtitle: 'Đồng hồ nghe nhạc 24h kiểu stats.fm, % thể loại/nghệ sĩ & lịch sử qua các năm',
      gradient: 'from-[#065f46] via-[#111827]/80 to-[var(--bg-surface)]',
    },
    playlist: {
      title: selectedPlaylist?.name ?? 'Playlist',
      subtitle: `${playlistTracks.length} bài hát • Chọn bài để thêm hàng loạt hoặc tìm gợi ý tương đồng`,
      gradient: 'from-[#1d4ed8] via-[#1e1b4b]/80 to-[var(--bg-surface)]',
    },
    themes: {
      title: 'Themes & Custom CSS',
      subtitle: 'Đổi giao diện nhanh với Preset hoặc tự viết CSS trực tiếp',
      gradient: 'from-[#be185d] via-[#311042]/80 to-[var(--bg-surface)]',
    },
  };

  const navItems: Array<{
    id: ActiveView;
    label: string;
    sub: string;
    icon: typeof ListMusic;
    color: string;
  }> = [
    { id: 'tracks', label: 'Top Tracks', sub: 'Lượt nghe & Thời gian', icon: ListMusic, color: 'from-pink-500 to-rose-600' },
    { id: 'artists', label: 'Top Artists', sub: 'Số bài, Phút, Ngày', icon: Users, color: 'from-teal-400 to-emerald-600' },
    { id: 'playlists', label: 'Playlists', sub: `${playlists.length} danh sách`, icon: Layers, color: 'from-blue-500 to-indigo-600' },
    { id: 'mixer', label: 'Mix Studio', sub: 'Trộn Queue & Bù Mood', icon: Wand2, color: 'from-pink-500 to-amber-500' },
    { id: 'tierlist', label: 'Tier List', sub: 'S/A/B/C/D & So sánh 2 bài', icon: Trophy, color: 'from-amber-400 to-rose-500' },
    { id: 'genres', label: 'Thể loại', sub: 'Merge, Branch & Fuse', icon: Sparkles, color: 'from-purple-500 to-indigo-600' },
    { id: 'story', label: 'Recap Story', sub: 'Wrapped + Explosion', icon: Sparkles, color: 'from-fuchsia-500 to-purple-600' },
    { id: 'race', label: 'Bar Chart Race', sub: 'Timeline theo tháng', icon: Trophy, color: 'from-amber-400 to-orange-600' },
    { id: 'data', label: 'Screen Time', sub: 'Giờ, % & Lịch sử năm', icon: Database, color: 'from-emerald-400 to-cyan-600' },
    { id: 'themes', label: 'Cài đặt & CSS', sub: 'Themes, Reset dữ liệu', icon: Palette, color: 'from-violet-500 to-pink-500' },
  ];

  return (
    <div className="h-screen flex flex-col bg-[var(--bg-primary)] text-white overflow-hidden relative">
      {/* Lightweight Static Chromatic Ambient Glows (zero blur-thrashing) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div
          className="absolute -top-44 -left-32 w-[620px] h-[620px] rounded-full opacity-[0.22]"
          style={{
            background: 'radial-gradient(circle, var(--accent-primary) 0%, transparent 70%)',
          }}
        />
        <div
          className="absolute top-[18%] left-[34%] w-[520px] h-[520px] rounded-full opacity-[0.15]"
          style={{
            background: 'radial-gradient(circle, var(--accent-secondary) 0%, transparent 70%)',
          }}
        />
        <div
          className="absolute -bottom-44 -right-24 w-[600px] h-[600px] rounded-full opacity-[0.20]"
          style={{
            background: 'radial-gradient(circle, var(--accent-tertiary) 0%, transparent 70%)',
          }}
        />
      </div>

      {/* Top Global Bar */}
      <header className="relative z-10 h-12 shrink-0 px-3 flex items-center justify-between gap-4 app-drag">
        <div className="flex items-center gap-2.5 app-no-drag">
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[var(--accent-primary)] to-[var(--accent-secondary)] flex items-center justify-center shadow-[0_0_16px_rgba(255,77,141,0.35)]">
            <Sparkles className="w-3.5 h-3.5 text-black" />
          </div>
          <span className="font-bold text-sm tracking-tight hidden sm:inline">SpotStats</span>
        </div>

        <div className="flex-1 max-w-md relative app-no-drag">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm bài hát, nghệ sĩ, thể loại... (Ctrl+K)"
            className="w-full bg-white/[0.06] hover:bg-white/[0.09] focus:bg-white/[0.11] text-xs text-white placeholder:text-zinc-400 pl-9 pr-4 py-1.5 rounded-full border border-white/[0.06] focus:border-[var(--accent-primary)]/45 focus:outline-none backdrop-blur-md transition"
          />
        </div>

        <div className="flex items-center gap-2 app-no-drag">
          <button
            type="button"
            onClick={() => void runBackgroundSync(true)}
            className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] text-[11px] text-zinc-300 cursor-pointer"
            title={`Auto-Sync mỗi 15 phút (kể cả khi nghe trên điện thoại). Bấm để sync ngay.${
              lastAutoSyncAt
                ? ` Sync cuối: ${new Date(lastAutoSyncAt).toLocaleTimeString('vi-VN')}`
                : ''
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                autoSyncing ? 'bg-amber-400 animate-ping' : 'bg-emerald-400'
              }`}
            />
            <span>{autoSyncing ? 'Đang sync...' : 'Auto-Sync'}</span>
          </button>

          <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/[0.08] backdrop-blur-md">
            {user.images?.[0]?.url ? (
              <img
                src={user.images[0].url}
                alt={user.display_name ?? user.id}
                className="w-5 h-5 rounded-full object-cover"
              />
            ) : (
              <UserIcon className="w-4 h-4 text-zinc-400" />
            )}
            <span className="text-xs font-medium hidden md:inline">{user.display_name}</span>
            <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--accent-primary)]/20 text-[var(--accent-primary)]">
              {user.product ?? 'PRO'}
            </span>
          </div>

          <button
            onClick={() => setRightOpen((o) => !o)}
            className={`p-1.5 rounded-full hover:bg-zinc-800 transition cursor-pointer ${
              rightOpen ? 'text-[var(--accent-primary)] bg-white/[0.08]' : 'text-zinc-400 hover:text-white'
            }`}
            title={rightOpen ? 'Thu gọn thanh Đang phát & Lyrics' : 'Mở thanh Đang phát & Lyrics'}
          >
            <PanelRight className="w-4 h-4" />
          </button>

          <button
            onClick={() => setView('themes')}
            className="p-1.5 rounded-full hover:bg-zinc-800 text-zinc-400 hover:text-[var(--accent-primary)] transition cursor-pointer"
            title="Themes & Custom CSS"
          >
            <Palette className="w-4 h-4" />
          </button>

          <button
            onClick={() => void handleToggleMiniMode(true)}
            className="p-1.5 rounded-full hover:bg-zinc-800 text-zinc-400 hover:text-[var(--accent-primary)] transition cursor-pointer"
            title="Chế độ Mini Player"
          >
            <Minimize2 className="w-4 h-4" />
          </button>

          <button
            onClick={handleLogout}
            className="p-1.5 rounded-full hover:bg-zinc-800 text-zinc-400 hover:text-white transition cursor-pointer"
            title="Đăng xuất"
          >
            <LogOut className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-0.5 pl-1 border-l border-white/10">
            <button
              onClick={() => void window.spotifyBridge?.minimizeWindow()}
              className="p-1.5 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => void window.spotifyBridge?.toggleMaximizeWindow()}
              className="p-1.5 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
            >
              <Square className="w-3 h-3" />
            </button>
            <button
              onClick={() => void window.spotifyBridge?.closeWindow()}
              className="p-1.5 rounded hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main 3-Panel Workspace */}
      <div className="relative z-10 flex-1 flex gap-2.5 px-2.5 pb-1 overflow-hidden min-h-0">
        {/* Left Sidebar (Collapsible) */}
        <aside
          className={`${
            leftCollapsed ? 'w-[74px]' : 'w-[232px] lg:w-[250px]'
          } shrink-0 glass-panel rounded-[var(--radius-card)] flex flex-col overflow-hidden transition-[width] duration-200`}
        >
          <div
            className={`px-3.5 py-3 border-b border-white/[0.06] flex items-center ${
              leftCollapsed ? 'justify-center' : 'justify-between'
            } text-zinc-400`}
          >
            {!leftCollapsed && (
              <div className="flex items-center gap-2">
                <Library className="w-4 h-4 text-[var(--accent-primary)]" />
                <span className="text-xs font-bold uppercase tracking-wider">Your Recap</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setLeftCollapsed((c) => !c)}
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
              title={leftCollapsed ? 'Mở rộng Sidebar' : 'Thu gọn Sidebar'}
            >
              {leftCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                view === item.id || (item.id === 'playlists' && view === 'playlist');
              return (
                <button
                  key={item.id}
                  onClick={() => setView(item.id)}
                  title={leftCollapsed ? `${item.label} — ${item.sub}` : undefined}
                  className={`relative w-full flex items-center ${
                    leftCollapsed ? 'justify-center p-2' : 'gap-3 p-2.5'
                  } rounded-xl text-left transition cursor-pointer ${
                    active ? 'text-white' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="activeNavPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-white/[0.09] border border-white/[0.08] shadow-sm"
                    />
                  )}
                  <div
                    className={`relative z-10 w-9 h-9 rounded-xl bg-gradient-to-br ${item.color} flex items-center justify-center shrink-0 shadow-md`}
                  >
                    <Icon className="w-4 h-4 text-white" />
                  </div>
                  {!leftCollapsed && (
                    <div className="relative z-10 min-w-0">
                      <div
                        className={`text-sm font-semibold truncate ${
                          active ? 'text-[var(--accent-primary)]' : ''
                        }`}
                      >
                        {item.label}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">{item.sub}</div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center Main Stage */}
        <main
          className={`flex-1 glass-panel rounded-[var(--radius-card)] min-w-0 relative ${
            view === 'mixer' ? 'overflow-hidden flex flex-col' : 'overflow-y-auto'
          }`}
        >
          {/* Gradient Hero Banner (hidden in Mix Studio so Mix fits screen without vertical scroll) */}
          {view !== 'mixer' && (
            <div className={`bg-gradient-to-b ${heroMeta[view].gradient} px-6 pt-6 pb-5 border-b border-white/[0.04]`}>
            <div className="flex flex-col sm:flex-row sm:items-end gap-5">
              <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-2xl shadow-[0_18px_40px_rgba(0,0,0,0.45)] ring-1 ring-white/10 bg-gradient-to-br from-[var(--accent-primary)] via-fuchsia-600 to-indigo-700 flex items-center justify-center shrink-0 overflow-hidden">
                {view === 'playlist' && selectedPlaylist?.images?.[0]?.url ? (
                  <img
                    src={selectedPlaylist.images[0].url}
                    alt={selectedPlaylist.name}
                    className="w-full h-full object-cover rounded-lg"
                  />
                ) : view === 'tracks' && topTracks[0]?.album?.images?.[0]?.url ? (
                  <img
                    src={topTracks[0].album.images[0].url}
                    alt="Top Track"
                    className="w-full h-full object-cover rounded-lg"
                  />
                ) : view === 'artists' && topArtists[0]?.images?.[0]?.url ? (
                  <img
                    src={topArtists[0].images[0].url}
                    alt="Top Artist"
                    className="w-full h-full object-cover rounded-lg"
                  />
                ) : (
                  <Sparkles className="w-10 h-10 text-white" />
                )}
              </div>

              <div className="space-y-1 min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
                  Personal Analytics
                </div>
                <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white truncate chromatic-text">
                  {heroMeta[view].title}
                </h1>
                <p className="text-xs sm:text-sm text-zinc-200/80">{heroMeta[view].subtitle}</p>
              </div>
            </div>

            {/* Action Bar */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                {view === 'playlist' && (
                  <button
                    type="button"
                    onClick={() => setView('playlists')}
                    className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    ← Tất cả Playlists
                  </button>
                )}
                {(view === 'tracks' || view === 'playlist') && displayedTracks.length > 0 && (
                  <button
                    onClick={() =>
                      void handlePlayTracks(displayedTracks.slice(0, 20).map((r) => r.track.uri))
                    }
                    className="w-11 h-11 shrink-0 rounded-full bg-[var(--accent-primary)] hover:scale-105 text-black flex items-center justify-center shadow-lg transition cursor-pointer"
                    title="Phát danh sách này trên Spotify"
                  >
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  </button>
                )}

                {(view === 'tracks' || view === 'artists' || view === 'story') && (
                  <div className="flex flex-wrap items-center gap-1.5 bg-black/30 p-1 rounded-full">
                    {(['short_term', 'medium_term', 'long_term', 'all_time'] as TimeRange[]).map((range) => (
                      <button
                        key={range}
                        onClick={() => {
                          setSelectedTopYear('all');
                          setTimeRange(range);
                        }}
                        className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                          timeRange === range && (view === 'story' || selectedTopYear === 'all')
                            ? 'bg-white text-black'
                            : 'text-zinc-300 hover:text-white'
                        }`}
                      >
                        {RANGE_LABELS[range]}
                      </button>
                    ))}
                    {(view === 'tracks' || view === 'artists') && yearlyOverview.length > 0 && (
                      <select
                        value={selectedTopYear}
                        onChange={(e) => setSelectedTopYear(e.target.value)}
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer focus:outline-none ${
                          selectedTopYear !== 'all'
                            ? 'bg-[var(--accent-primary)] text-black'
                            : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                        }`}
                        title="Xem Top của từng năm cụ thể (2019–2026)"
                      >
                        <option value="all" className="bg-zinc-900 text-white">
                          Theo năm...
                        </option>
                        {[...yearlyOverview]
                          .sort((a, b) => Number(b.year) - Number(a.year))
                          .map((y) => (
                            <option key={y.year} value={y.year} className="bg-zinc-900 text-white">
                              Năm {y.year}
                            </option>
                          ))}
                      </select>
                    )}
                  </div>
                )}

                {view === 'tracks' && (
                  <div className="flex flex-wrap items-center gap-1 bg-black/30 p-1 rounded-full text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setTrackRankMetric('minutes');
                        setTrackSort({ key: 'minutes', dir: 'desc' });
                      }}
                      className={`px-3 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                        trackRankMetric === 'minutes'
                          ? 'bg-[var(--accent-primary)] text-black'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      Playtime (Phút)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTrackRankMetric('plays');
                        setTrackSort({ key: 'plays', dir: 'desc' });
                      }}
                      className={`px-3 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                        trackRankMetric === 'plays'
                          ? 'bg-[var(--accent-primary)] text-black'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      Số lần nghe (Plays)
                    </button>
                  </div>
                )}

                {view === 'artists' && (
                  <div className="flex flex-wrap items-center gap-1 bg-black/30 p-1 rounded-full text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setArtistRankMetric('minutes');
                        setArtistSort({ key: 'minutes', dir: 'desc' });
                      }}
                      className={`px-3 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                        artistRankMetric === 'minutes'
                          ? 'bg-[var(--accent-primary)] text-black'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      Tổng phút (Phút)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setArtistRankMetric('tracksCount');
                        setArtistSort({ key: 'tracksCount', dir: 'desc' });
                      }}
                      className={`px-3 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                        artistRankMetric === 'tracksCount'
                          ? 'bg-[var(--accent-primary)] text-black'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      Số bài (Tracks)
                    </button>
                  </div>
                )}

                {view === 'playlist' && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="flex flex-wrap items-center gap-1 bg-black/30 p-1 rounded-full text-[11px]">
                      {(
                        [
                          { key: 'rank', dir: 'asc', label: 'Mặc định' },
                          { key: 'plays', dir: 'desc', label: 'Nghe nhiều (Plays)' },
                          { key: 'minutes', dir: 'desc', label: 'Tổng phút' },
                          { key: 'last', dir: 'desc', label: 'Mới nghe gần đây' },
                        ] as const
                      ).map((opt) => {
                        const active = trackSort.key === opt.key && trackSort.dir === opt.dir;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => setTrackSort({ key: opt.key, dir: opt.dir })}
                            className={`px-2.5 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                              active ? 'bg-[var(--accent-primary)] text-black' : 'text-zinc-300 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() =>
                          setTrackSort((prev) => ({
                            ...prev,
                            dir: prev.dir === 'asc' ? 'desc' : 'asc',
                          }))
                        }
                        className="px-2.5 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 text-zinc-200 bg-white/10 hover:bg-white/20 transition cursor-pointer"
                        title="Đảo thứ tự Tăng dần / Giảm dần"
                      >
                        {trackSort.dir === 'asc' ? '↑ Tăng' : '↓ Giảm'}
                      </button>
                    </div>
                    {selectedPlaylist?.id === LIKED_PLAYLIST_ID && (
                      <button
                        type="button"
                        disabled={likedLoading}
                        onClick={() => void handleOpenLikedSongs(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white cursor-pointer"
                        title="Tải lại toàn bộ Liked Songs từ Spotify"
                      >
                        <RefreshCw className={`w-3 h-3 ${likedLoading ? 'animate-spin' : ''}`} />
                        {likedLoading ? 'Đang tải...' : 'Làm mới Liked'}
                      </button>
                    )}
                  </div>
                )}

                {(view === 'tracks' || view === 'playlist') && displayedTracks.length > 0 && (
                  <div
                    className="flex items-center gap-1 bg-black/35 px-2.5 py-1 rounded-full border border-white/[0.08] text-[11px]"
                    title="Nhập khoảng số thứ tự # hoặc giữ Shift + Click checkbox để chọn nhanh nhiều bài"
                  >
                    <span className="text-zinc-400">Chọn #</span>
                    <input
                      type="number"
                      min={1}
                      max={displayedTracks.length}
                      value={rangeFrom}
                      onChange={(e) => setRangeFrom(e.target.value)}
                      placeholder="1"
                      className="w-11 bg-white/10 rounded px-1.5 py-0.5 text-white text-center focus:outline-none"
                    />
                    <span className="text-zinc-500">→</span>
                    <input
                      type="number"
                      min={1}
                      max={displayedTracks.length}
                      value={rangeTo}
                      onChange={(e) => setRangeTo(e.target.value)}
                      placeholder={String(Math.min(50, displayedTracks.length))}
                      className="w-11 bg-white/10 rounded px-1.5 py-0.5 text-white text-center focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSelectRange}
                      className="px-2 py-0.5 rounded-full bg-[var(--accent-primary)] text-black font-bold hover:brightness-110 cursor-pointer"
                    >
                      Chọn dải
                    </button>
                  </div>
                )}

                {(view === 'tracks' || view === 'artists') && (
                  <div className="flex items-center gap-1 bg-black/30 p-1 rounded-full text-[11px]">
                    <button
                      type="button"
                      onClick={() => setRankHistoryMode('years')}
                      className={`px-2.5 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                        rankHistoryMode === 'years'
                          ? 'bg-white text-black'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                      title="Xem thứ hạng & thay đổi qua các năm (2019–2026)"
                    >
                      Hạng: Các năm
                    </button>
                    <button
                      type="button"
                      onClick={() => setRankHistoryMode('periods')}
                      className={`px-2.5 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                        rankHistoryMode === 'periods'
                          ? 'bg-white text-black'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                      title="Xem thứ hạng & thay đổi giữa 4 Tuần / 6 Tháng / 1 Năm / Lifetime"
                    >
                      4T / 6T / 1N / LT
                    </button>
                  </div>
                )}

                {view === 'artists' && (
                  <div className="flex items-center gap-1 bg-black/30 p-1 rounded-full text-xs">
                    <button
                      onClick={() => setArtistLayout('table')}
                      className={`px-3 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                        artistLayout === 'table' ? 'bg-white/20 text-white' : 'text-zinc-400'
                      }`}
                    >
                      Bảng Stat
                    </button>
                    <button
                      onClick={() => setArtistLayout('grid')}
                      className={`px-3 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                        artistLayout === 'grid' ? 'bg-white/20 text-white' : 'text-zinc-400'
                      }`}
                    >
                      Lưới
                    </button>
                  </div>
                )}

                {(view === 'tracks' || view === 'playlist') && (
                  <button
                    onClick={() =>
                      void handleRecommendFromList(
                        view === 'playlist' ? playlistTracks : topTracks.slice(0, 10)
                      )
                    }
                    disabled={recLoading}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    {recLoading ? 'Đang tìm gợi ý...' : 'Gợi ý nhạc hợp gu'}
                  </button>
                )}
              </div>

              {view !== 'story' && (
                <button
                  onClick={() => setView('story')}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold transition cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  Mở Story Mode
                </button>
              )}
            </div>
          </div>
          )}

          {error && (
            <div className="mx-6 mb-4 p-3 rounded-lg bg-red-500/15 border border-red-500/30 text-red-200 text-xs flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="p-1 rounded hover:bg-red-500/20 text-red-200 cursor-pointer shrink-0"
                title="Đóng thông báo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {notice && (
            <div className="mx-6 mb-4 p-3 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-xs">
              {notice}
            </div>
          )}

          {/* Stage Content */}
          <motion.div
            key={view}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className={
              view === 'mixer'
                ? 'flex-1 min-h-0 p-2 flex flex-col'
                : 'px-6 pt-4 pb-24 space-y-6'
            }
          >
            {/* Tracks & Playlist Semantic Sortable Table */}
            {(view === 'tracks' || view === 'playlist') && (
              <>
                {view === 'playlist' && !dataLoading && (
                  <div className="p-4 rounded-2xl glass-card space-y-3">
                    {(() => {
                      const addedDates = playlistTracks
                        .map((t) => (t.added_at ? Date.parse(t.added_at) : NaN))
                        .filter((n) => !Number.isNaN(n));
                      const earliestAdded = addedDates.length > 0 ? Math.min(...addedDates) : null;

                      let earliestHeard: number | null = null;
                      let totalDurationMs = 0;
                      let energySum = 0;
                      let peakCount = 0;
                      let midCount = 0;
                      let chillCount = 0;
                      let bpmSum = 0;
                      let bpmCount = 0;
                      const addedByYearMap = new Map<string, number>();
                      for (const t of playlistTracks) {
                        totalDurationMs += t.duration_ms || 0;
                        const st = getTrackLocalStat(t);
                        if (st?.firstPlayedTs && (!earliestHeard || st.firstPlayedTs < earliestHeard)) {
                          earliestHeard = st.firstPlayedTs;
                        }
                        const uMeta = getTrackUserMeta(t, userMetaMap);
                        const aEntry = audioCache[getTrackAudioKey(t)];
                        const m = estimateTrackMood(
                          t,
                          getTrackTags(t, artistGenresMap, uMeta),
                          getSkipMetrics(t, historyStats),
                          { audio: aEntry, userMeta: uMeta }
                        );
                        energySum += m.energy;
                        if (m.bucket === 'peak') peakCount += 1;
                        else if (m.bucket === 'chill') chillCount += 1;
                        else midCount += 1;
                        if (typeof m.bpm === 'number' && m.bpm > 0) {
                          bpmSum += m.bpm;
                          bpmCount += 1;
                        }
                        if (t.added_at) {
                          const d = new Date(t.added_at);
                          if (!Number.isNaN(d.getTime())) {
                            const yr = String(d.getFullYear());
                            addedByYearMap.set(yr, (addedByYearMap.get(yr) ?? 0) + 1);
                          }
                        }
                      }
                      const plCount = playlistTracks.length;
                      const avgEnergy = plCount > 0 ? Math.round(energySum / plCount) : 0;
                      const avgBpm = bpmCount > 0 ? Math.round(bpmSum / bpmCount) : null;
                      const tempoLabel =
                        avgEnergy >= 70
                          ? 'Rất bùng nổ'
                          : avgEnergy >= 58
                            ? 'Năng lượng cao'
                            : avgEnergy >= 44
                              ? 'Cân bằng'
                              : 'Êm dịu / Chill';
                      const addedByYear = Array.from(addedByYearMap.entries())
                        .sort((a, b) => Number(a[0]) - Number(b[0]))
                        .map(([year, count]) => ({ year, count }));

                      return (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-300">
                              <span>
                                Thêm vào list từ:{' '}
                                <strong className="text-white">
                                  {earliestAdded ? formatShortDate(earliestAdded) : '—'}
                                </strong>
                              </span>
                              <span>•</span>
                              <span>
                                Nghe trong lịch sử từ:{' '}
                                <strong className="text-white">
                                  {earliestHeard ? formatShortDate(earliestHeard) : '—'}
                                </strong>
                              </span>
                              <span>•</span>
                              <span>
                                Thời lượng list:{' '}
                                <strong className="text-cyan-300">
                                  {formatHoursConsistent(totalDurationMs)}
                                </strong>
                              </span>
                              {playlistYearly && (
                                <>
                                  <span>•</span>
                                  <span>
                                    Tổng nghe:{' '}
                                    <strong className="text-white">
                                      {playlistYearly.totalPlays.toLocaleString('vi-VN')} lượt
                                    </strong>{' '}
                                    ({formatHoursConsistent(playlistYearly.totalMsPlayed)})
                                  </span>
                                </>
                              )}
                              {plCount > 0 && (
                                <>
                                  <span>•</span>
                                  <span
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10"
                                    title={`Phân bổ Mood (ước lượng tương đối): ${peakCount} Cao trào • ${midCount} Nhịp tươi • ${chillCount} Trầm lắng`}
                                  >
                                    Tempo/Mood:{' '}
                                    <strong
                                      className={
                                        avgEnergy >= 66
                                          ? 'text-rose-300'
                                          : avgEnergy <= 42
                                            ? 'text-indigo-300'
                                            : 'text-cyan-300'
                                      }
                                    >
                                      {avgEnergy}/100 ({tempoLabel})
                                    </strong>
                                    {avgBpm ? ` • ~${avgBpm} BPM` : ''}
                                    <span className="text-zinc-400">
                                      ({Math.round((peakCount / plCount) * 100)}% cao /{' '}
                                      {Math.round((chillCount / plCount) * 100)}% trầm)
                                    </span>
                                  </span>
                                </>
                              )}
                            </div>

                            {/* Graph Metric Tabs */}
                            <div className="flex items-center gap-1 bg-black/35 p-0.5 rounded-full text-[11px]">
                              {(
                                [
                                  { id: 'hours', label: 'Graph: Giờ nghe' },
                                  { id: 'plays', label: 'Lượt nghe' },
                                  { id: 'added', label: 'Bài đã thêm / xóa' },
                                ] as const
                              ).map((tab) => (
                                <button
                                  key={tab.id}
                                  type="button"
                                  onClick={() => setPlaylistGraphMetric(tab.id)}
                                  className={`px-2.5 py-0.5 rounded-full font-semibold cursor-pointer ${
                                    playlistGraphMetric === tab.id
                                      ? 'bg-[var(--accent-primary)] text-black'
                                      : 'text-zinc-400 hover:text-white'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Added / Removed Diff Summary Strip */}
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-emerald-300 font-semibold">
                              Hiện có: {playlistTracks.length} bài
                            </span>
                            {playlistDiff?.prevTs && (
                              <span
                                className="px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-zinc-200"
                                title={`So với lần mở trước (${formatShortDate(playlistDiff.prevTs)})`}
                              >
                                So với lần mở trước:{' '}
                                <strong className="text-emerald-300">+{playlistDiff.addedSinceLast} thêm</strong> •{' '}
                                <strong className="text-rose-300">-{playlistDiff.removedSinceLast} xóa</strong>
                              </span>
                            )}
                            {((playlistDiff?.sessionAdded ?? 0) > 0 || (playlistDiff?.sessionRemoved ?? 0) > 0) && (
                              <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/25 text-amber-200">
                                Phiên này: +{playlistDiff?.sessionAdded ?? 0} thêm • -
                                {playlistDiff?.sessionRemoved ?? 0} xóa
                              </span>
                            )}
                            {playlistGraphMetric === 'added' && (
                              <span className="text-[10px] text-zinc-400">
                                (Spotify API cung cấp ngày thêm từng bài; số bài xóa được app đối chiếu từ các lần mở playlist)
                              </span>
                            )}
                          </div>

                          {/* Graph Visualization */}
                          {playlistGraphMetric === 'added' ? (
                            addedByYear.length > 0 ? (
                              <div className="p-3 rounded-xl bg-black/25 border border-white/[0.06]">
                                <div className="h-28 flex items-end gap-2">
                                  {(() => {
                                    const maxC = Math.max(1, ...addedByYear.map((x) => x.count));
                                    return addedByYear.map((item) => {
                                      const hPct = Math.max(12, Math.round((item.count / maxC) * 100));
                                      return (
                                        <div
                                          key={item.year}
                                          className="h-full flex-1 flex flex-col items-center justify-end gap-1"
                                          title={`Năm ${item.year}: +${item.count} bài được thêm vào list`}
                                        >
                                          <span className="text-[10px] font-bold text-emerald-300">
                                            +{item.count}
                                          </span>
                                          <div className="w-full max-w-[44px] flex-1 flex items-end">
                                            <div
                                              style={{ height: `${hPct}%` }}
                                              className="w-full rounded-t-md bg-gradient-to-t from-emerald-600 to-emerald-300"
                                            />
                                          </div>
                                          <span className="text-[10px] font-bold text-zinc-300">
                                            {item.year}
                                          </span>
                                        </div>
                                      );
                                    });
                                  })()}
                                </div>
                              </div>
                            ) : (
                              <div className="text-[11px] text-zinc-400">
                                Không có dữ liệu ngày thêm (`added_at`) từ Spotify cho playlist này.
                              </div>
                            )
                          ) : playlistYearly && playlistYearly.years.length > 0 ? (
                            <div className="space-y-2.5">
                              <div className="p-3 rounded-xl bg-black/25 border border-white/[0.06]">
                                <div className="h-28 flex items-end gap-2">
                                  {(() => {
                                    const isPlays = playlistGraphMetric === 'plays';
                                    const maxVal = Math.max(
                                      1,
                                      ...playlistYearly.years.map((y) => (isPlays ? y.plays : y.msPlayed))
                                    );
                                    return playlistYearly.years.map((y, idx) => {
                                      const val = isPlays ? y.plays : y.msPlayed;
                                      const prev = idx > 0 ? playlistYearly.years[idx - 1] : null;
                                      const prevVal = prev ? (isPlays ? prev.plays : prev.msPlayed) : 0;
                                      const pctDelta =
                                        prev && prevVal > 0
                                          ? Math.round(((val - prevVal) / prevVal) * 100)
                                          : null;
                                      const hPct = Math.max(10, Math.round((val / maxVal) * 100));
                                      return (
                                        <div
                                          key={y.year}
                                          className="h-full flex-1 flex flex-col items-center justify-end gap-1"
                                          title={`${y.year}: ${y.plays} lượt • ${formatHoursConsistent(y.msPlayed)}`}
                                        >
                                          <span className="text-[10px] font-bold text-zinc-200 tabular-nums">
                                            {isPlays ? y.plays : `${(y.msPlayed / 3_600_000).toFixed(1)}h`}
                                          </span>
                                          <div className="w-full max-w-[44px] flex-1 flex items-end">
                                            <div
                                              style={{ height: `${hPct}%` }}
                                              className="w-full rounded-t-md bg-gradient-to-t from-[var(--accent-tertiary)] to-[var(--accent-primary)]"
                                            />
                                          </div>
                                          <div className="flex items-center gap-1 text-[10px]">
                                            <span className="font-bold text-white">{y.year}</span>
                                            {pctDelta !== null && (
                                              <span
                                                className={`font-bold ${
                                                  pctDelta >= 0 ? 'text-emerald-300' : 'text-rose-300'
                                                }`}
                                              >
                                                {pctDelta >= 0 ? '+' : ''}
                                                {pctDelta}%
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    });
                                  })()}
                                </div>
                              </div>

                              <div className="flex flex-wrap gap-2">
                                {playlistYearly.years.map((y) => (
                                  <div
                                    key={y.year}
                                    className="px-2.5 py-1 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[11px] flex items-center gap-1.5"
                                  >
                                    <span className="font-bold text-[var(--accent-primary)]">{y.year}</span>
                                    <span className="text-zinc-200">{y.plays} lượt</span>
                                    <span className="text-zinc-400">
                                      ({formatHoursConsistent(y.msPlayed)})
                                    </span>
                                    {y.deltaPercentFromPrevYear !== null && (
                                      <span
                                        className={`font-bold ${
                                          y.deltaPercentFromPrevYear >= 0 ? 'text-emerald-300' : 'text-rose-300'
                                        }`}
                                      >
                                        {y.deltaPercentFromPrevYear >= 0 ? '+' : ''}
                                        {y.deltaPercentFromPrevYear}%
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : null}
                        </>
                      );
                    })()}
                  </div>
                )}

                {dataLoading ? (
                  <div className="py-12 text-center text-sm text-zinc-400">Đang tải dữ liệu...</div>
                ) : (
                  <div className="overflow-x-auto" role="region" tabIndex={0}>
                    <table className="w-full text-left border-collapse min-w-[880px]">
                      <thead>
                        <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400 whitespace-nowrap">
                          <th scope="col" className="w-8 py-2 px-2">
                            <input
                              type="checkbox"
                              checked={
                                displayedTracks.length > 0 &&
                                displayedTracks.every((r) => selectedUris.has(r.track.uri))
                              }
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedUris(new Set(displayedTracks.map((r) => r.track.uri)));
                                } else {
                                  setSelectedUris(new Set());
                                }
                              }}
                              className="accent-[var(--accent-primary)] cursor-pointer"
                            />
                          </th>
                          <th
                            scope="col"
                            className="w-10 py-2"
                            aria-sort={
                              trackSort.key === 'rank'
                                ? trackSort.dir === 'asc'
                                  ? 'ascending'
                                  : 'descending'
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              aria-description="Sortable"
                              onClick={() => toggleTrackSort('rank')}
                              className="flex items-center gap-1 hover:text-white cursor-pointer"
                            >
                              #
                            </button>
                          </th>
                          <th
                            scope="col"
                            className="py-2"
                            aria-sort={
                              trackSort.key === 'title'
                                ? trackSort.dir === 'asc'
                                  ? 'ascending'
                                  : 'descending'
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              aria-description="Sortable"
                              onClick={() => toggleTrackSort('title')}
                              className="flex items-center gap-1 hover:text-white cursor-pointer"
                            >
                              Title <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th
                            scope="col"
                            className="py-2"
                            aria-sort={
                              trackSort.key === 'plays'
                                ? trackSort.dir === 'asc'
                                  ? 'ascending'
                                  : 'descending'
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              aria-description="Sortable"
                              onClick={() => toggleTrackSort('plays')}
                              className="flex items-center gap-1 hover:text-white cursor-pointer"
                            >
                              Lượt nghe <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th
                            scope="col"
                            className="py-2"
                            aria-sort={
                              trackSort.key === 'minutes'
                                ? trackSort.dir === 'asc'
                                  ? 'ascending'
                                  : 'descending'
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              aria-description="Sortable"
                              onClick={() => toggleTrackSort('minutes')}
                              className="flex items-center gap-1 hover:text-white cursor-pointer"
                            >
                              Tổng phút <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th
                            scope="col"
                            className="py-2"
                            aria-sort={
                              trackSort.key === 'first'
                                ? trackSort.dir === 'asc'
                                  ? 'ascending'
                                  : 'descending'
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              aria-description="Sortable"
                              onClick={() => toggleTrackSort('first')}
                              className="flex items-center gap-1 hover:text-white cursor-pointer"
                            >
                              Nghe từ <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th
                            scope="col"
                            className="py-2"
                            aria-sort={
                              trackSort.key === 'last'
                                ? trackSort.dir === 'asc'
                                  ? 'ascending'
                                  : 'descending'
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              aria-description="Sortable"
                              onClick={() => toggleTrackSort('last')}
                              className="flex items-center gap-1 hover:text-white cursor-pointer"
                            >
                              Gần nhất <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th scope="col" className="py-2 text-right pr-2">
                            <Clock className="w-3.5 h-3.5 inline" />
                          </th>
                          {view === 'tracks' && (
                            <th scope="col" className="py-2 pl-2">
                              Lịch sử hạng
                            </th>
                          )}
                          <th scope="col" className="py-2 text-right pr-2">
                            Thao tác
                          </th>
                        </tr>
                      </thead>
                      <tbody
                        key={`${view}-${timeRange}-${selectedTopYear}-${trackRankMetric}`}
                        className="divide-y divide-white/[0.03]"
                      >
                        {displayedTracks.slice(0, trackRenderLimit).map(({ track, stat }, rowIdx) => {
                          const isPlayingThis = playback?.item?.id === track.id;
                          const checked = selectedUris.has(track.uri);
                          const canEditPlaylist =
                            view === 'playlist' &&
                            selectedPlaylist?.id !== LIKED_PLAYLIST_ID &&
                            selectedPlaylist?.owner?.id === user.id;
                          const tHist =
                            historyStats?.trackRankHistory?.[track.uri] ??
                            historyStats?.trackRankHistory?.[
                              `${track.name.toLowerCase()}::${(track.artists?.[0]?.name ?? '').toLowerCase()}`
                            ] ??
                            [];
                          const tPeriodHist =
                            historyStats?.trackPeriodRankHistory?.[track.uri] ??
                            historyStats?.trackPeriodRankHistory?.[
                              `${track.name.toLowerCase()}::${(track.artists?.[0]?.name ?? '').toLowerCase()}`
                            ] ??
                            [];
                          const p4w = tPeriodHist.find((p) => p.period === '4w');
                          const p6m = tPeriodHist.find((p) => p.period === '6m');
                          const p1y = tPeriodHist.find((p) => p.period === '1y');
                          const pAll = tPeriodHist.find((p) => p.period === 'all');

                          const usePlaysRank =
                            trackSort.key === 'plays' ||
                            (trackSort.key !== 'minutes' && trackRankMetric === 'plays');
                          const getRk = (p?: { rank: number; rankByPlays?: number }) =>
                            p ? (usePlaysRank ? p.rankByPlays ?? p.rank : p.rank) : 0;

                          const targetYear =
                            selectedTopYear !== 'all'
                              ? selectedTopYear
                              : String(new Date().getFullYear());
                          const prevYearStr = String(Number(targetYear) - 1);
                          const latestPoint = tHist.find((p) => p.year === targetYear);
                          const prevPoint = tHist.find((p) => p.year === prevYearStr);

                          const periodCur =
                            timeRange === 'short_term'
                              ? p4w
                              : timeRange === 'medium_term'
                                ? p6m
                                : timeRange === 'long_term'
                                  ? p1y
                                  : undefined;
                          const periodBase =
                            timeRange === 'short_term'
                              ? p6m
                              : timeRange === 'medium_term'
                                ? p1y
                                : timeRange === 'long_term'
                                  ? pAll
                                  : undefined;

                          let rankDelta: number | null = null;
                          let isNewRank = false;
                          let deltaTooltip = '';

                          if (selectedTopYear !== 'all') {
                            if (latestPoint && prevPoint) {
                              rankDelta = getRk(prevPoint) - getRk(latestPoint);
                              deltaTooltip = `So với năm ${prevPoint.year}: #${getRk(prevPoint)} → ${latestPoint.year}: #${getRk(latestPoint)}`;
                            } else if (latestPoint && !prevPoint && targetYear !== '2019') {
                              isNewRank = true;
                              deltaTooltip = `Mới trong năm ${latestPoint.year}: #${getRk(latestPoint)}`;
                            }
                          } else if (timeRange !== 'all_time') {
                            if (periodCur && periodBase) {
                              rankDelta = getRk(periodBase) - getRk(periodCur);
                              deltaTooltip = `So với ${periodBase.label}: #${getRk(periodBase)} → ${periodCur.label}: #${getRk(periodCur)}`;
                            } else if (periodCur && !periodBase) {
                              isNewRank = true;
                              deltaTooltip = `Mới vào bảng ${periodCur.label}: #${getRk(periodCur)}`;
                            }
                          }
                          return (
                            <tr
                              key={`${track.id}-${rowIdx}`}
                              onClick={() => {
                                setSelectedTrack(track);
                                setModalTarget({ type: 'track', track });
                              }}
                              className="perf-row hover:bg-white/[0.06] group transition cursor-pointer"
                            >
                              <td
                                className="py-2 px-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSelectUri(track.uri, rowIdx, e.shiftKey);
                                  }}
                                  onChange={() => {}}
                                  title="Click để chọn • Giữ Shift + Click để chọn nguyên khoảng"
                                  className="accent-[var(--accent-primary)] cursor-pointer"
                                />
                              </td>
                              <td
                                className={`py-2 text-xs tabular-nums ${
                                  isPlayingThis
                                    ? 'text-[var(--accent-primary)] font-bold'
                                    : 'text-zinc-400'
                                }`}
                              >
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedTrack(track);
                                      void handlePlayTracks([track.uri]);
                                    }}
                                    className="p-1.5 rounded-full bg-white/[0.06] hover:bg-[var(--accent-primary)] hover:text-black text-zinc-200 transition cursor-pointer"
                                    title="Phát bài này"
                                  >
                                    <Play className="w-3 h-3 fill-current" />
                                  </button>
                                  <span className="w-5 text-center">{rowIdx + 1}</span>
                                  {view === 'tracks' && rankDelta !== null && rankDelta !== 0 && (
                                    <span
                                      className={`text-[10px] font-bold px-1 rounded ${
                                        rankDelta > 0
                                          ? 'text-emerald-300 bg-emerald-500/15'
                                          : 'text-rose-300 bg-rose-500/15'
                                      }`}
                                      title={deltaTooltip}
                                    >
                                      {rankDelta > 0 ? `▲${rankDelta}` : `▼${Math.abs(rankDelta)}`}
                                    </span>
                                  )}
                                  {view === 'tracks' && isNewRank && (
                                    <span
                                      className="text-[9px] font-bold px-1 rounded text-cyan-300 bg-cyan-500/15"
                                      title={deltaTooltip}
                                    >
                                      Mới
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 pr-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  {track.album?.images?.[0]?.url && (
                                    <img
                                      src={track.album.images[0].url}
                                      alt={track.name}
                                      loading="lazy"
                                      decoding="async"
                                      className="w-9 h-9 rounded object-cover shrink-0"
                                    />
                                  )}
                                  <div className="min-w-0 max-w-[280px]">
                                    <div
                                      className={`text-sm font-medium truncate ${
                                        isPlayingThis
                                          ? 'text-[var(--accent-primary)]'
                                          : 'text-white'
                                      }`}
                                    >
                                      {track.name}
                                    </div>
                                    <div className="text-xs text-zinc-400 truncate">
                                      {(track.artists ?? []).map((a) => a.name).join(', ')}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-2 text-xs text-zinc-200 tabular-nums whitespace-nowrap pr-3">
                                {stat ? `${stat.plays} lần` : '—'}
                              </td>
                              <td className="py-2 text-xs text-zinc-200 tabular-nums whitespace-nowrap pr-3">
                                {stat ? formatMinutes(stat.msPlayed) : '—'}
                              </td>
                              <td className="py-2 text-xs text-zinc-400 tabular-nums whitespace-nowrap pr-3">
                                {formatShortDate(stat?.firstPlayedTs)}
                              </td>
                              <td className="py-2 text-xs text-zinc-400 whitespace-nowrap pr-3">
                                {formatRelativeDays(stat?.lastPlayedTs)}
                              </td>
                              <td className="py-2 pr-2 text-xs text-zinc-400 text-right tabular-nums">
                                {formatTrackDuration(track.duration_ms)}
                              </td>
                              {view === 'tracks' && (
                                <td
                                  className="py-2 pl-2 text-[10px] text-zinc-400 max-w-[220px]"
                                  title={
                                    rankHistoryMode === 'periods'
                                      ? tPeriodHist.map((p) => `${p.label}: #${getRk(p)} (${p.plays} lượt)`).join(' • ')
                                      : tHist.map((p) => `${p.year}: #${getRk(p)} (${p.plays} lượt)`).join(' • ')
                                  }
                                >
                                  {rankHistoryMode === 'periods' ? (
                                    tPeriodHist.length > 0 ? (
                                      <div className="flex flex-wrap gap-1">
                                        {tPeriodHist.map((p) => (
                                          <span
                                            key={p.period}
                                            className="px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-300 tabular-nums"
                                          >
                                            {p.label}:#{getRk(p)}
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      '—'
                                    )
                                  ) : tHist.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {tHist.slice(-4).map((p) => (
                                        <span
                                          key={p.year}
                                          className="px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-300 tabular-nums"
                                        >
                                          {p.year.slice(2)}:#{getRk(p)}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              )}
                              <td
                                className="py-2 pr-2 text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleAddSingleToQueue(track)}
                                    className="px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.14] text-[10px] font-semibold text-zinc-200 whitespace-nowrap cursor-pointer"
                                    title="Thêm bài này vào hàng đợi Queue"
                                  >
                                    + Queue
                                  </button>
                                  {canEditPlaylist && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={rowIdx === 0}
                                        onClick={() => void handleReorderPlaylistTrack(rowIdx, 'up')}
                                        className="p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.15] disabled:opacity-25 text-zinc-300 cursor-pointer"
                                        title="Đưa lên"
                                      >
                                        <ArrowUp className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={rowIdx === displayedTracks.length - 1}
                                        onClick={() => void handleReorderPlaylistTrack(rowIdx, 'down')}
                                        className="p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.15] disabled:opacity-25 text-zinc-300 cursor-pointer"
                                        title="Đưa xuống"
                                      >
                                        <ArrowDown className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleRemovePlaylistTrack(track)}
                                        className="p-1 rounded-md bg-white/[0.05] hover:bg-rose-500/25 text-zinc-400 hover:text-rose-300 cursor-pointer"
                                        title="Xóa bài này khỏi playlist"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {displayedTracks.length > trackRenderLimit && (
                      <div className="px-4 py-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                        <span>
                          Đang hiển thị {Math.min(trackRenderLimit, displayedTracks.length)} /{' '}
                          {displayedTracks.length} bài (giới hạn DOM để cuộn mượt)
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setTrackRenderLimit((l) => l + 150)}
                            className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white font-semibold cursor-pointer"
                          >
                            + Xem thêm 150 bài
                          </button>
                          <button
                            type="button"
                            onClick={() => setTrackRenderLimit(displayedTracks.length)}
                            className="px-3 py-1 rounded-full bg-[var(--accent-primary)]/20 hover:bg-[var(--accent-primary)]/35 text-[var(--accent-primary)] font-semibold cursor-pointer"
                          >
                            Hiện tất cả ({displayedTracks.length})
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Recommended Tracks Section */}
                {recommendedTracks.length > 0 && (
                  <div className="p-4 rounded-lg bg-[#18181b] border border-white/10 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold flex items-center gap-2">
                        <Wand2 className="w-4 h-4 text-[var(--accent-primary)]" />
                        Nhạc gợi ý hợp gu ({recommendedTracks.length} bài)
                      </h3>
                      <button
                        onClick={() =>
                          setSelectedUris((prev) => {
                            const next = new Set(prev);
                            recommendedTracks.forEach((t) => next.add(t.uri));
                            return next;
                          })
                        }
                        className="text-xs text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        Chọn tất cả gợi ý
                      </button>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {recommendedTracks.map((t) => (
                        <div
                          key={t.id}
                          className="flex items-center gap-2.5 p-2 rounded-md bg-black/30 hover:bg-black/50 transition"
                        >
                          <input
                            type="checkbox"
                            checked={selectedUris.has(t.uri)}
                            onChange={() => toggleSelectUri(t.uri)}
                            className="accent-[var(--accent-primary)] cursor-pointer"
                          />
                          {t.album?.images?.[0]?.url && (
                            <img
                              src={t.album.images[0].url}
                              alt={t.name}
                              onClick={() => void handlePlayTracks([t.uri])}
                              className="w-9 h-9 rounded object-cover cursor-pointer shrink-0"
                            />
                          )}
                          <div
                            onClick={() => void handlePlayTracks([t.uri])}
                            className="flex-1 min-w-0 cursor-pointer"
                          >
                            <div className="text-xs font-semibold truncate">{t.name}</div>
                            <div className="text-[11px] text-zinc-400 truncate">
                              {(t.artists ?? []).map((a) => a.name).join(', ')}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Top Artists Stat Table or Grid */}
            {view === 'artists' &&
              (artistLayout === 'table' ? (
                <div className="overflow-x-auto" role="region" tabIndex={0}>
                  <table className="w-full text-left border-collapse min-w-[640px]">
                    <thead>
                      <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400">
                        <th scope="col" className="w-10 py-2">
                          <button
                            type="button"
                            onClick={() => toggleArtistSort('rank')}
                            className="hover:text-white cursor-pointer"
                          >
                            #
                          </button>
                        </th>
                        <th scope="col" className="py-2">
                          <button
                            type="button"
                            onClick={() => toggleArtistSort('name')}
                            className="flex items-center gap-1 hover:text-white cursor-pointer"
                          >
                            Nghệ sĩ <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th scope="col" className="py-2">
                          <button
                            type="button"
                            onClick={() => toggleArtistSort('tracksCount')}
                            className="flex items-center gap-1 hover:text-white cursor-pointer"
                          >
                            Số bài <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th scope="col" className="py-2">
                          <button
                            type="button"
                            onClick={() => toggleArtistSort('minutes')}
                            className="flex items-center gap-1 hover:text-white cursor-pointer"
                          >
                            Tổng phút <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th scope="col" className="py-2">
                          <button
                            type="button"
                            onClick={() => toggleArtistSort('first')}
                            className="flex items-center gap-1 hover:text-white cursor-pointer"
                          >
                            Nghe từ <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th scope="col" className="py-2">
                          <button
                            type="button"
                            onClick={() => toggleArtistSort('last')}
                            className="flex items-center gap-1 hover:text-white cursor-pointer"
                          >
                            Gần nhất <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th scope="col" className="py-2 pl-2">
                          Lịch sử hạng
                        </th>
                      </tr>
                    </thead>
                    <tbody
                      key={`artists-${timeRange}-${selectedTopYear}-${artistRankMetric}`}
                      className="divide-y divide-white/[0.03]"
                    >
                      {displayedArtists.map(({ artist, stat }, aIdx) => {
                        const aHist = historyStats?.artistRankHistory?.[artist.name.toLowerCase()] ?? [];
                        const aPeriodHist =
                          historyStats?.artistPeriodRankHistory?.[artist.name.toLowerCase()] ?? [];
                        const ap4w = aPeriodHist.find((p) => p.period === '4w');
                        const ap6m = aPeriodHist.find((p) => p.period === '6m');
                        const ap1y = aPeriodHist.find((p) => p.period === '1y');
                        const apAll = aPeriodHist.find((p) => p.period === 'all');

                        const useTracksRankA =
                          artistSort.key === 'tracksCount' ||
                          (artistSort.key !== 'minutes' && artistRankMetric === 'tracksCount');
                        const getArtistRk = (p?: { rank: number; rankByTracks?: number }) =>
                          p ? (useTracksRankA ? p.rankByTracks ?? p.rank : p.rank) : 0;

                        const targetYearA =
                          selectedTopYear !== 'all'
                            ? selectedTopYear
                            : String(new Date().getFullYear());
                        const prevYearAStr = String(Number(targetYearA) - 1);
                        const latestA = aHist.find((p) => p.year === targetYearA);
                        const prevA = aHist.find((p) => p.year === prevYearAStr);

                        const aPerCur =
                          timeRange === 'short_term'
                            ? ap4w
                            : timeRange === 'medium_term'
                              ? ap6m
                              : timeRange === 'long_term'
                                ? ap1y
                                : undefined;
                        const aPerBase =
                          timeRange === 'short_term'
                            ? ap6m
                            : timeRange === 'medium_term'
                              ? ap1y
                              : timeRange === 'long_term'
                                ? apAll
                                : undefined;

                        let aDelta: number | null = null;
                        let isNewRankA = false;
                        let aDeltaTooltip = '';

                        if (selectedTopYear !== 'all') {
                          if (latestA && prevA) {
                            aDelta = getArtistRk(prevA) - getArtistRk(latestA);
                            aDeltaTooltip = `So với năm ${prevA.year}: #${getArtistRk(prevA)} → ${latestA.year}: #${getArtistRk(latestA)}`;
                          } else if (latestA && !prevA && targetYearA !== '2019') {
                            isNewRankA = true;
                            aDeltaTooltip = `Mới trong năm ${latestA.year}: #${getArtistRk(latestA)}`;
                          }
                        } else if (timeRange !== 'all_time') {
                          if (aPerCur && aPerBase) {
                            aDelta = getArtistRk(aPerBase) - getArtistRk(aPerCur);
                            aDeltaTooltip = `So với ${aPerBase.label}: #${getArtistRk(aPerBase)} → ${aPerCur.label}: #${getArtistRk(aPerCur)}`;
                          } else if (aPerCur && !aPerBase) {
                            isNewRankA = true;
                            aDeltaTooltip = `Mới vào bảng ${aPerCur.label}: #${getArtistRk(aPerCur)}`;
                          }
                        }
                        return (
                        <tr
                          key={`${artist.id}-${aIdx}`}
                          onClick={() => {
                            setSelectedArtist(artist);
                            setModalTarget({ type: 'artist', name: artist.name, artist });
                          }}
                          className={`perf-row hover:bg-white/[0.06] cursor-pointer transition ${
                            selectedArtist?.id === artist.id ? 'bg-white/[0.08]' : ''
                          }`}
                        >
                          <td className="py-2.5 text-xs text-zinc-400 tabular-nums">
                            <div className="flex items-center gap-1">
                              <span>{aIdx + 1}</span>
                              {aDelta !== null && aDelta !== 0 && (
                                <span
                                  className={`text-[10px] font-bold px-1 rounded ${
                                    aDelta > 0
                                      ? 'text-emerald-300 bg-emerald-500/15'
                                      : 'text-rose-300 bg-rose-500/15'
                                  }`}
                                  title={aDeltaTooltip}
                                >
                                  {aDelta > 0 ? `▲${aDelta}` : `▼${Math.abs(aDelta)}`}
                                </span>
                              )}
                              {isNewRankA && (
                                <span
                                  className="text-[9px] font-bold px-1 rounded text-cyan-300 bg-cyan-500/15"
                                  title={aDeltaTooltip}
                                >
                                  Mới
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-3">
                              {artist.images?.[0]?.url && (
                                <img
                                  src={artist.images[0].url}
                                  alt={artist.name}
                                  className="w-9 h-9 rounded-full object-cover shrink-0"
                                />
                              )}
                              <div>
                                <div className="text-sm font-semibold">{artist.name}</div>
                                <div className="text-[11px] text-zinc-400">
                                  {(
                                    (artist.genres?.length ? artist.genres : artistGenresMap[artist.name.toLowerCase()]) ??
                                    []
                                  )
                                    .slice(0, 2)
                                    .join(', ') || 'Artist'}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 text-xs font-medium tabular-nums">
                            {stat ? `${stat.uniqueTracksCount} bài` : '—'}
                          </td>
                          <td className="py-2.5 text-xs font-medium tabular-nums">
                            {stat ? formatMinutes(stat.msPlayed) : '—'}
                          </td>
                          <td className="py-2.5 text-xs text-zinc-400 tabular-nums">
                            {formatShortDate(stat?.firstPlayedTs)}
                          </td>
                          <td className="py-2.5 text-xs text-zinc-400">
                            {formatRelativeDays(stat?.lastPlayedTs)}
                          </td>
                          <td
                            className="py-2.5 pl-2 text-[10px] text-zinc-400 max-w-[220px]"
                            title={
                              rankHistoryMode === 'periods'
                                ? aPeriodHist.map((p) => `${p.label}: #${getArtistRk(p)} (${p.plays} lượt)`).join(' • ')
                                : aHist.map((p) => `${p.year}: #${getArtistRk(p)} (${p.plays} lượt)`).join(' • ')
                            }
                          >
                            {rankHistoryMode === 'periods' ? (
                              aPeriodHist.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {aPeriodHist.map((p) => (
                                    <span
                                      key={p.period}
                                      className="px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-300 tabular-nums"
                                    >
                                      {p.label}:#{getArtistRk(p)}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                '—'
                              )
                            ) : aHist.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {aHist.slice(-4).map((p) => (
                                  <span
                                    key={p.year}
                                    className="px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-300 tabular-nums"
                                  >
                                    {p.year.slice(2)}:#{getArtistRk(p)}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {displayedArtists.map(({ artist, stat }, aIdx) => (
                    <div
                      key={`${artist.id}-${aIdx}`}
                      onClick={() => {
                        setSelectedArtist(artist);
                        setModalTarget({ type: 'artist', name: artist.name, artist });
                      }}
                      className={`perf-card p-4 rounded-2xl glass-card chromatic-card-hover cursor-pointer space-y-3 ${
                        selectedArtist?.id === artist.id
                          ? 'border-[var(--accent-primary)] bg-white/[0.08]'
                          : ''
                      }`}
                    >
                      <div className="relative">
                        {artist.images?.[0]?.url ? (
                          <img
                            src={artist.images[0].url}
                            alt={artist.name}
                            className="w-full aspect-square rounded-full object-cover shadow-lg"
                          />
                        ) : (
                          <div className="w-full aspect-square rounded-full bg-zinc-800" />
                        )}
                        <span className="absolute bottom-1 right-1 px-2 py-0.5 rounded-full bg-black/80 text-[11px] font-bold text-[var(--accent-primary)]">
                          #{aIdx + 1}
                        </span>
                      </div>
                      <div>
                        <div className="font-bold text-sm truncate">{artist.name}</div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {stat
                            ? `${stat.uniqueTracksCount} bài • ${formatMinutes(stat.msPlayed)}`
                            : (artist.genres ?? []).slice(0, 2).join(', ') || 'Artist'}
                        </div>
                        {stat && (
                          <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
                            Từ {formatShortDate(stat.firstPlayedTs)} •{' '}
                            {formatRelativeDays(stat.lastPlayedTs)}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ))}

            {view === 'playlists' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                    <div className="relative flex-1 min-w-[200px] max-w-xs">
                      <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={playlistSearch}
                        onChange={(e) => setPlaylistSearch(e.target.value)}
                        placeholder="Tìm trong danh sách playlist..."
                        className="w-full bg-white/[0.05] border border-white/10 rounded-full pl-9 pr-4 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[var(--accent-primary)] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1 bg-black/30 p-1 rounded-full text-[11px]">
                      {(
                        [
                          { id: 'default', label: 'Mặc định' },
                          { id: 'name', label: 'Tên A–Z' },
                          { id: 'tracks', label: 'Số bài' },
                          { id: 'owner', label: 'Của tôi' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPlaylistSortBy(opt.id)}
                          className={`px-2.5 py-1 rounded-full font-semibold transition cursor-pointer ${
                            playlistSortBy === opt.id
                              ? 'bg-white text-black'
                              : 'text-zinc-300 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setPlaylistOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}
                        className="px-2.5 py-1 rounded-full font-semibold text-zinc-200 bg-white/10 hover:bg-white/20 transition cursor-pointer"
                        title="Đảo thứ tự Tăng dần / Giảm dần"
                      >
                        {playlistOrder === 'asc' ? '↑ Tăng' : '↓ Giảm'}
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setView('mixer')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--accent-primary)] text-black text-xs font-bold hover:brightness-110 cursor-pointer shadow-lg"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Mở Mix Studio → Queue (Ctrl+Q)
                  </button>
                </div>

                {playlists.length === 0 && likedTracks.length === 0 ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                      <button
                        type="button"
                        onClick={() => void handleOpenLikedSongs(false)}
                        className="p-3.5 rounded-2xl glass-card chromatic-card-hover text-left space-y-2.5 cursor-pointer group border border-pink-400/30"
                      >
                        <div className="w-full aspect-square rounded-xl bg-gradient-to-br from-indigo-600 via-purple-500 to-pink-500 flex items-center justify-center shadow-lg">
                          <Heart className="w-10 h-10 text-white fill-white" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate">Liked Songs</div>
                          <div className="text-[11px] text-zinc-400 truncate">
                            Bài hát đã thích • Bấm để tải
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                    {/* Pinned Liked Songs Card */}
                    {(!playlistSearch.trim() ||
                      'liked songs bài hát đã thích'.includes(playlistSearch.trim().toLowerCase())) && (
                      <div
                        onClick={() => void handleOpenLikedSongs(false)}
                        className="perf-card relative p-3.5 rounded-2xl glass-card chromatic-card-hover text-left space-y-2.5 cursor-pointer group border border-pink-400/35"
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePinPlaylist(LIKED_PLAYLIST_ID);
                          }}
                          className={`absolute top-2.5 right-2.5 z-10 p-1.5 rounded-full backdrop-blur-sm transition cursor-pointer ${
                            pinnedPlaylistIds.has(LIKED_PLAYLIST_ID)
                              ? 'bg-amber-400 text-black'
                              : 'bg-black/50 text-zinc-300 opacity-0 group-hover:opacity-100'
                          }`}
                          title="Ghim / Bỏ ghim"
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                        <div className="w-full aspect-square rounded-xl bg-gradient-to-br from-indigo-600 via-purple-500 to-pink-500 flex items-center justify-center shadow-lg group-hover:scale-[1.02] transition-transform">
                          <Heart className="w-11 h-11 text-white fill-white drop-shadow" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate flex items-center gap-1">
                            <span>Liked Songs</span>
                          </div>
                          <div className="text-[11px] text-pink-200/80 truncate">
                            {likedTracks.length > 0
                              ? `${likedTracks.length.toLocaleString('vi-VN')} bài đã thích`
                              : 'Bấm để tải từ Spotify'}
                          </div>
                        </div>
                      </div>
                    )}

                    {playlists
                      .map((pl, idx) => ({ pl, idx }))
                      .filter(({ pl }) => {
                        const q = playlistSearch.trim().toLowerCase();
                        return !q || pl.name.toLowerCase().includes(q);
                      })
                      .sort((a, b) => {
                        const pa = pinnedPlaylistIds.has(a.pl.id) ? 0 : 1;
                        const pb = pinnedPlaylistIds.has(b.pl.id) ? 0 : 1;
                        if (pa !== pb) return pa - pb;
                        const factor = playlistOrder === 'asc' ? 1 : -1;
                        if (playlistSortBy === 'name') {
                          return factor * collator.compare(a.pl.name, b.pl.name);
                        }
                        if (playlistSortBy === 'tracks') {
                          const ca = a.pl.tracks?.total ?? a.pl.items?.total ?? 0;
                          const cb = b.pl.tracks?.total ?? b.pl.items?.total ?? 0;
                          return factor * (ca - cb);
                        }
                        if (playlistSortBy === 'owner') {
                          const oa = a.pl.owner?.id === user.id ? 0 : 1;
                          const ob = b.pl.owner?.id === user.id ? 0 : 1;
                          return factor * (oa - ob || a.idx - b.idx);
                        }
                        return factor * (a.idx - b.idx);
                      })
                      .map(({ pl }) => {
                        const count = pl.tracks?.total ?? pl.items?.total;
                        const isPinned = pinnedPlaylistIds.has(pl.id);
                        return (
                          <div
                            key={pl.id}
                            onClick={() => void handleOpenPlaylist(pl)}
                            className={`perf-card relative p-3.5 rounded-2xl glass-card chromatic-card-hover text-left space-y-2.5 cursor-pointer group ${
                              isPinned ? 'border-amber-400/40' : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                togglePinPlaylist(pl.id);
                              }}
                              className={`absolute top-2.5 right-2.5 z-10 p-1.5 rounded-full transition cursor-pointer ${
                                isPinned
                                  ? 'bg-amber-400 text-black shadow'
                                  : 'bg-black/60 text-zinc-300 opacity-0 group-hover:opacity-100 hover:text-white'
                              }`}
                              title={isPinned ? 'Bỏ ghim playlist' : 'Ghim playlist lên đầu'}
                            >
                              <Pin className="w-3 h-3" />
                            </button>
                            {pl.images?.[0]?.url ? (
                              <img
                                src={pl.images[0].url}
                                alt={pl.name}
                                className="w-full aspect-square rounded-xl object-cover shadow-lg group-hover:scale-[1.02] transition-transform"
                              />
                            ) : (
                              <div className="w-full aspect-square rounded-xl bg-zinc-800/80 flex items-center justify-center">
                                <ListMusic className="w-8 h-8 text-zinc-500" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-white truncate">{pl.name}</div>
                              <div className="text-[11px] text-zinc-400 truncate">
                                {typeof count === 'number' && count > 0 ? `${count} bài` : 'Playlist'} •{' '}
                                {pl.owner?.display_name ?? 'Spotify'}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            {view === 'mixer' && (
              <QueueMixerModal
                open={true}
                embedded={true}
                onClose={() => setView('playlists')}
                clientId={clientId}
                tokens={tokens}
                playlists={playlists}
                topTracks={topTracks}
                topArtists={timeRange === 'all_time' ? fullTimeArtists : topArtists}
                likedTracks={likedTracks}
                playingTrack={playback?.item ?? selectedTrack ?? topTracks[0] ?? null}
                pinnedPlaylistIds={pinnedPlaylistIds}
                historyStats={historyStats}
                artistGenresMap={artistGenresMap}
                onLoadLikedSongs={() => loadLikedSongs(false)}
                onTokensUpdated={setTokens}
                onSuccessNotice={(msg) => {
                  setNotice(msg);
                  setTimeout(() => setNotice(null), 4000);
                }}
                onCreatedPlaylist={(pl) => {
                  setPlaylists((prev) => [pl, ...prev]);
                }}
                onUpdateArtistGenres={(keys, genres) => {
                  saveArtistGenresOverride(keys, genres);
                  setArtistGenresMap(loadCachedArtistGenres());
                }}
              />
            )}

            {view === 'tierlist' && (
              <TierListView
                topTracks={topTracks}
                likedTracks={likedTracks}
                playingTrack={playback?.item ?? selectedTrack ?? topTracks[0] ?? null}
                historyStats={historyStats}
                artistGenresMap={artistGenresMap}
                onPlayTrack={(uri) => void handlePlayTracks([uri])}
                onQueueTrack={(uri, name) => void handleQueueTrack(uri, name)}
                onPlayTrackList={(uris) => void handlePlayTracks(uris)}
                onUpdateArtistGenres={(artistKeys, genres) => {
                  saveArtistGenresOverride(artistKeys, genres);
                  setArtistGenresMap(loadCachedArtistGenres());
                }}
              />
            )}

            {view === 'genres' && (
              <GenreManagerView
                artistGenresMap={artistGenresMap}
                topArtists={timeRange === 'all_time' ? fullTimeArtists : topArtists}
                topTracks={topTracks}
                likedTracks={likedTracks}
                historyStats={historyStats}
                onBatchUpdateGenres={(updates, noticeMsg) => {
                  saveBatchArtistGenresOverride(updates);
                  setArtistGenresMap(loadCachedArtistGenres());
                  setNotice(noticeMsg);
                  setTimeout(() => setNotice(null), 4000);
                }}
                onRefreshGenres={(noticeMsg) => {
                  setArtistGenresMap(loadCachedArtistGenres());
                  setNotice(noticeMsg);
                  setTimeout(() => setNotice(null), 4000);
                }}
              />
            )}

            {view === 'story' && (
              <StoryMode
                user={user}
                timeRange={timeRange}
                topTracks={timeRange === 'all_time' ? fullTimeTracks : topTracks}
                topArtists={timeRange === 'all_time' ? fullTimeArtists : topArtists}
                historyStats={historyStats}
                periodScreenTime={periodScreenTime}
                yearlyOverview={yearlyOverview}
                artistImagesCache={artistImagesCache}
                artistGenresMap={artistGenresMap}
                themeId={theme.presetId}
                onChangeTimeRange={(r) => setTimeRange(r)}
                onPlayTrack={(uri) => void handlePlayTracks([uri])}
              />
            )}

            {view === 'race' && <BarChartRace artistGenresMap={artistGenresMap} />}

            {view === 'data' && (
              <DataSyncPanel
                clientId={clientId}
                tokens={tokens}
                artistGenresMap={artistGenresMap}
                onTokensUpdated={(updated) => setTokens(updated)}
                onStatsUpdated={(s) => setHistoryStats(s)}
              />
            )}

            {view === 'themes' && (
              <ThemeSettingsPanel
                theme={theme}
                onChangeTheme={(next) => setTheme(next)}
                onGenresReset={() => setArtistGenresMap(loadCachedArtistGenres())}
              />
            )}
          </motion.div>

          {/* Floating Bulk Action Bar when tracks are checked */}
          {selectedUris.size > 0 && (
            <div className="sticky bottom-3 mx-6 p-3 rounded-xl bg-[#18181b]/95 backdrop-blur-md border border-[var(--accent-primary)]/40 shadow-2xl flex flex-wrap items-center justify-between gap-3 z-30">
              <div className="flex items-center gap-2 text-xs font-bold">
                <span className="px-2 py-0.5 rounded-full bg-[var(--accent-primary)] text-black">
                  {selectedUris.size}
                </span>
                <span>bài đã chọn</span>
                <button
                  onClick={() => setSelectedUris(new Set())}
                  className="text-zinc-400 hover:text-white underline ml-1 cursor-pointer"
                >
                  Bỏ chọn
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBulkShuffle((s) => !s)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                    bulkShuffle
                      ? 'bg-[#c9e265] text-black border-[#c9e265]'
                      : 'bg-white/10 text-zinc-200 border-white/15 hover:bg-white/20'
                  }`}
                  title="Bật để xáo trộn (Shuffle) danh sách bài đã chọn trước khi phát / thêm Queue"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Shuffle {bulkShuffle ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkPlayNow()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-400 text-black text-xs font-bold hover:brightness-110 disabled:opacity-40 cursor-pointer"
                  title="Phát ngay các bài đã chọn (tối đa 500 bài)"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Phát ngay
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkAddToQueue()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                  title="Nối toàn bộ các bài đã chọn vào hàng đợi Queue đang phát"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  + Add to Queue
                </button>

                {playlists.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={targetPlaylistId}
                      onChange={(e) => setTargetPlaylistId(e.target.value)}
                      className="bg-black/60 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white max-w-[160px]"
                    >
                      {playlists.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => void handleBulkAddExisting()}
                      disabled={bulkBusy}
                      className="px-3 py-1.5 rounded-lg bg-white text-black text-xs font-bold hover:brightness-90 cursor-pointer"
                    >
                      Thêm vào list
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="Tên playlist mới..."
                    className="bg-black/60 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white w-36"
                  />
                  <button
                    onClick={() => void handleBulkCreatePlaylist()}
                    disabled={bulkBusy || !newPlaylistName.trim()}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--accent-primary)] text-black text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tạo mới
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>

        {/* Collapsible Right Bar: Now Playing Stats, Artist Stats & Real-time Lyrics */}
        {rightOpen && (
          <aside className="w-[305px] shrink-0 glass-panel rounded-[var(--radius-card)] overflow-y-auto hidden xl:flex flex-col p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center p-0.5 rounded-full bg-white/[0.06] border border-white/10">
                <button
                  type="button"
                  onClick={() => setRightTab('now')}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                    rightTab === 'now'
                      ? 'bg-[var(--accent-primary)] text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Đang phát & Stat
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('lyrics')}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                    rightTab === 'lyrics'
                      ? 'bg-[var(--accent-primary)] text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Lời bài hát
                </button>
              </div>
              <button
                type="button"
                onClick={() => setRightOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                title="Thu gọn thanh bên phải"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {(() => {
              const playingTrack = playback?.item ?? selectedTrack ?? topTracks[0] ?? null;
              const playingStat = playingTrack ? getTrackLocalStat(playingTrack) : undefined;
              const artistName = playingTrack?.artists?.[0]?.name ?? '';
              const artistObj = artistName
                ? topArtists.find((a) => a.name.toLowerCase() === artistName.toLowerCase()) ?? null
                : null;
              const artistPortrait =
                artistObj?.images?.[0]?.url ??
                (artistName ? artistImagesCache[artistName.toLowerCase()] : undefined);
              const artistStat = artistName ? getArtistLocalStat(artistName) : undefined;
              const artistGenres =
                (artistObj?.genres?.length
                  ? artistObj.genres
                  : artistName
                    ? artistGenresMap[artistName.toLowerCase()]
                    : undefined) ?? [];

              if (rightTab === 'lyrics') {
                return (
                  <div className="flex-1 flex flex-col min-h-0 space-y-3">
                    {playingTrack && (
                      <div className="p-3 rounded-2xl glass-card flex items-center gap-3">
                        {playingTrack.album?.images?.[0]?.url && (
                          <img
                            src={playingTrack.album.images[0].url}
                            alt={playingTrack.name}
                            className="w-11 h-11 rounded-lg object-cover shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">
                            {playingTrack.name}
                          </div>
                          <div className="text-[11px] text-zinc-400 truncate">
                            {(playingTrack.artists ?? []).map((a) => a.name).join(', ')}
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="flex-1 min-h-0 p-4 rounded-2xl glass-card overflow-y-auto">
                      <LyricsView
                        trackName={playingTrack?.name}
                        artistName={artistName}
                        albumName={playingTrack?.album?.name}
                        durationMs={playingTrack?.duration_ms}
                        progressMs={playback?.progress_ms ?? 0}
                      />
                    </div>
                  </div>
                );
              }

              return (
                <>
                  {/* Playing Track Stats */}
                  <div className="p-4 rounded-2xl glass-card space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        {playback?.item ? 'Đang phát • Stat' : 'Bài đang chọn • Stat'}
                      </span>
                      {playingTrack && (
                        <button
                          type="button"
                          onClick={() => setModalTarget({ type: 'track', track: playingTrack })}
                          className="text-[10px] font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                        >
                          Xem tất cả
                        </button>
                      )}
                    </div>
                    {playingTrack ? (
                      <div className="space-y-3">
                        {playingTrack.album?.images?.[0]?.url && (
                          <img
                            src={playingTrack.album.images[0].url}
                            alt={playingTrack.name}
                            onClick={() => setModalTarget({ type: 'track', track: playingTrack })}
                            className="w-full aspect-square rounded-xl object-cover shadow-lg cursor-pointer hover:opacity-95 transition"
                          />
                        )}
                        <div>
                          <div className="font-bold text-sm truncate">{playingTrack.name}</div>
                          <div className="text-xs text-zinc-400 truncate">
                            {(playingTrack.artists ?? []).map((a) => a.name).join(', ')}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                            {playingTrack.album?.name} • {playingTrack.album?.release_date?.slice(0, 4)} •{' '}
                            {formatTrackDuration(playingTrack.duration_ms)}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.05]">
                            <div className="text-[10px] text-zinc-400">Lượt nghe</div>
                            <div className="font-bold text-white">
                              {playingStat ? `${playingStat.plays} lần` : '—'}
                            </div>
                          </div>
                          <div className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.05]">
                            <div className="text-[10px] text-zinc-400">Tổng phút</div>
                            <div className="font-bold text-[var(--accent-primary)]">
                              {playingStat ? formatMinutes(playingStat.msPlayed) : '—'}
                            </div>
                          </div>
                          <div className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.05]">
                            <div className="text-[10px] text-zinc-400">Nghe từ</div>
                            <div className="font-semibold">
                              {formatShortDate(playingStat?.firstPlayedTs)}
                            </div>
                          </div>
                          <div className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.05]">
                            <div className="text-[10px] text-zinc-400">Popularity</div>
                            <div className="font-semibold">
                              {typeof playingTrack.popularity === 'number'
                                ? `${playingTrack.popularity}/100`
                                : '—'}
                            </div>
                          </div>
                        </div>

                        {/* Integrated Now-Playing Mood Judge (Image 2: Reasons, Recalc, Slider, Prev-Track & Duel) */}
                        {(() => {
                          const nowMeta = getTrackUserMeta(playingTrack, userMetaMap);
                          const nowSkip = getSkipMetrics(playingTrack, historyStats);
                          const nowAudio = audioCache[getTrackAudioKey(playingTrack)];
                          const nowTags = getTrackTags(playingTrack, artistGenresMap, nowMeta);
                          const nowMood = estimateTrackMood(playingTrack, nowTags, nowSkip, {
                            audio: nowAudio,
                            userMeta: nowMeta,
                          });

                          const prevRefTrack =
                            prevPlayingTrack && prevPlayingTrack.uri !== playingTrack.uri
                              ? prevPlayingTrack
                              : topTracks.find((x) => x.uri !== playingTrack.uri) ?? null;
                          const prevRefMood = prevRefTrack
                            ? estimateTrackMood(
                                prevRefTrack,
                                getTrackTags(
                                  prevRefTrack,
                                  artistGenresMap,
                                  getTrackUserMeta(prevRefTrack, userMetaMap)
                                ),
                                getSkipMetrics(prevRefTrack, historyStats),
                                {
                                  audio: audioCache[getTrackAudioKey(prevRefTrack)],
                                  userMeta: getTrackUserMeta(prevRefTrack, userMetaMap),
                                }
                              )
                            : null;

                          const duelPool = topTracks.length >= 2 ? topTracks : likedTracks;
                          const duelA = duelPool[sidebarDuelPair[0] % Math.max(1, duelPool.length)];
                          const duelB = duelPool[sidebarDuelPair[1] % Math.max(1, duelPool.length)];
                          const getMoodFor = (tr: SpotifyTrackItem) =>
                            estimateTrackMood(
                              tr,
                              getTrackTags(tr, artistGenresMap, getTrackUserMeta(tr, userMetaMap)),
                              getSkipMetrics(tr, historyStats),
                              {
                                audio: audioCache[getTrackAudioKey(tr)],
                                userMeta: getTrackUserMeta(tr, userMetaMap),
                              }
                            );
                          const pickSidebarDuel = (preferNow = false) => {
                            if (duelPool.length < 2) return;
                            const cap = Math.min(duelPool.length, 50);
                            let a = Math.floor(Math.random() * cap);
                            if (preferNow) {
                              const idx = duelPool.findIndex((x) => x.uri === playingTrack.uri);
                              if (idx >= 0) a = idx;
                            }
                            let b = Math.floor(Math.random() * cap);
                            if (b === a) b = (a + 1) % duelPool.length;
                            setSidebarDuelPair([a, b]);
                          };

                          return (
                            <div className="p-2.5 rounded-xl bg-black/35 border border-white/[0.08] space-y-2">
                              {/* Top status + toggles */}
                              <div className="flex items-center justify-between gap-1 text-[10px]">
                                  <span className="text-zinc-300 font-semibold truncate">
                                    Mood:{' '}
                                    <span className="text-white font-bold">{nowMood.energy}/100</span>{' '}
                                    ({nowMood.label} • {nowMood.valenceLabel})
                                    {nowMood.isManual
                                      ? ' • Khóa'
                                      : moodCalibration &&
                                          (moodCalibration.sampleCount > 0 || moodCalibration.noteCount > 0)
                                        ? ` • Tự học${moodCalibration.sampleCount > 0 ? ` ${moodCalibration.sampleCount} bài` : ''}${moodCalibration.noteCount > 0 ? ` • ${moodCalibration.noteCount} note` : ''}`
                                        : ''}
                                  </span>
                                {view === 'playlist' && selectedPlaylist && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded-full font-bold shrink-0 ${
                                      playlistTracks.some((t) => t.uri === playingTrack.uri)
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-white/10 text-zinc-300'
                                    }`}
                                  >
                                    {playlistTracks.some((t) => t.uri === playingTrack.uri)
                                      ? 'Trong list'
                                      : 'Ngoài list'}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNowJudgePanel((p) => (p === 'mood' ? 'none' : 'mood'))
                                  }
                                  className={`flex-1 py-1 px-1.5 rounded-lg text-[10px] font-bold cursor-pointer ${
                                    nowJudgePanel === 'mood'
                                      ? 'bg-amber-400 text-black'
                                      : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                                  }`}
                                >
                                  Nghĩ sao về bài này?
                                </button>
                                {duelPool.length >= 2 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setNowJudgePanel((p) => (p === 'duel' ? 'none' : 'duel'))
                                    }
                                    className={`py-1 px-2 rounded-lg text-[10px] font-bold cursor-pointer ${
                                      nowJudgePanel === 'duel'
                                        ? 'bg-cyan-400 text-black'
                                        : 'bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                                    }`}
                                  >
                                    So sánh ({sidebarDuelCount})
                                  </button>
                                )}
                              </div>

                              {/* Quick -8 / +8 & Tier S/A/B/C/D */}
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextE = Math.max(0, Math.min(100, nowMood.energy - 8));
                                    saveTrackUserMeta(playingTrack, {
                                      manualEnergy: nextE,
                                      manualMood:
                                        nextE >= 68 ? 'peak' : nextE >= 42 ? 'mid' : 'chill',
                                    });
                                  }}
                                  className="flex-1 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-[10px] font-bold cursor-pointer"
                                >
                                  Nhẹ -8
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextE = Math.max(0, Math.min(100, nowMood.energy + 8));
                                    saveTrackUserMeta(playingTrack, {
                                      manualEnergy: nextE,
                                      manualMood:
                                        nextE >= 68 ? 'peak' : nextE >= 42 ? 'mid' : 'chill',
                                    });
                                  }}
                                  className="flex-1 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[10px] font-bold cursor-pointer"
                                >
                                  Mạnh +8
                                </button>
                              </div>

                              <div className="flex items-center justify-between gap-1">
                                {(['S', 'A', 'B', 'C', 'D'] as TrackTier[]).map((tier) => (
                                  <button
                                    key={tier}
                                    type="button"
                                    onClick={() => saveTrackUserMeta(playingTrack, { tier })}
                                    className={`flex-1 py-0.5 rounded text-[10px] font-black cursor-pointer ${
                                      nowMeta?.tier === tier
                                        ? 'bg-amber-400 text-black'
                                        : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                                    }`}
                                  >
                                    {tier}
                                  </button>
                                ))}
                              </div>

                              {/* Expanded Mood Judge (Image 2) */}
                              {nowJudgePanel === 'mood' && (
                                <div className="pt-2 border-t border-white/10 space-y-2">
                                  {/* Reasons */}
                                  <div className="flex flex-wrap gap-1">
                                    {(nowMood.reasons.length > 0
                                      ? nowMood.reasons
                                      : ['Ước lượng mặc định']
                                    ).map((r) => (
                                      <span
                                        key={r}
                                        className="px-1.5 py-0.5 rounded bg-black/50 border border-white/10 text-[9px] text-zinc-300"
                                      >
                                        {r}
                                      </span>
                                    ))}
                                  </div>

                                  {/* Validate / Recalculate / Re-measure */}
                                  <div className="grid grid-cols-3 gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        saveTrackUserMeta(playingTrack, {
                                          manualEnergy: nowMood.energy,
                                          manualMood:
                                            nowMood.energy >= 68
                                              ? 'peak'
                                              : nowMood.energy >= 42
                                                ? 'mid'
                                                : 'chill',
                                        })
                                      }
                                      className="py-1 px-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-[9px] font-bold border border-emerald-400/30 cursor-pointer"
                                      title="Khóa Mood hiện tại là hợp lý"
                                    >
                                      ✓ Hợp lý
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        saveTrackUserMeta(playingTrack, {
                                          manualEnergy: null,
                                          manualMood: null,
                                        })
                                      }
                                      className="py-1 px-1 rounded bg-white/10 hover:bg-white/20 text-zinc-200 text-[9px] font-semibold cursor-pointer"
                                      title="Tính lại tự động từ Genre/BPM/Audio"
                                    >
                                      ↺ Tính lại
                                    </button>
                                    <button
                                      type="button"
                                      disabled={remeasuringNow}
                                      onClick={async () => {
                                        setRemeasuringNow(true);
                                        await analyzeSingleTrackAudio(playingTrack).catch(() => null);
                                        setRemeasuringNow(false);
                                      }}
                                      className="py-1 px-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 text-[9px] font-bold border border-cyan-400/30 disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-0.5"
                                      title="Đo lại sóng âm 30s (BPM & dBFS)"
                                    >
                                      <Waves className="w-2.5 h-2.5" />
                                      {remeasuringNow ? '...' : 'Đo sóng'}
                                    </button>
                                  </div>

                                  {/* Read-only Visual Intensity Meter (reference only; adjust relatively) */}
                                  <div
                                    className="flex items-center gap-2"
                                    title="Mức Mood tham khảo để so nặng/nhẹ — dùng So với bài trước, Thước mốc đã cân hoặc Nhẹ -8 / Mạnh +8 để điều chỉnh"
                                  >
                                    <div className="relative flex-1 h-2 rounded-full bg-black/55 border border-white/10 overflow-hidden">
                                      <div
                                        className="h-full bg-gradient-to-r from-indigo-400 via-cyan-400 via-amber-400 to-rose-500 rounded-full transition-all"
                                        style={{
                                          width: `${Math.max(2, Math.min(100, nowMood.energy))}%`,
                                        }}
                                      />
                                    </div>
                                    <span className="text-[10px] font-mono font-bold text-amber-300 w-10 text-right">
                                      {nowMood.energy}
                                    </span>
                                  </div>

                                  {/* Anchor Ruler (nearest manually calibrated landmarks) */}
                                  {(() => {
                                    const ruler = findNearestCalibratedAnchors(
                                      nowMood.energy,
                                      getTrackMetaKey(playingTrack),
                                      [...topTracks, ...likedTracks, ...playlistTracks],
                                      userMetaMap
                                    );
                                    const snapEnergy = (val: number) => {
                                      const clamped = Math.max(0, Math.min(100, Math.round(val * 10) / 10));
                                      saveTrackUserMeta(playingTrack, {
                                        manualEnergy: clamped,
                                        manualMood:
                                          clamped >= 68 ? 'peak' : clamped >= 42 ? 'mid' : 'chill',
                                      });
                                    };
                                    return (
                                      <div className="p-1.5 rounded-lg bg-black/40 border border-white/[0.06] space-y-1 text-[9px]">
                                        <div className="flex items-center justify-between text-zinc-400">
                                          <span className="font-semibold">Thước mốc đã cân:</span>
                                          <span>{ruler.totalManual} bài mốc</span>
                                        </div>
                                        {ruler.lower || ruler.upper ? (
                                          <div className="flex flex-wrap gap-1">
                                            {ruler.lower && (
                                              <button
                                                type="button"
                                                onClick={() => snapEnergy(ruler.lower!.energy - 5)}
                                                className="px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 truncate max-w-[115px] cursor-pointer"
                                                title={`Nhẹ hơn "${ruler.lower.track.name}" (${ruler.lower.energy})`}
                                              >
                                                ← {ruler.lower.track.name} ({ruler.lower.energy})
                                              </button>
                                            )}
                                            {ruler.lower && ruler.upper && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  snapEnergy((ruler.lower!.energy + ruler.upper!.energy) / 2)
                                                }
                                                className="px-1.5 py-0.5 rounded bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 font-bold cursor-pointer"
                                                title="Chốt nằm chính giữa 2 bài mốc"
                                              >
                                                Giữa ({Math.round(((ruler.lower.energy + ruler.upper.energy) / 2) * 10) / 10})
                                              </button>
                                            )}
                                            {ruler.upper && (
                                              <button
                                                type="button"
                                                onClick={() => snapEnergy(ruler.upper!.energy + 5)}
                                                className="px-1.5 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 truncate max-w-[115px] cursor-pointer"
                                                title={`Mạnh hơn "${ruler.upper.track.name}" (${ruler.upper.energy})`}
                                              >
                                                {ruler.upper.track.name} ({ruler.upper.energy}) →
                                              </button>
                                            )}
                                          </div>
                                        ) : (
                                          <div className="text-zinc-500">
                                            Bấm &quot;✓ Hợp lý&quot; vài bài quen để hiện thước mốc
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}

                                  {/* Quick Emotion Chips (Self-learning across Story & Sidebar) */}
                                  {(() => {
                                    const nowEmoProfile = inferTrackStoryProfile(
                                      {
                                        track: playingTrack,
                                        skip: getSkipMetrics(playingTrack, historyStats),
                                        mood: nowMood,
                                      },
                                      nowMeta,
                                      audioCache[getTrackAudioKey(playingTrack)]
                                    );
                                    const curEmos = nowMeta?.emotions ?? [];
                                    return (
                                      <div className="p-1.5 rounded-lg bg-black/40 border border-white/[0.06] space-y-1 text-[9px]">
                                        <div className="flex items-center justify-between gap-1 text-zinc-400">
                                          <span className="font-semibold">
                                            Cảm xúc {curEmos.length > 0 ? `(${curEmos.length})` : '(suy luận)'}:
                                          </span>
                                          {curEmos.length === 0 && nowEmoProfile.topEmotions.length > 0 ? (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                saveTrackUserMeta(playingTrack, {
                                                  emotions: nowEmoProfile.topEmotions,
                                                })
                                              }
                                              className="text-emerald-300 font-semibold hover:underline cursor-pointer"
                                            >
                                              ✓ Khớp
                                            </button>
                                          ) : curEmos.length > 0 ? (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                saveTrackUserMeta(playingTrack, { emotions: null })
                                              }
                                              className="text-zinc-500 hover:text-zinc-200 underline cursor-pointer"
                                            >
                                              Reset
                                            </button>
                                          ) : null}
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                          {STORY_EMOTION_OPTIONS.map((emo) => {
                                            const explicit = curEmos.includes(emo.id);
                                            const guessed =
                                              curEmos.length === 0 &&
                                              nowEmoProfile.topEmotions.includes(emo.id);
                                            return (
                                              <button
                                                key={emo.id}
                                                type="button"
                                                onClick={() => {
                                                  const exists = curEmos.includes(emo.id);
                                                  const next: StoryEmotion[] = exists
                                                    ? curEmos.filter((x) => x !== emo.id)
                                                    : [...curEmos, emo.id].slice(-3);
                                                  saveTrackUserMeta(playingTrack, {
                                                    emotions: next.length > 0 ? next : null,
                                                  });
                                                }}
                                                className={`px-1.5 py-0.2 rounded-full border text-[9px] font-semibold cursor-pointer ${
                                                  explicit
                                                    ? emo.chipCls
                                                    : guessed
                                                      ? 'bg-white/10 border-dashed border-white/30 text-zinc-200'
                                                      : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white'
                                                }`}
                                              >
                                                {emo.icon} {emo.shortLabel}
                                              </button>
                                            );
                                          })}
                                        </div>
                                        <div className="pt-1 border-t border-white/[0.06] flex flex-wrap items-center gap-1">
                                          <span className="text-[8px] text-zinc-500 font-semibold mr-0.5">
                                            Vai trò 3-Act:
                                          </span>
                                          {STORY_ROLE_OPTIONS.map((role) => {
                                            const active = Boolean(
                                              nowMeta?.storyRoles?.includes(role.id)
                                            );
                                            return (
                                              <button
                                                key={role.id}
                                                type="button"
                                                title={role.desc}
                                                onClick={() => {
                                                  const cur = nowMeta?.storyRoles ?? [];
                                                  const next: StoryRole[] = cur.includes(role.id)
                                                    ? cur.filter((r) => r !== role.id)
                                                    : [...cur, role.id].slice(-2);
                                                  saveTrackUserMeta(playingTrack, {
                                                    storyRoles: next.length > 0 ? next : null,
                                                  });
                                                }}
                                                className={`px-1.5 py-0.2 rounded-full border text-[8px] font-semibold cursor-pointer ${
                                                  active
                                                    ? role.chipCls
                                                    : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white'
                                                }`}
                                              >
                                                {role.icon} {role.shortLabel}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  <form
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      const t = nowTagInput.trim().toLowerCase();
                                      if (!t) return;
                                      const existing = nowMeta?.customTags ?? [];
                                      if (!existing.includes(t)) {
                                        saveTrackUserMeta(playingTrack, {
                                          customTags: [...existing, t],
                                        });
                                      }
                                      setNowTagInput('');
                                    }}
                                  >
                                    <input
                                      type="text"
                                      value={nowTagInput}
                                      onChange={(e) => setNowTagInput(e.target.value)}
                                      placeholder="+ tag cho bài này (Enter)..."
                                      className="w-full bg-black/50 border border-white/10 rounded-md px-2 py-1 text-[10px] text-white focus:outline-none focus:border-white/30"
                                    />
                                  </form>

                                  {/* Edit Artist Genre (propagates to Bar Chart Race) */}
                                  {(() => {
                                    const primary = playingTrack.artists?.[0];
                                    const keys = (playingTrack.artists ?? [])
                                      .flatMap((a) => [a.name.toLowerCase(), a.id ?? ''])
                                      .filter(Boolean);
                                    const curG =
                                      (primary?.name
                                        ? artistGenresMap[primary.name.toLowerCase()]
                                        : undefined) ??
                                      (primary?.id ? artistGenresMap[primary.id] : undefined) ??
                                      [];
                                    const freq = new Map<string, number>();
                                    Object.entries(artistGenresMap).forEach(([k, arr]) => {
                                      if (k.startsWith('__')) return;
                                      (arr ?? []).forEach((g) => {
                                        const gl = g.trim().toLowerCase();
                                        if (gl) freq.set(gl, (freq.get(gl) ?? 0) + 1);
                                      });
                                    });
                                    const onlineForNow = (nowOnlineGenres[playingTrack.uri] ?? []).filter(
                                      (g) => !curG.includes(g)
                                    );
                                    const quickPickGenres = Array.from(
                                      new Set([
                                        ...onlineForNow,
                                        ...Array.from(freq.entries())
                                          .sort((a, b) => b[1] - a[1])
                                          .map(([g]) => g)
                                          .filter((g) => !curG.includes(g)),
                                      ])
                                    ).slice(0, 7);
                                    const primaryArtistKey = primary?.name?.toLowerCase() ?? primary?.id ?? '';
                                    const shareList = computeArtistGenreShares(
                                      curG,
                                      primaryArtistKey ? loadArtistGenreWeights()[primaryArtistKey] : undefined,
                                      loadGenreAllocationMode()
                                    );
                                    return (
                                      <div className="space-y-1.5">
                                        <div className="flex flex-wrap items-center gap-1">
                                          <span className="text-[9px] text-purple-300 font-bold">
                                            Thể loại (Race ★60/40):
                                          </span>
                                          <button
                                            type="button"
                                            disabled={nowScanningGenres}
                                            onClick={async () => {
                                              const inspect = window.spotifyBridge?.inspectTrackGenres;
                                              if (!inspect || nowScanningGenres) return;
                                              setNowScanningGenres(true);
                                              try {
                                                const res = await inspect({
                                                  trackName: playingTrack.name,
                                                  artistName: primary?.name ?? '',
                                                  artistNames: (playingTrack.artists ?? []).map((a) => a.name),
                                                });
                                                const found = (res?.signals ?? [])
                                                  .map((s) => normalizeGenreName(s.genre) || s.genre.trim().toLowerCase())
                                                  .filter(Boolean);
                                                if (found.length > 0) {
                                                  setNowOnlineGenres((prev) => ({
                                                    ...prev,
                                                    [playingTrack.uri]: Array.from(new Set(found)),
                                                  }));
                                                }
                                              } finally {
                                                setNowScanningGenres(false);
                                              }
                                            }}
                                            className="ml-auto px-1.5 py-0.2 rounded bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/35 text-[9px] text-purple-200 font-semibold cursor-pointer disabled:opacity-50"
                                            title="Quét MusicBrainz / Deezer / iTunes"
                                          >
                                            {nowScanningGenres ? '...' : '🌐 Quét'}
                                          </button>
                                          {shareList.map((sh) => (
                                            <span
                                              key={sh.genre}
                                              title={
                                                sh.isIdentity
                                                  ? 'Nhãn danh tính nghệ sĩ (không tính % vào Bar Chart Race / Mood)'
                                                  : sh.isPrimary
                                                    ? `Thể loại Chính (${sh.pct}% Race)`
                                                    : `Thể loại phụ (${sh.pct}% Race)`
                                              }
                                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full text-[9px] ${
                                                sh.isIdentity
                                                  ? 'bg-zinc-800/80 text-zinc-400 border border-white/10'
                                                  : sh.isPrimary
                                                    ? 'bg-amber-400/20 text-amber-200 font-bold'
                                                    : 'bg-purple-500/20 text-purple-200'
                                              }`}
                                            >
                                              {!sh.isIdentity && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    if (!sh.isPrimary) {
                                                      saveArtistGenresOverride(keys, [
                                                        sh.genre,
                                                        ...curG.filter((x) => x !== sh.genre),
                                                      ]);
                                                      setArtistGenresMap(loadCachedArtistGenres());
                                                    }
                                                  }}
                                                  title={
                                                    sh.isPrimary
                                                      ? `Primary #1 (${sh.pct}%)`
                                                      : 'Đặt làm Primary #1'
                                                  }
                                                  className="hover:text-amber-300 cursor-pointer"
                                                >
                                                  ★
                                                </button>
                                              )}
                                              {sh.genre}
                                              <span className="opacity-70 font-mono text-[8px]">
                                                {sh.isIdentity ? '0%' : `${sh.pct}%`}
                                              </span>
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  saveArtistGenresOverride(
                                                    keys,
                                                    curG.filter((x) => x !== sh.genre)
                                                  );
                                                  setArtistGenresMap(loadCachedArtistGenres());
                                                }}
                                                className="hover:text-rose-300 cursor-pointer"
                                              >
                                                ×
                                              </button>
                                            </span>
                                          ))}
                                        </div>
                                        {quickPickGenres.length > 0 && (
                                          <div className="flex flex-wrap gap-1">
                                            {quickPickGenres.map((g) => (
                                              <button
                                                key={g}
                                                type="button"
                                                onClick={() => {
                                                  saveArtistGenresOverride(keys, [...curG, g]);
                                                  setArtistGenresMap(loadCachedArtistGenres());
                                                }}
                                                className="px-1.5 py-0.2 rounded-full bg-white/10 hover:bg-purple-500/25 text-[9px] text-zinc-300 hover:text-purple-200 cursor-pointer"
                                              >
                                                + {g}
                                              </button>
                                            ))}
                                          </div>
                                        )}
                                        <form
                                          onSubmit={(e) => {
                                            e.preventDefault();
                                            const inputEl = e.currentTarget.elements.namedItem(
                                              'genreAdd'
                                            ) as HTMLInputElement | null;
                                            const rawVal = inputEl?.value.trim() ?? '';
                                            if (!rawVal) return;
                                            const val =
                                              normalizeGenreName(rawVal) || rawVal.toLowerCase();
                                            if (!curG.includes(val)) {
                                              saveArtistGenresOverride(keys, [...curG, val]);
                                              setArtistGenresMap(loadCachedArtistGenres());
                                            }
                                            if (inputEl) inputEl.value = '';
                                          }}
                                        >
                                          <input
                                            name="genreAdd"
                                            type="text"
                                            list="sidebar-genre-datalist"
                                            placeholder="+ sửa/thêm thể loại (Enter)..."
                                            className="w-full bg-black/50 border border-purple-400/25 rounded-md px-2 py-1 text-[10px] text-white focus:outline-none focus:border-purple-400"
                                          />
                                          <datalist id="sidebar-genre-datalist">
                                            {Array.from(
                                              new Set([
                                                ...CANONICAL_GENRES.map((c) => c.id),
                                                ...Array.from(freq.keys()),
                                              ])
                                            )
                                              .sort()
                                              .map((g) => (
                                                <option key={g} value={g} />
                                              ))}
                                          </datalist>
                                        </form>
                                      </div>
                                    );
                                  })()}

                                  {/* Compare vs Previous Track (Dual Mode: Lock Anchor vs Relative Note) */}
                                  {prevRefTrack && prevRefMood && (
                                    <div className="p-2 rounded-lg bg-black/40 border border-white/[0.06] space-y-1.5">
                                      <div className="flex items-center justify-between gap-1 text-[9px]">
                                        <span className="text-zinc-400 truncate">
                                          So với bài trước:{' '}
                                          <span className="text-white font-semibold">
                                            {prevRefTrack.name}
                                          </span>{' '}
                                          ({prevRefMood.energy}/100)
                                        </span>
                                        <span
                                          className={`px-1 py-0.2 rounded font-bold shrink-0 ${
                                            prevRefMood.isManual
                                              ? 'bg-emerald-500/20 text-emerald-200'
                                              : 'bg-purple-500/20 text-purple-200'
                                          }`}
                                        >
                                          {prevRefMood.isManual ? '🔒 Chốt' : '📝 Note'}
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap gap-1">
                                        {MOOD_COMPARE_REASONS.map((rs) => (
                                          <button
                                            key={rs}
                                            type="button"
                                            onClick={() =>
                                              setNowCompareReason((cur) => (cur === rs ? null : rs))
                                            }
                                            className={`px-1 py-0.2 rounded border text-[8px] cursor-pointer ${
                                              nowCompareReason === rs
                                                ? 'bg-cyan-400/20 border-cyan-400 text-cyan-200 font-semibold'
                                                : 'bg-black/30 border-white/10 text-zinc-400'
                                            }`}
                                          >
                                            {rs}
                                          </button>
                                        ))}
                                      </div>
                                      <div className="grid grid-cols-5 gap-1">
                                        {[
                                          { label: '+14', title: 'Mạnh hơn hẳn', delta: 14, cls: 'bg-rose-500/20 text-rose-200' },
                                          { label: '+6', title: 'Mạnh hơn', delta: 6, cls: 'bg-amber-500/20 text-amber-200' },
                                          { label: '=', title: 'Ngang lực', delta: 0, cls: 'bg-white/10 text-white' },
                                          { label: '-6', title: 'Nhẹ hơn', delta: -6, cls: 'bg-cyan-500/20 text-cyan-200' },
                                          { label: '-14', title: 'Nhẹ hơn hẳn', delta: -14, cls: 'bg-indigo-500/20 text-indigo-200' },
                                        ].map((opt) => (
                                          <button
                                            key={opt.label}
                                            type="button"
                                            title={opt.title}
                                            onClick={() => {
                                              const res = recordSmartRelativeMood(
                                                playingTrack,
                                                prevRefTrack,
                                                {
                                                  energy: prevRefMood.energy,
                                                  isManual: prevRefMood.isManual,
                                                },
                                                opt.delta,
                                                nowCompareReason
                                              );
                                              setNowCompareToast(
                                                res.mode === 'locked'
                                                  ? `🔒 Chốt mốc: ${res.energy}/100`
                                                  : `📝 Lưu Note (${opt.label}) tự học`
                                              );
                                            }}
                                            className={`py-1 rounded text-[9px] font-bold cursor-pointer hover:brightness-125 ${opt.cls}`}
                                          >
                                            {opt.label}
                                          </button>
                                        ))}
                                      </div>
                                      {nowCompareToast && (
                                        <div className="text-[9px] text-emerald-300 font-semibold">
                                          {nowCompareToast}
                                        </div>
                                      )}
                                      {nowMeta?.relativeMoodNotes && nowMeta.relativeMoodNotes.length > 0 && (
                                        <div className="flex flex-wrap gap-1 pt-0.5">
                                          {nowMeta.relativeMoodNotes.map((n) => (
                                            <span
                                              key={n.refKey}
                                              className="inline-flex items-center gap-1 px-1 py-0.2 rounded bg-purple-500/15 border border-purple-400/25 text-[8px] text-purple-200"
                                            >
                                              {n.delta >= 0 ? `+${n.delta}` : n.delta} vs {n.refName}
                                              {n.reason ? ` (${n.reason})` : ''}
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  removeRelativeMoodNote(playingTrack, n.refKey)
                                                }
                                                className="hover:text-rose-300 cursor-pointer font-bold"
                                              >
                                                ×
                                              </button>
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Mini Pairwise Duel right inside Now Playing */}
                              {nowJudgePanel === 'duel' &&
                                duelA &&
                                duelB &&
                                duelA.uri !== duelB.uri && (() => {
                                  const mA = getMoodFor(duelA);
                                  const mB = getMoodFor(duelB);
                                  return (
                                    <div className="pt-2 border-t border-white/10 space-y-2 text-[10px]">
                                      <div className="flex items-center justify-between">
                                        <span className="font-bold text-cyan-300">
                                          So sánh 2 bài
                                        </span>
                                        <div className="flex gap-1">
                                          <button
                                            type="button"
                                            onClick={() => pickSidebarDuel(true)}
                                            className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 text-[9px] cursor-pointer"
                                          >
                                            Bài này
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => pickSidebarDuel(false)}
                                            className="px-1.5 py-0.5 rounded bg-white/10 text-zinc-200 text-[9px] cursor-pointer"
                                          >
                                            Đổi cặp
                                          </button>
                                        </div>
                                      </div>
                                      <div className="space-y-1">
                                        <div className="p-1.5 rounded bg-cyan-500/10 border border-cyan-400/25 truncate">
                                          <span className="font-bold text-cyan-300">A:</span>{' '}
                                          {duelA.name}{' '}
                                          <span className="text-amber-300 font-mono">({mA.energy})</span>
                                        </div>
                                        <div className="p-1.5 rounded bg-rose-500/10 border border-rose-400/25 truncate">
                                          <span className="font-bold text-rose-300">B:</span>{' '}
                                          {duelB.name}{' '}
                                          <span className="text-amber-300 font-mono">({mB.energy})</span>
                                        </div>
                                      </div>
                                      <div className="grid grid-cols-5 gap-1">
                                        {[
                                          { label: 'A+15', delta: 15, cls: 'bg-rose-500/20 text-rose-200' },
                                          { label: 'A+7', delta: 7, cls: 'bg-amber-500/20 text-amber-200' },
                                          { label: '=', delta: 0, cls: 'bg-white/10 text-white' },
                                          { label: 'A-7', delta: -7, cls: 'bg-cyan-500/20 text-cyan-200' },
                                          { label: 'A-15', delta: -15, cls: 'bg-indigo-500/20 text-indigo-200' },
                                        ].map((opt) => (
                                          <button
                                            key={opt.label}
                                            type="button"
                                            onClick={() => {
                                              recordSmartRelativeMood(
                                                duelA,
                                                duelB,
                                                {
                                                  energy: mB.energy,
                                                  isManual: mB.isManual,
                                                },
                                                opt.delta
                                              );
                                              setSidebarDuelCount((c) => c + 1);
                                              pickSidebarDuel(false);
                                            }}
                                            className={`py-1 rounded text-[9px] font-bold cursor-pointer ${opt.cls}`}
                                          >
                                            {opt.label}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  );
                                })()}
                            </div>
                          );
                        })()}
                      </div>
                    ) : (
                      <div className="text-xs text-zinc-400">
                        Phát một bài hát để xem thống kê tại đây.
                      </div>
                    )}
                  </div>

                  {/* Playing Artist Stats */}
                  {artistName && (
                    <div className="p-4 rounded-2xl glass-card space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          Nghệ sĩ đang phát
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setModalTarget({ type: 'artist', name: artistName, artist: artistObj })
                          }
                          className="text-[10px] font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                        >
                          Chi tiết
                        </button>
                      </div>
                      {artistPortrait && (
                        <img
                          src={artistPortrait}
                          alt={artistName}
                          className="w-full h-32 rounded-xl object-cover shadow-md"
                        />
                      )}
                      <div>
                        <div className="font-bold text-sm truncate">{artistName}</div>
                        {artistGenres.length > 0 && (
                          <div className="text-[11px] text-zinc-400 truncate capitalize">
                            {artistGenres.slice(0, 3).join(' • ')}
                          </div>
                        )}
                      </div>
                      {artistStat ? (
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.05]">
                            <div className="text-[10px] text-zinc-400">Số bài đã nghe</div>
                            <div className="font-bold text-white">
                              {artistStat.uniqueTracksCount} bài
                            </div>
                          </div>
                          <div className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.05]">
                            <div className="text-[10px] text-zinc-400">Tổng phút</div>
                            <div className="font-bold text-[var(--accent-primary)]">
                              {formatMinutes(artistStat.msPlayed)}
                            </div>
                          </div>
                          <div className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.05]">
                            <div className="text-[10px] text-zinc-400">Ngày active</div>
                            <div className="font-semibold">{artistStat.activeDaysCount} ngày</div>
                          </div>
                          <div className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.05]">
                            <div className="text-[10px] text-zinc-400">Gần nhất</div>
                            <div className="font-semibold">
                              {formatRelativeDays(artistStat.lastPlayedTs)}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="text-[11px] text-zinc-500">
                          Chưa có dữ liệu lịch sử cục bộ cho nghệ sĩ này.
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </aside>
        )}
      </div>

      {/* Bottom Persistent Player Bar */}
      <PlayerBar
        clientId={clientId}
        tokens={tokens}
        playback={playback}
        onPlaybackChange={setPlayback}
        onTokensUpdated={setTokens}
        onInspectTrack={(track) => setModalTarget({ type: 'track', track })}
        builtInPlayer={builtInPlayer}
        onReauthForStreaming={() => void handleConnectSpotify()}
        onRetryBuiltInPlayer={() => {
          if (builtInPlayer.message) {
            setError(`Loa nội bộ SpotStats: ${builtInPlayer.message}`);
          }
          if (tokens?.access_token) {
            void window.spotifyBridge?.initBuiltInPlayer?.(tokens.access_token, true);
          }
        }}
        onActivateBuiltInDevice={(deviceId) => {
          void (async () => {
            try {
              const updated = await transferPlaybackToDevice(clientId, tokens, deviceId, false);
              setTokens(updated);
              setTimeout(async () => {
                const { state } = await fetchPlaybackState(clientId, updated);
                setPlayback(state);
              }, 350);
            } catch (err) {
              setError(
                err instanceof Error ? err.message : 'Không chuyển được phát sang loa SpotStats.'
              );
            }
          })();
        }}
      />

      {/* Track & Artist Detail Modal */}
      <InspectorModal
        target={modalTarget}
        onClose={() => setModalTarget(null)}
        onSelectTarget={(next) => setModalTarget(next)}
        onPlayTrack={(uri) => void handlePlayTracks([uri])}
        getTrackStat={getTrackLocalStat}
        getArtistStat={getArtistLocalStat}
        topArtists={topArtists}
        topTracks={topTracks}
        historyStats={historyStats}
        artistGenresMap={artistGenresMap}
        artistImagesCache={artistImagesCache}
      />

      {/* Multi-Playlist Mix Studio Modal */}
      <QueueMixerModal
        open={queueMixerOpen}
        onClose={() => setQueueMixerOpen(false)}
        clientId={clientId}
        tokens={tokens}
        playlists={playlists}
        topTracks={topTracks}
        topArtists={timeRange === 'all_time' ? fullTimeArtists : topArtists}
        likedTracks={likedTracks}
        playingTrack={playback?.item ?? selectedTrack ?? topTracks[0] ?? null}
        pinnedPlaylistIds={pinnedPlaylistIds}
        historyStats={historyStats}
        artistGenresMap={artistGenresMap}
        onLoadLikedSongs={() => loadLikedSongs(false)}
        onTokensUpdated={setTokens}
        onSuccessNotice={(msg) => {
          setNotice(msg);
          setTimeout(() => setNotice(null), 4000);
        }}
        onCreatedPlaylist={(pl) => {
          setPlaylists((prev) => [pl, ...prev]);
        }}
        onUpdateArtistGenres={(keys, genres) => {
          saveArtistGenresOverride(keys, genres);
          setArtistGenresMap(loadCachedArtistGenres());
        }}
      />
    </div>
  );
}

export default App;
