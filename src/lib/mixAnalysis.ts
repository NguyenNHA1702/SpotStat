import type { HistoryStats, TrackStatEntry } from '../types/history';
import type { AudioAnalysisEntry } from '../types/spotify';
import type { SpotifyTrackItem } from '../types/recap';
import type { TrackUserMeta } from './userTrackMeta';
import { getCanonicalDef, normalizeGenreName } from './genreOntology';

export type MixMode = 'shuffle' | 'interleave' | 'low_skip';
export type SkipFilterScope = 'all' | 'recent' | 'both';
export type TagMatchMode = 'or' | 'and';
export type MoodFlowMode = 'free' | 'continuous' | 'wave' | 'three_act' | 'contrast';
export type MoodBucket = 'peak' | 'mid' | 'chill';

export interface SkipMetrics {
  stat?: TrackStatEntry;
  allTimePlays: number;
  allTimeSkipped: number;
  allTimePct: number | null;
  recentPlays: number;
  recentSkipped: number;
  recentPct: number | null;
  deltaPct: number | null; // recentPct - allTimePct (negative = skipping LESS recently)
}

export interface TrackMoodProfile {
  energy: number; // 0..100
  bucket: MoodBucket;
  label: string;
  tags: string[];
  reasons: string[];
  bpm?: number | null;
  gainDb?: number | null;
  rmsDb?: number | null;
  isManual?: boolean;
}

export interface AnalyzedMixTrack {
  track: SpotifyTrackItem;
  skip: SkipMetrics;
  mood: TrackMoodProfile;
}

export interface MixAnalyticsSummary {
  totalTracks: number;
  totalDurationMs: number;
  avgDurationMs: number;
  knownAllTimeCount: number;
  knownRecentCount: number;
  avgAllTimeSkipPct: number | null;
  weightedAllTimeSkipPct: number | null;
  avgRecentSkipPct: number | null;
  weightedRecentSkipPct: number | null;
  skipDeltaPct: number | null;
  highSkipCount: number;
  lowSkipCount: number;
  avgEnergy: number;
  avgStepDelta: number;
  flowCharacterLabel: string;
  peakCount: number;
  midCount: number;
  chillCount: number;
  peakMoments: number;
  perTrack: AnalyzedMixTrack[];
}

const EXTREME_ENERGY_KEYWORDS = [
  'death metal',
  'black metal',
  'metalcore',
  'deathcore',
  'metal',
  'hardcore',
  'hardstyle',
  'breakcore',
  'speedcore',
  'uptempo',
  'dubstep',
  'drum and bass',
  'dnb',
  'eurobeat',
  'phonk',
  'rave',
  'rage',
  'hyperpop',
  'visual kei',
  'vocaloid',
  'j-rock',
  'punk',
  'hard rock',
  'screamo',
];

const HIGH_ENERGY_KEYWORDS = [
  'edm',
  'electronic',
  'electro',
  'dance',
  'house',
  'techno',
  'trance',
  'rock',
  'trap',
  'future bass',
  'complextro',
  'nightcore',
];

const MID_GROOVE_KEYWORDS = [
  'hip-hop/rap',
  'hip hop',
  'hip-hop',
  'rap',
  'pop',
  'j-pop',
  'k-pop',
  'v-pop',
  'synthpop',
  'funk',
  'disco',
  'anime',
  'otacore',
  'vietnamese',
  'latin',
  'afrobeats',
  'reggae',
  'uk garage',
];

const MELLOW_CHILL_KEYWORDS = [
  'r&b/soul',
  'r&b',
  'soul',
  'alternative',
  'indie rock',
  'indie pop',
  'indie',
  'city pop',
  'dream pop',
  'shoegaze',
  'folk',
  'jazz',
  'bossa nova',
  'emo',
  'alt z',
];

const DEEP_CALM_KEYWORDS = [
  'acoustic',
  'ballad',
  'lo-fi',
  'lofi',
  'ambient',
  'classical',
  'piano',
  'chill',
  'singer-songwriter',
  'soundtrack',
  'score',
  'orchestral',
  'sleep',
  'meditation',
  'sad',
  'chamber',
  'instrumental',
  'downtempo',
];

const TITLE_HIGH_CUES = [
  'remix',
  'vip mix',
  'club mix',
  'phonk',
  'hardstyle',
  'nightcore',
  'dubstep',
  'metal',
  'overdrive',
  'hyper',
  'eurobeat',
  '.exe',
];

