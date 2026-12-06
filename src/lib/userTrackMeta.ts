import { useEffect, useState } from 'react';
import type { SpotifyTrackItem } from '../types/recap';

export type ManualMoodBucket = 'peak' | 'mid' | 'chill';

export interface TrackUserMeta {
  customTags: string[];
  manualMood?: ManualMoodBucket | null;
  manualEnergy?: number | null;
  updatedAt: number;
}

const STORAGE_KEY = 'spotify_recap_track_user_meta_v1';
const EVENT_NAME = 'spotify-recap:track-meta-changed';

export function getTrackMetaKey(track: SpotifyTrackItem): string {
  if (track.uri) return track.uri;
  const artistStr = (track.artists ?? []).map((a) => a.name).join(', ').toLowerCase();
  return `${track.name.toLowerCase()}::${artistStr}`;
}

export function loadAllTrackUserMeta(): Record<string, TrackUserMeta> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TrackUserMeta>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getTrackUserMeta(
  track: SpotifyTrackItem,
  map?: Record<string, TrackUserMeta>
): TrackUserMeta | undefined {
  const source = map ?? loadAllTrackUserMeta();
  const byUri = track.uri ? source[track.uri] : undefined;
  if (byUri) return byUri;
  const fallbackKey = `${track.name.toLowerCase()}::${(track.artists ?? []).map((a) => a.name).join(', ').toLowerCase()}`;
  return source[fallbackKey];
}

export function saveTrackUserMeta(
  track: SpotifyTrackItem,
  update: Partial<TrackUserMeta>
): Record<string, TrackUserMeta> {
  const key = getTrackMetaKey(track);
  const all = loadAllTrackUserMeta();
  const prev = all[key] ?? { customTags: [], updatedAt: Date.now() };
  const nextEntry: TrackUserMeta = {
    customTags: Array.from(
      new Set(
        (update.customTags ?? prev.customTags)
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean)
      )
    ),
    manualMood: update.manualMood !== undefined ? update.manualMood : prev.manualMood ?? null,
    manualEnergy:
      update.manualEnergy !== undefined ? update.manualEnergy : prev.manualEnergy ?? null,
    updatedAt: Date.now(),
  };

  if (
    nextEntry.customTags.length === 0 &&
    !nextEntry.manualMood &&
    nextEntry.manualEnergy === null
  ) {
    delete all[key];
  } else {
    all[key] = nextEntry;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(EVENT_NAME));
  return all;
}

export function useTrackUserMetaMap(): Record<string, TrackUserMeta> {
  const [metaMap, setMetaMap] = useState<Record<string, TrackUserMeta>>(() =>
    loadAllTrackUserMeta()
  );

  useEffect(() => {
    const sync = () => setMetaMap(loadAllTrackUserMeta());
    window.addEventListener(EVENT_NAME, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT_NAME, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return metaMap;
}
