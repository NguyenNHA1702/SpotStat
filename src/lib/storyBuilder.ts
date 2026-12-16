import type { SpotifyTrackItem } from '../types/recap';
import type { AudioAnalysisEntry, TrackEnergyShape } from '../types/spotify';
import { getTrackAudioKey } from './audioWaveform';
import {
  getCanonicalDef,
  getGenreParents,
  isNonMusicalIdentityTag,
  normalizeGenreName,
} from './genreOntology';
import { getTrackTags, type AnalyzedMixTrack } from './mixAnalysis';
import {
  getTrackUserMeta,
  type StoryEmotion,
  type StoryRole,
  type TrackUserMeta,
} from './userTrackMeta';

export type { StoryEmotion, StoryRole, TrackEnergyShape };

export type ClimaxArc = 'rising' | 'relentless' | 'fading' | 'double_peak' | 'slow_burn';
export type StoryEnding = 'happy' | 'sad' | 'bittersweet' | 'healing' | 'cliffhanger';
export type TransitionStyle = 'smooth' | 'dramatic';
export type ActRatioPreset = 'classic' | 'slow_burn' | 'fast_hook';
export type TierPreference = 'all' | 'prefer_sa' | 'only_sa';
export type StoryCohesion = 'tight' | 'balanced' | 'diverse';

export interface StoryBlueprint {
  climaxArc: ClimaxArc;
  preferredTrackShape: 'any' | TrackEnergyShape;
  coreEmotions: StoryEmotion[];
  act1Emotions?: StoryEmotion[] | null;
  ending: StoryEnding;
  transitionStyle: TransitionStyle;
  cohesion?: StoryCohesion;
  trackCount: number;
  actRatio: ActRatioPreset;
  tierPref: TierPreference;
  avoidRepeatArtist: boolean;
  preferLowSkip: boolean;
}

export interface StorySlotSpec {
  index: number;
  act: 1 | 2 | 3;
  role: StoryRole;
  beatLabel: string;
  targetEnergy: number;
  targetValence: number;
  targetEmotions: StoryEmotion[];
  desiredShape: 'any' | TrackEnergyShape;
  isActBoundary: boolean;
}

export interface StorySlotState {
  id: string;
  trackUri: string | null;
  locked: boolean;
}

export interface InferredStoryProfile {
  emotions: Record<StoryEmotion, number>;
  topEmotions: StoryEmotion[];
  energyShape: TrackEnergyShape;
}

export interface ScoredStoryCandidate {
  item: AnalyzedMixTrack;
  matchPct: number;
  rawScore: number;
  reasons: string[];
  profile: InferredStoryProfile;
  breakdown: {
    energyPct: number;
    emotionPct: number;
    transitionPct: number;
  };
}

export const ALL_STORY_EMOTIONS: StoryEmotion[] = [
  'angry',
  'sad',
  'nostalgic',
  'heroic',
  'uplifting',
  'dark',
  'romantic',
  'mysterious',
  'playful',
];

export const STORY_EMOTION_OPTIONS: Array<{
  id: StoryEmotion;
  icon: string;
  label: string;
  shortLabel: string;
  desc: string;
  chipCls: string;
}> = [
  {
    id: 'angry',
    icon: '🔥',
    label: 'Giận dữ / Chiến đấu',
    shortLabel: 'Giận dữ',
    desc: 'Gắt, phản kháng, bùng nổ',
    chipCls: 'bg-rose-500/20 border-rose-400/50 text-rose-200',
  },
  {
    id: 'sad',
    icon: '😢',
    label: 'Buồn / Tan vỡ',
    shortLabel: 'Buồn',
    desc: 'Lắng sâu, suy tư, da diết',
    chipCls: 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200',
  },
  {
    id: 'nostalgic',
    icon: '✨',
    label: 'Hoài niệm / Mơ màng',
    shortLabel: 'Hoài niệm',
    desc: 'Ký ức, êm dịu, man mác',
    chipCls: 'bg-purple-500/20 border-purple-400/50 text-purple-200',
  },
  {
    id: 'heroic',
    icon: '⚡',
    label: 'Hào hùng / Bứt phá',
    shortLabel: 'Hào hùng',
    desc: 'Sử thi, cao trào, vượt giới hạn',
    chipCls: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
  },
  {
    id: 'uplifting',
    icon: '☀️',
    label: 'Tươi sáng / Hy vọng',
    shortLabel: 'Tươi sáng',
    desc: 'Ấm áp, tích cực, rạng rỡ',
    chipCls: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200',
  },
  {
    id: 'dark',
    icon: '🌑',
    label: 'U ám / Căng thẳng',
    shortLabel: 'U ám',
    desc: 'Nặng nề, đêm tối, áp lực',
    chipCls: 'bg-zinc-600/30 border-zinc-400/50 text-zinc-200',
  },
  {
    id: 'romantic',
    icon: '💖',
    label: 'Lãng mạn / Tình yêu',
    shortLabel: 'Lãng mạn',
    desc: 'Ngọt ngào, rung động, tình cảm',
    chipCls: 'bg-pink-500/20 border-pink-400/50 text-pink-200',
  },
  {
    id: 'mysterious',
    icon: '🕵️',
    label: 'Hồi hộp / Bí ẩn',
    shortLabel: 'Bí ẩn',
    desc: 'Huyền bí, lôi cuốn, dồn nén',
    chipCls: 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200',
  },
  {
    id: 'playful',
    icon: '😄',
    label: 'Cười / Vui nhộn',
    shortLabel: 'Vui nhộn',
    desc: 'Bắt tai, nhí nhảnh, giàu năng lượng vui',
    chipCls: 'bg-yellow-500/20 border-yellow-400/50 text-yellow-200',
  },
];

export const CLIMAX_ARC_OPTIONS: Array<{
  id: ClimaxArc;
  label: string;
  desc: string;
}> = [
  { id: 'rising', label: 'Mạnh dần lên đỉnh', desc: 'Mở vừa -> dồn cao trào cuối Act 2 -> hạ dư âm' },
  { id: 'relentless', label: 'Mạnh cả bài / Xuyên suốt', desc: 'Áp lực cao liên tục, chỉ thở nhẹ ở giữa' },
  { id: 'fading', label: 'Nhẹ dần / Hạ nhiệt', desc: 'Bắt đầu cháy/căng rồi lắng dịu qua từng Hồi' },
  { id: 'double_peak', label: '2 Đỉnh & Cú ngoặt', desc: 'Lên cao sớm -> hẫng sâu giữa Act 2 -> nổ lớn hơn' },
  { id: 'slow_burn', label: 'Đốt chậm rồi vỡ òa', desc: 'Nén sâu suốt Act 1-2 rồi bùng vỡ giải tỏa cuối truyện' },
];