const TITLE_CALM_CUES = [
  'softer',
  'soft version',
  'acoustic',
  'ballad',
  'piano',
  'unplugged',
  'lofi',
  'lo-fi',
  'chill',
  'slowed',
  'reverb',
  'interlude',
  'outro',
  'lullaby',
  'sleep',
  'ambient',
  'instrumental',
  'orchestral',
  'stripped',
];

export function formatDurationLong(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (hrs > 0) return `${hrs} giờ ${mins} phút`;
  return `${mins} phút ${totalSec % 60}s`;
}

export function formatMmSs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

export function getTrackStat(
  track: SpotifyTrackItem,
  historyStats?: HistoryStats | null
): TrackStatEntry | undefined {
  if (!historyStats?.trackStatsByKey) return undefined;
  const byUri = historyStats.trackStatsByKey[track.uri];
  if (byUri) return byUri;
  const artistStr = (track.artists ?? []).map((a) => a.name).join(', ').toLowerCase();
  return historyStats.trackStatsByKey[`${track.name.toLowerCase()}::${artistStr}`];
}

export function getSkipMetrics(
  track: SpotifyTrackItem,
  historyStats?: HistoryStats | null
): SkipMetrics {
  const stat = getTrackStat(track, historyStats);
  const allTimePlays = stat?.plays ?? 0;
  const allTimeSkipped = stat?.skippedCount ?? 0;
  const allTimePct = allTimePlays > 0 ? (allTimeSkipped / allTimePlays) * 100 : null;

  const recentPlays = stat?.recentPlays ?? 0;
  const recentSkipped = stat?.recentSkippedCount ?? 0;
  const recentPct = recentPlays > 0 ? (recentSkipped / recentPlays) * 100 : null;

  const deltaPct =
    allTimePct !== null && recentPct !== null
      ? Math.round((recentPct - allTimePct) * 10) / 10
      : null;

  return {
    stat,
    allTimePlays,
    allTimeSkipped,
    allTimePct,
    recentPlays,
    recentSkipped,
    recentPct,
    deltaPct,
  };
}

export function getTrackTags(
  track: SpotifyTrackItem,
  artistGenresMap?: Record<string, string[]>,
  userMeta?: TrackUserMeta
): string[] {
  const tagSet = new Set<string>();
  // User custom tags first so they stay prominent
  for (const ct of userMeta?.customTags ?? []) {
    const cleaned = ct.trim().toLowerCase();
    if (cleaned) tagSet.add(cleaned);
  }
  for (const artist of track.artists ?? []) {
    const byId = artist.id ? artistGenresMap?.[artist.id] : undefined;
    const byName = artist.name ? artistGenresMap?.[artist.name.toLowerCase()] : undefined;
    const inline = (artist as unknown as { genres?: string[] }).genres;
    for (const list of [inline, byId, byName]) {
      if (!list) continue;
      for (const raw of list) {
        const cleaned = raw.trim().toLowerCase();
        if (cleaned) tagSet.add(cleaned);
      }
    }
  }
  return Array.from(tagSet);
}

