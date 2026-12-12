import * as fs from 'node:fs';
import * as path from 'node:path';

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
  hourlyMinutes: number[];
  monthlyMinutes: Array<{ period: string; minutes: number; plays: number }>;
  longestStreakDays: number;
  currentStreakDays: number;
  topDay: { date: string; msPlayed: number; plays: number } | null;
  skipRate: number;
  topArtists: ArtistStatEntry[];
  topTracks: TrackStatEntry[];
  artistStatsByName: Record<string, ArtistStatEntry>;
  trackStatsByKey: Record<string, TrackStatEntry>;
  artistRankHistory?: Record<
    string,
    Array<{
      year: string;
      rank: number;
      rankByPlays?: number;
      rankByTracks?: number;
      msPlayed: number;
      plays: number;
    }>
  >;
  trackRankHistory?: Record<
    string,
    Array<{ year: string; rank: number; rankByPlays?: number; msPlayed: number; plays: number }>
  >;
  artistPeriodRankHistory?: Record<
    string,
    Array<{
      period: '4w' | '6m' | '1y' | 'all';
      label: '4T' | '6T' | '1N' | 'LT';
      rank: number;
      rankByPlays?: number;
      rankByTracks?: number;
      msPlayed: number;
      plays: number;
    }>
  >;
  trackPeriodRankHistory?: Record<
    string,
    Array<{
      period: '4w' | '6m' | '1y' | 'all';
      label: '4T' | '6T' | '1N' | 'LT';
      rank: number;
      rankByPlays?: number;
      msPlayed: number;
      plays: number;
    }>
  >;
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

export interface ImportResult {
  added: number;
  upgraded: number;
  skipped: number;
  totalFiles: number;
  stats: HistoryStats;
}

interface RawSpotifyJsonEntry {
  ts?: string;
  ms_played?: number;
  master_metadata_track_name?: string | null;
  master_metadata_album_artist_name?: string | null;
  master_metadata_album_album_name?: string | null;
  spotify_track_uri?: string | null;
  skipped?: boolean | null;
}

interface StoredHistoryFile {
  lastSyncAt: string | null;
  records: HistoryRecord[];
}

const DEDUPE_TOLERANCE_MS = 15_000;

function getHistoryFilePath(userDataPath: string): string {
  return path.join(userDataPath, 'history.json');
}

let cachedHistoryStore: { userDataPath: string; data: StoredHistoryFile } | null = null;
const statsWeakCache = new WeakMap<HistoryRecord[], Map<string, HistoryStats>>();
const yearlyWeakCache = new WeakMap<HistoryRecord[], Map<string, YearlySummaryItem[]>>();
const screenTimeWeakCache = new WeakMap<HistoryRecord[], Map<string, ScreenTimeStats>>();
const raceWeakCache = new WeakMap<HistoryRecord[], Map<string, ReturnType<typeof computeRaceData>>>();

function getGenresSignature(artistGenresMap: Record<string, string[]>): string {
  const keys = Object.keys(artistGenresMap);
  if (keys.length === 0) return 'empty';
  let hash = keys.length * 31;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const arr = artistGenresMap[k];
    hash = (hash * 31 + k.length + (arr?.length ?? 0) * 7 + (arr?.[0]?.charCodeAt(0) ?? 0)) | 0;
  }
  return `${keys.length}:${hash}`;
}

export function invalidateHistoryCache(): void {
  cachedHistoryStore = null;
}

export function loadStoredHistory(userDataPath: string): StoredHistoryFile {
  if (cachedHistoryStore && cachedHistoryStore.userDataPath === userDataPath) {
    return cachedHistoryStore.data;
  }
  const filePath = getHistoryFilePath(userDataPath);
  if (!fs.existsSync(filePath)) {
    const empty: StoredHistoryFile = { lastSyncAt: null, records: [] };
    cachedHistoryStore = { userDataPath, data: empty };
    return empty;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as StoredHistoryFile;
    const loaded: StoredHistoryFile = {
      lastSyncAt: parsed.lastSyncAt ?? null,
      records: Array.isArray(parsed.records) ? parsed.records : [],
    };
    cachedHistoryStore = { userDataPath, data: loaded };
    return loaded;
  } catch {
    const empty: StoredHistoryFile = { lastSyncAt: null, records: [] };
    cachedHistoryStore = { userDataPath, data: empty };
    return empty;
  }
}

export function saveStoredHistory(userDataPath: string, data: StoredHistoryFile): void {
  const filePath = getHistoryFilePath(userDataPath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data), 'utf-8');
  cachedHistoryStore = { userDataPath, data };
}

function buildTrackKey(record: Pick<HistoryRecord, 'trackUri' | 'trackName' | 'artistName'>): string {
  if (record.trackUri) return record.trackUri;
  return `${record.trackName.toLowerCase()}::${record.artistName.toLowerCase()}`;
}

/**
 * Merges incoming records into existing records using (trackKey, tsMs) with a 15s tolerance.
 * If a 'json' record matches an existing 'api' record, the 'api' record is upgraded to 'json'
 * because Extended Streaming History contains exact msPlayed and skipped metadata.
 */
export function mergeHistoryRecords(
  existing: HistoryRecord[],
  incoming: HistoryRecord[]
): { merged: HistoryRecord[]; added: number; upgraded: number; skipped: number } {
  const byTrack = new Map<string, number[]>();
  const merged = existing.slice();

  for (let i = 0; i < merged.length; i++) {
    const key = buildTrackKey(merged[i]);
    const list = byTrack.get(key) ?? [];
    list.push(i);
    byTrack.set(key, list);
  }

  let added = 0;
  let upgraded = 0;
  let skipped = 0;

  for (const item of incoming) {
    const key = buildTrackKey(item);
    const candidates = byTrack.get(key);
    let matchedIdx = -1;

    if (candidates) {
      for (const idx of candidates) {
        if (Math.abs(merged[idx].tsMs - item.tsMs) <= DEDUPE_TOLERANCE_MS) {
          matchedIdx = idx;
          break;
        }
      }
    }

    if (matchedIdx !== -1) {
      const current = merged[matchedIdx];
      if (current.source === 'api' && item.source === 'json') {
        merged[matchedIdx] = item;
        upgraded++;
      } else {
        skipped++;
      }
      continue;
    }

    const newIdx = merged.length;
    merged.push(item);
    if (candidates) {
      candidates.push(newIdx);
    } else {
      byTrack.set(key, [newIdx]);
    }
    added++;
  }

  merged.sort((a, b) => a.tsMs - b.tsMs);
  return { merged, added, upgraded, skipped };
}

export function parseSpotifyJsonEntries(rawEntries: unknown[]): HistoryRecord[] {
  const records: HistoryRecord[] = [];
  for (const entry of rawEntries) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as RawSpotifyJsonEntry;
    if (!e.ts || !e.master_metadata_track_name) continue;

    const tsMs = Date.parse(e.ts);
    if (Number.isNaN(tsMs)) continue;

    const trackName = e.master_metadata_track_name;
    const artistName = e.master_metadata_album_artist_name ?? 'Unknown Artist';
    const albumName = e.master_metadata_album_album_name ?? '';
    const trackUri = e.spotify_track_uri ?? '';
    const msPlayed = typeof e.ms_played === 'number' && e.ms_played > 0 ? e.ms_played : 0;

    records.push({
      id: `${tsMs}_${trackUri || trackName}`,
      ts: e.ts,
      tsMs,
      msPlayed,
      trackName,
      artistName,
      albumName,
      trackUri,
      skipped: Boolean(e.skipped),
      source: 'json',
    });
  }
  return records;
}