export const TRACK_SHAPE_OPTIONS: Array<{
  id: 'any' | TrackEnergyShape;
  label: string;
  shortLabel: string;
}> = [
  { id: 'any', label: 'Tự do theo ngữ cảnh', shortLabel: 'Tự do' },
  { id: 'steady', label: 'Mạnh/ổn định cả bài', shortLabel: 'Đều' },
  { id: 'rising', label: 'Mạnh dần (Build-up)', shortLabel: 'Mạnh dần' },
  { id: 'falling', label: 'Nhẹ dần (Fade-out)', shortLabel: 'Nhẹ dần' },
  { id: 'drop', label: 'Có Drop / Nổ mạnh', shortLabel: 'Có Drop' },
];

export const ENDING_OPTIONS: Array<{
  id: StoryEnding;
  icon: string;
  label: string;
  desc: string;
}> = [
  { id: 'happy', icon: '🌅', label: 'Happy Ending', desc: 'Sáng bừng, ấm áp, trọn vẹn' },
  { id: 'sad', icon: '🌧️', label: 'Sad / Tragic', desc: 'Lắng sâu, day dứt, buông lơi' },
  { id: 'bittersweet', icon: '🍂', label: 'Bittersweet', desc: 'Man mác buồn nhưng thanh thản' },
  { id: 'healing', icon: '🌌', label: 'Healing / Giải tỏa', desc: 'Dịu vết thương, nhẹ nhõm cuối chặng' },
  { id: 'cliffhanger', icon: '🔥', label: 'Cliffhanger / Encore', desc: 'Kết mở căng tràn dư chấn cao trào' },
];

export const ACT_RATIO_OPTIONS: Array<{
  id: ActRatioPreset;
  label: string;
  ratios: [number, number, number];
}> = [
  { id: 'classic', label: 'Chuẩn 25 / 50 / 25', ratios: [0.25, 0.5, 0.25] },
  { id: 'slow_burn', label: 'Đốt chậm 35 / 45 / 20', ratios: [0.35, 0.45, 0.2] },
  { id: 'fast_hook', label: 'Vào nhanh 15 / 65 / 20', ratios: [0.15, 0.65, 0.2] },
];

export const DEFAULT_STORY_BLUEPRINT: StoryBlueprint = {
  climaxArc: 'rising',
  preferredTrackShape: 'any',
  coreEmotions: ['heroic'],
  act1Emotions: null,
  ending: 'happy',
  transitionStyle: 'smooth',
  cohesion: 'balanced',
  trackCount: 12,
  actRatio: 'classic',
  tierPref: 'prefer_sa',
  avoidRepeatArtist: true,
  preferLowSkip: true,
};

const EMOTION_TARGET_VALENCE: Record<StoryEmotion, number> = {
  uplifting: 84,
  playful: 82,
  romantic: 68,
  heroic: 58,
  nostalgic: 42,
  mysterious: 32,
  sad: 24,
  angry: 20,
  dark: 16,
};

function computeTargetValence(emotions: StoryEmotion[]): number {
  if (!emotions || emotions.length === 0) return 54;
  const sum = emotions.reduce((acc, e) => acc + (EMOTION_TARGET_VALENCE[e] ?? 50), 0);
  return clamp100(sum / emotions.length);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v * 10) / 10));
}

export const STORY_ROLE_OPTIONS: Array<{
  id: StoryRole;
  icon: string;
  label: string;
  shortLabel: string;
  desc: string;
  chipCls: string;
}> = [
  {
    id: 'opener',
    icon: '🎬',
    label: 'Mở màn',
    shortLabel: 'Mở màn',
    desc: 'Vào truyện, giới thiệu bối cảnh',
    chipCls: 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200',
  },
  {
    id: 'buildup',
    icon: '📈',
    label: 'Dẫn / Leo thang',
    shortLabel: 'Leo thang',
    desc: 'Đẩy nhịp, phát triển cốt truyện',
    chipCls: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200',
  },
  {
    id: 'climax',
    icon: '⚡',
    label: 'Đỉnh cao trào',
    shortLabel: 'Cao trào',
    desc: 'Bùng nổ mạnh nhất / chiến đấu',
    chipCls: 'bg-rose-500/20 border-rose-400/50 text-rose-200',
  },
  {
    id: 'dip',
    icon: '🌙',
    label: 'Điểm trầm / Ngoặt',
    shortLabel: 'Điểm trầm',
    desc: 'Khoảng lặng, cú ngoặt hoặc hạ nhịp',
    chipCls: 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200',
  },
  {
    id: 'ending',
    icon: '🌅',
    label: 'Kết truyện / Ending',
    shortLabel: 'Ending',
    desc: 'Hạ màn, dư âm khép lại',
    chipCls: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
  },
];

export function getStoryRoleMeta(role: StoryRole) {
  return STORY_ROLE_OPTIONS.find((r) => r.id === role) ?? STORY_ROLE_OPTIONS[0];
}

export function getEmotionMeta(id: StoryEmotion) {
  return STORY_EMOTION_OPTIONS.find((e) => e.id === id) ?? STORY_EMOTION_OPTIONS[0];
}

export function suggestStoryPlaylistName(bp: StoryBlueprint): string {
  const emoStr =
    bp.coreEmotions.length > 0
      ? bp.coreEmotions.map((e) => getEmotionMeta(e).shortLabel).join(' & ')
      : '3 Hồi';
  const endMeta = ENDING_OPTIONS.find((x) => x.id === bp.ending) ?? ENDING_OPTIONS[0];
  return `3-Act: ${emoStr} → ${endMeta.label} (${bp.trackCount} bài)`;
}

function computeActCounts(total: number, ratioId: ActRatioPreset): [number, number, number] {
  const n = Math.max(3, Math.round(total));
  const preset = ACT_RATIO_OPTIONS.find((r) => r.id === ratioId) ?? ACT_RATIO_OPTIONS[0];
  const [r1, r2] = preset.ratios;
  let a1 = Math.max(1, Math.round(n * r1));
  let a2 = Math.max(1, Math.round(n * r2));
  let a3 = Math.max(1, n - a1 - a2);
  while (a1 + a2 + a3 > n) {
    if (a2 >= a1 && a2 >= a3 && a2 > 1) a2--;
    else if (a1 > 1) a1--;
    else a3--;
  }
  while (a1 + a2 + a3 < n) a2++;
  return [a1, a2, a3];
}

