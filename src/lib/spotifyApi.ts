import type { AuthTokens, SpotifyUser } from '../types/spotify';
import type { HistoryRecord, RecentlyPlayedItem } from '../types/history';
import type {
  SpotifyArtistItem,
  SpotifyPlaybackState,
  SpotifyPlaylistItem,
  SpotifyTrackItem,
  TimeRange,
} from '../types/recap';
import { refreshAccessTokens } from './spotifyAuth';

const TOKEN_BUFFER_MS = 60_000;

export async function getValidTokens(
  clientId: string,
  tokens: AuthTokens | null
): Promise<AuthTokens | null> {
  if (!tokens) return null;
  if (Date.now() < tokens.expires_at - TOKEN_BUFFER_MS) {
    return tokens;
  }
  if (!tokens.refresh_token || !clientId) {
    return null;
  }
  const refreshed = await refreshAccessTokens(clientId, tokens.refresh_token);
  await window.spotifyBridge?.saveTokens(refreshed);
  return refreshed;
}

export async function spotifyFetch<T>(
  endpoint: string,
  clientId: string,
  tokens: AuthTokens,
  init?: RequestInit
): Promise<{ data: T; tokens: AuthTokens }> {
  const validTokens = await getValidTokens(clientId, tokens);
  if (!validTokens) {
    throw new Error('Phiên đăng nhập Spotify đã hết hạn. Vui lòng đăng nhập lại.');
  }

  const res = await fetch(`https://api.spotify.com/v1${endpoint}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${validTokens.access_token}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Spotify API error (${res.status}): ${text}`);
  }

  if (res.status === 204) {
    return { data: undefined as T, tokens: validTokens };
  }

  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { data: undefined as T, tokens: validTokens };
  }

  try {
    const data = JSON.parse(trimmed) as T;
    return { data, tokens: validTokens };
  } catch {
    // Spotify player/mutation endpoints (PUT /me/player/play, POST /me/player/queue, etc.)
    // often return 200/202 with a plain-text or non-JSON body despite succeeding.
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method !== 'GET' || endpoint.startsWith('/me/player')) {
      return { data: undefined as T, tokens: validTokens };
    }
    throw new Error(`Phản hồi Spotify không hợp lệ (${endpoint}): ${trimmed.slice(0, 80)}`);
  }
}

export async function fetchCurrentUser(
  clientId: string,
  tokens: AuthTokens
): Promise<{ user: SpotifyUser; tokens: AuthTokens }> {
  const { data, tokens: updated } = await spotifyFetch<SpotifyUser>('/me', clientId, tokens);
  return { user: data, tokens: updated };
}

export async function fetchRecentlyPlayed(
  clientId: string,
  tokens: AuthTokens,
  limit = 50
): Promise<{ records: HistoryRecord[]; tokens: AuthTokens }> {
  const { data, tokens: updated } = await spotifyFetch<{ items: RecentlyPlayedItem[] }>(
    `/me/player/recently-played?limit=${limit}`,
    clientId,
    tokens
  );

  const records: HistoryRecord[] = data.items.map((item) => {
    const tsMs = Date.parse(item.played_at);
    return {
      id: `${tsMs}_${item.track.uri}`,
      ts: item.played_at,
      tsMs,
      msPlayed: item.track.duration_ms,
      trackName: item.track.name,
      artistName: item.track.artists.map((a) => a.name).join(', ') || 'Unknown Artist',
      albumName: item.track.album.name,
      trackUri: item.track.uri,
      skipped: false,
      source: 'api',
    };
  });

  return { records, tokens: updated };
}

export async function fetchTopTracks(
  clientId: string,
  tokens: AuthTokens,
  timeRange: TimeRange,
  limit = 50
): Promise<{ items: SpotifyTrackItem[]; tokens: AuthTokens }> {
  const { data, tokens: updated } = await spotifyFetch<{ items: Array<SpotifyTrackItem | null> }>(
    `/me/top/tracks?time_range=${timeRange}&limit=${limit}`,
    clientId,
    tokens
  );
  return { items: (data.items ?? []).filter((x): x is SpotifyTrackItem => Boolean(x)), tokens: updated };
}

