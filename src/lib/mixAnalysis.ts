import type { HistoryStats, TrackStatEntry } from '../types/history';
import type { AudioAnalysisEntry } from '../types/spotify';
import type { SpotifyTrackItem } from '../types/recap';
import type { TrackUserMeta } from './userTrackMeta';
import {
  getCanonicalDef,
  isNonMusicalIdentityTag,
  normalizeGenreName,
} from './genreOntology';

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
  'sleep',
  'meditation',
  'sad',
  'chamber',
  'downtempo',
];

// Format/structural tags that describe instrumentation or context rather than mood intensity alone
const FORMAT_NEUTRAL_TAGS: Record<string, number> = {
  instrumental: 52,
  soundtrack: 48,
  score: 46,
  orchestral: 46,
};

export interface MoodCalibrationProfile {
  sampleCount: number;
  globalShift: number;
  lowBandShift: number;
  midBandShift: number;
  highBandShift: number;
  tagShifts: Record<string, number>;
  artistShifts: Record<string, number>;
  updatedAt: number;
}

let activeMoodCalibration: MoodCalibrationProfile | null = null;

export function setActiveMoodCalibration(profile: MoodCalibrationProfile | null): void {
  activeMoodCalibration = profile;
}

export function getActiveMoodCalibration(): MoodCalibrationProfile | null {
  return activeMoodCalibration;
}

