import type { HistoryStats, TrackStatEntry } from '../types/history';
import type { AudioAnalysisEntry } from '../types/spotify';
import type { SpotifyTrackItem } from '../types/recap';
import { getTrackMetaKey, type TrackUserMeta } from './userTrackMeta';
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
export type MoodConfidence = 'manual' | 'audio' | 'tag_only';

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
  valence: number; // 0..100 (0 = U tối, 50 = Trung tính, 100 = Tươi sáng)
  valenceLabel: string;
  confidence: MoodConfidence;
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

export interface TrackNoteAnchor {
  targetEnergy: number;
  refName: string;
  delta: number;
  propagated: boolean; // true = anchored to a manual track directly or transitively
  reason?: string | null;
}

export interface MoodCalibrationProfile {
  sampleCount: number;
  noteCount: number;
  globalShift: number;
  lowBandShift: number;
  midBandShift: number;
  highBandShift: number;
  tagShifts: Record<string, number>;
  artistShifts: Record<string, number>;
  trackNoteAnchors: Record<string, TrackNoteAnchor>;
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

const DARK_VALENCE_GENRES = [
  'death metal',
  'black metal',
  'dark ambient',
  'doom',
  'metalcore',
  'nu metal',
  'deathcore',
  'emo',
  'phonk',
  'hardcore',
  'industrial',
  'goth',
  'post-punk',
  'trap',
  'drill',
  'breakcore',
  'witch house',
  'shoegaze',
  'sad',
];

const BRIGHT_VALENCE_GENRES = [
  'happy hardcore',
  'kawaii',
  'bubblegum',
  'future funk',
  'city pop',
  'disco',
  'funk',
  'dance-pop',
  'electro swing',
  'bossa',
  'tropical',
  'comedy',
  'j-pop',
  'k-pop',
  'indie pop',
  'pop',
  'afrobeat',
];

const DARK_TITLE_CUES = [
  'sad',
  'lonely',
  'cry',
  'tears',
  'dark',
  'dead',
  'death',
  'kill',
  'hate',
  'nightmare',
  'pain',
  'shadow',
  'broken',
  'blood',
  'hell',
  'goodbye',
  'sorry',
  'grief',
  'void',
  'buon',
  'khoc',
  'dau',
  'co don',
];

const BRIGHT_TITLE_CUES = [
  'happy',
  'sun',
  'shine',
  'smile',
  'party',
  'dance',
  'joy',
  'lucky',
  'bright',
  'summer',
  'celebrate',
  'sparkle',
  'yay',
  'fun',
  'vui',
  'cuoi',
  'nang',
  'yeu',
];

function estimateTrackValence(
  track: SpotifyTrackItem,
  tags: string[],
  energy: number,
  audio?: AudioAnalysisEntry,
  userMeta?: TrackUserMeta
): { valence: number; valenceLabel: string } {
  let v = 50;

  // 1) Genre priors
  let genreSum = 0;
  let genreHits = 0;
  for (const raw of tags) {
    if (isNonMusicalIdentityTag(raw)) continue;
    const t = raw.toLowerCase();
    if (DARK_VALENCE_GENRES.some((kw) => t.includes(kw))) {
      genreSum -= t.includes('dark') || t.includes('death') || t.includes('black') || t.includes('phonk') ? 22 : 13;
      genreHits += 1;
    } else if (BRIGHT_VALENCE_GENRES.some((kw) => t.includes(kw))) {
      genreSum += t.includes('happy') || t.includes('kawaii') || t.includes('disco') || t.includes('funk') ? 19 : 11;
      genreHits += 1;
    }
  }
  if (genreHits > 0) {
    v += Math.max(-26, Math.min(24, genreSum / genreHits));
  }

  // 2) Title/album lexical cues
  const hay = `${track.name ?? ''} ${track.album?.name ?? ''}`.toLowerCase();
  if (DARK_TITLE_CUES.some((cue) => hay.includes(cue))) v -= 10;
  if (BRIGHT_TITLE_CUES.some((cue) => hay.includes(cue))) v += 10;

  // 3) Subtle DSP v2 spectral hints
  if (audio) {
    if (typeof audio.bassRatio === 'number' && audio.bassRatio >= 0.42 && energy >= 66) {
      v -= 6; // heavy low-end wall leans dark/intense
    }
    if (typeof audio.highRatio === 'number' && audio.highRatio >= 0.24 && energy >= 45 && energy <= 82) {
      v += 5; // sparkly bright top-end without extreme distortion
    }
    if (typeof audio.rmsDb === 'number' && audio.rmsDb >= -9 && typeof audio.dynamicRangeDb === 'number' && audio.dynamicRangeDb <= 5.5) {
      v -= 4; // brickwalled aggressive master
    }
  }

  // 4) User emotion annotations take strong weight when present
  const emos = userMeta?.emotions;
  if (emos && emos.length > 0) {
    let emoShift = 0;
    for (const e of emos) {
      if (e === 'uplifting') emoShift += 28;
      else if (e === 'playful') emoShift += 25;
      else if (e === 'romantic') emoShift += 11;
      else if (e === 'heroic') emoShift += 9;
      else if (e === 'dark') emoShift -= 28;
      else if (e === 'angry') emoShift -= 26;
      else if (e === 'sad') emoShift -= 23;
      else if (e === 'mysterious') emoShift -= 14;
      else if (e === 'nostalgic') emoShift -= 6;
    }
    v = 50 + (v - 50) * 0.35 + emoShift / emos.length;
  }

  const valence = Math.max(4, Math.min(96, Math.round(v * 10) / 10));
  const valenceLabel = valence >= 62 ? 'Tươi sáng' : valence <= 38 ? 'U tối' : 'Trung tính';
  return { valence, valenceLabel };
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
    const { valence, valenceLabel } = estimateTrackValence(
      track,
      tags,
      manualScore,
      audio,
      userMeta
    );
    return {
      energy: manualScore,
      valence,
      valenceLabel,
      confidence: 'manual',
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

  // 2) Real 30s Audio Waveform (DSP v2 + v1 fallback) + Deezer ReplayGain
  let audioScore: number | null = null;
  const hasDspV2 =
    Boolean(audio) &&
    audio?.dspVersion === 2 &&
    typeof audio.onsetRate === 'number';
  const hasAudioSignal = Boolean(
    audio && (audio.rmsDb !== null || audio.gainDb !== null || audio.bpm !== null)
  );

  if (audio && hasAudioSignal) {
    const gainScore =
      typeof audio.gainDb === 'number'
        ? Math.max(16, Math.min(96, 56 + (-audio.gainDb - 7.5) * 6.5))
        : null;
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

    // Continuous tempo scale (with octave half-time protection for loud >68 masters)
    let tempoAdj = 0;
    if (typeof audio.bpm === 'number') {
      const effectiveBpm =
        audio.bpm < 94 && loudScore >= 68 ? Math.min(188, audio.bpm * 2) : audio.bpm;
      if (effectiveBpm >= 115) {
        tempoAdj = Math.min(18, ((effectiveBpm - 115) / 80) * 18);
      } else if (effectiveBpm < 100) {
        tempoAdj = -Math.min(16, ((100 - effectiveBpm) / 38) * 16);
      }
    }

    let textureAdj = 0;
    if (hasDspV2 && typeof audio.onsetRate === 'number') {
      // Transients / sec: ambient ~0.6, pop ~2.5, intense rock/EDM ~5+
      const onsetAdj = Math.max(-10, Math.min(14, (audio.onsetRate - 2.3) * 4.5));
      textureAdj += onsetAdj;
      if (typeof audio.highRatio === 'number') {
        textureAdj += Math.max(-5, Math.min(7, (audio.highRatio - 0.14) * 28));
      }
      if (typeof audio.bassRatio === 'number' && loudScore >= 52) {
        textureAdj += Math.max(-3, Math.min(5, (audio.bassRatio - 0.25) * 14));
      }
      if (typeof audio.dynamicRangeDb === 'number') {
        textureAdj += Math.max(-9, Math.min(8, (9.5 - audio.dynamicRangeDb) * 1.1));
      } else if (typeof audio.crestDb === 'number') {
        textureAdj += Math.max(-6, Math.min(6, (11 - audio.crestDb) * 1.1));
      }
    } else {
      // Legacy DSP v1 fallback
      if (typeof audio.zcr === 'number') {
        textureAdj += Math.max(-10, Math.min(12, (audio.zcr - 0.06) * 135));
      }
      if (typeof audio.crestDb === 'number') {
        textureAdj += Math.max(-8, Math.min(8, (11 - audio.crestDb) * 1.4));
      }
    }

    audioScore = Math.max(12, Math.min(96, loudScore + tempoAdj + textureAdj));
    const parts: string[] = [];
    if (typeof audio.bpm === 'number') parts.push(`${audio.bpm} BPM`);
    if (typeof audio.gainDb === 'number') parts.push(`${audio.gainDb} dB`);
    else if (typeof audio.rmsDb === 'number') parts.push(`${audio.rmsDb} dBFS`);
    if (hasDspV2 && typeof audio.onsetRate === 'number') {
      parts.push(`Onset ${audio.onsetRate.toFixed(1)}/s`);
    }
    reasons.push(`Sóng âm${hasDspV2 ? ' v2' : ''}: ${parts.join(', ')}`);
  } else {
    reasons.push('Chưa đo sóng');
  }

  let energy: number;
  if (audioScore !== null && tagScores.length > 0) {
    const wAudio = hasDspV2 ? 0.74 : 0.68;
    energy = audioScore * wAudio + tagBase * (1 - wAudio);
  } else if (audioScore !== null && formatScores.length > 0) {
    const formatAvg = formatScores.reduce((a, b) => a + b, 0) / formatScores.length;
    energy = audioScore * 0.85 + formatAvg * 0.15;
  } else if (audioScore !== null) {
    energy = audioScore * 0.86 + 54 * 0.14;
  } else {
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

  // 5) Automatic Band-Localized Personal Calibration + Pairwise Note Propagation
  if (!options?.skipCalibration) {
    const calibration =
      options?.calibration !== undefined ? options.calibration : activeMoodCalibration;
    if (calibration && (calibration.sampleCount > 0 || calibration.noteCount > 0)) {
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
      if (energy >= 74 && calibration.highBandShift === 0 && artistShift === 0 && totalShift < 0) {
        totalShift = 0;
      }

      if (Math.abs(totalShift) >= 0.4) {
        energy += totalShift;
      }
      if (Math.abs(totalShift) >= 1.5 && calibration.sampleCount > 0) {
        const roundedShift = Math.round(totalShift * 10) / 10;
        reasons.push(
          `Tự học từ ${calibration.sampleCount} bài đã cân (${roundedShift > 0 ? `+${roundedShift}` : roundedShift})`
        );
      }

      const trackKey = getTrackMetaKey(track);
      const noteAnchor = calibration.trackNoteAnchors?.[trackKey];
      if (noteAnchor) {
        const w = noteAnchor.propagated ? 0.85 : 0.65;
        energy = noteAnchor.targetEnergy * w + energy * (1 - w);
        const deltaStr = noteAnchor.delta >= 0 ? `+${noteAnchor.delta}` : `${noteAnchor.delta}`;
        reasons.push(
          noteAnchor.propagated
            ? `Theo mốc "${noteAnchor.refName}" (${deltaStr})`
            : `Note so "${noteAnchor.refName}" (${deltaStr})`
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

  const { valence, valenceLabel } = estimateTrackValence(
    track,
    tags,
    energy,
    audio,
    userMeta
  );
  const confidence: MoodConfidence = hasAudioSignal ? 'audio' : 'tag_only';

  return {
    energy,
    valence,
    valenceLabel,
    confidence,
    bucket,
    label,
    tags,
    reasons: reasons.length > 0 ? reasons : ['Ước lượng cơ bản'],
    bpm: audio?.bpm ?? null,
    gainDb: audio?.gainDb ?? null,
    rmsDb: audio?.rmsDb ?? null,
  };
}

export interface CalibratedAnchorItem {
  track: SpotifyTrackItem;
  energy: number;
  key: string;
}

export function findNearestCalibratedAnchors(
  targetEnergy: number,
  excludeKey: string,
  tracks: SpotifyTrackItem[],
  userMetaMap: Record<string, TrackUserMeta>
): { lower: CalibratedAnchorItem | null; upper: CalibratedAnchorItem | null; totalManual: number } {
  const seen = new Set<string>();
  const calibrated: CalibratedAnchorItem[] = [];

  for (const track of tracks) {
    if (!track?.uri) continue;
    const key = getTrackMetaKey(track);
    if (seen.has(key)) continue;
    seen.add(key);

    const meta = userMetaMap[key] ?? userMetaMap[`${track.name.toLowerCase()}::${(track.artists ?? []).map((a) => a.name).join(', ').toLowerCase()}`];
    if (!meta?.manualMood && typeof meta?.manualEnergy !== 'number') continue;

    const energy =
      typeof meta.manualEnergy === 'number'
        ? Math.max(0, Math.min(100, Math.round(meta.manualEnergy * 10) / 10))
        : meta.manualMood === 'peak'
          ? 84
          : meta.manualMood === 'chill'
            ? 28
            : 54;
    if (key !== excludeKey) {
      calibrated.push({ track, energy, key });
    }
  }

  let lower: CalibratedAnchorItem | null = null;
  let upper: CalibratedAnchorItem | null = null;
  for (const item of calibrated) {
    if (item.energy <= targetEnergy) {
      if (!lower || item.energy > lower.energy) lower = item;
    } else if (!upper || item.energy < upper.energy) {
      upper = item;
    }
  }

  return { lower, upper, totalManual: calibrated.length };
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
  type IndexedTrack = {
    track: SpotifyTrackItem;
    key: string;
    meta: TrackUserMeta | undefined;
    tags: string[];
    artists: string[];
    isManual: boolean;
    manualTarget: number | null;
    rawEnergyCache?: number;
  };

  const byKey = new Map<string, IndexedTrack>();
  const noteTargets = new Set<string>();
  const noteRefs = new Set<string>();
  let totalNotes = 0;

  for (const track of tracks) {
    if (!track?.uri) continue;
    const key = getTrackMetaKey(track);
    if (byKey.has(key)) continue;
    const meta = getTrackUserMetaFn(track, userMetaMap);
    const isManual = Boolean(meta?.manualMood || typeof meta?.manualEnergy === 'number');
    const manualTarget = isManual
      ? typeof meta?.manualEnergy === 'number'
        ? Math.max(0, Math.min(100, meta.manualEnergy))
        : meta?.manualMood === 'peak'
          ? 84
          : meta?.manualMood === 'chill'
            ? 28
            : 54
      : null;

    const rawTags = getTrackTags(track, artistGenresMap, meta);
    const normTags = Array.from(
      new Set(
        rawTags
          .filter((t) => !isNonMusicalIdentityTag(t))
          .map((t) => normalizeGenreName(t) || t.trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const artists = (track.artists ?? []).map((a) => a.name.trim().toLowerCase()).filter(Boolean);

    if (meta?.relativeMoodNotes && meta.relativeMoodNotes.length > 0) {
      noteTargets.add(key);
      totalNotes += meta.relativeMoodNotes.length;
      for (const note of meta.relativeMoodNotes) {
        if (note.refKey) noteRefs.add(note.refKey);
      }
    }

    byKey.set(key, {
      track,
      key,
      meta,
      tags: normTags,
      artists,
      isManual,
      manualTarget,
    });
  }

  const getRawEnergy = (item: IndexedTrack): number => {
    if (typeof item.rawEnergyCache === 'number') return item.rawEnergyCache;
    const rawTags = getTrackTags(item.track, artistGenresMap, item.meta);
    const raw = estimateTrackMood(item.track, rawTags, getSkipMetrics(item.track, historyStats), {
      audio: audioCache[getTrackAudioKeyFn(item.track)],
      skipCalibration: true,
    });
    item.rawEnergyCache = raw.energy;
    return raw.energy;
  };

  const samples: Array<{
    rawEnergy: number;
    diff: number;
    weight: number;
    tags: string[];
    artists: string[];
  }> = [];

  const anchoredEnergy = new Map<string, number>();

  for (const item of byKey.values()) {
    if (!item.isManual || item.manualTarget === null) continue;
    anchoredEnergy.set(item.key, item.manualTarget);
    const weight = typeof item.meta?.manualEnergy === 'number' ? 1.0 : 0.55;
    const rawEnergy = getRawEnergy(item);
    const diff = Math.max(-35, Math.min(35, item.manualTarget - rawEnergy));
    samples.push({
      rawEnergy,
      diff,
      weight,
      tags: item.tags,
      artists: item.artists,
    });
  }

  if (samples.length === 0 && totalNotes === 0) return null;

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

  // 3-pass transitive propagation from manual anchors through relativeMoodNotes
  const trackNoteAnchors: Record<string, TrackNoteAnchor> = {};
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const key of noteTargets) {
      const item = byKey.get(key);
      if (!item || item.isManual || anchoredEnergy.has(key)) continue;
      const notes = item.meta?.relativeMoodNotes ?? [];
      const anchoredHits: Array<{ energy: number; refName: string; delta: number; reason?: string | null }> = [];
      for (const n of notes) {
        if (n.refKey === key) continue;
        const refVal = anchoredEnergy.get(n.refKey);
        if (typeof refVal === 'number') {
          anchoredHits.push({
            energy: Math.max(0, Math.min(100, refVal + n.delta)),
            refName: n.refName,
            delta: n.delta,
            reason: n.reason,
          });
        }
      }
      if (anchoredHits.length > 0) {
        const avgTarget =
          Math.round((anchoredHits.reduce((a, b) => a + b.energy, 0) / anchoredHits.length) * 10) / 10;
        const latest = anchoredHits[anchoredHits.length - 1];
        anchoredEnergy.set(key, avgTarget);
        trackNoteAnchors[key] = {
          targetEnergy: avgTarget,
          refName: latest.refName,
          delta: latest.delta,
          propagated: true,
          reason: latest.reason ?? null,
        };
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Soft pairwise anchors + pairwise learning for notes referencing uncalibrated tracks
  const addPairBias = (item: IndexedTrack, bias: number, w: number) => {
    for (const tag of item.tags) {
      const prev = tagAcc.get(tag) ?? { sum: 0, weight: 0, count: 0 };
      prev.sum += bias * w;
      prev.weight += w;
      prev.count += 1;
      tagAcc.set(tag, prev);
    }
    for (const artist of item.artists) {
      const prev = artistAcc.get(artist) ?? { sum: 0, weight: 0 };
      prev.sum += bias * w;
      prev.weight += w;
      artistAcc.set(artist, prev);
    }
  };

  for (const key of noteTargets) {
    const item = byKey.get(key);
    if (!item || item.isManual) continue;
    const notes = item.meta?.relativeMoodNotes ?? [];
    if (notes.length === 0) continue;

    const rawT = getRawEnergy(item);
    if (!trackNoteAnchors[key]) {
      const softVals: Array<{ energy: number; refName: string; delta: number; reason?: string | null }> = [];
      for (const n of notes) {
        if (n.refKey === key) continue;
        const refItem = byKey.get(n.refKey);
        if (!refItem) continue;
        const rawRef = getRawEnergy(refItem);
        const soft = Math.max(0, Math.min(100, rawT * 0.4 + Math.max(0, Math.min(100, rawRef + n.delta)) * 0.6));
        softVals.push({ energy: soft, refName: n.refName, delta: n.delta, reason: n.reason });
      }
      if (softVals.length > 0) {
        const avgSoft = Math.round((softVals.reduce((a, b) => a + b.energy, 0) / softVals.length) * 10) / 10;
        const latest = softVals[softVals.length - 1];
        trackNoteAnchors[key] = {
          targetEnergy: avgSoft,
          refName: latest.refName,
          delta: latest.delta,
          propagated: false,
          reason: latest.reason ?? null,
        };
      }
    }

    // Feed pairwise residuals into global tag/artist learning
    for (const n of notes) {
      if (n.refKey === key) continue;
      const refItem = byKey.get(n.refKey);
      if (!refItem) continue;
      const rawRef = getRawEnergy(refItem);
      const actualRawDiff = rawT - rawRef;
      const pairResidual = Math.max(-20, Math.min(20, (n.delta - actualRawDiff) * 0.5));
      if (Math.abs(pairResidual) >= 1) {
        addPairBias(item, pairResidual, 0.65);
        addPairBias(refItem, -pairResidual, 0.65);
      }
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
    noteCount: totalNotes,
    globalShift,
    lowBandShift,
    midBandShift,
    highBandShift,
    tagShifts,
    artistShifts,
    trackNoteAnchors,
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