const ENDING_EMOTIONS: Record<StoryEnding, StoryEmotion[]> = {
  happy: ['uplifting', 'playful', 'romantic'],
  sad: ['sad', 'nostalgic', 'dark'],
  bittersweet: ['nostalgic', 'sad', 'romantic'],
  healing: ['uplifting', 'nostalgic', 'romantic'],
  cliffhanger: ['heroic', 'mysterious', 'angry'],
};

/**
 * Generates per-slot energy targets, story beat labels, and emotion profiles across Act I -> III.
 */
export function buildStorySlotSpecs(blueprint: StoryBlueprint): StorySlotSpec[] {
  const n = Math.max(3, Math.round(blueprint.trackCount));
  const [a1Count, a2Count, a3Count] = computeActCounts(n, blueprint.actRatio);
  const core: StoryEmotion[] =
    blueprint.coreEmotions.length > 0 ? blueprint.coreEmotions : ['heroic'];

  const specs: StorySlotSpec[] = [];

  for (let i = 0; i < n; i++) {
    const t = n <= 1 ? 0.5 : i / (n - 1);
    const act: 1 | 2 | 3 = i < a1Count ? 1 : i < a1Count + a2Count ? 2 : 3;
    const isActBoundary = i === a1Count || i === a1Count + a2Count;
    const actLocal =
      act === 1
        ? (i + 0.5) / a1Count
        : act === 2
          ? (i - a1Count + 0.5) / a2Count
          : (i - a1Count - a2Count + 0.5) / a3Count;

    let baseEnergy = 55;
    switch (blueprint.climaxArc) {
      case 'rising': {
        if (act === 1) baseEnergy = 34 + actLocal * 22;
        else if (act === 2) {
          baseEnergy =
            actLocal < 0.5
              ? 56 + actLocal * 36
              : actLocal < 0.68
                ? 74 - (actLocal - 0.5) * 45
                : 66 + ((actLocal - 0.68) / 0.32) * 26;
        } else {
          baseEnergy = 78 - actLocal * 42;
        }
        break;
      }
      case 'relentless': {
        if (act === 1) baseEnergy = 76 + actLocal * 12;
        else if (act === 2) baseEnergy = actLocal > 0.42 && actLocal < 0.58 ? 72 : 86 + Math.sin(actLocal * Math.PI) * 8;
        else baseEnergy = 84 - actLocal * 16;
        break;
      }
      case 'fading': {
        baseEnergy = 88 - t * 62;
        break;
      }
      case 'double_peak': {
        if (act === 1) baseEnergy = 44 + actLocal * 32;
        else if (act === 2) {
          if (actLocal < 0.3) baseEnergy = 78 + actLocal * 20;
          else if (actLocal < 0.58) baseEnergy = 84 - ((actLocal - 0.3) / 0.28) * 38;
          else baseEnergy = 48 + ((actLocal - 0.58) / 0.42) * 46;
        } else {
          baseEnergy = 76 - actLocal * 40;
        }
        break;
      }
      case 'slow_burn': {
        if (act === 1) baseEnergy = 26 + actLocal * 16;
        else if (act === 2) {
          baseEnergy =
            actLocal < 0.6
              ? 40 + actLocal * 28
              : 58 + ((actLocal - 0.6) / 0.4) * 36;
        } else {
          baseEnergy = 86 - actLocal * 36;
        }
        break;
      }
    }

    // Act 3 energy nuance based on Ending type
    if (act === 3) {
      const endWeight = 0.35 + actLocal * 0.45;
      let endAnchor = 50;
      if (blueprint.ending === 'happy') endAnchor = 60;
      else if (blueprint.ending === 'sad') endAnchor = 24;
      else if (blueprint.ending === 'bittersweet') endAnchor = 38;
      else if (blueprint.ending === 'healing') endAnchor = 44;
      else if (blueprint.ending === 'cliffhanger') endAnchor = 82;
      baseEnergy = baseEnergy * (1 - endWeight) + endAnchor * endWeight;
    }

    let targetEmotions: StoryEmotion[];
    if (act === 1) {
      targetEmotions =
        blueprint.act1Emotions && blueprint.act1Emotions.length > 0
          ? [...blueprint.act1Emotions]
          : [...core];
    } else if (act === 2) {
      targetEmotions = [...core];
    } else {
      const endEmos = ENDING_EMOTIONS[blueprint.ending] ?? ['uplifting'];
      targetEmotions = actLocal >= 0.45 ? endEmos : Array.from(new Set([endEmos[0], ...core]));
    }
    const targetValence = computeTargetValence(targetEmotions);

    let desiredShape: 'any' | TrackEnergyShape = blueprint.preferredTrackShape;
    if (desiredShape === 'any') {
      if (act === 1 && blueprint.climaxArc === 'rising') desiredShape = 'rising';
      else if (act === 2 && actLocal >= 0.65 && blueprint.climaxArc !== 'fading') desiredShape = 'drop';
      else if (act === 3 && (blueprint.ending === 'sad' || blueprint.ending === 'healing')) {
        desiredShape = 'falling';
      }
    }

    let beatLabel = '';
    let role: StoryRole = 'buildup';
    if (act === 1) {
      if (i === 0) {
        beatLabel = 'Mở màn';
        role = 'opener';
      } else {
        beatLabel = actLocal > 0.65 ? 'Chuyển biến' : 'Dẫn nhập';
        role = 'buildup';
      }
    } else if (act === 2) {
      if (
        (blueprint.climaxArc === 'double_peak' && actLocal >= 0.32 && actLocal <= 0.6) ||
        (blueprint.climaxArc === 'rising' && actLocal >= 0.5 && actLocal < 0.68)
      ) {
        beatLabel = 'Khoảng lặng / Ngoặt';
        role = 'dip';
      } else if (actLocal >= 0.72 || baseEnergy >= 78) {
        beatLabel = 'Đỉnh cao trào';
        role = 'climax';
      } else {
        beatLabel = 'Leo thang';
        role = 'buildup';
      }
    } else {
      if (i === n - 1 || actLocal >= 0.5) {
        beatLabel = i === n - 1 ? 'Cái kết' : 'Hạ màn / Dư âm';
        role = 'ending';
      } else {
        beatLabel = 'Hạ màn / Dư âm';
        role = 'dip';
      }
    }

    specs.push({
      index: i,
      act,
      role,
      beatLabel,
      targetEnergy: clamp100(baseEnergy),
      targetValence,
      targetEmotions,
      desiredShape,
      isActBoundary,
    });
  }

  return specs;
}

