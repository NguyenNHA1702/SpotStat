export interface HistoryRecord {
  id: string;
  ts: string;
  tsMs: number;
  msPlayed: number;
  trackName: string;
  artistName: string;
  albumName: string;
  trackUri: string;
  skipped: boolean;
  source: 'json' | 'api';
}

export interface ArtistStatEntry {
  name: string;
  msPlayed: number;
  plays: number;
  uniqueTracksCount: number;
  firstPlayedTs: number;
  lastPlayedTs: number;
  activeDaysCount: number;
  skippedCount: number;
}

export interface TrackStatEntry {
  uri: string;
  name: string;
  artist: string;
  album: string;
  msPlayed: number;
  plays: number;
  recentPlays?: number;
  recentSkippedCount?: number;
  nightPlays?: number;
  firstPlayedTs: number;
  lastPlayedTs: number;
  skippedCount: number;
}

export interface YearlyRankPoint {
  year: string;
  rank: number;
  rankByPlays?: number;
  rankByTracks?: number;
  msPlayed: number;
  plays: number;
}

export interface PeriodRankPoint {
  period: '4w' | '6m' | '1y' | 'all';
  label: '4T' | '6T' | '1N' | 'LT';
  rank: number;
  rankByPlays?: number;
  rankByTracks?: number;
  msPlayed: number;
  plays: number;
}

export interface HistoryStats {
  totalPlays: number;
  totalMsPlayed: number;
  uniqueTracks: number;
  uniqueArtists: number;
  earliestTs: string | null;
  latestTs: string | null;
  jsonCount: number;
  apiCount: number;
  lastSyncAt: string | null;
  hourlyMinutes: number[]; // 24 buckets (0..23)
  monthlyMinutes: Array<{ period: string; minutes: number; plays: number }>;
  longestStreakDays: number;
  currentStreakDays: number;
  topDay: { date: string; msPlayed: number; plays: number } | null;
  skipRate: number;
  topArtists: ArtistStatEntry[];
  topTracks: TrackStatEntry[];
  artistStatsByName: Record<string, ArtistStatEntry>;
  trackStatsByKey: Record<string, TrackStatEntry>;
  artistRankHistory?: Record<string, YearlyRankPoint[]>;
  trackRankHistory?: Record<string, YearlyRankPoint[]>;
  artistPeriodRankHistory?: Record<string, PeriodRankPoint[]>;
  trackPeriodRankHistory?: Record<string, PeriodRankPoint[]>;
  firstRecord?: {
    trackName: string;
    artistName: string;
    albumName: string;
    trackUri: string;
    ts: string;
    tsMs: number;
  } | null;
  allTimeFirstRecord?: {
    trackName: string;
    artistName: string;
    albumName: string;
    trackUri: string;
    ts: string;
    tsMs: number;
  } | null;
  uniqueAlbums?: number;
}

export type ScreenTimeRange = '4w' | '6m' | '1y' | 'all';

export interface ScreenTimeShareItem {
  name: string;
  subtitle?: string;
  uri?: string;
  msPlayed: number;
  plays: number;
  percent: number;
  uniqueTracksCount?: number;
}

export interface HourlyDetailBucket {
  hour: number;
  msPlayed: number;
  plays: number;
  percentOfTotal: number;
  topArtists: ScreenTimeShareItem[];
  topTracks: ScreenTimeShareItem[];
  topGenres: ScreenTimeShareItem[];
}

export interface YearlyDeltaItem {
  name: string;
  subtitle?: string;
  msPlayed: number;
  plays: number;
  percent: number;
  uniqueTracksCount?: number;
  deltaPercentFromPrevYear: number | null;
  prevYearMsPlayed?: number;
}

export interface YearlySummaryItem {
  year: string;
  msPlayed: number;
  plays: number;
  activeDays: number;
  uniqueArtists: number;
  uniqueTracks: number;
  topArtist: { name: string; msPlayed: number; percent: number } | null;
  topTrack: { name: string; artist: string; msPlayed: number; plays: number } | null;
  topGenre: { name: string; percent: number } | null;
  deltaPercentFromPrevYear: number | null;
  prevYearMsPlayed?: number | null;
  deltaPlaysPercentFromPrevYear?: number | null;
  topArtistsList?: YearlyDeltaItem[];
  topGenresList?: YearlyDeltaItem[];
  topTracksList?: ScreenTimeShareItem[];
  hourlyMs?: number[];
  prevYearHourlyMs?: number[];
}

export interface ScreenTimeStats {
  range: ScreenTimeRange;
  totalMsPlayed: number;
  totalPlays: number;
  activeDays: number;
  avgMinutesPerActiveDay: number;
  uniqueArtists: number;
  uniqueTracks: number;
  peakHour: number | null;
  hourly: HourlyDetailBucket[];
  topArtists: ScreenTimeShareItem[];
  topTracks: ScreenTimeShareItem[];
  topGenres: ScreenTimeShareItem[];
  yearlyHistory: YearlySummaryItem[];
  monthlyMinutes: Array<{ period: string; minutes: number; plays: number }>;
}

export interface EntityYearStat {
  year: string;
  plays: number;
  msPlayed: number;
  activeDays: number;
  skippedCount: number;
  skipPct?: number;
  skipDeltaFromPrevYear?: number | null;
  deltaPercentFromPrevYear: number | null;
  topTrackName?: string;
  uniqueTracksCount?: number;
  tracks?: Array<{
    uri: string;
    name: string;
    album: string;
    plays: number;
    msPlayed: number;
  }>;
}

export interface EntityPeriodStat {
  period: string; // YYYY-MM or YYYY-MM-DD
  plays: number;
  msPlayed: number;
  activeDays?: number;
  skippedCount: number;
  skipPct?: number;
  skipDeltaFromPrevPeriod?: number | null;
  deltaPercentFromPrevPeriod?: number | null;
}

export interface EntityYearlyBreakdown {
  years: EntityYearStat[];
  months?: EntityPeriodStat[];
  days?: EntityPeriodStat[];
  totalPlays: number;
  totalMsPlayed: number;
  firstPlayedTs: number | null;
  lastPlayedTs: number | null;
  artistTracks?: Array<{
    uri: string;
    name: string;
    album: string;
    plays: number;
    msPlayed: number;
  }>;
}

export interface ImportResult {
  added: number;
  upgraded: number;
  skipped: number;
  totalFiles: number;
  stats: HistoryStats;
}

export interface RecentlyPlayedItem {
  played_at: string;
  track: {
    id: string;
    uri: string;
    name: string;
    duration_ms: number;
    artists: Array<{ name: string }>;
    album: {
      name: string;
      images: Array<{ url: string; height: number | null; width: number | null }>;
    };
  };
}