const TITLE_HIGH_CUES = [
  'remix',
  'vip mix',
  'club mix',
  'sped up',
  'speed up',
  'phonk',
  'hardstyle',
  'hardcore',
  'breakcore',
  'jumpstyle',
  'nightcore',
  'dubstep',
  'metal',
  'overdrive',
  'hyper',
  'eurobeat',
  'bass boosted',
  'hvs ver',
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
  options?: {
    audio?: AudioAnalysisEntry;
    userMeta?: TrackUserMeta;
    calibration?: MoodCalibrationProfile | null;
    skipCalibration?: boolean;
  }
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
  const formatScores: number[] = [];
  const musicalTags: string[] = [];

  for (const tag of tags) {
    if (isNonMusicalIdentityTag(tag)) continue;
    musicalTags.push(tag);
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
          score = kw === 'rock' ? 74 : 78;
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
          score = kw === 'indie rock' ? 48 : 39;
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
      const formatScore = FORMAT_NEUTRAL_TAGS[normalizeGenreName(tag)] ?? FORMAT_NEUTRAL_TAGS[tag];
      if (typeof formatScore === 'number') {
        formatScores.push(formatScore);
        continue;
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
  const jitter = (hashStringUnit(track.uri || track.name) - 0.5) * 6;
  let tagBase = 50 + jitter;
  if (tagScores.length > 0) {
    const avg = tagScores.reduce((a, b) => a + b, 0) / tagScores.length;
    const maxScore = Math.max(...tagScores);
    const minScore = Math.min(...tagScores);
    if (maxScore >= 72 && minScore >= 42) {
      tagBase = maxScore * 0.72 + avg * 0.28;
    } else if (minScore <= 35 && maxScore < 72) {
      tagBase = minScore * 0.65 + avg * 0.35;
    } else {
      tagBase = avg;
    }
    reasons.push(`Tag: ${(musicalTags.length > 0 ? musicalTags : tags).slice(0, 2).join(', ')}`);
  } else if (formatScores.length > 0) {
    tagBase = formatScores.reduce((a, b) => a + b, 0) / formatScores.length;
    reasons.push(`Dạng thu âm: ${(musicalTags.length > 0 ? musicalTags : tags).slice(0, 2).join(', ')}`);
  }

  // 2) Real 30s Audio Waveform + Deezer ReplayGain score (universal across all accounts)
  let audioScore: number | null = null;
  if (audio && (audio.rmsDb !== null || audio.gainDb !== null || audio.bpm !== null)) {
    // Deezer ReplayGain: negative attenuation means LOUDER master (-12 dB = loud Metal/EDM, -4 dB = soft acoustic)
    const gainScore =
      typeof audio.gainDb === 'number'
        ? Math.max(16, Math.min(96, 56 + (-audio.gainDb - 7.5) * 6.5))
        : null;
    // WebAudio RMS dBFS measured directly on 30s preview (-8 dBFS = loud, -14 = mid, -22 = quiet)
    const rmsScore =
      typeof audio.rmsDb === 'number'
        ? Math.max(16, Math.min(96, 58 + (audio.rmsDb + 14) * 4.8))
        : null;

    let loudScore = 56;
    if (rmsScore !== null && gainScore !== null) {
      loudScore = rmsScore * 0.55 + gainScore * 0.45;
    } else if (rmsScore !== null) {
      loudScore = rmsScore;
    } else if (gainScore !== null) {
      loudScore = gainScore;
    }

    // Continuous tempo scale (with octave half-time protection for loud >70 masters)
    let tempoAdj = 0;
    if (typeof audio.bpm === 'number') {
      const effectiveBpm =
        audio.bpm < 94 && loudScore >= 70 ? Math.min(188, audio.bpm * 2) : audio.bpm;
      if (effectiveBpm >= 115) {
        tempoAdj = Math.min(18, ((effectiveBpm - 115) / 80) * 18);
      } else if (effectiveBpm < 100) {
        tempoAdj = -Math.min(16, ((100 - effectiveBpm) / 38) * 16);
      }
    }

    // Continuous waveform brightness (ZCR) & dynamic compression (Crest Factor)
    let textureAdj = 0;
    if (typeof audio.zcr === 'number') {
      textureAdj += Math.max(-10, Math.min(12, (audio.zcr - 0.06) * 135));
    }
    if (typeof audio.crestDb === 'number') {
      textureAdj += Math.max(-8, Math.min(8, (11 - audio.crestDb) * 1.4));
    }

    audioScore = Math.max(12, Math.min(96, loudScore + tempoAdj + textureAdj));
    const parts: string[] = [];
    if (typeof audio.bpm === 'number') parts.push(`${audio.bpm} BPM`);
    if (typeof audio.gainDb === 'number') parts.push(`${audio.gainDb} dB`);
    else if (typeof audio.rmsDb === 'number') parts.push(`${audio.rmsDb} dBFS`);
    reasons.push(`Sóng âm: ${parts.join(', ')}`);
  } else {
    reasons.push('Chưa đo sóng');
  }

  let energy: number;
  if (audioScore !== null && tagScores.length > 0) {
    energy = audioScore * 0.68 + tagBase * 0.32;
  } else if (audioScore !== null && formatScores.length > 0) {
    const formatAvg = formatScores.reduce((a, b) => a + b, 0) / formatScores.length;
    energy = audioScore * 0.84 + formatAvg * 0.16;
  } else if (audioScore !== null) {
    energy = audioScore * 0.85 + 54 * 0.15;
  } else {
    // Apply subtle deterministic per-track spread so unscanned tracks with identical genres don't collapse to one exact score
    energy = tagScores.length > 0 || formatScores.length > 0 ? tagBase + jitter * 0.8 : tagBase;
  }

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
    const boost = Math.min(18, 10 + (highCueHits - 1) * 4);
    energy += boost;
    reasons.push(`Dạng bài bùng nổ (+${boost})`);
  }
  if (calmCueHits > 0) {
    const drop = Math.min(24, 15 + (calmCueHits - 1) * 5);
    energy -= drop;
    reasons.push(`Phiên bản trầm/acoustic (-${drop})`);
  }

  // 4) Listening completion & duration (do not penalize long progressive rock/metal/electronic epics)
  if (skip.stat && skip.stat.plays >= 10 && track.duration_ms > 0) {
    const avgCompletion = skip.stat.msPlayed / (skip.stat.plays * track.duration_ms);
    if (avgCompletion >= 0.92 && calmCueHits === 0 && (skip.allTimePct ?? 100) < 20) {
      energy += 3.5;
    }
  }

  const durMin = (track.duration_ms || 180_000) / 60_000;
  const hasIntenseGenre = tags.some((t) =>
    EXTREME_ENERGY_KEYWORDS.some((kw) => t.includes(kw)) ||
    HIGH_ENERGY_KEYWORDS.some((kw) => t.includes(kw))
  );
  if (durMin < 2.5) energy += 3.5;
  else if (durMin > 5.0 && energy < 62 && !hasIntenseGenre) energy -= 4;

  if (typeof track.popularity === 'number' && track.popularity > 0) {
    energy += ((track.popularity - 50) / 50) * 2.5;
  }

  // 5) Automatic Band-Localized Personal Calibration learned from user's manually rated tracks
  if (!options?.skipCalibration) {
    const calibration =
      options?.calibration !== undefined ? options.calibration : activeMoodCalibration;
    if (calibration && calibration.sampleCount > 0) {
      let bandShift = 0;
      if (energy <= 45) {
        bandShift = calibration.lowBandShift;
      } else if (energy < 56) {
        const u = (energy - 45) / 11;
        bandShift = calibration.lowBandShift * (1 - u) + calibration.midBandShift * u;
      } else if (energy < 68) {
        bandShift = calibration.midBandShift;
      } else if (energy < 78) {
        const u = (energy - 68) / 10;
        bandShift = calibration.midBandShift * (1 - u) + calibration.highBandShift * u;
      } else {
        bandShift = calibration.highBandShift;
      }

      const tagShiftVals: number[] = [];
      for (const rawTag of tags) {
        if (isNonMusicalIdentityTag(rawTag)) continue;
        const key = normalizeGenreName(rawTag) || rawTag.trim().toLowerCase();
        const s = calibration.tagShifts[key];
        if (typeof s === 'number') tagShiftVals.push(s);
        if (tagShiftVals.length >= 3) break;
      }
      const tagShift =
        tagShiftVals.length > 0
          ? tagShiftVals.reduce((a, b) => a + b, 0) / tagShiftVals.length
          : 0;

      const artistShiftVals: number[] = [];
      for (const a of track.artists ?? []) {
        const k = a.name.trim().toLowerCase();
        const s = calibration.artistShifts[k];
        if (typeof s === 'number') artistShiftVals.push(s);
      }
      const artistShift =
        artistShiftVals.length > 0
          ? artistShiftVals.reduce((a, b) => a + b, 0) / artistShiftVals.length
          : 0;

      let totalShift = Math.max(
        -14,
        Math.min(14, bandShift + tagShift * 0.6 + artistShift * 0.75)
      );
      // Do not drag high-energy tracks down unless user explicitly calibrated high-band tracks downward
      if (energy >= 74 && calibration.highBandShift === 0 && artistShift === 0 && totalShift < 0) {
        totalShift = 0;
      }

      if (Math.abs(totalShift) >= 0.4) {
        energy += totalShift;
      }
      if (Math.abs(totalShift) >= 1.5) {
        const roundedShift = Math.round(totalShift * 10) / 10;
        reasons.push(
          `Tự học từ ${calibration.sampleCount} bài đã cân (${roundedShift > 0 ? `+${roundedShift}` : roundedShift})`
        );
      }
    }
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

export function buildMoodCalibrationProfile(
  tracks: SpotifyTrackItem[],
  artistGenresMap: Record<string, string[]>,
  historyStats: HistoryStats | null | undefined,
  audioCache: Record<string, AudioAnalysisEntry>,
  userMetaMap: Record<string, TrackUserMeta>,
  getTrackUserMetaFn: (t: SpotifyTrackItem, m: Record<string, TrackUserMeta>) => TrackUserMeta | undefined,
  getTrackAudioKeyFn: (t: SpotifyTrackItem) => string
): MoodCalibrationProfile | null {
  const samples: Array<{
    rawEnergy: number;
    diff: number;
    weight: number;
    tags: string[];
    artists: string[];
  }> = [];
  const seen = new Set<string>();

  for (const track of tracks) {
    if (!track?.uri || seen.has(track.uri)) continue;
    seen.add(track.uri);
    const meta = getTrackUserMetaFn(track, userMetaMap);
    if (!meta?.manualMood && typeof meta?.manualEnergy !== 'number') continue;

    const target =
      typeof meta.manualEnergy === 'number'
        ? Math.max(0, Math.min(100, meta.manualEnergy))
        : meta.manualMood === 'peak'
          ? 84
          : meta.manualMood === 'chill'
            ? 28
            : 54;
    const weight = typeof meta.manualEnergy === 'number' ? 1.0 : 0.55;
    const tags = getTrackTags(track, artistGenresMap, meta);
    const raw = estimateTrackMood(track, tags, getSkipMetrics(track, historyStats), {
      audio: audioCache[getTrackAudioKeyFn(track)],
      skipCalibration: true,
    });
    const diff = Math.max(-35, Math.min(35, target - raw.energy));
    samples.push({
      rawEnergy: raw.energy,
      diff,
      weight,
      tags: Array.from(
        new Set(
          tags
            .filter((t) => !isNonMusicalIdentityTag(t))
            .map((t) => normalizeGenreName(t) || t.trim().toLowerCase())
            .filter(Boolean)
        )
      ),
      artists: (track.artists ?? []).map((a) => a.name.trim().toLowerCase()).filter(Boolean),
    });
  }

  if (samples.length === 0) return null;

  let lowSum = 0;
  let lowW = 0;
  let midSum = 0;
  let midW = 0;
  let highSum = 0;
  let highW = 0;

  for (const s of samples) {
    if (s.rawEnergy <= 45) {
      lowSum += s.diff * s.weight;
      lowW += s.weight;
    } else if (s.rawEnergy < 68) {
      midSum += s.diff * s.weight;
      midW += s.weight;
    } else {
      highSum += s.diff * s.weight;
      highW += s.weight;
    }
  }

  const shrinkBand = (sum: number, w: number) =>
    w > 0
      ? Math.max(-8, Math.min(8, Math.round((sum / w) * (w / (w + 6)) * 100) / 100))
      : 0;

  const lowBandShift = shrinkBand(lowSum, lowW);
  const midBandShift = shrinkBand(midSum, midW);
  const highBandShift = shrinkBand(highSum, highW);
  const totalW = lowW + midW + highW;
  const globalShift =
    totalW > 0
      ? Math.round(((lowBandShift * lowW + midBandShift * midW + highBandShift * highW) / totalW) * 100) / 100
      : 0;

  const sampleBandShift = (rawE: number) =>
    rawE <= 45 ? lowBandShift : rawE < 68 ? midBandShift : highBandShift;

  const tagAcc = new Map<string, { sum: number; weight: number; count: number }>();
  const artistAcc = new Map<string, { sum: number; weight: number }>();
  for (const s of samples) {
    const residual = s.diff - sampleBandShift(s.rawEnergy);
    for (const tag of s.tags) {
      const prev = tagAcc.get(tag) ?? { sum: 0, weight: 0, count: 0 };
      prev.sum += residual * s.weight;
      prev.weight += s.weight;
      prev.count += 1;
      tagAcc.set(tag, prev);
    }
    for (const artist of s.artists) {
      const prev = artistAcc.get(artist) ?? { sum: 0, weight: 0 };
      prev.sum += residual * s.weight;
      prev.weight += s.weight;
      artistAcc.set(artist, prev);
    }
  }

  // Only emit tag-level shifts when backed by >= 2 samples so 1 track cannot skew an entire genre
  const tagShifts: Record<string, number> = {};
  for (const [tag, { sum, weight, count }] of tagAcc.entries()) {
    if (count < 2 || weight < 1.5) continue;
    const shrunk = (sum / weight) * (weight / (weight + 4));
    const clamped = Math.max(-10, Math.min(10, Math.round(shrunk * 100) / 100));
    if (Math.abs(clamped) >= 0.4) tagShifts[tag] = clamped;
  }

  const artistShifts: Record<string, number> = {};
  for (const [artist, { sum, weight }] of artistAcc.entries()) {
    const shrunk = (sum / weight) * (weight / (weight + 3));
    const clamped = Math.max(-12, Math.min(12, Math.round(shrunk * 100) / 100));
    if (Math.abs(clamped) >= 0.4) artistShifts[artist] = clamped;
  }

  return {
    sampleCount: samples.length,
    globalShift,
    lowBandShift,
    midBandShift,
    highBandShift,
    tagShifts,
    artistShifts,
    updatedAt: Date.now(),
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