const GENRE_EMOTION_PRIORS: Array<{
  match: (g: string) => boolean;
  weights: Partial<Record<StoryEmotion, number>>;
}> = [
  {
    match: (g) => /(metal|deathcore|hardcore|phonk|punk|rage|breakcore|screamo)/.test(g),
    weights: { angry: 0.75, dark: 0.65, heroic: 0.5 },
  },
  {
    match: (g) => /(rock|j-rock|visual kei|hard rock|alternative rock)/.test(g),
    weights: { heroic: 0.65, angry: 0.5, dark: 0.35 },
  },
  {
    match: (g) => /(edm|dubstep|drum and bass|dnb|trance|hardstyle|techno|nightcore)/.test(g),
    weights: { heroic: 0.7, uplifting: 0.5, playful: 0.35 },
  },
  {
    match: (g) => /(ballad|acoustic|piano|classical|orchestral)/.test(g),
    weights: { sad: 0.65, nostalgic: 0.6, romantic: 0.5 },
  },
  {
    match: (g) => /(lo-fi|lofi|ambient|chill|dream pop|shoegaze|city pop)/.test(g),
    weights: { nostalgic: 0.75, mysterious: 0.45, romantic: 0.45, sad: 0.35 },
  },
  {
    match: (g) => /(r&b|soul|neo-soul|bossa nova|jazz)/.test(g),
    weights: { romantic: 0.72, nostalgic: 0.5, sad: 0.35 },
  },
  {
    match: (g) => /(indie|vietnamese indie|indie pop|folk)/.test(g),
    weights: { nostalgic: 0.65, romantic: 0.48, sad: 0.45 },
  },
  {
    match: (g) => /(anime|vocaloid)/.test(g),
    weights: { heroic: 0.6, uplifting: 0.45, playful: 0.4, mysterious: 0.3 },
  },
  {
    match: (g) => /(funk|disco|k-pop|hyperpop|future bass|dance-pop|synthpop|electro swing)/.test(g),
    weights: { playful: 0.7, uplifting: 0.65, romantic: 0.35 },
  },
  {
    match: (g) => /(dark pop|synthwave|trap|hip-hop|rap)/.test(g),
    weights: { dark: 0.62, mysterious: 0.58, angry: 0.35 },
  },
];

const KEYWORD_EMOTION_CUES: Array<{ emotion: StoryEmotion; re: RegExp }> = [
  {
    emotion: 'romantic',
    re: /\b(love|lover|kiss|heart|romance|darling|sweet|crush|marry|together|yêu|thương|tim|nhớ em|hẹn|tình|koi|ai|suki)\b/i,
  },
  {
    emotion: 'mysterious',
    re: /\b(mystery|secret|shadow|ghost|whisper|night|midnight|labyrinth|phantom|stranger|darkness|bí mật|bóng đêm|ảo|huyền|kuro|yami|kage)\b/i,
  },
  {
    emotion: 'playful',
    re: /\b(happy|party|dance|fun|smile|laugh|joy|sunshine|summer|bounce|sugar|cười|vui|nhảy|nắng|natsu|warau)\b/i,
  },
  {
    emotion: 'angry',
    re: /\b(angry|rage|hate|kill|war|fight|burn|break|venom|rebel|monster|blood|fury|giận|chiến|phá|đốt|hận)\b/i,
  },
  {
    emotion: 'sad',
    re: /\b(sad|cry|tears|goodbye|alone|lonely|broken|rain|hurt|miss you|sorry|pain|buồn|khóc|mưa|chia tay|cô đơn|đau|namida|sayonara)\b/i,
  },
  {
    emotion: 'nostalgic',
    re: /\b(memory|memories|dream|yesterday|youth|autumn|retro|nostalgia|ky ức|kỷ niệm|mơ|xưa|thu|yume|natsukashii)\b/i,
  },
  {
    emotion: 'heroic',
    re: /\b(hero|rise|legend|victory|overdrive|blaze|storm|infinity|sky|wings|fly|chinh phục|bứt phá|bão|hikari)\b/i,
  },
  {
    emotion: 'uplifting',
    re: /\b(hope|shine|light|bright|rainbow|morning|alive|free|bloom|hy vọng|sáng|bình minh|tự do)\b/i,
  },
  {
    emotion: 'dark',
    re: /\b(abyss|void|doom|demon|nightmare|dead|bleed|curse|fear|tối|vực|ác mộng|ma)\b/i,
  },
];

export interface EmotionCalibrationProfile {
  sampleCount: number;
  artistEmotions: Record<string, Partial<Record<StoryEmotion, number>>>;
  genreEmotions: Record<string, Partial<Record<StoryEmotion, number>>>;
}

let activeEmotionCalibration: EmotionCalibrationProfile | null = null;

export function setActiveEmotionCalibration(profile: EmotionCalibrationProfile | null): void {
  activeEmotionCalibration = profile;
}

export function getActiveEmotionCalibration(): EmotionCalibrationProfile | null {
  return activeEmotionCalibration;
}

/**
 * Learns personal emotion priors per artist & musical genre from user-labeled track emotions.
 */
