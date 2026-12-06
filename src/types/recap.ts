export type TimeRange = 'short_term' | 'medium_term' | 'long_term' | 'all_time';

export interface SpotifyTrackItem {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  popularity: number;
  explicit: boolean;
  added_at?: string;
  track_number?: number;
  disc_number?: number;
  available_markets?: string[];
  preview_url?: string | null;
  artists: Array<{ id: string; name: string }>;
  album: {
    id: string;
    name: string;
    album_type?: string;
    total_tracks?: number;
    release_date: string;
    images: Array<{ url: string; height: number | null; width: number | null }>;
  };
  external_urls: { spotify: string };
}

export interface SpotifyArtistItem {
  id: string;
  uri: string;
  name: string;
  genres: string[];
  popularity: number;
  followers: { total: number };
  images: Array<{ url: string; height: number | null; width: number | null }>;
  external_urls: { spotify: string };
}

export interface SpotifyPlaylistItem {
  id: string;
  uri: string;
  name: string;
  description: string;
  tracks?: { total: number };
  items?: { total: number };
  images: Array<{ url: string; height: number | null; width: number | null }>;
  owner: { id?: string; display_name: string | null };
}

export interface ThemeConfig {
  presetId: string;
  customCss: string;
}

export interface SpotifyPlaybackState {
  is_playing: boolean;
  progress_ms: number | null;
  shuffle_state: boolean;
  repeat_state: 'off' | 'track' | 'context';
  device: {
    id: string | null;
    name: string;
    type: string;
    volume_percent: number | null;
    is_active: boolean;
  } | null;
  item: SpotifyTrackItem | null;
}

export interface RaceFrameItem {
  name: string;
  subtitle?: string;
  value: number; // cumulative minutes
  plays?: number; // cumulative plays
  trackCount?: number; // cumulative unique tracks (for artists)
}

export interface RaceFrame {
  period: string; // YYYY-MM
  items: RaceFrameItem[];
}

export interface RaceDataPayload {
  artists: RaceFrame[];
  tracks: RaceFrame[];
  artistsByTrackCount?: RaceFrame[];
  artistsByPlays?: RaceFrame[];
  tracksByPlays?: RaceFrame[];
  genres?: RaceFrame[];
  genresByPlays?: RaceFrame[];
  artistsRolling?: RaceFrame[];
  artistsRollingByPlays?: RaceFrame[];
  tracksRolling?: RaceFrame[];
  tracksRollingByPlays?: RaceFrame[];
  genresRolling?: RaceFrame[];
  genresRollingByPlays?: RaceFrame[];
}