function hashStringUnit(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export function estimateTrackMood(
  track: SpotifyTrackItem,
  tags: string[],
  skip: SkipMetrics,
  options?: { audio?: AudioAnalysisEntry; userMeta?: TrackUserMeta }
): TrackMoodProfile {
  const audio = options?.audio;
  const userMeta = options?.userMeta;

  // 0) User manual Mood override takes 100% precedence
  if (userMeta?.manualMood || typeof userMeta?.manualEnergy === 'number') {
    const defaultForBucket =
      userMeta.manualMood === 'peak' ? 84 : userMeta.manualMood === 'chill' ? 28 : 54;
    const manualScore =
      typeof userMeta.manualEnergy === 'number'
        ? Math.max(0, Math.min(100, Math.round(userMeta.manualEnergy * 100) / 100))
        : defaultForBucket;
    const bucket: MoodBucket =
      userMeta.manualMood ??
      (manualScore >= 66 ? 'peak' : manualScore <= 42 ? 'chill' : 'mid');
    const label =
      bucket === 'peak' ? 'Cao trào' : bucket === 'chill' ? 'Trầm lắng' : 'Nhịp tươi';
    return {
      energy: manualScore,
      bucket,
      label,
      tags,
      reasons: ['Mood cá nhân tự gán'],
      bpm: audio?.bpm ?? null,
      gainDb: audio?.gainDb ?? null,
      rmsDb: audio?.rmsDb ?? null,
      isManual: true,
    };
  }

  const tagScores: number[] = [];

  for (const tag of tags) {
    let score: number | null = null;
    for (const kw of EXTREME_ENERGY_KEYWORDS) {
      if (tag.includes(kw)) {
        score = 88;
        break;
      }
    }
    if (score === null) {
      for (const kw of HIGH_ENERGY_KEYWORDS) {
        if (tag.includes(kw)) {
          score = kw === 'rock' ? 72 : 76;
          break;
        }
      }
    }
    if (score === null) {
      for (const kw of DEEP_CALM_KEYWORDS) {
        if (tag.includes(kw)) {
          score =
            kw === 'sleep' || kw === 'meditation' || kw === 'ambient' || kw === 'classical' || kw === 'piano'
              ? 20
              : 30;
          break;
        }
      }
    }
    if (score === null) {
      for (const kw of MELLOW_CHILL_KEYWORDS) {
        if (tag.includes(kw)) {
          score = kw === 'indie rock' ? 46 : 39;
          break;
        }
      }
    }
    if (score === null) {
      for (const kw of MID_GROOVE_KEYWORDS) {
        if (tag.includes(kw)) {
          score = 54;
          break;
        }
      }
    }
    if (score === null) {
      const canon = getCanonicalDef(normalizeGenreName(tag));
      if (canon) score = canon.typicalEnergy;
    }
    if (score !== null) tagScores.push(score);
  }

  const reasons: string[] = [];

  // 1) Tag baseline
  const jitter = (hashStringUnit(track.uri || track.name) - 0.5) * 10;
  let tagBase = 50 + jitter;
  if (tagScores.length > 0) {
    const avg = tagScores.reduce((a, b) => a + b, 0) / tagScores.length;
    const maxScore = Math.max(...tagScores);
    const minScore = Math.min(...tagScores);
    if (maxScore >= 72 && minScore >= 45) {
      tagBase = maxScore * 0.72 + avg * 0.28;
    } else if (minScore <= 35 && maxScore < 72) {
      tagBase = minScore * 0.65 + avg * 0.35;
    } else {
      tagBase = avg;
    }
    reasons.push(`Tag: ${tags.slice(0, 2).join(', ')}`);
  }

  // 2) Real 30s Audio Waveform + Deezer Gain score (universal across all accounts)
  let audioScore: number | null = null;
  if (audio && (audio.rmsDb !== null || audio.gainDb !== null || audio.bpm !== null)) {
    let loudScore = 54;
    if (typeof audio.gainDb === 'number') {
      // Deezer ReplayGain: -4 dB (very loud) -> ~90, -10 dB -> ~54, -15 dB -> ~24
      loudScore = Math.max(18, Math.min(94, 54 + (audio.gainDb + 10) * 6));
    } else if (typeof audio.rmsDb === 'number') {
      // WebAudio RMS dBFS: -8 dBFS -> ~84, -14 dBFS -> ~56, -22 dBFS -> ~22
      loudScore = Math.max(16, Math.min(92, 56 + (audio.rmsDb + 14) * 4.5));
    }

    let tempoAdj = 0;
    if (typeof audio.bpm === 'number') {
      if (audio.bpm >= 145) tempoAdj = 11;
      else if (audio.bpm >= 122) tempoAdj = 6;
      else if (audio.bpm <= 84) tempoAdj = -10;
      else if (audio.bpm <= 98) tempoAdj = -4;
    }

    let textureAdj = 0;
    if (typeof audio.zcr === 'number') {
      if (audio.zcr >= 0.11) textureAdj += 7;
      else if (audio.zcr <= 0.045) textureAdj -= 7;
    }
    if (typeof audio.crestDb === 'number') {
      if (audio.crestDb <= 8.2) textureAdj += 4;
      else if (audio.crestDb >= 14.5) textureAdj -= 5;
    }

    audioScore = Math.max(12, Math.min(96, loudScore + tempoAdj + textureAdj));
    const parts: string[] = [];
    if (typeof audio.bpm === 'number') parts.push(`${audio.bpm} BPM`);
    if (typeof audio.gainDb === 'number') parts.push(`${audio.gainDb} dB`);
    else if (typeof audio.rmsDb === 'number') parts.push(`${audio.rmsDb} dBFS`);
    reasons.push(`Sóng âm: ${parts.join(', ')}`);
  }

  let energy =
    audioScore !== null && tagScores.length > 0
      ? audioScore * 0.58 + tagBase * 0.42
      : audioScore !== null
        ? audioScore
        : tagBase;

  // 3) Universal musical-form cues in title/album
  const rawTitle = track.name || '';
  const haystack = `${rawTitle} ${track.album?.name ?? ''}`.toLowerCase();

  let highCueHits = 0;
  for (const cue of TITLE_HIGH_CUES) {
    if (haystack.includes(cue)) highCueHits += 1;
  }
  const asciiLetters = rawTitle.replace(/[^a-zA-Z]/g, '');
  const isAllCapsTech =
    (asciiLetters.length >= 6 && asciiLetters === asciiLetters.toUpperCase()) ||
    rawTitle.includes('_') ||
    /\.exe\b/i.test(rawTitle);
  if (isAllCapsTech) highCueHits += 1;

  let calmCueHits = 0;
  for (const cue of TITLE_CALM_CUES) {
    if (haystack.includes(cue)) calmCueHits += 1;
  }

  if (highCueHits > 0) {
    const boost = Math.min(20, 12 + (highCueHits - 1) * 4);
    energy += boost;
    reasons.push(`Dạng bài bùng nổ (+${boost})`);
  }
  if (calmCueHits > 0) {
    const drop = Math.min(24, 15 + (calmCueHits - 1) * 5);
    energy -= drop;
    reasons.push(`Phiên bản trầm/acoustic (-${drop})`);
  }

  // 4) Listening completion & duration
  if (skip.stat && skip.stat.plays >= 10 && track.duration_ms > 0) {
    const avgCompletion = skip.stat.msPlayed / (skip.stat.plays * track.duration_ms);
    if (avgCompletion >= 0.92 && calmCueHits === 0 && (skip.allTimePct ?? 100) < 20) {
      energy += 4;
    }
  }

  const durMin = (track.duration_ms || 180_000) / 60_000;
  if (durMin < 2.5) energy += 4;
  else if (durMin > 4.6) energy -= 5;

  if (typeof track.popularity === 'number' && track.popularity > 0) {
    energy += ((track.popularity - 50) / 50) * 3;
  }

  energy = Math.max(0, Math.min(100, Math.round(energy * 10) / 10));

  let bucket: MoodBucket = 'mid';
  let label = 'Nhịp tươi';
  if (energy >= 66) {
    bucket = 'peak';
    label = 'Cao trào';
  } else if (energy <= 42) {
    bucket = 'chill';
    label = 'Trầm lắng';
  }

  return {
    energy,
    bucket,
    label,
    tags,
    reasons: reasons.length > 0 ? reasons : ['Ước lượng cơ bản'],
    bpm: audio?.bpm ?? null,
    gainDb: audio?.gainDb ?? null,
    rmsDb: audio?.rmsDb ?? null,
  };
}

export function orderTracksByMoodFlow(
  items: { track: SpotifyTrackItem; mood: TrackMoodProfile; skip: SkipMetrics }[],
  flowMode: MoodFlowMode,
  seedNonce: number
): typeof items {
  if (items.length <= 2 || flowMode === 'free') return items;

  if (flowMode === 'continuous') {
    // Smooth nearest-neighbor chain in energy space, seeded so reshuffle changes start song
    const remaining = [...items].sort((a, b) => a.mood.energy - b.mood.energy);
    const startIdx = Math.abs(seedNonce * 7) % remaining.length;
    const ordered: typeof items = [];
    let current = remaining.splice(startIdx, 1)[0];
    ordered.push(current);

    while (remaining.length > 0) {
      let bestIdx = 0;
      let bestCost = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        const energyDiff = Math.abs(cand.mood.energy - current.mood.energy);
        // Bonus if sharing at least one genre tag so sound texture also flows smoothly
        let sharedTagBonus = 0;
        if (current.mood.tags.length > 0 && cand.mood.tags.length > 0) {
          for (const t of cand.mood.tags) {
            if (current.mood.tags.includes(t)) {
              sharedTagBonus = 6;
              break;
            }
          }
        }
        const cost = energyDiff - sharedTagBonus;
        if (cost < bestCost) {
          bestCost = cost;
          bestIdx = i;
        }
      }
      current = remaining.splice(bestIdx, 1)[0];
      ordered.push(current);
    }
    return ordered;
  }

  if (flowMode === 'wave') {
    // Craft 1 or more dramatic emotional arcs: Warmup -> Build -> Peak Climax -> Cool-down / Deep Chill
    const sortedAsc = [...items].sort((a, b) => a.mood.energy - b.mood.energy);
    const n = sortedAsc.length;
    // Target normalized energy shape over position t in [0..1]
    // Multi-wave for longer playlists (>= 24 tracks -> 2 waves), single grand arc otherwise
    const cycles = n >= 24 ? 2 : 1;
    const targets = sortedAsc.map((_, idx) => {
      const t = n === 1 ? 0.5 : idx / (n - 1);
      // Sinusoidal arc starting medium-low, peaking strongly at ~0.55 of each cycle, landing low
      const phase = ((t * cycles) % 1) * Math.PI * 2;
      const desiredNorm = 0.52 - 0.42 * Math.cos(phase - Math.PI * 0.2);
      return { idx, desiredNorm };
    });

    // Assign tracks ranked by energy to positions ranked by desiredNorm
    const positionsByTarget = [...targets].sort((a, b) => a.desiredNorm - b.desiredNorm);
    const result = new Array<(typeof items)[number]>(n);
    for (let rank = 0; rank < n; rank++) {
      const targetPos = positionsByTarget[rank].idx;
      result[targetPos] = sortedAsc[rank];
    }
    return result;
  }

  if (flowMode === 'three_act') {
    // Classic 3-Act Narrative Arc:
    // Act I  (0.00..0.25): Setup & Hook (0.30 -> 0.56)
    // Act II (0.25..0.78): Escalation, midpoint breath, and Rising Climax (0.56 -> 0.78 -> 0.62 -> 1.00)
    // Act III(0.78..1.00): Falling Action & Resolution / Dư âm (0.88 -> 0.16)
    const sortedAsc = [...items].sort((a, b) => {
      if (a.mood.energy !== b.mood.energy) return a.mood.energy - b.mood.energy;
      return (
        hashStringUnit(`${a.track.uri}:${seedNonce}`) -
        hashStringUnit(`${b.track.uri}:${seedNonce}`)
      );
    });
    const n = sortedAsc.length;
    const targets = sortedAsc.map((_, idx) => {
      const t = n <= 1 ? 0.5 : idx / (n - 1);
      let desiredNorm: number;
      if (t <= 0.25) {
        const u = t / 0.25; // 0..1
        desiredNorm = 0.28 + 0.28 * u;
      } else if (t <= 0.78) {
        const u = (t - 0.25) / 0.53; // 0..1 within Act II
        if (u < 0.45) {
          desiredNorm = 0.56 + (u / 0.45) * 0.22; // Build toward midpoint (0.78)
        } else if (u < 0.62) {
          desiredNorm = 0.78 - ((u - 0.45) / 0.17) * 0.16; // Midpoint breather / tension dip (0.62)
        } else {
          desiredNorm = 0.62 + ((u - 0.62) / 0.38) * 0.38; // Surge to Act II Climax (1.00)
        }
      } else {
        const u = (t - 0.78) / 0.22; // 0..1 within Act III
        desiredNorm = 0.90 - 0.74 * Math.pow(u, 0.85); // Wind down to reflective resolution (0.16)
      }
      return { idx, desiredNorm };
    });

    const positionsByTarget = [...targets].sort((a, b) => a.desiredNorm - b.desiredNorm);
    const result = new Array<(typeof items)[number]>(n);
    for (let rank = 0; rank < n; rank++) {
      const targetPos = positionsByTarget[rank].idx;
      result[targetPos] = sortedAsc[rank];
    }
    return result;
  }

  // 'contrast': Alternate between high-energy peaks and calm/chill tracks
  const asc = [...items].sort((a, b) => a.mood.energy - b.mood.energy);
  const result: typeof items = [];
  let lo = 0;
  let hi = asc.length - 1;
  let pickHigh = seedNonce % 2 === 1;
  while (lo <= hi) {
    if (pickHigh) {
      result.push(asc[hi--]);
    } else {
      result.push(asc[lo++]);
    }
    pickHigh = !pickHigh;
  }
  return result;
}