export async function fetchTopArtists(
  clientId: string,
  tokens: AuthTokens,
  timeRange: TimeRange,
  limit = 50
): Promise<{ items: SpotifyArtistItem[]; tokens: AuthTokens }> {
  const { data, tokens: updated } = await spotifyFetch<{ items: Array<SpotifyArtistItem | null> }>(
    `/me/top/artists?time_range=${timeRange}&limit=${limit}`,
    clientId,
    tokens
  );
  return { items: (data.items ?? []).filter((x): x is SpotifyArtistItem => Boolean(x)), tokens: updated };
}

export async function fetchUserPlaylists(
  clientId: string,
  tokens: AuthTokens,
  _limit = 50
): Promise<{ items: SpotifyPlaylistItem[]; tokens: AuthTokens }> {
  let current = tokens;
  let offset = 0;
  let nextEndpoint: string | null = '/me/playlists?limit=50&offset=0';
  const all: SpotifyPlaylistItem[] = [];
  const seenIds = new Set<string>();
  let pageCount = 0;

  while (nextEndpoint && pageCount < 20) {
    const page: {
      data: { items: Array<SpotifyPlaylistItem | null>; next?: string | null; total?: number };
      tokens: AuthTokens;
    } = await spotifyFetch<{
      items: Array<SpotifyPlaylistItem | null>;
      next?: string | null;
      total?: number;
    }>(nextEndpoint, clientId, current);
    current = page.tokens;
    const rawItems = page.data.items ?? [];
    for (const item of rawItems) {
      if (item && item.id && !seenIds.has(item.id)) {
        seenIds.add(item.id);
        all.push(item);
      }
    }
    offset += rawItems.length;
    if (page.data.next && page.data.next.startsWith('https://api.spotify.com/v1')) {
      nextEndpoint = page.data.next.slice('https://api.spotify.com/v1'.length);
    } else if (
      typeof page.data.total === 'number' &&
      offset < page.data.total &&
      rawItems.length > 0
    ) {
      nextEndpoint = `/me/playlists?limit=50&offset=${offset}`;
    } else {
      nextEndpoint = null;
    }
    pageCount++;
  }

  return { items: all, tokens: current };
}

export async function removeTrackFromPlaylist(
  clientId: string,
  tokens: AuthTokens,
  playlistId: string,
  uri: string
): Promise<AuthTokens> {
  const { tokens: updated } = await spotifyFetch<void>(
    `/playlists/${playlistId}/tracks`,
    clientId,
    tokens,
    {
      method: 'DELETE',
      body: JSON.stringify({ tracks: [{ uri }] }),
    }
  );
  return updated;
}

export async function reorderPlaylistTrack(
  clientId: string,
  tokens: AuthTokens,
  playlistId: string,
  rangeStart: number,
  insertBefore: number
): Promise<AuthTokens> {
  const { tokens: updated } = await spotifyFetch<void>(
    `/playlists/${playlistId}/tracks`,
    clientId,
    tokens,
    {
      method: 'PUT',
      body: JSON.stringify({
        range_start: rangeStart,
        insert_before: insertBefore,
        range_length: 1,
      }),
    }
  );
  return updated;
}

export async function addSingleTrackToQueue(
  clientId: string,
  tokens: AuthTokens,
  uri: string
): Promise<AuthTokens> {
  const { tokens: updated } = await spotifyFetch<void>(
    `/me/player/queue?uri=${encodeURIComponent(uri)}`,
    clientId,
    tokens,
    { method: 'POST' }
  );
  return updated;
}