export function buildEmotionCalibrationProfile(
  tracks: SpotifyTrackItem[],
  artistGenresMap: Record<string, string[]>,
  userMetaMap: Record<string, TrackUserMeta>
): EmotionCalibrationProfile | null {
  const artistCounts = new Map<string, { total: number; counts: Partial<Record<StoryEmotion, number>> }>();
  const genreCounts = new Map<string, { total: number; counts: Partial<Record<StoryEmotion, number>> }>();
  const seen = new Set<string>();
  let sampleCount = 0;

  for (const track of tracks) {
    if (!track?.uri || seen.has(track.uri)) continue;
    seen.add(track.uri);
    const meta = getTrackUserMeta(track, userMetaMap);
    const emos = meta?.emotions;
    if (!emos || emos.length === 0) continue;
    sampleCount += 1;

    for (const a of track.artists ?? []) {
      const k = a.name.trim().toLowerCase();
      if (!k) continue;
      const entry = artistCounts.get(k) ?? { total: 0, counts: {} };
      entry.total += 1;
      for (const emo of emos) {
        entry.counts[emo] = (entry.counts[emo] ?? 0) + 1;
      }
      artistCounts.set(k, entry);
    }

    const tags = getTrackTags(track, artistGenresMap, meta);
    const normTags = Array.from(
      new Set(
        tags
          .filter((t) => !isNonMusicalIdentityTag(t))
          .map((t) => normalizeGenreName(t) || t.trim().toLowerCase())
          .filter(Boolean)
      )
    );
    for (const tag of normTags) {
      const entry = genreCounts.get(tag) ?? { total: 0, counts: {} };
      entry.total += 1;
      for (const emo of emos) {
        entry.counts[emo] = (entry.counts[emo] ?? 0) + 1;
      }
      genreCounts.set(tag, entry);
    }
  }

  if (sampleCount === 0) return null;

  const artistEmotions: Record<string, Partial<Record<StoryEmotion, number>>> = {};
  for (const [artist, { total, counts }] of artistCounts.entries()) {
    if (total < 1) continue;
    const weights: Partial<Record<StoryEmotion, number>> = {};
    for (const [emo, hits] of Object.entries(counts) as Array<[StoryEmotion, number]>) {
      const w = hits / (total + 1.5);
      if (w >= 0.12) weights[emo] = Math.round(w * 1000) / 1000;
    }
    if (Object.keys(weights).length > 0) artistEmotions[artist] = weights;
  }

  const genreEmotions: Record<string, Partial<Record<StoryEmotion, number>>> = {};
  for (const [genre, { total, counts }] of genreCounts.entries()) {
    if (total < 2) continue;
    const weights: Partial<Record<StoryEmotion, number>> = {};
    for (const [emo, hits] of Object.entries(counts) as Array<[StoryEmotion, number]>) {
      const w = hits / (total + 3);
      if (w >= 0.12) weights[emo] = Math.round(w * 1000) / 1000;
    }
    if (Object.keys(weights).length > 0) genreEmotions[genre] = weights;
  }

  return { sampleCount, artistEmotions, genreEmotions };
}

/**
 * Estimates a track's emotional vector + contour shape from user labels, audio metrics, genres & title cues.
 */
export function inferTrackStoryProfile(
  item: AnalyzedMixTrack,
  userMeta?: TrackUserMeta,
  audio?: AudioAnalysisEntry
): InferredStoryProfile {
  const scores: Record<StoryEmotion, number> = {
    angry: 0.12,
    sad: 0.12,
    nostalgic: 0.15,
    heroic: 0.14,
    uplifting: 0.15,
    dark: 0.12,
    romantic: 0.14,
    mysterious: 0.13,
    playful: 0.12,
  };

  const energy = item.mood.energy;
  const valence = item.mood.valence;
  const bpm = item.mood.bpm ?? audio?.bpm ?? null;
  const zcr = audio?.zcr ?? null;
  const crestDb = audio?.crestDb ?? null;
  const onsetRate = audio?.onsetRate ?? null;
  const bassRatio = audio?.bassRatio ?? null;

  // 1) Acoustic energy, 2D valence, tempo & DSP v2 signals
  if (energy >= 74) {
    scores.heroic += 0.32;
    scores.angry += valence <= 48 ? 0.34 : 0.16;
    scores.playful += zcr !== null && zcr >= 0.08 && valence >= 58 ? 0.18 : 0.05;
    scores.dark += valence <= 44 ? 0.24 : 0.06;
  } else if (energy >= 52) {
    scores.uplifting += valence >= 54 ? 0.32 : 0.14;
    scores.playful += valence >= 58 ? 0.28 : 0.12;
    scores.romantic += 0.18;
  } else {
    scores.sad += valence <= 48 ? 0.34 : 0.16;
    scores.nostalgic += 0.32;
    scores.romantic += valence >= 52 ? 0.26 : 0.16;
  }

  // Direct 2D valence shaping so bright & dark emotions never bleed into each other
  if (valence >= 66) {
    scores.uplifting += 0.24;
    scores.playful += 0.2;
    scores.romantic += 0.12;
    scores.dark *= 0.55;
    scores.angry *= 0.62;
    scores.sad *= 0.65;
  } else if (valence <= 34) {
    scores.dark += 0.26;
    scores.sad += energy < 60 ? 0.22 : 0.06;
    scores.angry += energy >= 60 ? 0.24 : 0.06;
    scores.uplifting *= 0.52;
    scores.playful *= 0.48;
  }

  if (typeof bpm === 'number') {
    if (bpm >= 145) {
      scores.heroic += 0.15;
      scores.angry += valence <= 50 ? 0.16 : 0.06;
    } else if (bpm >= 115 && bpm <= 134 && energy >= 52) {
      scores.playful += valence >= 52 ? 0.18 : 0.08;
      scores.uplifting += valence >= 52 ? 0.16 : 0.08;
    } else if (bpm <= 92) {
      scores.sad += valence <= 52 ? 0.18 : 0.08;
      scores.nostalgic += 0.16;
      scores.romantic += 0.12;
    }
  }

  if (typeof crestDb === 'number' && crestDb <= 8.0 && energy >= 66 && valence <= 54) {
    scores.angry += 0.14;
    scores.dark += 0.12;
  }
  if (typeof onsetRate === 'number') {
    if (onsetRate >= 4.2 && energy >= 64) {
      scores.heroic += 0.14;
      scores.angry += valence <= 52 ? 0.16 : 0.05;
    } else if (onsetRate <= 1.5 && energy <= 48) {
      scores.sad += 0.12;
      scores.nostalgic += 0.12;
    }
  }
  if (typeof bassRatio === 'number' && bassRatio >= 0.42 && energy >= 62 && valence <= 56) {
    scores.dark += 0.12;
    scores.angry += 0.1;
  }

  // 2) Genre priors (skip non-musical identity tags)
  for (const rawTag of item.mood.tags) {
    if (isNonMusicalIdentityTag(rawTag)) continue;
    const g = normalizeGenreName(rawTag) || rawTag.toLowerCase();
    for (const rule of GENRE_EMOTION_PRIORS) {
      if (rule.match(g)) {
        for (const [emo, w] of Object.entries(rule.weights) as Array<[StoryEmotion, number]>) {
          scores[emo] += w * 0.65;
        }
      }
    }
    const canon = getCanonicalDef(g);
    if (canon && canon.typicalEnergy <= 35) {
      scores.sad += 0.12;
      scores.nostalgic += 0.12;
    }
  }

  // 3) Lightweight title & album keyword signals
  const haystack = `${item.track.name} ${item.track.album?.name ?? ''}`;
  for (const cue of KEYWORD_EMOTION_CUES) {
    if (cue.re.test(haystack)) {
      scores[cue.emotion] += 0.35;
    }
  }

  // 4) Personal Emotion Calibration (Artist + Genre priors learned from labeled tracks)
  const explicitEmotions = userMeta?.emotions ?? [];
  if (explicitEmotions.length === 0 && activeEmotionCalibration && activeEmotionCalibration.sampleCount > 0) {
    for (const a of item.track.artists ?? []) {
      const k = a.name.trim().toLowerCase();
      const artistW = activeEmotionCalibration.artistEmotions[k];
      if (!artistW) continue;
      for (const [emo, w] of Object.entries(artistW) as Array<[StoryEmotion, number]>) {
        scores[emo] += w * 0.58;
      }
    }

    let matchedGenreCount = 0;
    const genreAccum: Partial<Record<StoryEmotion, number>> = {};
    for (const rawTag of item.mood.tags) {
      if (isNonMusicalIdentityTag(rawTag)) continue;
      const g = normalizeGenreName(rawTag) || rawTag.toLowerCase();
      const gw = activeEmotionCalibration.genreEmotions[g];
      if (!gw) continue;
      matchedGenreCount += 1;
      for (const [emo, w] of Object.entries(gw) as Array<[StoryEmotion, number]>) {
        genreAccum[emo] = (genreAccum[emo] ?? 0) + w;
      }
    }
    if (matchedGenreCount > 0) {
      for (const [emo, sumW] of Object.entries(genreAccum) as Array<[StoryEmotion, number]>) {
        scores[emo] += (sumW / matchedGenreCount) * 0.36;
      }
    }
  }

  // 5) User-assigned Story Emotions override / strongly dominate
  if (explicitEmotions.length > 0) {
    for (const emo of ALL_STORY_EMOTIONS) {
      scores[emo] *= 0.45;
    }
    for (const emo of explicitEmotions) {
      scores[emo] = 1.0;
    }
  }

  for (const emo of ALL_STORY_EMOTIONS) {
    scores[emo] = clamp01(scores[emo]);
  }

  const topEmotions = [...ALL_STORY_EMOTIONS]
    .filter((emo) => scores[emo] >= 0.35)
    .sort((a, b) => scores[b] - scores[a])
    .slice(0, 2);

  const energyShape: TrackEnergyShape =
    userMeta?.energyShape ?? audio?.energyShape ?? 'steady';

  return { emotions: scores, topEmotions, energyShape };
}