export function computeHistoryStats(
  records: HistoryRecord[],
  lastSyncAt: string | null
): HistoryStats {
  const cacheKey = lastSyncAt ?? '';
  let bySync = statsWeakCache.get(records);
  if (bySync) {
    const hit = bySync.get(cacheKey);
    if (hit) return hit;
  }

  let totalMsPlayed = 0;
  let jsonCount = 0;
  let apiCount = 0;
  let totalSkipped = 0;

  const hourlyMs = new Array<number>(24).fill(0);
  const monthlyMap = new Map<string, { ms: number; plays: number }>();
  const dailyMap = new Map<string, { msPlayed: number; plays: number }>();

  const artistAcc = new Map<
    string,
    {
      msPlayed: number;
      plays: number;
      tracks: Set<string>;
      days: Set<string>;
      firstPlayedTs: number;
      lastPlayedTs: number;
      skippedCount: number;
    }
  >();

  const yearArtistAcc = new Map<
    string,
    Map<string, { ms: number; plays: number; tracks: Set<string> }>
  >();
  const yearTrackAcc = new Map<
    string,
    Map<string, { ms: number; plays: number; nameArtistKey: string }>
  >();

  const nowMs = Date.now();
  const cutoff4w = nowMs - 28 * 86_400_000;
  const cutoff90d = nowMs - 90 * 86_400_000;
  const cutoff6m = nowMs - 180 * 86_400_000;
  const cutoff1y = nowMs - 365 * 86_400_000;
  const periodArtistAcc = {
    '4w': new Map<string, { ms: number; plays: number; tracks: Set<string> }>(),
    '6m': new Map<string, { ms: number; plays: number; tracks: Set<string> }>(),
    '1y': new Map<string, { ms: number; plays: number; tracks: Set<string> }>(),
    all: new Map<string, { ms: number; plays: number; tracks: Set<string> }>(),
  };
  const periodTrackAcc = {
    '4w': new Map<string, { ms: number; plays: number; nameArtistKey: string }>(),
    '6m': new Map<string, { ms: number; plays: number; nameArtistKey: string }>(),
    '1y': new Map<string, { ms: number; plays: number; nameArtistKey: string }>(),
    all: new Map<string, { ms: number; plays: number; nameArtistKey: string }>(),
  };

  const trackAcc = new Map<string, TrackStatEntry>();

  for (const r of records) {
    totalMsPlayed += r.msPlayed;
    if (r.source === 'json') jsonCount++;
    else apiCount++;
    if (r.skipped) totalSkipped++;

    const d = new Date(r.tsMs);
    const hour = d.getHours();
    hourlyMs[hour] += r.msPlayed;

    const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const mStat = monthlyMap.get(monthKey) ?? { ms: 0, plays: 0 };
    mStat.ms += r.msPlayed;
    mStat.plays += 1;
    monthlyMap.set(monthKey, mStat);

    const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const dayStat = dailyMap.get(dayKey) ?? { msPlayed: 0, plays: 0 };
    dayStat.msPlayed += r.msPlayed;
    dayStat.plays += 1;
    dailyMap.set(dayKey, dayStat);

    const trackKey = r.trackUri || `${r.trackName.toLowerCase()}::${r.artistName.toLowerCase()}`;

    // Artist accumulation (split multi-artist names when comma-separated from API, or keep exact)
    const artistNames = r.artistName
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const primaryArtists = artistNames.length > 0 ? artistNames : ['Unknown Artist'];

    const yearStr = String(d.getFullYear());
    let yaMap = yearArtistAcc.get(yearStr);
    if (!yaMap) {
      yaMap = new Map();
      yearArtistAcc.set(yearStr, yaMap);
    }
    let ytMap = yearTrackAcc.get(yearStr);
    if (!ytMap) {
      ytMap = new Map();
      yearTrackAcc.set(yearStr, ytMap);
    }

    for (const aName of primaryArtists) {
      const key = aName.toLowerCase();
      let aStat = artistAcc.get(key);
      if (!aStat) {
        aStat = {
          msPlayed: 0,
          plays: 0,
          tracks: new Set(),
          days: new Set(),
          firstPlayedTs: r.tsMs,
          lastPlayedTs: r.tsMs,
          skippedCount: 0,
        };
        artistAcc.set(key, aStat);
      }
      aStat.msPlayed += r.msPlayed;
      aStat.plays += 1;
      aStat.tracks.add(trackKey);
      aStat.days.add(dayKey);
      if (r.tsMs < aStat.firstPlayedTs) aStat.firstPlayedTs = r.tsMs;
      if (r.tsMs > aStat.lastPlayedTs) aStat.lastPlayedTs = r.tsMs;
      if (r.skipped) aStat.skippedCount += 1;

      const ya = yaMap.get(key) ?? { ms: 0, plays: 0, tracks: new Set<string>() };
      ya.ms += r.msPlayed;
      ya.plays += 1;
      ya.tracks.add(trackKey);
      yaMap.set(key, ya);

      const addPeriodArtist = (p: '4w' | '6m' | '1y' | 'all') => {
        const cur = periodArtistAcc[p].get(key) ?? { ms: 0, plays: 0, tracks: new Set<string>() };
        cur.ms += r.msPlayed;
        cur.plays += 1;
        cur.tracks.add(trackKey);
        periodArtistAcc[p].set(key, cur);
      };
      addPeriodArtist('all');
      if (r.tsMs >= cutoff1y) addPeriodArtist('1y');
      if (r.tsMs >= cutoff6m) addPeriodArtist('6m');
      if (r.tsMs >= cutoff4w) addPeriodArtist('4w');
    }

    // Track accumulation
    let tStat = trackAcc.get(trackKey);
    if (!tStat) {
      tStat = {
        uri: r.trackUri,
        name: r.trackName,
        artist: r.artistName,
        album: r.albumName,
        msPlayed: 0,
        plays: 0,
        firstPlayedTs: r.tsMs,
        lastPlayedTs: r.tsMs,
        skippedCount: 0,
        recentPlays: 0,
        recentSkippedCount: 0,
        nightPlays: 0,
      };
      trackAcc.set(trackKey, tStat);
    }
    tStat.msPlayed += r.msPlayed;
    tStat.plays += 1;
    if (r.tsMs < tStat.firstPlayedTs) tStat.firstPlayedTs = r.tsMs;
    if (r.tsMs > tStat.lastPlayedTs) tStat.lastPlayedTs = r.tsMs;
    if (r.skipped) tStat.skippedCount += 1;
    if (hour >= 22 || hour < 5) {
      tStat.nightPlays = (tStat.nightPlays ?? 0) + 1;
    }
    if (r.tsMs >= cutoff90d) {
      tStat.recentPlays = (tStat.recentPlays ?? 0) + 1;
      if (r.skipped) {
        tStat.recentSkippedCount = (tStat.recentSkippedCount ?? 0) + 1;
      }
    }

    const nameArtistKey = `${r.trackName.toLowerCase()}::${r.artistName.toLowerCase()}`;
    const yt = ytMap.get(trackKey) ?? { ms: 0, plays: 0, nameArtistKey };
    yt.ms += r.msPlayed;
    yt.plays += 1;
    ytMap.set(trackKey, yt);

    const addPeriodTrack = (p: '4w' | '6m' | '1y' | 'all') => {
      const cur = periodTrackAcc[p].get(trackKey) ?? { ms: 0, plays: 0, nameArtistKey };
      cur.ms += r.msPlayed;
      cur.plays += 1;
      periodTrackAcc[p].set(trackKey, cur);
    };
    addPeriodTrack('all');
    if (r.tsMs >= cutoff1y) addPeriodTrack('1y');
    if (r.tsMs >= cutoff6m) addPeriodTrack('6m');
    if (r.tsMs >= cutoff4w) addPeriodTrack('4w');
  }

  // Compute streaks & top day
  const sortedDays = Array.from(dailyMap.keys()).sort();
  let longestStreakDays = 0;
  let run = 0;
  let prevDayMs = 0;
  for (const day of sortedDays) {
    const dayMs = Date.parse(`${day}T00:00:00Z`);
    if (prevDayMs && dayMs - prevDayMs === 86_400_000) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreakDays) longestStreakDays = run;
    prevDayMs = dayMs;
  }

  let currentStreakDays = 0;
  if (sortedDays.length > 0) {
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
      today.getDate()
    ).padStart(2, '0')}`;
    const yest = new Date(Date.now() - 86_400_000);
    const yestKey = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(
      yest.getDate()
    ).padStart(2, '0')}`;
    const lastDay = sortedDays[sortedDays.length - 1];
    if (lastDay === todayKey || lastDay === yestKey) {
      currentStreakDays = 1;
      for (let i = sortedDays.length - 2; i >= 0; i--) {
        const curMs = Date.parse(`${sortedDays[i + 1]}T00:00:00Z`);
        const prvMs = Date.parse(`${sortedDays[i]}T00:00:00Z`);
        if (curMs - prvMs === 86_400_000) currentStreakDays++;
        else break;
      }
    }
  }

  let topDay: { date: string; msPlayed: number; plays: number } | null = null;
  for (const [date, info] of dailyMap.entries()) {
    if (!topDay || info.msPlayed > topDay.msPlayed) {
      topDay = { date, msPlayed: info.msPlayed, plays: info.plays };
    }
  }

  const artistStatsByName: Record<string, ArtistStatEntry> = {};
  const allArtists: ArtistStatEntry[] = [];
  for (const [lowerName, s] of artistAcc.entries()) {
    const entry: ArtistStatEntry = {
      name: lowerName,
      msPlayed: s.msPlayed,
      plays: s.plays,
      uniqueTracksCount: s.tracks.size,
      firstPlayedTs: s.firstPlayedTs,
      lastPlayedTs: s.lastPlayedTs,
      activeDaysCount: s.days.size,
      skippedCount: s.skippedCount,
    };
    artistStatsByName[lowerName] = entry;
    allArtists.push(entry);
  }
  allArtists.sort((a, b) => b.msPlayed - a.msPlayed || b.plays - a.plays);

  const trackStatsByKey: Record<string, TrackStatEntry> = {};
  const allTracks: TrackStatEntry[] = [];
  for (const [k, t] of trackAcc.entries()) {
    trackStatsByKey[k] = t;
    const nameArtistKey = `${t.name.toLowerCase()}::${t.artist.toLowerCase()}`;
    trackStatsByKey[nameArtistKey] = t;
    allTracks.push(t);
  }
  allTracks.sort((a, b) => b.msPlayed - a.msPlayed || b.plays - a.plays);

  const monthlyMinutes = Array.from(monthlyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([period, info]) => ({
      period,
      minutes: Math.round(info.ms / 60_000),
      plays: info.plays,
    }));

  const curYear = new Date().getFullYear();
  const firstInYear = records.find((r) => new Date(r.tsMs).getFullYear() === curYear) ?? records[0] ?? null;
  let earliestRec: HistoryRecord | null = records[0] ?? null;
  for (const r of records) {
    if (!earliestRec || r.tsMs < earliestRec.tsMs) earliestRec = r;
  }
  const uniqueAlbumSet = new Set(records.map((r) => r.albumName).filter(Boolean));

  const artistRankHistory: Record<
    string,
    Array<{
      year: string;
      rank: number;
      rankByPlays?: number;
      rankByTracks?: number;
      msPlayed: number;
      plays: number;
    }>
  > = {};
  for (const yearStr of Array.from(yearArtistAcc.keys()).sort()) {
    const entries = Array.from(yearArtistAcc.get(yearStr)!.entries());
    const byPlaysRank = new Map<string, number>();
    [...entries]
      .sort((a, b) => b[1].plays - a[1].plays || b[1].ms - a[1].ms)
      .forEach(([key], i) => byPlaysRank.set(key, i + 1));
    const byTracksRank = new Map<string, number>();
    [...entries]
      .sort((a, b) => b[1].tracks.size - a[1].tracks.size || b[1].ms - a[1].ms || b[1].plays - a[1].plays)
      .forEach(([key], i) => byTracksRank.set(key, i + 1));
    const sorted = [...entries].sort((a, b) => b[1].ms - a[1].ms || b[1].plays - a[1].plays);
    sorted.forEach(([key, info], idx) => {
      if (!artistRankHistory[key]) artistRankHistory[key] = [];
      artistRankHistory[key].push({
        year: yearStr,
        rank: idx + 1,
        rankByPlays: byPlaysRank.get(key) ?? idx + 1,
        rankByTracks: byTracksRank.get(key) ?? idx + 1,
        msPlayed: info.ms,
        plays: info.plays,
      });
    });
  }

  const trackRankHistory: Record<
    string,
    Array<{ year: string; rank: number; rankByPlays?: number; msPlayed: number; plays: number }>
  > = {};
  for (const yearStr of Array.from(yearTrackAcc.keys()).sort()) {
    const entries = Array.from(yearTrackAcc.get(yearStr)!.entries());
    const byPlaysRank = new Map<string, number>();
    [...entries]
      .sort((a, b) => b[1].plays - a[1].plays || b[1].ms - a[1].ms)
      .forEach(([key], i) => byPlaysRank.set(key, i + 1));
    const sorted = [...entries].sort((a, b) => b[1].ms - a[1].ms || b[1].plays - a[1].plays);
    sorted.forEach(([key, info], idx) => {
      const point = {
        year: yearStr,
        rank: idx + 1,
        rankByPlays: byPlaysRank.get(key) ?? idx + 1,
        msPlayed: info.ms,
        plays: info.plays,
      };
      if (!trackRankHistory[key]) trackRankHistory[key] = [];
      trackRankHistory[key].push(point);
      if (info.nameArtistKey !== key) {
        if (!trackRankHistory[info.nameArtistKey]) trackRankHistory[info.nameArtistKey] = [];
        trackRankHistory[info.nameArtistKey].push(point);
      }
    });
  }

  const periodSpecs: Array<{ key: '4w' | '6m' | '1y' | 'all'; label: '4T' | '6T' | '1N' | 'LT' }> = [
    { key: '4w', label: '4T' },
    { key: '6m', label: '6T' },
    { key: '1y', label: '1N' },
    { key: 'all', label: 'LT' },
  ];

  const artistPeriodRankHistory: Record<
    string,
    Array<{
      period: '4w' | '6m' | '1y' | 'all';
      label: '4T' | '6T' | '1N' | 'LT';
      rank: number;
      rankByPlays?: number;
      rankByTracks?: number;
      msPlayed: number;
      plays: number;
    }>
  > = {};
  for (const spec of periodSpecs) {
    const entries = Array.from(periodArtistAcc[spec.key].entries());
    const byPlaysRank = new Map<string, number>();
    [...entries]
      .sort((a, b) => b[1].plays - a[1].plays || b[1].ms - a[1].ms)
      .forEach(([key], i) => byPlaysRank.set(key, i + 1));
    const byTracksRank = new Map<string, number>();
    [...entries]
      .sort((a, b) => b[1].tracks.size - a[1].tracks.size || b[1].ms - a[1].ms || b[1].plays - a[1].plays)
      .forEach(([key], i) => byTracksRank.set(key, i + 1));
    const sorted = [...entries].sort((a, b) => b[1].ms - a[1].ms || b[1].plays - a[1].plays);
    sorted.forEach(([key, info], idx) => {
      if (!artistPeriodRankHistory[key]) artistPeriodRankHistory[key] = [];
      artistPeriodRankHistory[key].push({
        period: spec.key,
        label: spec.label,
        rank: idx + 1,
        rankByPlays: byPlaysRank.get(key) ?? idx + 1,
        rankByTracks: byTracksRank.get(key) ?? idx + 1,
        msPlayed: info.ms,
        plays: info.plays,
      });
    });
  }

  const trackPeriodRankHistory: Record<
    string,
    Array<{
      period: '4w' | '6m' | '1y' | 'all';
      label: '4T' | '6T' | '1N' | 'LT';
      rank: number;
      rankByPlays?: number;
      msPlayed: number;
      plays: number;
    }>
  > = {};
  for (const spec of periodSpecs) {
    const entries = Array.from(periodTrackAcc[spec.key].entries());
    const byPlaysRank = new Map<string, number>();
    [...entries]
      .sort((a, b) => b[1].plays - a[1].plays || b[1].ms - a[1].ms)
      .forEach(([key], i) => byPlaysRank.set(key, i + 1));
    const sorted = [...entries].sort((a, b) => b[1].ms - a[1].ms || b[1].plays - a[1].plays);
    sorted.forEach(([key, info], idx) => {
      const point = {
        period: spec.key,
        label: spec.label,
        rank: idx + 1,
        rankByPlays: byPlaysRank.get(key) ?? idx + 1,
        msPlayed: info.ms,
        plays: info.plays,
      };
      if (!trackPeriodRankHistory[key]) trackPeriodRankHistory[key] = [];
      trackPeriodRankHistory[key].push(point);
      if (info.nameArtistKey !== key) {
        if (!trackPeriodRankHistory[info.nameArtistKey]) trackPeriodRankHistory[info.nameArtistKey] = [];
        trackPeriodRankHistory[info.nameArtistKey].push(point);
      }
    });
  }

  const out: HistoryStats = {
    totalPlays: records.length,
    totalMsPlayed,
    uniqueTracks: trackAcc.size,
    uniqueArtists: artistAcc.size,
    earliestTs: records.length > 0 ? records[0].ts : null,
    latestTs: records.length > 0 ? records[records.length - 1].ts : null,
    jsonCount,
    apiCount,
    lastSyncAt,
    hourlyMinutes: hourlyMs.map((ms) => Math.round(ms / 60_000)),
    monthlyMinutes,
    longestStreakDays,
    currentStreakDays,
    topDay,
    skipRate: records.length > 0 ? Math.round((totalSkipped / records.length) * 100) : 0,
    topArtists: allArtists.slice(0, 150),
    topTracks: allTracks.slice(0, 150),
    artistStatsByName,
    trackStatsByKey,
    artistRankHistory,
    trackRankHistory,
    artistPeriodRankHistory,
    trackPeriodRankHistory,
    firstRecord: firstInYear
      ? {
          trackName: firstInYear.trackName,
          artistName: firstInYear.artistName,
          albumName: firstInYear.albumName,
          trackUri: firstInYear.trackUri,
          ts: firstInYear.ts,
          tsMs: firstInYear.tsMs,
        }
      : null,
    allTimeFirstRecord: earliestRec
      ? {
          trackName: earliestRec.trackName,
          artistName: earliestRec.artistName,
          albumName: earliestRec.albumName,
          trackUri: earliestRec.trackUri,
          ts: earliestRec.ts,
          tsMs: earliestRec.tsMs,
        }
      : null,
    uniqueAlbums: uniqueAlbumSet.size,
  };
  if (!bySync) {
    bySync = new Map();
    statsWeakCache.set(records, bySync);
  }
  bySync.set(cacheKey, out);
  return out;
}

