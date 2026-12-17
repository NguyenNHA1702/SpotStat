import { useEffect, useState } from 'react';
import type { SpotifyTrackItem } from '../types/recap';
import type { TrackEnergyShape } from '../types/spotify';

export type { TrackEnergyShape };
export type ManualMoodBucket = 'peak' | 'mid' | 'chill';
export type TrackTier = 'S' | 'A' | 'B' | 'C' | 'D';
export type GenreVerifyStatus = 'verified' | 'uncertain';
export type StoryEmotion =
  | 'angry'
  | 'sad'
  | 'nostalgic'
  | 'heroic'
  | 'uplifting'
  | 'dark'
  | 'romantic'
  | 'mysterious'
  | 'playful';

export type StoryRole = 'opener' | 'buildup' | 'climax' | 'dip' | 'ending';

export interface MoodRelativeNote {
  refKey: string;
  refName: string;
  delta: number; // target - ref (e.g. -14, -6, 0, +6, +14)
  reason?: string | null;
  createdAt: number;
}

export const MOOD_COMPARE_REASONS = [
  'Điệp khúc bùng',
  'Trống / Nhịp dồn',
  'Bass nặng',
  'Acoustic / Êm',
  'Giọng đẩy cảm xúc',
] as const;

export interface TrackUserMeta {
  customTags: string[];
  manualMood?: ManualMoodBucket | null;
  manualEnergy?: number | null;
  tier?: TrackTier | null;
  stars?: number | null; // 1..5
  ratingScore?: number | null; // Elo-style pairwise preference score (default 1000)
  genreVerify?: GenreVerifyStatus | null; // User verdict: confirmed correct or needs review
  emotions?: StoryEmotion[] | null;
  energyShape?: TrackEnergyShape | null;
  storyRoles?: StoryRole[] | null;
  relativeMoodNotes?: MoodRelativeNote[] | null;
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
    tier: update.tier !== undefined ? update.tier : prev.tier ?? null,
    stars: update.stars !== undefined ? update.stars : prev.stars ?? null,
    ratingScore:
      update.ratingScore !== undefined ? update.ratingScore : prev.ratingScore ?? null,
    genreVerify:
      update.genreVerify !== undefined ? update.genreVerify : prev.genreVerify ?? null,
    emotions:
      update.emotions !== undefined
        ? update.emotions && update.emotions.length > 0
          ? Array.from(new Set(update.emotions))
          : null
        : prev.emotions ?? null,
    energyShape:
      update.energyShape !== undefined ? update.energyShape : prev.energyShape ?? null,
    storyRoles:
      update.storyRoles !== undefined
        ? update.storyRoles && update.storyRoles.length > 0
          ? Array.from(new Set(update.storyRoles))
          : null
        : prev.storyRoles ?? null,
    relativeMoodNotes:
      update.relativeMoodNotes !== undefined
        ? update.relativeMoodNotes && update.relativeMoodNotes.length > 0
          ? Array.from(
              new Map(
                update.relativeMoodNotes.map((n) => [n.refKey, n])
              ).values()
            ).slice(-6)
          : null
        : prev.relativeMoodNotes ?? null,
    updatedAt: Date.now(),
  };

  if (
    nextEntry.customTags.length === 0 &&
    !nextEntry.manualMood &&
    nextEntry.manualEnergy === null &&
    !nextEntry.tier &&
    !nextEntry.stars &&
    nextEntry.ratingScore === null &&
    !nextEntry.genreVerify &&
    (!nextEntry.emotions || nextEntry.emotions.length === 0) &&
    !nextEntry.energyShape &&
    (!nextEntry.storyRoles || nextEntry.storyRoles.length === 0) &&
    (!nextEntry.relativeMoodNotes || nextEntry.relativeMoodNotes.length === 0)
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

export function resetTrackUserMeta(options: {
  tier?: boolean;
  tags?: boolean;
  mood?: boolean;
}): Record<string, TrackUserMeta> {
  const all = loadAllTrackUserMeta();
  const next: Record<string, TrackUserMeta> = {};

  for (const [key, entry] of Object.entries(all)) {
    const updated: TrackUserMeta = {
      customTags: options.tags ? [] : entry.customTags ?? [],
      manualMood: options.mood ? null : entry.manualMood ?? null,
      manualEnergy: options.mood ? null : entry.manualEnergy ?? null,
      tier: options.tier ? null : entry.tier ?? null,
      stars: options.tier ? null : entry.stars ?? null,
      ratingScore: options.tier ? null : entry.ratingScore ?? null,
      genreVerify: options.tags ? null : entry.genreVerify ?? null,
      emotions: options.mood ? null : entry.emotions ?? null,
      energyShape: options.mood ? null : entry.energyShape ?? null,
      storyRoles: options.mood ? null : entry.storyRoles ?? null,
      relativeMoodNotes: options.mood ? null : entry.relativeMoodNotes ?? null,
      updatedAt: Date.now(),
    };
    const isEmpty =
      updated.customTags.length === 0 &&
      !updated.manualMood &&
      updated.manualEnergy === null &&
      !updated.tier &&
      !updated.stars &&
      updated.ratingScore === null &&
      !updated.genreVerify &&
      (!updated.emotions || updated.emotions.length === 0) &&
      !updated.energyShape &&
      (!updated.storyRoles || updated.storyRoles.length === 0) &&
      (!updated.relativeMoodNotes || updated.relativeMoodNotes.length === 0);
    if (!isEmpty) {
      next[key] = updated;
    }
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(EVENT_NAME));
  return next;
}

export function scoreToTier(score: number): TrackTier {
  if (score >= 1080) return 'S';
  if (score >= 1030) return 'A';
  if (score >= 975) return 'B';
  if (score >= 930) return 'C';
  return 'D';
}

export function applyPairwisePreference(
  trackA: SpotifyTrackItem,
  trackB: SpotifyTrackItem,
  winner: 'A' | 'B' | 'tie',
  assignTier = true,
  margin: 1 | 2 | 3 = 2,
  options?: { freezeAnchorB?: boolean }
) {
  const metaA = getTrackUserMeta(trackA);
  const metaB = getTrackUserMeta(trackB);
  const ra = metaA?.ratingScore ?? 1000;
  const rb = metaB?.ratingScore ?? 1000;

  let nextA = ra;
  let nextB = rb;

  if (options?.freezeAnchorB) {
    // Keep benchmark trackB untouched; position trackA cleanly relative to rb
    const step = margin === 3 ? 28 : margin === 1 ? 8 : 16;
    if (winner === 'tie') {
      nextA = rb - 1;
    } else if (winner === 'A') {
      nextA = Math.max(ra, rb + step);
    } else {
      nextA = Math.min(ra, rb - step);
    }
  } else if (winner === 'tie') {
    nextA = rb - 1;
  } else {
    const expectedA = 1 / (1 + Math.pow(10, (rb - ra) / 400));
    const actualA = winner === 'A' ? 1 : 0;
    const k = margin === 3 ? 48 : margin === 1 ? 18 : 32;
    nextA = Math.round(ra + k * (actualA - expectedA));
    nextB = Math.round(rb + k * ((1 - actualA) - (1 - expectedA)));
  }

  saveTrackUserMeta(trackA, {
    ratingScore: nextA,
    ...(assignTier ? { tier: metaA?.tier ?? scoreToTier(nextA) } : {}),
  });
  if (!options?.freezeAnchorB && nextB !== rb) {
    saveTrackUserMeta(trackB, {
      ratingScore: nextB,
      ...(assignTier ? { tier: metaB?.tier ?? scoreToTier(nextB) } : {}),
    });
  }
}

export function applyRelativeEnergyComparison(
  targetTrack: SpotifyTrackItem,
  targetCurEnergy: number,
  refEnergy: number,
  deltaFromRef: number
) {
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const nextEnergy = Math.max(0, Math.min(100, round2(refEnergy + deltaFromRef)));
  // Blend slightly if target already had an extreme score in same direction
  const finalEnergy =
    deltaFromRef === 0 ? Math.max(0, Math.min(100, round2((targetCurEnergy + refEnergy) / 2))) : nextEnergy;
  const manualMood: ManualMoodBucket =
    finalEnergy >= 68 ? 'peak' : finalEnergy <= 42 ? 'chill' : 'mid';
  saveTrackUserMeta(targetTrack, {
    manualEnergy: finalEnergy,
    manualMood,
  });
}

export function recordSmartRelativeMood(
  targetTrack: SpotifyTrackItem,
  refTrack: SpotifyTrackItem,
  refMood: { energy: number; isManual?: boolean },
  delta: number,
  reason?: string | null
): { mode: 'locked' | 'noted'; energy: number } {
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const targetKey = getTrackMetaKey(targetTrack);
  const refKey = getTrackMetaKey(refTrack);
  const prevMeta = getTrackUserMeta(targetTrack);
  const prevNotes = prevMeta?.relativeMoodNotes ?? [];

  const nextNotes =
    refKey === targetKey
      ? prevNotes
      : [
          ...prevNotes.filter((n) => n.refKey !== refKey),
          {
            refKey,
            refName: refTrack.name,
            delta,
            reason: reason ?? null,
            createdAt: Date.now(),
          },
        ].slice(-6);

  const estEnergy = Math.max(0, Math.min(100, round2(refMood.energy + delta)));
  if (refMood.isManual === true) {
    const manualMood: ManualMoodBucket =
      estEnergy >= 68 ? 'peak' : estEnergy <= 42 ? 'chill' : 'mid';
    saveTrackUserMeta(targetTrack, {
      manualEnergy: estEnergy,
      manualMood,
      relativeMoodNotes: nextNotes,
    });
    return { mode: 'locked', energy: estEnergy };
  }

  saveTrackUserMeta(targetTrack, {
    relativeMoodNotes: nextNotes,
  });
  return { mode: 'noted', energy: estEnergy };
}

export function removeRelativeMoodNote(targetTrack: SpotifyTrackItem, refKey: string): void {
  const prevMeta = getTrackUserMeta(targetTrack);
  const prevNotes = prevMeta?.relativeMoodNotes ?? [];
  const nextNotes = prevNotes.filter((n) => n.refKey !== refKey);
  saveTrackUserMeta(targetTrack, {
    relativeMoodNotes: nextNotes.length > 0 ? nextNotes : null,
  });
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