function isTrackTierAllowed(userMeta: TrackUserMeta | undefined, pref: TierPreference): boolean {
  if (pref !== 'only_sa') return true;
  const tier = userMeta?.tier;
  return tier === 'S' || tier === 'A';
}

function samePrimaryArtist(a?: AnalyzedMixTrack | null, b?: AnalyzedMixTrack | null): boolean {
  if (!a || !b) return false;
  const n1 = a.track.artists?.[0]?.name?.trim().toLowerCase();
  const n2 = b.track.artists?.[0]?.name?.trim().toLowerCase();
  return Boolean(n1 && n2 && n1 === n2);
}

function bpmClosenessScore(aBpm: number | null | undefined, bBpm: number | null | undefined): number {
  if (!aBpm || !bBpm) return 0.55;
  const candidates = [
    Math.abs(aBpm - bBpm),
    Math.abs(aBpm * 2 - bBpm),
    Math.abs(aBpm - bBpm * 2),
  ];
  const minDiff = Math.min(...candidates);
  return clamp01(1 - minDiff / 36);
}

function sharedGenreBonus(a: AnalyzedMixTrack, b: AnalyzedMixTrack): number {
  const aTags = a.mood.tags.filter((t) => !isNonMusicalIdentityTag(t));
  const bTags = new Set(b.mood.tags.filter((t) => !isNonMusicalIdentityTag(t)));
  if (aTags.some((t) => bTags.has(t))) return 1;

  // Family/parent match via genre ontology
  const aFamilies = new Set<string>();
  for (const t of aTags) {
    const norm = normalizeGenreName(t) || t.toLowerCase();
    for (const p of getGenreParents(norm)) aFamilies.add(p);
  }
  for (const t of bTags) {
    const norm = normalizeGenreName(t) || t.toLowerCase();
    if (aFamilies.has(norm)) return 0.65;
    for (const p of getGenreParents(norm)) {
      if (aFamilies.has(p)) return 0.65;
    }
  }
  return 0;
}

/**
 * Scores a candidate track for a target Story slot considering neighboring tracks, valence contradiction veto, cohesion & blueprint rules.
 */