export function computeMixAnalytics(
  orderedItems: AnalyzedMixTrack[]
): MixAnalyticsSummary {
  const totalTracks = orderedItems.length;
  const totalDurationMs = orderedItems.reduce((acc, it) => acc + (it.track.duration_ms || 0), 0);
  const avgDurationMs = totalTracks > 0 ? totalDurationMs / totalTracks : 0;

  let knownAllTimeCount = 0;
  let sumAllTimePct = 0;
  let sumAllTimePlays = 0;
  let sumAllTimeSkipped = 0;

  let knownRecentCount = 0;
  let sumRecentPct = 0;
  let sumRecentPlays = 0;
  let sumRecentSkipped = 0;

  let highSkipCount = 0;
  let lowSkipCount = 0;

  let sumEnergy = 0;
  let peakCount = 0;
  let midCount = 0;
  let chillCount = 0;

  let sumStepDelta = 0;
  let peakMoments = 0;

  for (let i = 0; i < orderedItems.length; i++) {
    const { skip, mood } = orderedItems[i];

    if (skip.allTimePct !== null) {
      knownAllTimeCount += 1;
      sumAllTimePct += skip.allTimePct;
      sumAllTimePlays += skip.allTimePlays;
      sumAllTimeSkipped += skip.allTimeSkipped;
    }

    if (skip.recentPct !== null) {
      knownRecentCount += 1;
      sumRecentPct += skip.recentPct;
      sumRecentPlays += skip.recentPlays;
      sumRecentSkipped += skip.recentSkipped;
    }

    const activeSkip = skip.recentPct ?? skip.allTimePct;
    if (activeSkip !== null) {
      if (activeSkip >= 30) highSkipCount += 1;
      else if (activeSkip < 15) lowSkipCount += 1;
    }

    sumEnergy += mood.energy;
    if (mood.bucket === 'peak') peakCount += 1;
    else if (mood.bucket === 'chill') chillCount += 1;
    else midCount += 1;

    if (i > 0) {
      sumStepDelta += Math.abs(mood.energy - orderedItems[i - 1].mood.energy);
    }
    if (
      i > 0 &&
      i < orderedItems.length - 1 &&
      mood.energy >= orderedItems[i - 1].mood.energy + 6 &&
      mood.energy >= orderedItems[i + 1].mood.energy + 6 &&
      mood.energy >= 62
    ) {
      peakMoments += 1;
    }
  }

  const avgAllTimeSkipPct =
    knownAllTimeCount > 0 ? Math.round((sumAllTimePct / knownAllTimeCount) * 10) / 10 : null;
  const weightedAllTimeSkipPct =
    sumAllTimePlays > 0 ? Math.round((sumAllTimeSkipped / sumAllTimePlays) * 1000) / 10 : null;

  const avgRecentSkipPct =
    knownRecentCount > 0 ? Math.round((sumRecentPct / knownRecentCount) * 10) / 10 : null;
  const weightedRecentSkipPct =
    sumRecentPlays > 0 ? Math.round((sumRecentSkipped / sumRecentPlays) * 1000) / 10 : null;

  const skipDeltaPct =
    avgAllTimeSkipPct !== null && avgRecentSkipPct !== null
      ? Math.round((avgRecentSkipPct - avgAllTimeSkipPct) * 10) / 10
      : null;

  const avgEnergy = totalTracks > 0 ? Math.round(sumEnergy / totalTracks) : 0;
  const avgStepDelta =
    totalTracks > 1 ? Math.round((sumStepDelta / (totalTracks - 1)) * 10) / 10 : 0;

  let flowCharacterLabel = 'Chưa đủ bài';
  if (totalTracks >= 2) {
    if (avgStepDelta <= 10) flowCharacterLabel = 'Mood chuyển mượt liên tục';
    else if (avgStepDelta <= 22) flowCharacterLabel = 'Nhịp cân bằng, có lên xuống';
    else flowCharacterLabel = 'Cao trào – Trầm biến thiên rõ';
  }

  return {
    totalTracks,
    totalDurationMs,
    avgDurationMs,
    knownAllTimeCount,
    knownRecentCount,
    avgAllTimeSkipPct,
    weightedAllTimeSkipPct,
    avgRecentSkipPct,
    weightedRecentSkipPct,
    skipDeltaPct,
    highSkipCount,
    lowSkipCount,
    avgEnergy,
    avgStepDelta,
    flowCharacterLabel,
    peakCount,
    midCount,
    chillCount,
    peakMoments,
    perTrack: orderedItems,
  };
}