export async function queueTracksBatch(
  clientId: string,
  tokens: AuthTokens,
  uris: string[],
  onProgress?: (done: number, total: number) => void
): Promise<{ queued: number; tokens: AuthTokens }> {
  let current = tokens;
  let queued = 0;
  for (let i = 0; i < uris.length; i++) {
    const uri = uris[i];
    if (!uri || !uri.startsWith('spotify:track:')) continue;
    current = await addSingleTrackToQueue(clientId, current, uri);
    queued += 1;
    onProgress?.(i + 1, uris.length);
    if (i < uris.length - 1) {
      await new Promise((r) => setTimeout(r, 75));
    }
  }
  return { queued, tokens: current };
}

export async function fetchLikedSongs(
  clientId: string,
  tokens: AuthTokens,
  onProgress?: (loaded: number, total: number) => void
): Promise<{ items: SpotifyTrackItem[]; total: number; tokens: AuthTokens }> {
  type LikedRow = { added_at?: string; track?: SpotifyTrackItem | null };
  let currentTokens = tokens;
  let offset = 0;
  let total = 0;
  const items: SpotifyTrackItem[] = [];

  for (let page = 0; page < 80; page++) {
    try {
      const res = await spotifyFetch<{
        items?: LikedRow[];
        total?: number;
        next?: string | null;
      }>(`/me/tracks?limit=50&offset=${offset}`, clientId, currentTokens);
      currentTokens = res.tokens;
      const batch = res.data?.items ?? [];
      if (typeof res.data?.total === 'number') total = res.data.total;
      for (const row of batch) {
        if (row?.track && row.track.id && row.track.uri) {
          items.push({ ...row.track, added_at: row.added_at });
        }
      }
      onProgress?.(items.length, total || items.length);
      if (batch.length < 50 || !res.data?.next) break;
      offset += batch.length;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('(403)') || msg.includes('(401)')) {
        throw new Error(
          'Chưa có quyền đọc Liked Songs (scope user-library-read). Hãy bấm Đăng xuất ở góc trên rồi Đăng nhập lại Spotify 1 lần để cấp quyền.'
        );
      }
      throw err;
    }
  }
  return { items, total: total || items.length, tokens: currentTokens };
}

export async function fetchPlaybackState(
  clientId: string,
  tokens: AuthTokens
): Promise<{ state: SpotifyPlaybackState | null; tokens: AuthTokens }> {
  const { data, tokens: updated } = await spotifyFetch<SpotifyPlaybackState | undefined>(
    '/me/player',
    clientId,
    tokens
  );
  return { state: data ?? null, tokens: updated };
}

export async function controlPlayback(
  clientId: string,
  tokens: AuthTokens,
  action: 'play' | 'pause' | 'next' | 'previous'
): Promise<AuthTokens> {
  const method = action === 'next' || action === 'previous' ? 'POST' : 'PUT';
  const { tokens: updated } = await spotifyFetch<void>(
    `/me/player/${action}`,
    clientId,
    tokens,
    { method }
  );
  return updated;
}

let builtInDeviceId: string | null = null;

export function setBuiltInSpotifyDeviceId(id: string | null): void {
  builtInDeviceId = id;
}

export function getBuiltInSpotifyDeviceId(): string | null {
  return builtInDeviceId;
}

export async function transferPlaybackToDevice(
  clientId: string,
  tokens: AuthTokens,
  deviceId: string,
  play = false
): Promise<AuthTokens> {
  const { tokens: updated } = await spotifyFetch<void>('/me/player', clientId, tokens, {
    method: 'PUT',
    body: JSON.stringify({ device_ids: [deviceId], play }),
  });
  return updated;
}