export interface RaceFrameItem {
  name: string;
  subtitle?: string;
  value: number;
  plays?: number;
  trackCount?: number;
}

export interface RaceFrame {
  period: string;
  items: RaceFrameItem[];
}

export function computeRaceData(
  records: HistoryRecord[],
  artistGenresMap: Record<string, string[]> = {}
): {
  artists: RaceFrame[];
  tracks: RaceFrame[];
  artistsByTrackCount: RaceFrame[];
  artistsByPlays: RaceFrame[];
  tracksByPlays: RaceFrame[];
  genres: RaceFrame[];
  genresByPlays: RaceFrame[];
  artistsRolling: RaceFrame[];
  artistsRollingByPlays: RaceFrame[];
  tracksRolling: RaceFrame[];
  tracksRollingByPlays: RaceFrame[];
  genresRolling: RaceFrame[];
  genresRollingByPlays: RaceFrame[];
} {
  if (records.length === 0) {
    return {
      artists: [],
      tracks: [],
      artistsByTrackCount: [],
      artistsByPlays: [],
      tracksByPlays: [],
      genres: [],
      genresByPlays: [],
      artistsRolling: [],
      artistsRollingByPlays: [],
      tracksRolling: [],
      tracksRollingByPlays: [],
      genresRolling: [],
      genresRollingByPlays: [],
    };
  }

  const genreSig = getGenresSignature(artistGenresMap);
  let byGenreRace = raceWeakCache.get(records);
  if (byGenreRace) {
    const hit = byGenreRace.get(genreSig);
    if (hit) return hit;
  }

  const monthlyArtists = new Map<
    string,
    Map<string, { displayName: string; ms: number; plays: number; tracks: Set<string> }>
  >();
  const monthlyTracks = new Map<
    string,
    Map<string, { displayName: string; ms: number; plays: number; artist: string }>
  >();
  const monthlyGenres = new Map<string, Map<string, { displayName: string; ms: number; plays: number }>>();

  for (const r of records) {
    const d = new Date(r.tsMs);
    const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const trackKey = r.trackUri || `${r.trackName.toLowerCase()}::${r.artistName.toLowerCase()}`;
    const artists = splitArtistNames(r.artistName);

    let aMap = monthlyArtists.get(period);
    if (!aMap) {
      aMap = new Map();
      monthlyArtists.set(period, aMap);
    }
    for (const a of artists) {
      const aKey = a.toLowerCase();
      const prevA = aMap.get(aKey) ?? {
        displayName: a,
        ms: 0,
        plays: 0,
        tracks: new Set<string>(),
      };
      prevA.ms += r.msPlayed;
      prevA.plays += 1;
      prevA.tracks.add(trackKey);
      aMap.set(aKey, prevA);
    }

    const tKey = `${r.trackName.toLowerCase()}__${r.artistName.toLowerCase()}`;
    let tMap = monthlyTracks.get(period);
    if (!tMap) {
      tMap = new Map();
      monthlyTracks.set(period, tMap);
    }
    const prev = tMap.get(tKey) ?? {
      displayName: r.trackName,
      ms: 0,
      plays: 0,
      artist: r.artistName,
    };
    prev.ms += r.msPlayed;
    prev.plays += 1;
    tMap.set(tKey, prev);

    let gMap = monthlyGenres.get(period);
    if (!gMap) {
      gMap = new Map();
      monthlyGenres.set(period, gMap);
    }
    const shares = resolveArtistGenreShares(artists, artistGenresMap);
    for (const sh of shares) {
      const prevG = gMap.get(sh.key) ?? { displayName: sh.displayName, ms: 0, plays: 0 };
      prevG.ms += r.msPlayed * sh.ratio;
      prevG.plays += sh.ratio;
      gMap.set(sh.key, prevG);
    }
  }

  const periods = Array.from(monthlyArtists.keys()).sort();
  const cumArtists = new Map<
    string,
    { displayName: string; ms: number; plays: number; tracks: Set<string> }
  >();
  const cumTracks = new Map<string, { displayName: string; ms: number; plays: number; artist: string }>();
  const cumGenres = new Map<string, { displayName: string; ms: number; plays: number }>();

  const artistFrames: RaceFrame[] = [];
  const artistTrackCountFrames: RaceFrame[] = [];
  const artistPlaysFrames: RaceFrame[] = [];
  const trackFrames: RaceFrame[] = [];
  const trackPlaysFrames: RaceFrame[] = [];
  const genreFrames: RaceFrame[] = [];
  const genrePlaysFrames: RaceFrame[] = [];

  for (const period of periods) {
    const aMap = monthlyArtists.get(period)!;
    for (const [aKey, info] of aMap.entries()) {
      let cur = cumArtists.get(aKey);
      if (!cur) {
        cur = { displayName: info.displayName, ms: 0, plays: 0, tracks: new Set<string>() };
        cumArtists.set(aKey, cur);
      }
      cur.ms += info.ms;
      cur.plays += info.plays;
      for (const tk of info.tracks) cur.tracks.add(tk);
    }

    const allArtistItems: RaceFrameItem[] = Array.from(cumArtists.values()).map((info) => ({
      name: info.displayName,
      value: Math.round((info.ms / 60_000) * 10) / 10,
      plays: info.plays,
      trackCount: info.tracks.size,
      subtitle: `${info.tracks.size} bài • ${info.plays} lượt`,
    }));

    artistFrames.push({
      period,
      items: [...allArtistItems].sort((a, b) => b.value - a.value).slice(0, 150),
    });
    artistTrackCountFrames.push({
      period,
      items: [...allArtistItems]
        .map((it) => ({ ...it, value: it.trackCount ?? 0 }))
        .sort((a, b) => b.value - a.value || (b.plays ?? 0) - (a.plays ?? 0))
        .slice(0, 150),
    });
    artistPlaysFrames.push({
      period,
      items: [...allArtistItems]
        .map((it) => ({ ...it, value: it.plays ?? 0 }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 150),
    });

    const tMap = monthlyTracks.get(period)!;
    for (const [key, info] of tMap.entries()) {
      const prev = cumTracks.get(key) ?? {
        displayName: info.displayName,
        ms: 0,
        plays: 0,
        artist: info.artist,
      };
      prev.ms += info.ms;
      prev.plays += info.plays;
      cumTracks.set(key, prev);
    }

    const allTrackItems: RaceFrameItem[] = Array.from(cumTracks.values()).map((info) => ({
      name: info.displayName,
      subtitle: info.artist,
      value: Math.round((info.ms / 60_000) * 10) / 10,
      plays: info.plays,
    }));

    trackFrames.push({
      period,
      items: [...allTrackItems].sort((a, b) => b.value - a.value).slice(0, 150),
    });
    trackPlaysFrames.push({
      period,
      items: [...allTrackItems]
        .map((it) => ({ ...it, value: it.plays ?? 0 }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 150),
    });

    const gMap = monthlyGenres.get(period)!;
    for (const [gKey, info] of gMap.entries()) {
      const prev = cumGenres.get(gKey) ?? { displayName: info.displayName, ms: 0, plays: 0 };
      prev.ms += info.ms;
      prev.plays += info.plays;
      cumGenres.set(gKey, prev);
    }
    const allGenreItems: RaceFrameItem[] = Array.from(cumGenres.values()).map((info) => ({
      name: info.displayName,
      subtitle: `${info.plays.toLocaleString('vi-VN')} lượt`,
      value: Math.round((info.ms / 60_000) * 10) / 10,
      plays: info.plays,
    }));
    genreFrames.push({
      period,
      items: [...allGenreItems].sort((a, b) => b.value - a.value).slice(0, 80),
    });
    genrePlaysFrames.push({
      period,
      items: [...allGenreItems]
        .map((it) => ({ ...it, value: it.plays ?? 0 }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 80),
    });
  }

  const artistsRolling: RaceFrame[] = [];
  const artistsRollingByPlays: RaceFrame[] = [];
  const tracksRolling: RaceFrame[] = [];
  const tracksRollingByPlays: RaceFrame[] = [];
  const genresRolling: RaceFrame[] = [];
  const genresRollingByPlays: RaceFrame[] = [];

  const toMonthIndex = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    return (y || 0) * 12 + ((m || 1) - 1);
  };

  for (let pi = 0; pi < periods.length; pi++) {
    const curPeriod = periods[pi];
    const curYm = toMonthIndex(curPeriod);
    const rArtists = new Map<
      string,
      { displayName: string; ms: number; plays: number; tracks: Set<string> }
    >();
    const rTracks = new Map<
      string,
      { displayName: string; ms: number; plays: number; artist: string }
    >();
    const rGenres = new Map<string, { displayName: string; ms: number; plays: number }>();

    for (let wi = Math.max(0, pi - 5); wi <= pi; wi++) {
      const wPeriod = periods[wi];
      if (curYm - toMonthIndex(wPeriod) >= 6) continue;

      const am = monthlyArtists.get(wPeriod);
      if (am) {
        for (const [aKey, info] of am.entries()) {
          let cur = rArtists.get(aKey);
          if (!cur) {
            cur = { displayName: info.displayName, ms: 0, plays: 0, tracks: new Set<string>() };
            rArtists.set(aKey, cur);
          }
          cur.ms += info.ms;
          cur.plays += info.plays;
          for (const tk of info.tracks) cur.tracks.add(tk);
        }
      }

      const tm = monthlyTracks.get(wPeriod);
      if (tm) {
        for (const [key, info] of tm.entries()) {
          const prev = rTracks.get(key) ?? {
            displayName: info.displayName,
            ms: 0,
            plays: 0,
            artist: info.artist,
          };
          prev.ms += info.ms;
          prev.plays += info.plays;
          rTracks.set(key, prev);
        }
      }

      const gm = monthlyGenres.get(wPeriod);
      if (gm) {
        for (const [gKey, info] of gm.entries()) {
          const prev = rGenres.get(gKey) ?? { displayName: info.displayName, ms: 0, plays: 0 };
          prev.ms += info.ms;
          prev.plays += info.plays;
          rGenres.set(gKey, prev);
        }
      }
    }

    const rArtistItems: RaceFrameItem[] = Array.from(rArtists.values()).map((info) => ({
      name: info.displayName,
      value: Math.round((info.ms / 60_000) * 10) / 10,
      plays: info.plays,
      trackCount: info.tracks.size,
      subtitle: `${info.tracks.size} bài • ${info.plays} lượt`,
    }));
    artistsRolling.push({
      period: curPeriod,
      items: [...rArtistItems].sort((a, b) => b.value - a.value || (b.plays ?? 0) - (a.plays ?? 0)).slice(0, 80),
    });
    artistsRollingByPlays.push({
      period: curPeriod,
      items: [...rArtistItems]
        .map((it) => ({ ...it, value: it.plays ?? 0 }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 80),
    });

    const rTrackItems: RaceFrameItem[] = Array.from(rTracks.values()).map((info) => ({
      name: info.displayName,
      subtitle: info.artist,
      value: Math.round((info.ms / 60_000) * 10) / 10,
      plays: info.plays,
    }));
    tracksRolling.push({
      period: curPeriod,
      items: [...rTrackItems].sort((a, b) => b.value - a.value || (b.plays ?? 0) - (a.plays ?? 0)).slice(0, 80),
    });
    tracksRollingByPlays.push({
      period: curPeriod,
      items: [...rTrackItems]
        .map((it) => ({ ...it, value: it.plays ?? 0 }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 80),
    });

    const rGenreItems: RaceFrameItem[] = Array.from(rGenres.values()).map((info) => ({
      name: info.displayName,
      subtitle: `${info.plays.toLocaleString('vi-VN')} lượt`,
      value: Math.round((info.ms / 60_000) * 10) / 10,
      plays: info.plays,
    }));
    genresRolling.push({
      period: curPeriod,
      items: [...rGenreItems].sort((a, b) => b.value - a.value).slice(0, 50),
    });
    genresRollingByPlays.push({
      period: curPeriod,
      items: [...rGenreItems]
        .map((it) => ({ ...it, value: it.plays ?? 0 }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 50),
    });
  }

  const raceOut = {
    artists: artistFrames,
    tracks: trackFrames,
    artistsByTrackCount: artistTrackCountFrames,
    artistsByPlays: artistPlaysFrames,
    tracksByPlays: trackPlaysFrames,
    genres: genreFrames,
    genresByPlays: genrePlaysFrames,
    artistsRolling,
    artistsRollingByPlays,
    tracksRolling,
    tracksRollingByPlays,
    genresRolling,
    genresRollingByPlays,
  };
  if (!byGenreRace) {
    byGenreRace = new Map();
    raceWeakCache.set(records, byGenreRace);
  }
  byGenreRace.set(genreSig, raceOut);
  return raceOut;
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
  topArtistsList?: Array<ScreenTimeShareItem & { deltaPercentFromPrevYear: number | null; prevYearMsPlayed?: number }>;
  topGenresList?: Array<ScreenTimeShareItem & { deltaPercentFromPrevYear: number | null; prevYearMsPlayed?: number }>;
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

interface ShareAccEntry {
  name: string;
  subtitle?: string;
  uri?: string;
  ms: number;
  plays: number;
  tracks?: Set<string>;
}

function addShareAcc(
  map: Map<string, ShareAccEntry>,
  key: string,
  name: string,
  ms: number,
  plays: number,
  subtitle?: string,
  uri?: string,
  trackKey?: string
): void {
  const existing = map.get(key);
  if (existing) {
    existing.ms += ms;
    existing.plays += plays;
    if (!existing.uri && uri) existing.uri = uri;
    if (trackKey) {
      if (!existing.tracks) existing.tracks = new Set();
      existing.tracks.add(trackKey);
    }
  } else {
    map.set(key, {
      name,
      subtitle,
      uri,
      ms,
      plays,
      tracks: trackKey ? new Set([trackKey]) : undefined,
    });
  }
}

function toShareItems(
  map: Map<string, ShareAccEntry>,
  totalMs: number,
  limit: number
): ScreenTimeShareItem[] {
  const denom = totalMs > 0 ? totalMs : 1;
  return Array.from(map.values())
    .sort((a, b) => b.ms - a.ms || b.plays - a.plays)
    .slice(0, limit)
    .map((item) => ({
      name: item.name,
      subtitle: item.subtitle,
      uri: item.uri,
      msPlayed: item.ms,
      plays: item.plays,
      percent: totalMs > 0 ? Math.round((item.ms / denom) * 1000) / 10 : 0,
      ...(item.tracks ? { uniqueTracksCount: item.tracks.size } : {}),
    }));
}

function splitArtistNames(artistName: string): string[] {
  const parts = artistName
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : ['Unknown Artist'];
}

function parseEncodedWeightRules(
  rules: string[] | undefined
): Map<string, Array<{ target: string; ratio: number }>> {
  const map = new Map<string, Array<{ target: string; ratio: number }>>();
  if (!Array.isArray(rules)) return map;
  for (const ruleStr of rules) {
    const eqIdx = ruleStr.indexOf('=');
    if (eqIdx <= 0) continue;
    const src = ruleStr.slice(0, eqIdx).trim().toLowerCase();
    const rhs = ruleStr.slice(eqIdx + 1);
    const parts: Array<{ target: string; weight: number }> = [];
    let total = 0;
    for (const seg of rhs.split(',')) {
      const colIdx = seg.lastIndexOf(':');
      if (colIdx <= 0) continue;
      const target = seg.slice(0, colIdx).trim().toLowerCase();
      const w = Number(seg.slice(colIdx + 1));
      if (target && Number.isFinite(w) && w > 0) {
        parts.push({ target, weight: w });
        total += w;
      }
    }
    if (parts.length > 0 && total > 0) {
      map.set(
        src,
        parts.map((p) => ({ target: p.target, ratio: p.weight / total }))
      );
    }
  }
  return map;
}

/**
 * Resolves exact normalized genre share ratios summing to 1.0 per play,
 * respecting per-artist custom % rules ('__artist_weights__'), allocation mode
 * ('primary_60_40' default: #1 tag 60% + remaining 40%, 'primary_100', 'equal'),
 * and genre-level % compositions ('__genre_weights__').
 */
const NON_MUSICAL_RACE_TAGS = new Set([
  'vtuber',
  'virtual youtuber',
  'virtual singer',
  'vsinger',
  'virtual idol',
  'virtual artist',
  'virtual talent',
  'hololive',
  'nijisanji',
  'utaite',
  'cover artist',
  'youtuber',
  'streamer',
  'tiktok',
  'tiktoker',
  'seiyuu',
  'voice actor',
  'voice actress',
  'character song',
  'seen live',
  'favorites',
  'favourite',
  'music',
]);

const NON_MUSICAL_RACE_RE =
  /\b(vtuber|virtual\s*(youtuber|singer|idol|artist|talent)|vsinger|utaite|hololive|nijisanji|seiyuu|youtuber)\b/i;

function isNonMusicalRaceTag(raw: string): boolean {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  return Boolean(cleaned) && (NON_MUSICAL_RACE_TAGS.has(cleaned) || NON_MUSICAL_RACE_RE.test(cleaned));
}

function resolveArtistGenreShares(
  artists: string[],
  artistGenresMap: Record<string, string[]>
): Array<{ key: string; displayName: string; ratio: number }> {
  const genreWeights = parseEncodedWeightRules(artistGenresMap['__genre_weights__']);
  const artistWeights = parseEncodedWeightRules(artistGenresMap['__artist_weights__']);
  const rawMode = artistGenresMap['__genre_alloc_mode__']?.[0];
  const allocMode =
    rawMode === 'primary_100' || rawMode === 'equal' || rawMode === 'primary_60_40'
      ? rawMode
      : 'primary_60_40';

  const baseShares = new Map<string, { displayName: string; ratio: number }>();
  const addBase = (tag: string, ratio: number) => {
    const k = tag.trim().toLowerCase();
    if (!k || ratio <= 0 || isNonMusicalRaceTag(k)) return;
    const prev = baseShares.get(k);
    if (prev) prev.ratio += ratio;
    else baseShares.set(k, { displayName: tag.trim(), ratio });
  };

  // Check if any artist on the track has a custom per-artist % weight override
  const matchedArtistsWithRules = artists
    .map((a) => ({
      name: a,
      rules: (artistWeights.get(a.toLowerCase()) ?? []).filter((r) => !isNonMusicalRaceTag(r.target)),
    }))
    .filter((x) => x.rules.length > 0);

  if (matchedArtistsWithRules.length > 0) {
    const artWeight = 1 / matchedArtistsWithRules.length;
    for (const item of matchedArtistsWithRules) {
      const sumRatio = item.rules.reduce((s, r) => s + r.ratio, 0) || 1;
      for (const r of item.rules) {
        addBase(r.target, artWeight * (r.ratio / sumRatio));
      }
    }
  } else {
    // Collect unique musical genres in preserved priority order (ignoring identity tags like vtuber / virtual singer)
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const a of artists) {
      for (const g of artistGenresMap[a.toLowerCase()] ?? []) {
        const k = g.trim().toLowerCase();
        if (k && !isNonMusicalRaceTag(k) && !seen.has(k)) {
          seen.add(k);
          ordered.push(g.trim());
        }
      }
    }
    if (ordered.length === 0) return [];

    if (ordered.length === 1 || allocMode === 'primary_100') {
      addBase(ordered[0], 1);
    } else if (allocMode === 'equal') {
      const share = 1 / ordered.length;
      for (const g of ordered) addBase(g, share);
    } else {
      // 'primary_60_40': Tag #1 gets 60%, remaining tags share 40%
      addBase(ordered[0], 0.6);
      const secShare = 0.4 / (ordered.length - 1);
      for (let i = 1; i < ordered.length; i++) {
        addBase(ordered[i], secShare);
      }
    }
  }

  // Expand any genre-level composition rules (e.g. vocaloid = 60% vocaloid + 40% electronic)
  const finalShares = new Map<string, { key: string; displayName: string; ratio: number }>();
  for (const [k, info] of baseShares.entries()) {
    const comps = genreWeights.get(k);
    if (comps && comps.length > 0) {
      for (const c of comps) {
        const ck = c.target.toLowerCase();
        const prev = finalShares.get(ck);
        if (prev) prev.ratio += info.ratio * c.ratio;
        else finalShares.set(ck, { key: ck, displayName: c.target, ratio: info.ratio * c.ratio });
      }
    } else {
      const prev = finalShares.get(k);
      if (prev) prev.ratio += info.ratio;
      else finalShares.set(k, { key: k, displayName: info.displayName, ratio: info.ratio });
    }
  }

  return Array.from(finalShares.values());
}

function accumulateArtistGenres(
  genreMap: Map<string, ShareAccEntry>,
  artists: string[],
  msPlayed: number,
  artistGenresMap: Record<string, string[]>
): void {
  const shares = resolveArtistGenreShares(artists, artistGenresMap);
  for (const sh of shares) {
    addShareAcc(genreMap, sh.key, sh.displayName, msPlayed * sh.ratio, sh.ratio);
  }
}

function toGenreShareItems(genreMap: Map<string, ShareAccEntry>, limit: number): ScreenTimeShareItem[] {
  let knownTotalMs = 0;
  for (const entry of genreMap.values()) {
    knownTotalMs += entry.ms;
  }
  return toShareItems(genreMap, knownTotalMs, limit);
}

function getRangeCutoffMs(range: ScreenTimeRange): number {
  const now = Date.now();
  if (range === '4w') return now - 28 * 86_400_000;
  if (range === '6m') return now - 180 * 86_400_000;
  if (range === '1y') return now - 365 * 86_400_000;
  return 0;
}

export function computeScreenTimeStats(
  records: HistoryRecord[],
  range: ScreenTimeRange,
  artistGenresMap: Record<string, string[]> = {}
): ScreenTimeStats {
  const genreSig = getGenresSignature(artistGenresMap);
  const timeBucket = range === 'all' ? 0 : Math.floor(Date.now() / 60_000);
  const stCacheKey = `${range}:${genreSig}:${timeBucket}`;
  let byRangeSt = screenTimeWeakCache.get(records);
  if (byRangeSt) {
    const hit = byRangeSt.get(stCacheKey);
    if (hit) return hit;
  }

  // 1. Always compute Full-Time Year-over-Year history across all records (cached across ranges)
  let byGenreYearly = yearlyWeakCache.get(records);
  let yearlyHistory: YearlySummaryItem[] | undefined = byGenreYearly?.get(genreSig);
  if (!yearlyHistory) {
  const yearlyAcc = new Map<
    string,
    {
      msPlayed: number;
      plays: number;
      days: Set<string>;
      artists: Map<string, ShareAccEntry>;
      tracks: Map<string, ShareAccEntry>;
      genres: Map<string, ShareAccEntry>;
      hourlyMs: number[];
    }
  >();

  for (const r of records) {
    const d = new Date(r.tsMs);
    const year = String(d.getFullYear());
    const dayKey = `${year}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    let yEntry = yearlyAcc.get(year);
    if (!yEntry) {
      yEntry = {
        msPlayed: 0,
        plays: 0,
        days: new Set(),
        artists: new Map(),
        tracks: new Map(),
        genres: new Map(),
        hourlyMs: new Array(24).fill(0),
      };
      yearlyAcc.set(year, yEntry);
    }
    yEntry.msPlayed += r.msPlayed;
    yEntry.plays += 1;
    yEntry.days.add(dayKey);
    yEntry.hourlyMs[d.getHours()] += r.msPlayed;

    const artists = splitArtistNames(r.artistName);
    const tKey = r.trackUri || `${r.trackName.toLowerCase()}::${r.artistName.toLowerCase()}`;
    for (const a of artists) {
      addShareAcc(yEntry.artists, a.toLowerCase(), a, r.msPlayed, 1, undefined, undefined, tKey);
    }
    addShareAcc(yEntry.tracks, tKey, r.trackName, r.msPlayed, 1, r.artistName, r.trackUri);
    accumulateArtistGenres(yEntry.genres, artists, r.msPlayed, artistGenresMap);
  }

  const sortedYears = Array.from(yearlyAcc.keys()).sort();
  yearlyHistory = sortedYears.map((year, idx) => {
    const y = yearlyAcc.get(year)!;
    const prevY = idx > 0 ? yearlyAcc.get(sortedYears[idx - 1])! : null;
    const prevMs = prevY ? prevY.msPlayed : 0;
    const deltaPercentFromPrevYear =
      prevY && prevMs > 0 ? Math.round(((y.msPlayed - prevMs) / prevMs) * 100) : null;
    const deltaPlaysPercentFromPrevYear =
      prevY && prevY.plays > 0
        ? Math.round(((y.plays - prevY.plays) / prevY.plays) * 100)
        : null;

    const topArtistsShare = toShareItems(y.artists, y.msPlayed, Number.MAX_SAFE_INTEGER);
    const topTracksShare = toShareItems(y.tracks, y.msPlayed, Number.MAX_SAFE_INTEGER);
    const topGenresShare = toGenreShareItems(y.genres, Number.MAX_SAFE_INTEGER);

    const topA = topArtistsShare[0] ?? null;
    const topT = topTracksShare[0] ?? null;
    const topG = topGenresShare[0] ?? null;

    const topArtistsList = topArtistsShare.map((a) => {
      const prevEntry = prevY?.artists.get(a.name.toLowerCase());
      const prevAMs = prevEntry?.ms ?? 0;
      return {
        ...a,
        prevYearMsPlayed: prevAMs,
        deltaPercentFromPrevYear:
          prevY && prevAMs > 0 ? Math.round(((a.msPlayed - prevAMs) / prevAMs) * 100) : null,
      };
    });

    const topGenresList = topGenresShare.map((g) => {
      const prevEntry = prevY?.genres.get(g.name.toLowerCase());
      const prevGMs = prevEntry?.ms ?? 0;
      return {
        ...g,
        prevYearMsPlayed: prevGMs,
        deltaPercentFromPrevYear:
          prevY && prevGMs > 0 ? Math.round(((g.msPlayed - prevGMs) / prevGMs) * 100) : null,
      };
    });

    const topTracksList = topTracksShare.map((t) => {
      const tKey = t.uri || `${t.name.toLowerCase()}::${(t.subtitle ?? '').toLowerCase()}`;
      const prevEntry = prevY?.tracks.get(tKey);
      const prevTMs = prevEntry?.ms ?? 0;
      return {
        ...t,
        prevYearMsPlayed: prevTMs,
        deltaPercentFromPrevYear:
          prevY && prevTMs > 0 ? Math.round(((t.msPlayed - prevTMs) / prevTMs) * 100) : null,
      };
    });

    return {
      year,
      msPlayed: y.msPlayed,
      plays: y.plays,
      activeDays: y.days.size,
      uniqueArtists: y.artists.size,
      uniqueTracks: y.tracks.size,
      topArtist: topA ? { name: topA.name, msPlayed: topA.msPlayed, percent: topA.percent } : null,
      topTrack: topT
        ? {
            name: topT.name,
            artist: topT.subtitle ?? '',
            msPlayed: topT.msPlayed,
            plays: topT.plays,
          }
        : null,
      topGenre: topG ? { name: topG.name, percent: topG.percent } : null,
      deltaPercentFromPrevYear,
      prevYearMsPlayed: prevY ? prevMs : null,
      deltaPlaysPercentFromPrevYear,
      topArtistsList,
      topGenresList,
      topTracksList,
      hourlyMs: y.hourlyMs,
      prevYearHourlyMs: prevY?.hourlyMs,
    };
  });
  if (!byGenreYearly) {
    byGenreYearly = new Map();
    yearlyWeakCache.set(records, byGenreYearly);
  }
  byGenreYearly.set(genreSig, yearlyHistory);
  }

  // 2. Filter records for requested range (4w / 6m / 1y / all)
  const cutoff = getRangeCutoffMs(range);
  const filtered = cutoff > 0 ? records.filter((r) => r.tsMs >= cutoff) : records;

  let totalMsPlayed = 0;
  const activeDaysSet = new Set<string>();
  const overallArtists = new Map<string, ShareAccEntry>();
  const overallTracks = new Map<string, ShareAccEntry>();
  const overallGenres = new Map<string, ShareAccEntry>();
  const monthlyMap = new Map<string, { ms: number; plays: number }>();

  const hourBuckets = Array.from({ length: 24 }, () => ({
    msPlayed: 0,
    plays: 0,
    artists: new Map<string, ShareAccEntry>(),
    tracks: new Map<string, ShareAccEntry>(),
    genres: new Map<string, ShareAccEntry>(),
  }));

  for (const r of filtered) {
    totalMsPlayed += r.msPlayed;
    const d = new Date(r.tsMs);
    const hour = d.getHours();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const dayKey = `${year}-${month}-${String(d.getDate()).padStart(2, '0')}`;
    const monthKey = `${year}-${month}`;

    activeDaysSet.add(dayKey);

    const mStat = monthlyMap.get(monthKey) ?? { ms: 0, plays: 0 };
    mStat.ms += r.msPlayed;
    mStat.plays += 1;
    monthlyMap.set(monthKey, mStat);

    const artists = splitArtistNames(r.artistName);
    const tKey = r.trackUri || `${r.trackName.toLowerCase()}::${r.artistName.toLowerCase()}`;

    for (const a of artists) {
      addShareAcc(overallArtists, a.toLowerCase(), a, r.msPlayed, 1, undefined, undefined, tKey);
    }
    addShareAcc(overallTracks, tKey, r.trackName, r.msPlayed, 1, r.artistName, r.trackUri);
    accumulateArtistGenres(overallGenres, artists, r.msPlayed, artistGenresMap);

    const hb = hourBuckets[hour];
    hb.msPlayed += r.msPlayed;
    hb.plays += 1;
    for (const a of artists) {
      addShareAcc(hb.artists, a.toLowerCase(), a, r.msPlayed, 1, undefined, undefined, tKey);
    }
    addShareAcc(hb.tracks, tKey, r.trackName, r.msPlayed, 1, r.artistName);
    accumulateArtistGenres(hb.genres, artists, r.msPlayed, artistGenresMap);
  }

  let peakHour: number | null = null;
  let peakMs = 0;
  const hourly: HourlyDetailBucket[] = hourBuckets.map((hb, hour) => {
    if (hb.msPlayed > peakMs) {
      peakMs = hb.msPlayed;
      peakHour = hour;
    }
    return {
      hour,
      msPlayed: hb.msPlayed,
      plays: hb.plays,
      percentOfTotal:
        totalMsPlayed > 0 ? Math.round((hb.msPlayed / totalMsPlayed) * 1000) / 10 : 0,
      topArtists: toShareItems(hb.artists, hb.msPlayed, 50),
      topTracks: toShareItems(hb.tracks, hb.msPlayed, 50),
      topGenres: toGenreShareItems(hb.genres, 30),
    };
  });

  const activeDays = activeDaysSet.size;
  const avgMinutesPerActiveDay =
    activeDays > 0 ? Math.round(totalMsPlayed / 60_000 / activeDays) : 0;

  const monthlyMinutes = Array.from(monthlyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([period, info]) => ({
      period,
      minutes: Math.round(info.ms / 60_000),
      plays: info.plays,
    }));

  const stOut: ScreenTimeStats = {
    range,
    totalMsPlayed,
    totalPlays: filtered.length,
    activeDays,
    avgMinutesPerActiveDay,
    uniqueArtists: overallArtists.size,
    uniqueTracks: overallTracks.size,
    peakHour,
    hourly,
    topArtists: toShareItems(overallArtists, totalMsPlayed, Number.MAX_SAFE_INTEGER),
    topTracks: toShareItems(overallTracks, totalMsPlayed, Number.MAX_SAFE_INTEGER),
    topGenres: toGenreShareItems(overallGenres, Number.MAX_SAFE_INTEGER),
    yearlyHistory,
    monthlyMinutes,
  };
  if (!byRangeSt) {
    byRangeSt = new Map();
    screenTimeWeakCache.set(records, byRangeSt);
  }
  byRangeSt.set(stCacheKey, stOut);
  return stOut;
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
}

export interface EntityPeriodStat {
  period: string;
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

export function computeEntityYearlyBreakdown(
  records: HistoryRecord[],
  query: { type: 'track' | 'artist'; uri?: string; name: string; artist?: string }
): EntityYearlyBreakdown {
  const targetName = query.name.trim().toLowerCase();
  const targetArtist = (query.artist ?? '').trim().toLowerCase();
  const targetUri = (query.uri ?? '').trim();

  const yearMap = new Map<
    string,
    {
      plays: number;
      msPlayed: number;
      days: Set<string>;
      skippedCount: number;
      tracks: Map<string, { uri: string; name: string; album: string; plays: number; msPlayed: number }>;
    }
  >();
  const monthMap = new Map<
    string,
    { plays: number; msPlayed: number; days: Set<string>; skippedCount: number }
  >();
  const dayMap = new Map<
    string,
    { plays: number; msPlayed: number; skippedCount: number }
  >();
  const artistTracksMap = new Map<
    string,
    { uri: string; name: string; album: string; plays: number; msPlayed: number }
  >();

  let totalPlays = 0;
  let totalMsPlayed = 0;
  let firstPlayedTs: number | null = null;
  let lastPlayedTs: number | null = null;

  for (const r of records) {
    let matches = false;
    if (query.type === 'track') {
      if (targetUri && r.trackUri && r.trackUri === targetUri) {
        matches = true;
      } else if (
        r.trackName.toLowerCase() === targetName &&
        (!targetArtist || r.artistName.toLowerCase().includes(targetArtist))
      ) {
        matches = true;
      }
    } else {
      const artists = splitArtistNames(r.artistName).map((a) => a.toLowerCase());
      matches = artists.includes(targetName);
    }

    if (!matches) continue;

    totalPlays += 1;
    totalMsPlayed += r.msPlayed;
    if (firstPlayedTs === null || r.tsMs < firstPlayedTs) firstPlayedTs = r.tsMs;
    if (lastPlayedTs === null || r.tsMs > lastPlayedTs) lastPlayedTs = r.tsMs;

    const d = new Date(r.tsMs);
    const year = String(d.getFullYear());
    const monthKey = `${year}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const dayKey = `${monthKey}-${String(d.getDate()).padStart(2, '0')}`;

    const m = monthMap.get(monthKey) ?? {
      plays: 0,
      msPlayed: 0,
      days: new Set<string>(),
      skippedCount: 0,
    };
    m.plays += 1;
    m.msPlayed += r.msPlayed;
    m.days.add(dayKey);
    if (r.skipped) m.skippedCount += 1;
    monthMap.set(monthKey, m);

    const dy = dayMap.get(dayKey) ?? { plays: 0, msPlayed: 0, skippedCount: 0 };
    dy.plays += 1;
    dy.msPlayed += r.msPlayed;
    if (r.skipped) dy.skippedCount += 1;
    dayMap.set(dayKey, dy);

    let y = yearMap.get(year);
    if (!y) {
      y = { plays: 0, msPlayed: 0, days: new Set(), skippedCount: 0, tracks: new Map() };
      yearMap.set(year, y);
    }
    y.plays += 1;
    y.msPlayed += r.msPlayed;
    y.days.add(dayKey);
    if (r.skipped) y.skippedCount += 1;

    const tKey = r.trackUri || r.trackName.toLowerCase();
    const prevT = y.tracks.get(tKey) ?? {
      uri: r.trackUri,
      name: r.trackName,
      album: r.albumName,
      plays: 0,
      msPlayed: 0,
    };
    prevT.plays += 1;
    prevT.msPlayed += r.msPlayed;
    y.tracks.set(tKey, prevT);

    if (query.type === 'artist') {
      const existing = artistTracksMap.get(tKey) ?? {
        uri: r.trackUri,
        name: r.trackName,
        album: r.albumName,
        plays: 0,
        msPlayed: 0,
      };
      existing.plays += 1;
      existing.msPlayed += r.msPlayed;
      artistTracksMap.set(tKey, existing);
    }
  }

  const sortedYears = Array.from(yearMap.keys()).sort();
  const years: EntityYearStat[] = sortedYears.map((year, idx) => {
    const y = yearMap.get(year)!;
    const prevY = idx > 0 ? yearMap.get(sortedYears[idx - 1])! : null;
    const prevMs = prevY ? prevY.msPlayed : 0;
    const deltaPercentFromPrevYear =
      prevY && prevMs > 0 ? Math.round(((y.msPlayed - prevMs) / prevMs) * 100) : null;
    const skipPct = y.plays > 0 ? Math.round((y.skippedCount / y.plays) * 1000) / 10 : 0;
    const prevSkipPct =
      prevY && prevY.plays > 0
        ? Math.round((prevY.skippedCount / prevY.plays) * 1000) / 10
        : null;
    const skipDeltaFromPrevYear =
      prevSkipPct !== null ? Math.round((skipPct - prevSkipPct) * 10) / 10 : null;
    const sortedTracks = Array.from(y.tracks.values()).sort((a, b) => b.msPlayed - a.msPlayed);
    const topTrack = sortedTracks[0];

    return {
      year,
      plays: y.plays,
      msPlayed: y.msPlayed,
      activeDays: y.days.size,
      skippedCount: y.skippedCount,
      skipPct,
      skipDeltaFromPrevYear,
      deltaPercentFromPrevYear,
      topTrackName: topTrack?.name,
      uniqueTracksCount: y.tracks.size,
      tracks: query.type === 'artist' ? sortedTracks.slice(0, 25) : undefined,
    };
  });

  const artistTracks =
    query.type === 'artist'
      ? Array.from(artistTracksMap.values())
          .sort((a, b) => b.msPlayed - a.msPlayed)
          .slice(0, 30)
      : undefined;

  const sortedMonths = Array.from(monthMap.keys()).sort();
  const months: EntityPeriodStat[] = sortedMonths.map((period, idx) => {
    const m = monthMap.get(period)!;
    const prevM = idx > 0 ? monthMap.get(sortedMonths[idx - 1])! : null;
    const skipPct = m.plays > 0 ? Math.round((m.skippedCount / m.plays) * 1000) / 10 : 0;
    const prevSkipPct =
      prevM && prevM.plays > 0
        ? Math.round((prevM.skippedCount / prevM.plays) * 1000) / 10
        : null;
    const skipDeltaFromPrevPeriod =
      prevSkipPct !== null ? Math.round((skipPct - prevSkipPct) * 10) / 10 : null;
    const deltaPercentFromPrevPeriod =
      prevM && prevM.msPlayed > 0
        ? Math.round(((m.msPlayed - prevM.msPlayed) / prevM.msPlayed) * 100)
        : null;
    return {
      period,
      plays: m.plays,
      msPlayed: m.msPlayed,
      activeDays: m.days.size,
      skippedCount: m.skippedCount,
      skipPct,
      skipDeltaFromPrevPeriod,
      deltaPercentFromPrevPeriod,
    };
  });

  const sortedDays = Array.from(dayMap.keys()).sort().slice(-120);
  const days: EntityPeriodStat[] = sortedDays.map((period, idx) => {
    const dy = dayMap.get(period)!;
    const prevD = idx > 0 ? dayMap.get(sortedDays[idx - 1])! : null;
    const skipPct = dy.plays > 0 ? Math.round((dy.skippedCount / dy.plays) * 1000) / 10 : 0;
    const prevSkipPct =
      prevD && prevD.plays > 0
        ? Math.round((prevD.skippedCount / prevD.plays) * 1000) / 10
        : null;
    const skipDeltaFromPrevPeriod =
      prevSkipPct !== null ? Math.round((skipPct - prevSkipPct) * 10) / 10 : null;
    const deltaPercentFromPrevPeriod =
      prevD && prevD.msPlayed > 0
        ? Math.round(((dy.msPlayed - prevD.msPlayed) / prevD.msPlayed) * 100)
        : null;
    return {
      period,
      plays: dy.plays,
      msPlayed: dy.msPlayed,
      skippedCount: dy.skippedCount,
      skipPct,
      skipDeltaFromPrevPeriod,
      deltaPercentFromPrevPeriod,
    };
  });

  return {
    years,
    months,
    days,
    totalPlays,
    totalMsPlayed,
    firstPlayedTs,
    lastPlayedTs,
    artistTracks,
  };
}

export function computeTrackSetYearlyBreakdown(
  records: HistoryRecord[],
  trackUris: string[]
): {
  totalPlays: number;
  totalMsPlayed: number;
  years: Array<{ year: string; plays: number; msPlayed: number; deltaPercentFromPrevYear: number | null }>;
} {
  const uriSet = new Set(trackUris.filter(Boolean));
  if (uriSet.size === 0) return { totalPlays: 0, totalMsPlayed: 0, years: [] };

  const yearMap = new Map<string, { plays: number; msPlayed: number }>();
  let totalPlays = 0;
  let totalMsPlayed = 0;

  for (const r of records) {
    if (!r.trackUri || !uriSet.has(r.trackUri)) continue;
    totalPlays += 1;
    totalMsPlayed += r.msPlayed;
    const year = String(new Date(r.tsMs).getFullYear());
    const y = yearMap.get(year) ?? { plays: 0, msPlayed: 0 };
    y.plays += 1;
    y.msPlayed += r.msPlayed;
    yearMap.set(year, y);
  }

  const sortedYears = Array.from(yearMap.keys()).sort();
  const years = sortedYears.map((year, idx) => {
    const cur = yearMap.get(year)!;
    const prevMs = idx > 0 ? yearMap.get(sortedYears[idx - 1])!.msPlayed : 0;
    const deltaPercentFromPrevYear =
      idx > 0 && prevMs > 0 ? Math.round(((cur.msPlayed - prevMs) / prevMs) * 100) : null;
    return { year, plays: cur.plays, msPlayed: cur.msPlayed, deltaPercentFromPrevYear };
  });

  return { totalPlays, totalMsPlayed, years };
}