export function scoreCandidateForSlot(
  item: AnalyzedMixTrack,
  spec: StorySlotSpec,
  blueprint: StoryBlueprint,
  context: {
    prevItem?: AnalyzedMixTrack | null;
    nextItem?: AnalyzedMixTrack | null;
    placedItems?: AnalyzedMixTrack[];
    userMeta?: TrackUserMeta;
    audio?: AudioAnalysisEntry;
  }
): ScoredStoryCandidate {
  const profile = inferTrackStoryProfile(item, context.userMeta, context.audio);
  const reasons: string[] = [];

  // 1) Energy Curve Match (34%)
  const eDiff = Math.abs(item.mood.energy - spec.targetEnergy);
  let energyScore = clamp01(1 - eDiff / 44);
  if (spec.desiredShape !== 'any') {
    if (profile.energyShape === spec.desiredShape) {
      energyScore = clamp01(energyScore + 0.16);
      const shapeInfo = TRACK_SHAPE_OPTIONS.find((s) => s.id === profile.energyShape);
      if (shapeInfo) reasons.push(`Nhịp ${shapeInfo.shortLabel.toLowerCase()}`);
    } else if (profile.energyShape !== 'steady') {
      energyScore = clamp01(energyScore - 0.08);
    }
  }
  if (eDiff <= 10) {
    reasons.push(`Khớp lực (${item.mood.energy}/${Math.round(spec.targetEnergy)})`);
  }

  // 2) Emotion & 2D Valence Match (32%) + Contradiction Veto Gate
  const targetEmos = spec.targetEmotions.length > 0 ? spec.targetEmotions : ['heroic' as StoryEmotion];
  const emoValues = targetEmos.map((e) => profile.emotions[e] ?? 0.15);
  const maxEmo = Math.max(...emoValues);
  const avgEmo = emoValues.reduce((s, v) => s + v, 0) / emoValues.length;
  const emoVectorScore = clamp01(maxEmo * 0.72 + avgEmo * 0.28);
  const valenceDist = Math.abs(item.mood.valence - spec.targetValence);
  const valenceAlign = clamp01(1 - valenceDist / 72);
  let emotionScore = clamp01(emoVectorScore * 0.72 + valenceAlign * 0.28);

  const explicitMatchesTarget = Boolean(
    context.userMeta?.emotions?.some((e) => targetEmos.includes(e))
  );
  let vetoMult = 1.0;
  if (!explicitMatchesTarget) {
    if (spec.targetValence <= 36 && item.mood.valence >= 65) {
      vetoMult = 0.52;
      emotionScore *= 0.62;
      reasons.push('Lệch sắc thái (Tươi vs Tối)');
    } else if (spec.targetValence >= 66 && item.mood.valence <= 32) {
      vetoMult = 0.52;
      emotionScore *= 0.62;
      reasons.push('Lệch sắc thái (Tối vs Sáng)');
    }
  }

  const bestEmo = targetEmos.slice().sort((a, b) => profile.emotions[b] - profile.emotions[a])[0];
  if (vetoMult === 1.0 && profile.emotions[bestEmo] >= 0.45) {
    const meta = getEmotionMeta(bestEmo);
    reasons.push(`${meta.icon} ${meta.shortLabel}`);
  }

  // 3) Transition Fit & Sonic Cohesion (16%)
  const neighbors = [context.prevItem, context.nextItem].filter(Boolean) as AnalyzedMixTrack[];
  let transitionScore = 0.65;
  if (neighbors.length > 0) {
    let sumT = 0;
    for (const nb of neighbors) {
      const stepDiff = Math.abs(item.mood.energy - nb.mood.energy);
      const bpmSim = bpmClosenessScore(item.mood.bpm, nb.mood.bpm);
      const sameGenre = sharedGenreBonus(item, nb);
      if (blueprint.transitionStyle === 'smooth') {
        const smoothStep = clamp01(1 - Math.max(0, stepDiff - 8) / 36);
        sumT += smoothStep * 0.58 + bpmSim * 0.25 + sameGenre * 0.17;
      } else {
        const contrastTarget = spec.isActBoundary ? 24 : 16;
        const dramaticStep = clamp01(1 - Math.abs(stepDiff - contrastTarget) / 32);
        sumT += dramaticStep * 0.72 + bpmSim * 0.22 + sameGenre * 0.06;
      }
    }
    transitionScore = sumT / neighbors.length;
    if (context.prevItem) {
      const delta = Math.round((item.mood.energy - context.prevItem.mood.energy) * 10) / 10;
      const deltaStr = delta >= 0 ? `+${delta}` : `${delta}`;
      if (blueprint.transitionStyle === 'smooth' && Math.abs(delta) <= 12) {
        reasons.push(`Nối mượt (${deltaStr} Mood)`);
      } else if (blueprint.transitionStyle === 'dramatic' && Math.abs(delta) >= 14) {
        reasons.push(`Chuyển gắt (${deltaStr} Mood)`);
      }
    }
  }

  const placed = context.placedItems ?? [];
  const cohesionMode = blueprint.cohesion ?? 'balanced';
  if (placed.length > 0) {
    const samplePlaced = placed.slice(-5);
    const simSum = samplePlaced.reduce((acc, p) => acc + sharedGenreBonus(item, p), 0);
    const avgSim = simSum / samplePlaced.length;
    if (cohesionMode === 'tight') {
      if (avgSim >= 0.45) {
        transitionScore = clamp01(transitionScore + avgSim * 0.28);
        if (reasons.length < 3) reasons.push('Đồng chất âm');
      } else if (placed.length >= 2) {
        transitionScore = clamp01(transitionScore - 0.15);
      }
    } else if (cohesionMode === 'balanced') {
      transitionScore = clamp01(transitionScore + (avgSim - 0.25) * 0.14);
    } else if (cohesionMode === 'diverse') {
      transitionScore = clamp01(transitionScore + (0.6 - avgSim) * 0.14);
    }
  }

  // 4) Personal Quality / Tier, Skip & Data Confidence (10%)
  let qualityScore = 0.55;
  const tier = context.userMeta?.tier;
  if (tier === 'S') {
    qualityScore = 0.96;
    reasons.push('Tier S');
  } else if (tier === 'A') {
    qualityScore = 0.86;
    reasons.push('Tier A');
  } else if (tier === 'B') {
    qualityScore = 0.68;
  } else if (tier === 'C') {
    qualityScore = 0.45;
  } else if (tier === 'D') {
    qualityScore = 0.2;
  }
  if (blueprint.tierPref === 'prefer_sa' && (tier === 'S' || tier === 'A')) {
    qualityScore = Math.min(1, qualityScore + 0.08);
  }
  if (item.mood.confidence === 'manual') {
    qualityScore = clamp01(qualityScore + 0.06);
  } else if (item.mood.confidence === 'audio') {
    qualityScore = clamp01(qualityScore + 0.04);
  } else {
    qualityScore = clamp01(qualityScore - 0.05);
  }
  if (blueprint.preferLowSkip) {
    const skipPct = item.skip.recentPct ?? item.skip.allTimePct;
    if (typeof skipPct === 'number') {
      if (skipPct <= 14) qualityScore = clamp01(qualityScore + 0.1);
      else if (skipPct >= 38) qualityScore = clamp01(qualityScore - 0.24);
    }
  }

  // 5) Variety Guard (8%)
  let varietyScore = 1.0;
  if (
    blueprint.avoidRepeatArtist &&
    (samePrimaryArtist(item, context.prevItem) || samePrimaryArtist(item, context.nextItem))
  ) {
    varietyScore = 0.05;
  }

  let rawScore =
    (energyScore * 0.34 +
      emotionScore * 0.32 +
      transitionScore * 0.16 +
      qualityScore * 0.1 +
      varietyScore * 0.08) *
    vetoMult;

  const explicitRoles = context.userMeta?.storyRoles;
  if (explicitRoles && explicitRoles.length > 0) {
    if (explicitRoles.includes(spec.role)) {
      rawScore = Math.min(1, rawScore + 0.22);
      reasons.unshift(`🎯 Khớp vai: ${getStoryRoleMeta(spec.role).label}`);
    } else {
      rawScore *= 0.62;
    }
  }

  const matchPct = Math.max(12, Math.min(99, Math.round(rawScore * 100)));
  return {
    item,
    matchPct,
    rawScore,
    reasons: reasons.slice(0, 3),
    profile,
    breakdown: {
      energyPct: Math.round(clamp01(energyScore) * 100),
      emotionPct: Math.round(clamp01(emotionScore) * 100),
      transitionPct: Math.round(clamp01(transitionScore) * 100),
    },
  };
}