export async function playTrackUris(
  clientId: string,
  tokens: AuthTokens,
  uris: string[]
): Promise<AuthTokens> {
  // Check available devices so we don't fail silently with raw 404 JSON
  const { data: devData, tokens: t1 } = await spotifyFetch<{
    devices: Array<{ id: string | null; name: string; is_active: boolean }>;
  }>('/me/player/devices', clientId, tokens);

  const devices = devData?.devices ?? [];
  const target =
    devices.find((d) => d.is_active) ??
    devices.find(
      (d) => (builtInDeviceId && d.id === builtInDeviceId) || d.name === 'SpotStats'
    ) ??
    devices[0];
  const targetId = target?.id ?? builtInDeviceId;

  if (!targetId) {
    throw new Error(
      'Chưa có thiết bị Spotify nào đang mở. Hãy bật loa nội bộ SpotStats (hoặc mở app Spotify) rồi bấm Play lại.'
    );
  }

  try {
    const { tokens: updated } = await spotifyFetch<void>(
      `/me/player/play?device_id=${encodeURIComponent(targetId)}`,
      clientId,
      t1,
      {
        method: 'PUT',
        body: JSON.stringify({ uris }),
      }
    );
    return updated;
  } catch (err) {
    // Some newly connected Web Playback SDK devices require an explicit transfer before /play
    const t2 = await transferPlaybackToDevice(clientId, t1, targetId, false).catch(() => null);
    if (!t2) throw err;
    const { tokens: updated } = await spotifyFetch<void>(
      `/me/player/play?device_id=${encodeURIComponent(targetId)}`,
      clientId,
      t2,
      {
        method: 'PUT',
        body: JSON.stringify({ uris }),
      }
    );
    return updated;
  }
}

