import type { HistoryRecord, HistoryStats, ImportResult } from './history';
import type { RaceDataPayload, ThemeConfig } from './recap';

export interface SpotifyImage {
  url: string;
  height: number | null;
  width: number | null;
}

export interface SpotifyUser {
  id: string;
  display_name: string | null;
  email?: string;
  country?: string;
  product?: string;
  images: SpotifyImage[];
  external_urls: {
    spotify: string;
  };
  followers?: {
    total: number;
  };
}

export interface AuthTokens {
  access_token: string;
  token_type: string;
  scope: string;
  expires_in: number;
  refresh_token?: string;
  expires_at: number;
}

export interface AppConfig {
  clientId: string;
}

export interface OAuthCallbackResult {
  code?: string;
  state?: string;
  error?: string;
}

export interface SpotifyBridge {
  startOAuth: (authUrl: string) => Promise<OAuthCallbackResult>;
  getConfig: () => Promise<AppConfig>;
  saveConfig: (config: AppConfig) => Promise<void>;
  getTokens: () => Promise<AuthTokens | null>;
  saveTokens: (tokens: AuthTokens) => Promise<void>;
  clearTokens: () => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  getAppInfo: () => Promise<{ version: string; userDataPath: string; redirectUri: string }>;
  pickHistoryFiles: () => Promise<string[]>;
  importHistoryFiles: (filePaths: string[]) => Promise<ImportResult>;
  loadHistory: () => Promise<{ stats: HistoryStats; recentRecords: HistoryRecord[] }>;
  appendRecentHistory: (records: HistoryRecord[]) => Promise<ImportResult>;
  clearHistory: () => Promise<void>;
  getRaceData: (artistGenresMap?: Record<string, string[]>) => Promise<RaceDataPayload>;
  getScreenTime: (
    range: import('./history').ScreenTimeRange,
    artistGenresMap?: Record<string, string[]>
  ) => Promise<import('./history').ScreenTimeStats>;
  getEntityYearly: (query: {
    type: 'track' | 'artist';
    uri?: string;
    name: string;
    artist?: string;
  }) => Promise<import('./history').EntityYearlyBreakdown>;
  getPlaylistYearly: (trackUris: string[]) => Promise<{
    totalPlays: number;
    totalMsPlayed: number;
    years: Array<{
      year: string;
      plays: number;
      msPlayed: number;
      deltaPercentFromPrevYear: number | null;
    }>;
  }>;
  exportHistoryData: (
    range: import('./history').ScreenTimeRange
  ) => Promise<{ canceled: boolean; filePath?: string; count: number }>;
  createDesktopShortcut: () => Promise<{ ok: boolean; shortcutPath: string }>;
  getLyrics: (params: {
    trackName: string;
    artistName: string;
    albumName?: string;
    durationSec?: number;
  }) => Promise<{ syncedLyrics: string | null; plainLyrics: string | null }>;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<void>;
  closeWindow: () => Promise<void>;
  setMiniMode: (mini: boolean) => Promise<void>;
  getThemeConfig: () => Promise<ThemeConfig>;
  saveThemeConfig: (theme: ThemeConfig) => Promise<void>;
  getBackgroundSettings: () => Promise<{ minimizeToTray: boolean; openAtLogin: boolean }>;
  saveBackgroundSettings: (settings: {
    minimizeToTray: boolean;
    openAtLogin: boolean;
  }) => Promise<{ minimizeToTray: boolean; openAtLogin: boolean }>;
  enrichArtistGenres: (artistNames: string[]) => Promise<Record<string, string[]>>;
  inspectTrackGenres?: (params: {
    trackName: string;
    artistName: string;
    artistNames?: string[];
  }) => Promise<{
    signals: Array<{ genre: string; reason: string; weight: number }>;
    country: string | null;
  }>;
  getAudioCache: () => Promise<Record<string, AudioAnalysisEntry>>;
  saveAudioCache: (entries: Record<string, AudioAnalysisEntry>) => Promise<void>;
  fetchTrackAudioPreview: (params: {
    trackName: string;
    artistName: string;
  }) => Promise<{
    gainDb: number | null;
    deezerBpm?: number | null;
    audioBase64: string | null;
    source: 'deezer' | 'itunes' | null;
  }>;
  onTraySyncNow: (callback: () => void) => () => void;
  initBuiltInPlayer?: (accessToken: string, forceRestart?: boolean) => Promise<BuiltInPlayerStatus>;
  getSdkToken?: () => Promise<string | null>;
  reportSdkStatus?: (status: BuiltInPlayerStatus) => void;
  onBuiltInPlayerStatus?: (callback: (status: BuiltInPlayerStatus) => void) => () => void;
}

export interface BuiltInPlayerStatus {
  status: 'idle' | 'connecting' | 'ready' | 'needs_reauth' | 'error';
  deviceId: string | null;
  message?: string;
}

export type TrackEnergyShape = 'steady' | 'rising' | 'falling' | 'drop';

export interface AudioAnalysisEntry {
  bpm: number | null;
  rmsDb: number | null;
  crestDb: number | null;
  zcr: number | null;
  gainDb: number | null;
  energyShape?: TrackEnergyShape | null;
  /** DSP v2: Detected percussive transients/beats per second (0.3 - 10+) */
  onsetRate?: number | null;
  /** DSP v2: Sub & low-end energy ratio (< 220Hz), 0..1 */
  bassRatio?: number | null;
  /** DSP v2: High-frequency brightness/edge ratio (> 2.4kHz), 0..1 */
  highRatio?: number | null;
  /** DSP v2: 90th-10th percentile frame dB spread (macro dynamics) */
  dynamicRangeDb?: number | null;
  /** Version tag: 1 or undefined = legacy DSP, 2 = spectral bands + onset flux */
  dspVersion?: 1 | 2;
  source: 'deezer' | 'itunes' | 'none';
  analyzedAt: number;
}

declare global {
  interface Window {
    spotifyBridge?: SpotifyBridge;
  }
}