function normalizeBaseTrackTitle(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(
      /\s*[-–—]\s*(extended|remix|radio edit|live|acoustic|instrumental|sped up|slowed|ver\.?|version|mix|edit).*$/i,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Recommends top candidates for a specific slot from unused tracks in the user's selected pool.
 */
export function recommendCandidatesForSlot(
  pool: AnalyzedMixTrack[],
  spec: StorySlotSpec,
  blueprint: StoryBlueprint,
  options: {
    excludedUris: Set<string>;
    prevItem?: AnalyzedMixTrack | null;
    nextItem?: AnalyzedMixTrack | null;
    placedItems?: AnalyzedMixTrack[];
    onlyMeasuredOrManual?: boolean;
    userMetaMap: Record<string, TrackUserMeta>;
    audioCache: Record<string, AudioAnalysisEntry>;
    limit?: number;
    offset?: number;
  }
): ScoredStoryCandidate[] {
  const candidates = pool.filter((item) => {
    if (options.excludedUris.has(item.track.uri)) return false;
    const meta = getTrackUserMeta(item.track, options.userMetaMap);
    return isTrackTierAllowed(meta, blueprint.tierPref);
  });

  // Fallback to all unused tracks if 'only_sa' yields too few tracks
  const tierPool =
    candidates.length > 0
      ? candidates
      : pool.filter((item) => !options.excludedUris.has(item.track.uri));

  const limit = options.limit ?? 5;
  let effectivePool = tierPool;
  if (options.onlyMeasuredOrManual) {
    const trusted = tierPool.filter(
      (item) => item.mood.confidence === 'manual' || item.mood.confidence === 'audio'
    );
    if (trusted.length >= Math.min(limit, tierPool.length)) {
      effectivePool = trusted;
    }
  }

  const scored = effectivePool.map((item) =>
    scoreCandidateForSlot(item, spec, blueprint, {
      prevItem: options.prevItem,
      nextItem: options.nextItem,
      placedItems: options.placedItems,
      userMeta: getTrackUserMeta(item.track, options.userMetaMap),
      audio: options.audioCache[getTrackAudioKey(item.track)],
    })
  );

  scored.sort(
    (a, b) =>
      b.rawScore - a.rawScore ||
      (b.item.skip.allTimePlays || 0) - (a.item.skip.allTimePlays || 0)
  );

  // Deduplicate near-identical title variants (e.g. "Key" vs "Key - Extended") in a page
  const deduped: ScoredStoryCandidate[] = [];
  const remainder: ScoredStoryCandidate[] = [];
  const seenBaseKeys = new Set<string>();
  for (const cand of scored) {
    const artist = cand.item.track.artists?.[0]?.name?.toLowerCase().trim() ?? '';
    const baseTitle = normalizeBaseTrackTitle(cand.item.track.name);
    const dedupeKey = `${artist}::${baseTitle}`;
    if (!baseTitle || !seenBaseKeys.has(dedupeKey)) {
      if (baseTitle) seenBaseKeys.add(dedupeKey);
      deduped.push(cand);
    } else {
      remainder.push(cand);
    }
  }
  const rankedList = deduped.length >= limit ? deduped : [...deduped, ...remainder];

  const total = rankedList.length;
  if (total === 0) return [];
  const start = options.offset ? (options.offset * limit) % total : 0;
  const out: ScoredStoryCandidate[] = [];
  for (let i = 0; i < Math.min(limit, total); i++) {
    out.push(rankedList[(start + i) % total]);
  }
  return out;
}

/**
 * Fills empty (or all unlocked when replaceUnlocked = true) story slots respecting locked tracks.
 */
export function autoFillStorySlots(
  pool: AnalyzedMixTrack[],
  slots: StorySlotState[],
  specs: StorySlotSpec[],
  blueprint: StoryBlueprint,
  userMetaMap: Record<string, TrackUserMeta>,
  audioCache: Record<string, AudioAnalysisEntry>,
  options?: { replaceUnlocked?: boolean; varietyJitter?: boolean; onlyMeasuredOrManual?: boolean }
): StorySlotState[] {
  const byUri = new Map(pool.map((x) => [x.track.uri, x]));
  const next = slots.map((s) => ({
    ...s,
    trackUri:
      options?.replaceUnlocked && !s.locked
        ? null
        : s.trackUri && byUri.has(s.trackUri)
          ? s.trackUri
          : null,
  }));

  const used = new Set<string>();
  const placedItems: AnalyzedMixTrack[] = [];
  for (const s of next) {
    if (s.trackUri) {
      used.add(s.trackUri);
      const it = byUri.get(s.trackUri);
      if (it) placedItems.push(it);
    }
  }

  for (let i = 0; i < next.length; i++) {
    if (next[i].trackUri) continue;
    const spec = specs[i];
    if (!spec) continue;
    const prevItem = i > 0 && next[i - 1].trackUri ? byUri.get(next[i - 1].trackUri!) ?? null : null;
    const nextItem =
      i < next.length - 1 && next[i + 1].trackUri ? byUri.get(next[i + 1].trackUri!) ?? null : null;

    const recs = recommendCandidatesForSlot(pool, spec, blueprint, {
      excludedUris: used,
      prevItem,
      nextItem,
      placedItems,
      onlyMeasuredOrManual: options?.onlyMeasuredOrManual,
      userMetaMap,
      audioCache,
      limit: options?.varietyJitter ? 3 : 1,
    });
    if (recs.length === 0) continue;
    const chosen =
      options?.varietyJitter && recs.length > 1
        ? recs[Math.floor(Math.random() * Math.min(3, recs.length))]
        : recs[0];
    next[i] = { ...next[i], trackUri: chosen.item.track.uri };
    used.add(chosen.item.track.uri);
    placedItems.push(chosen.item);
  }

  return next;
}