export async function fetchPlaylistTracks(
  clientId: string,
  tokens: AuthTokens,
  playlistId: string
): Promise<{ items: SpotifyTrackItem[]; tokens: AuthTokens }> {
  type PlaylistTrackRow = {
    added_at?: string;
    track?: SpotifyTrackItem | null;
    item?: SpotifyTrackItem | null;
  };
  let currentTokens = tokens;
  let rows: PlaylistTrackRow[] = [];
  let lastErr: unknown = null;

  // Try Spotify 2026 /items first, then /tracks (with full pagination), then full /playlists/{id}
  const pagedBases = [
    `/playlists/${playlistId}/items?limit=100`,
    `/playlists/${playlistId}/tracks?limit=100`,
  ];

  let fetchedPaged = false;
  for (const baseEp of pagedBases) {
    try {
      const collected: PlaylistTrackRow[] = [];
      let offset = 0;
      for (let page = 0; page < 25; page++) {
        const res = await spotifyFetch<{
          items?: PlaylistTrackRow[];
          next?: string | null;
        }>(`${baseEp}&offset=${offset}`, clientId, currentTokens);
        currentTokens = res.tokens;
        const batch = res.data?.items ?? [];
        collected.push(...batch);
        if (batch.length < 100 || !res.data?.next) break;
        offset += batch.length;
      }
      rows = collected;
      lastErr = null;
      fetchedPaged = true;
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!fetchedPaged) {
    try {
      const res = await spotifyFetch<{
        items?: PlaylistTrackRow[];
        tracks?: { items?: PlaylistTrackRow[] };
      }>(`/playlists/${playlistId}`, clientId, currentTokens);
      currentTokens = res.tokens;
      rows = res.data.items ?? res.data.tracks?.items ?? [];
      lastErr = null;
    } catch (err) {
      lastErr = err;
    }
  }

  if (lastErr) {
    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
    if (msg.includes('(403)')) {
      throw new Error(
        'Spotify Dev Mode (403) hạn chế quyền đọc bài hát của playlist này (thường gặp với playlist của người khác hoặc playlist hệ thống Spotify).'
      );
    }
    throw lastErr;
  }

  const items: SpotifyTrackItem[] = [];
  for (const row of rows) {
    const t = row?.track ?? row?.item;
    if (t && t.id && t.uri) items.push({ ...t, added_at: row?.added_at });
  }
  return { items, tokens: currentTokens };
}

export async function fetchArtistImage(
  clientId: string,
  tokens: AuthTokens,
  artistName: string,
  artistId?: string
): Promise<{ imageUrl: string | null; tokens: AuthTokens }> {
  if (artistId) {
    try {
      const { data, tokens: next } = await spotifyFetch<{
        images?: Array<{ url: string }>;
      }>(`/artists/${artistId}`, clientId, tokens);
      if (data.images?.[0]?.url) {
        return { imageUrl: data.images[0].url, tokens: next };
      }
    } catch {
      // Fallback to search below
    }
  }
  try {
    const q = encodeURIComponent(`artist:"${artistName}"`);
    const { data, tokens: next } = await spotifyFetch<{
      artists?: { items?: Array<{ name?: string; images?: Array<{ url: string }> } | null> };
    }>(`/search?q=${q}&type=artist&limit=1`, clientId, tokens);
    const url = data.artists?.items?.[0]?.images?.[0]?.url ?? null;
    return { imageUrl: url, tokens: next };
  } catch {
    return { imageUrl: null, tokens };
  }
}

export async function createPlaylist(
  clientId: string,
  tokens: AuthTokens,
  userId: string,
  name: string,
  description = 'Tạo từ Spotify Recap'
): Promise<{ playlist: SpotifyPlaylistItem; tokens: AuthTokens }> {
  const { data, tokens: updated } = await spotifyFetch<SpotifyPlaylistItem>(
    `/users/${encodeURIComponent(userId)}/playlists`,
    clientId,
    tokens,
    {
      method: 'POST',
      body: JSON.stringify({ name, description, public: false }),
    }
  );
  return { playlist: data, tokens: updated };
}

export async function addTracksToPlaylist(
  clientId: string,
  tokens: AuthTokens,
  playlistId: string,
  uris: string[]
): Promise<AuthTokens> {
  let current = tokens;
  for (let i = 0; i < uris.length; i += 100) {
    const chunk = uris.slice(i, i + 100);
    const { tokens: next } = await spotifyFetch<void>(
      `/playlists/${encodeURIComponent(playlistId)}/tracks`,
      clientId,
      current,
      {
        method: 'POST',
        body: JSON.stringify({ uris: chunk }),
      }
    );
    current = next;
  }
  return current;
}

export async function fetchSmartRecommendations(
  clientId: string,
  tokens: AuthTokens,
  seedTracks: SpotifyTrackItem[],
  excludeUris: Set<string>
): Promise<{ items: SpotifyTrackItem[]; tokens: AuthTokens }> {
  // Spotify deprecated /v1/recommendations for Dev Mode apps (403).
  // Workaround: extract top artists & genres from seedTracks and query Spotify /v1/search.
  const artistNames = Array.from(
    new Set(seedTracks.flatMap((t) => (t.artists ?? []).map((a) => a.name)).filter(Boolean))
  ).slice(0, 4);

  let current = tokens;
  const collected = new Map<string, SpotifyTrackItem>();

  for (const artist of artistNames) {
    const q = encodeURIComponent(`artist:"${artist}"`);
    const { data, tokens: next } = await spotifyFetch<{
      tracks?: { items?: Array<SpotifyTrackItem | null> };
    }>(`/search?q=${q}&type=track&limit=10`, clientId, current);
    current = next;

    for (const item of data.tracks?.items ?? []) {
      if (!item || !item.uri || excludeUris.has(item.uri)) continue;
      if (!collected.has(item.uri)) {
        collected.set(item.uri, item);
      }
    }
  }

  return {
    items: Array.from(collected.values()).slice(0, 20),
    tokens: current,
  };
}

/**
 * Fetches top tracks for a list of top artists using /artists/{id}/top-tracks
 * with automatic fallback to /search?q=artist:"..." if restricted in Dev Mode.
 */
export async function fetchArtistsTopTracksBatch(
  clientId: string,
  tokens: AuthTokens,
  artists: Array<{ id?: string; name: string }>,
  limitPerArtist = 3
): Promise<{ items: SpotifyTrackItem[]; tokens: AuthTokens }> {
  let current = tokens;
  const collected = new Map<string, SpotifyTrackItem>();

  for (const artist of artists.slice(0, 15)) {
    let addedForArtist = 0;
    if (artist.id && !artist.id.startsWith('local-artist-')) {
      try {
        const { data, tokens: next } = await spotifyFetch<{
          tracks?: Array<SpotifyTrackItem | null>;
        }>(`/artists/${encodeURIComponent(artist.id)}/top-tracks?market=from_token`, clientId, current);
        current = next;
        for (const tr of data.tracks ?? []) {
          if (tr?.uri && !collected.has(tr.uri)) {
            collected.set(tr.uri, tr);
            addedForArtist += 1;
            if (addedForArtist >= limitPerArtist) break;
          }
        }
      } catch {
        // Dev Mode may reject /top-tracks; fall back to search below
      }
    }

    if (addedForArtist === 0 && artist.name) {
      try {
        const q = encodeURIComponent(`artist:"${artist.name}"`);
        const { data, tokens: next } = await spotifyFetch<{
          tracks?: { items?: Array<SpotifyTrackItem | null> };
        }>(`/search?q=${q}&type=track&limit=${Math.max(3, limitPerArtist)}`, clientId, current);
        current = next;
        for (const tr of data.tracks?.items ?? []) {
          if (tr?.uri && !collected.has(tr.uri)) {
            collected.set(tr.uri, tr);
            addedForArtist += 1;
            if (addedForArtist >= limitPerArtist) break;
          }
        }
      } catch {
        // Ignore individual search failure
      }
    }
  }

  return { items: Array.from(collected.values()), tokens: current };
}

export async function seekPlayback(
  clientId: string,
  tokens: AuthTokens,
  positionMs: number
): Promise<AuthTokens> {
  const { tokens: updated } = await spotifyFetch<void>(
    `/me/player/seek?position_ms=${Math.max(0, Math.floor(positionMs))}`,
    clientId,
    tokens,
    { method: 'PUT' }
  );
  return updated;
}

export async function setPlaybackVolume(
  clientId: string,
  tokens: AuthTokens,
  volumePercent: number
): Promise<AuthTokens> {
  const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
  const { tokens: updated } = await spotifyFetch<void>(
    `/me/player/volume?volume_percent=${clamped}`,
    clientId,
    tokens,
    { method: 'PUT' }
  );
  return updated;
}

const GENRE_CACHE_KEY = 'spotify_recap_artist_genres_v1';
const GENRE_OVERRIDE_KEY = 'spotify_recap_artist_genre_overrides_v1';
const GENRE_WEIGHTS_KEY = 'spotify_recap_genre_weights_v1';
const ARTIST_WEIGHTS_KEY = 'spotify_recap_artist_genre_weights_v1';
const GENRE_ALLOC_MODE_KEY = 'spotify_recap_genre_alloc_mode_v1';

export type GenreAllocationMode = 'primary_60_40' | 'primary_100' | 'equal';

export interface GenreWeightPart {
  target: string;
  pct: number;
}

export function loadGenreAllocationMode(): GenreAllocationMode {
  try {
    const raw = localStorage.getItem(GENRE_ALLOC_MODE_KEY);
    if (raw === 'primary_100' || raw === 'equal' || raw === 'primary_60_40') return raw;
    return 'primary_60_40';
  } catch {
    return 'primary_60_40';
  }
}

export function saveGenreAllocationMode(mode: GenreAllocationMode): void {
  try {
    localStorage.setItem(GENRE_ALLOC_MODE_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadGenreWeights(): Record<string, GenreWeightPart[]> {
  try {
    const raw = localStorage.getItem(GENRE_WEIGHTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, GenreWeightPart[]>) : {};
  } catch {
    return {};
  }
}

export function saveGenreWeights(map: Record<string, GenreWeightPart[]>): void {
  try {
    localStorage.setItem(GENRE_WEIGHTS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadArtistGenreWeights(): Record<string, GenreWeightPart[]> {
  try {
    const raw = localStorage.getItem(ARTIST_WEIGHTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, GenreWeightPart[]>) : {};
  } catch {
    return {};
  }
}

export function saveArtistGenreWeightOverride(
  artistKeys: string[],
  parts: GenreWeightPart[]
): void {
  const cleanParts = parts
    .map((p) => ({ target: p.target.trim().toLowerCase(), pct: Math.round(p.pct) }))
    .filter((p) => Boolean(p.target) && p.pct > 0);
  const map = loadArtistGenreWeights();
  for (const rawKey of artistKeys) {
    const k = rawKey.trim().toLowerCase();
    if (!k) continue;
    if (cleanParts.length === 0) {
      delete map[k];
    } else {
      map[k] = cleanParts;
    }
  }
  try {
    localStorage.setItem(ARTIST_WEIGHTS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function encodeGenreWeights(map: Record<string, GenreWeightPart[]>): string[] {
  const out: string[] = [];
  for (const [src, parts] of Object.entries(map)) {
    const valid = (parts ?? []).filter((p) => p.target.trim() && p.pct > 0);
    if (valid.length === 0) continue;
    out.push(
      `${src.trim().toLowerCase()}=${valid
        .map((p) => `${p.target.trim().toLowerCase()}:${p.pct}`)
        .join(',')}`
    );
  }
  return out;
}

export function loadArtistGenreOverrides(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(GENRE_OVERRIDE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

export function saveArtistGenresOverride(artistKeys: string[], genres: string[]): void {
  const cleanGenres = Array.from(
    new Set(genres.map((g) => g.trim().toLowerCase()).filter(Boolean))
  );
  const overrides = loadArtistGenreOverrides();
  const cached = loadCachedArtistGenres();
  for (const rawKey of artistKeys) {
    const k = rawKey.trim().toLowerCase();
    if (!k) continue;
    overrides[k] = cleanGenres;
    cached[k] = cleanGenres;
  }
  try {
    localStorage.setItem(GENRE_OVERRIDE_KEY, JSON.stringify(overrides));
    localStorage.setItem(GENRE_CACHE_KEY, JSON.stringify(cached));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveBatchArtistGenresOverride(updates: Record<string, string[]>): void {
  const overrides = loadArtistGenreOverrides();
  const cached = loadCachedArtistGenres();
  for (const [rawKey, genres] of Object.entries(updates)) {
    const k = rawKey.trim().toLowerCase();
    if (!k) continue;
    const cleanGenres = Array.from(
      new Set(genres.map((g) => g.trim().toLowerCase()).filter(Boolean))
    );
    overrides[k] = cleanGenres;
    cached[k] = cleanGenres;
  }
  try {
    localStorage.setItem(GENRE_OVERRIDE_KEY, JSON.stringify(overrides));
    localStorage.setItem(GENRE_CACHE_KEY, JSON.stringify(cached));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetArtistGenreOverrides(): void {
  try {
    localStorage.removeItem(GENRE_OVERRIDE_KEY);
    localStorage.removeItem(GENRE_WEIGHTS_KEY);
    localStorage.removeItem(ARTIST_WEIGHTS_KEY);
    localStorage.removeItem(GENRE_ALLOC_MODE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadCachedArtistGenres(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(GENRE_CACHE_KEY);
    const base = raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
    const overrides = loadArtistGenreOverrides();
    const merged: Record<string, string[]> = {
      ...(base && typeof base === 'object' ? base : {}),
      ...overrides,
    };
    const encodedWeights = encodeGenreWeights(loadGenreWeights());
    if (encodedWeights.length > 0) {
      merged['__genre_weights__'] = encodedWeights;
    } else {
      delete merged['__genre_weights__'];
    }
    const encodedArtistWeights = encodeGenreWeights(loadArtistGenreWeights());
    if (encodedArtistWeights.length > 0) {
      merged['__artist_weights__'] = encodedArtistWeights;
    } else {
      delete merged['__artist_weights__'];
    }
    merged['__genre_alloc_mode__'] = [loadGenreAllocationMode()];
    return merged;
  } catch {
    return {};
  }
}

export function saveCachedArtistGenres(map: Record<string, string[]>): void {
  try {
    localStorage.setItem(GENRE_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Gathers artist genres across all 3 Spotify time ranges and enriches missing artists
 * via /v1/artists?ids=... (50 per batch) when available, caching in localStorage.
 */
export async function fetchAllKnownArtistGenres(
  clientId: string,
  tokens: AuthTokens,
  seedArtists: Array<{ id?: string; name: string; genres?: string[] }>,
  extraArtistNames: string[] = []
): Promise<{ genresMap: Record<string, string[]>; tokens: AuthTokens }> {
  const map: Record<string, string[]> = { ...loadCachedArtistGenres() };
  let current = tokens;

  const missingIds = new Set<string>();
  for (const a of seedArtists) {
    const key = a.name.toLowerCase();
    if (Array.isArray(a.genres) && a.genres.length > 0) {
      map[key] = a.genres;
    } else if (a.id && !map[key]) {
      missingIds.add(a.id);
    }
  }

  // Pull top artists from medium & long term as well to maximize genre coverage
  for (const r of ['short_term', 'medium_term', 'long_term'] as TimeRange[]) {
    try {
      const res = await fetchTopArtists(clientId, current, r, 50);
      current = res.tokens;
      for (const a of res.items) {
        if (Array.isArray(a.genres) && a.genres.length > 0) {
          map[a.name.toLowerCase()] = a.genres;
          missingIds.delete(a.id);
        }
      }
    } catch {
      // Ignore individual range failure
    }
  }

  // Enrich missing artist IDs in batches of 50 via /v1/artists?ids=
  const idList = Array.from(missingIds).slice(0, 100);
  for (let i = 0; i < idList.length; i += 50) {
    const chunk = idList.slice(i, i + 50);
    try {
      const { data, tokens: next } = await spotifyFetch<{
        artists?: Array<{ name?: string; genres?: string[] } | null>;
      }>(`/artists?ids=${chunk.join(',')}`, clientId, current);
      current = next;
      for (const art of data.artists ?? []) {
        if (art?.name && Array.isArray(art.genres) && art.genres.length > 0) {
          map[art.name.toLowerCase()] = art.genres;
        }
      }
    } catch {
      // Dev Mode apps may limit batch /artists; stop batching if rejected
      break;
    }
  }

  // Fallback for top local history artists that still have no genre (using /v1/search?type=artist)
  const missingNames = extraArtistNames
    .filter((name) => name && !map[name.toLowerCase()])
    .slice(0, 12);
  for (const name of missingNames) {
    try {
      const q = encodeURIComponent(`artist:"${name}"`);
      const { data, tokens: next } = await spotifyFetch<{
        artists?: { items?: Array<{ name?: string; genres?: string[] } | null> };
      }>(`/search?q=${q}&type=artist&limit=1`, clientId, current);
      current = next;
      const hit = data.artists?.items?.[0];
      if (hit?.name && Array.isArray(hit.genres) && hit.genres.length > 0) {
        map[name.toLowerCase()] = hit.genres;
        map[hit.name.toLowerCase()] = hit.genres;
      }
    } catch {
      // Ignore individual lookup errors
    }
  }

  const mergedWithOverrides = { ...map, ...loadArtistGenreOverrides() };
  saveCachedArtistGenres(mergedWithOverrides);
  return { genresMap: mergedWithOverrides, tokens: current };
}
