import type { SpotifyTrackItem } from '../types/recap';
import type { GenreWeightPart } from './spotifyApi';

export interface CanonicalGenreDef {
  id: string;
  label: string;
  parent: string | null; // null = Root family
  aliases: string[];
  typicalEnergy: number; // 0..100 baseline energy
  defaultWeights?: GenreWeightPart[];
}

export const GENRE_PARENTS_KEY = 'spotify_recap_genre_tree_parents_v1';

export const CANONICAL_GENRES: CanonicalGenreDef[] = [
  // Root Families
  { id: 'pop', label: 'Pop', parent: null, aliases: ['mainstream pop', 'commercial pop'], typicalEnergy: 60 },
  { id: 'rock', label: 'Rock', parent: null, aliases: ['classic rock', 'rock & roll'], typicalEnergy: 74 },
  { id: 'metal', label: 'Metal', parent: null, aliases: ['heavy metal'], typicalEnergy: 89 },
  { id: 'electronic', label: 'Electronic', parent: null, aliases: ['electronica', 'electronic music'], typicalEnergy: 78 },
  {
    id: 'hip-hop/rap',
    label: 'Hip-Hop / Rap',
    parent: null,
    aliases: ['hip hop', 'hip-hop', 'rap', 'hip-hop & rap', 'hip hop/rap'],
    typicalEnergy: 64,
  },
  {
    id: 'r&b/soul',
    label: 'R&B / Soul',
    parent: null,
    aliases: ['r&b', 'rnb', 'soul', 'rhythm and blues', 'contemporary r&b'],
    typicalEnergy: 44,
  },
  { id: 'indie', label: 'Indie', parent: null, aliases: ['indie music', 'independent'], typicalEnergy: 48 },
  {
    id: 'alternative',
    label: 'Alternative',
    parent: null,
    aliases: ['alt', 'alternativa', 'alt z'],
    typicalEnergy: 56,
  },
  {
    id: 'soundtrack',
    label: 'Soundtrack / OST',
    parent: null,
    aliases: ['ost', 'score', 'film score', 'motion picture'],
    typicalEnergy: 50,
  },
  { id: 'jazz', label: 'Jazz', parent: null, aliases: ['modern jazz', 'smooth jazz'], typicalEnergy: 38 },
  {
    id: 'classical',
    label: 'Classical / Orchestral',
    parent: null,
    aliases: ['orchestral', 'symphony', 'neoclassical', 'chamber'],
    typicalEnergy: 26,
  },
  {
    id: 'acoustic',
    label: 'Acoustic / Folk',
    parent: null,
    aliases: ['folk', 'singer-songwriter', 'singer/songwriter', 'unplugged'],
    typicalEnergy: 32,
  },

  // Pop branches
  { id: 'j-pop', label: 'J-Pop', parent: 'pop', aliases: ['jpop', 'japanese pop'], typicalEnergy: 68 },
  { id: 'k-pop', label: 'K-Pop', parent: 'pop', aliases: ['kpop', 'korean pop'], typicalEnergy: 70 },
  { id: 'v-pop', label: 'V-Pop', parent: 'pop', aliases: ['vpop', 'vietnamese pop', 'nhạc trẻ', 'viet pop'], typicalEnergy: 58 },
  { id: 'c-pop', label: 'C-Pop / Mandopop', parent: 'pop', aliases: ['cpop', 'mandopop', 'cantopop', 'chinese pop'], typicalEnergy: 50 },
  {
    id: 'indie pop',
    label: 'Indie Pop',
    parent: 'pop',
    aliases: ['bedroom pop'],
    typicalEnergy: 46,
    defaultWeights: [
      { target: 'pop', pct: 50 },
      { target: 'indie', pct: 50 },
    ],
  },
  {
    id: 'synthpop',
    label: 'Synthpop',
    parent: 'pop',
    aliases: ['synth pop', 'synth-pop', 'electropop'],
    typicalEnergy: 66,
    defaultWeights: [
      { target: 'pop', pct: 55 },
      { target: 'electronic', pct: 45 },
    ],
  },
  { id: 'city pop', label: 'City Pop', parent: 'j-pop', aliases: ['japanese city pop'], typicalEnergy: 52 },
  { id: 'dream pop', label: 'Dream Pop', parent: 'indie pop', aliases: ['ethereal pop'], typicalEnergy: 38 },
  {
    id: 'dance-pop',
    label: 'Dance-Pop',
    parent: 'pop',
    aliases: ['dance', 'electropop'],
    typicalEnergy: 64,
    defaultWeights: [
      { target: 'pop', pct: 60 },
      { target: 'electronic', pct: 40 },
    ],
  },
  {
    id: 'hyperpop',
    label: 'Hyperpop',
    parent: 'electronic',
    aliases: ['glitch pop', 'digicore'],
    typicalEnergy: 88,
    defaultWeights: [
      { target: 'electronic', pct: 60 },
      { target: 'pop', pct: 40 },
    ],
  },
  { id: 'ballad', label: 'Ballad', parent: 'pop', aliases: ['pop ballad', 'slow ballad'], typicalEnergy: 28 },

  // Soundtrack & Otaku / Subculture
  {
    id: 'anime',
    label: 'Anime / Anisong',
    parent: 'soundtrack',
    aliases: ['anisong', 'anime song', 'anime soundtrack', 'otacore'],
    typicalEnergy: 72,
    defaultWeights: [
      { target: 'anime', pct: 60 },
      { target: 'j-pop', pct: 40 },
    ],
  },
  {
    id: 'game ost',
    label: 'Game OST / VGM',
    parent: 'soundtrack',
    aliases: ['video game music', 'vgm', 'game soundtrack', 'video game'],
    typicalEnergy: 64,
  },
  {
    id: 'vocaloid',
    label: 'Vocaloid / SynthV',
    parent: 'electronic',
    aliases: ['utau', 'synthesizer v', 'cevio', 'hatsune miku', 'kasane teto'],
    typicalEnergy: 80,
    defaultWeights: [
      { target: 'vocaloid', pct: 60 },
      { target: 'electronic', pct: 40 },
    ],
  },

  // Rock & Metal branches
  { id: 'hard rock', label: 'Hard Rock', parent: 'rock', aliases: ['arena rock'], typicalEnergy: 82 },
  { id: 'alternative rock', label: 'Alternative Rock', parent: 'rock', aliases: ['alt rock', 'alt-rock'], typicalEnergy: 68 },
  {
    id: 'indie rock',
    label: 'Indie Rock',
    parent: 'rock',
    aliases: ['garage rock revival'],
    typicalEnergy: 60,
    defaultWeights: [
      { target: 'rock', pct: 55 },
      { target: 'indie', pct: 45 },
    ],
  },
  {
    id: 'j-rock',
    label: 'J-Rock',
    parent: 'rock',
    aliases: ['jrock', 'japanese rock'],
    typicalEnergy: 80,
    defaultWeights: [
      { target: 'rock', pct: 70 },
      { target: 'j-pop', pct: 30 },
    ],
  },
  { id: 'visual kei', label: 'Visual Kei', parent: 'j-rock', aliases: ['vkei'], typicalEnergy: 85 },
  { id: 'punk', label: 'Punk / Pop Punk', parent: 'rock', aliases: ['pop punk', 'punk rock', 'skate punk'], typicalEnergy: 82 },
  { id: 'emo', label: 'Emo / Post-Hardcore', parent: 'alternative rock', aliases: ['post-hardcore', 'midwest emo', 'screamo'], typicalEnergy: 74 },
  { id: 'shoegaze', label: 'Shoegaze', parent: 'alternative rock', aliases: ['nu-gaze'], typicalEnergy: 54 },
  { id: 'metalcore', label: 'Metalcore', parent: 'metal', aliases: ['melodic metalcore'], typicalEnergy: 90 },
  { id: 'death metal', label: 'Death / Black Metal', parent: 'metal', aliases: ['black metal', 'deathcore', 'melodic death metal'], typicalEnergy: 95 },
  { id: 'nu metal', label: 'Nu Metal', parent: 'metal', aliases: ['rap metal', 'alt metal', 'alternative metal'], typicalEnergy: 86 },

  // Electronic & EDM branches
  { id: 'edm', label: 'EDM / Festival', parent: 'electronic', aliases: ['club', 'big room', 'festival edm'], typicalEnergy: 82 },
  { id: 'house', label: 'House', parent: 'edm', aliases: ['deep house', 'progressive house', 'future house', 'tech house'], typicalEnergy: 74 },
  { id: 'techno', label: 'Techno', parent: 'electronic', aliases: ['hard techno', 'melodic techno'], typicalEnergy: 84 },
  { id: 'trance', label: 'Trance', parent: 'electronic', aliases: ['uplifting trance', 'psytrance'], typicalEnergy: 80 },
  { id: 'dubstep', label: 'Dubstep / Bass', parent: 'edm', aliases: ['brostep', 'riddim', 'melodic dubstep'], typicalEnergy: 88 },
  { id: 'drum and bass', label: 'Drum & Bass', parent: 'electronic', aliases: ['dnb', 'drum & bass', 'liquid dnb', 'neurofunk'], typicalEnergy: 87 },
  { id: 'breakcore', label: 'Breakcore / Jungle', parent: 'drum and bass', aliases: ['jungle', 'speedcore', 'hardcore'], typicalEnergy: 93 },
  { id: 'future bass', label: 'Future Bass', parent: 'edm', aliases: ['kawaii future bass', 'color bass'], typicalEnergy: 78 },
  { id: 'nightcore', label: 'Nightcore / Sped Up', parent: 'electronic', aliases: ['sped up', 'eurobeat'], typicalEnergy: 88 },
  { id: 'synthwave', label: 'Synthwave / Retrowave', parent: 'electronic', aliases: ['retrowave', 'vaporwave', 'outrun'], typicalEnergy: 64 },
  { id: 'ambient', label: 'Ambient / Chillout', parent: 'electronic', aliases: ['chillout', 'chill', 'downtempo', 'sleep'], typicalEnergy: 20 },

  // Hip-Hop / R&B / Indie / Jazz branches
  { id: 'trap', label: 'Trap', parent: 'hip-hop/rap', aliases: ['latin trap', 'melodic trap'], typicalEnergy: 74 },
  { id: 'phonk', label: 'Phonk', parent: 'hip-hop/rap', aliases: ['drift phonk', 'brazilian phonk'], typicalEnergy: 88 },
  {
    id: 'lo-fi',
    label: 'Lo-Fi / Chillhop',
    parent: 'hip-hop/rap',
    aliases: ['lofi', 'lo fi', 'chillhop', 'lofi beats'],
    typicalEnergy: 26,
    defaultWeights: [
      { target: 'lo-fi', pct: 60 },
      { target: 'ambient', pct: 40 },
    ],
  },
  { id: 'v-rap', label: 'Vietnamese Rap', parent: 'hip-hop/rap', aliases: ['viet rap', 'rap việt'], typicalEnergy: 68 },
  { id: 'neo-soul', label: 'Neo-Soul', parent: 'r&b/soul', aliases: ['alternative r&b', 'alt r&b'], typicalEnergy: 40 },
  { id: 'funk', label: 'Funk / Disco', parent: 'r&b/soul', aliases: ['disco', 'nu-disco', 'boogie'], typicalEnergy: 68 },
  {
    id: 'vietnamese indie',
    label: 'Vietnamese Indie',
    parent: 'indie',
    aliases: ['v-indie', 'indie việt', 'vietnamese alternative'],
    typicalEnergy: 40,
    defaultWeights: [
      { target: 'indie', pct: 60 },
      { target: 'v-pop', pct: 40 },
    ],
  },
  { id: 'bossa nova', label: 'Bossa Nova', parent: 'jazz', aliases: ['latin jazz'], typicalEnergy: 34 },
  { id: 'latin', label: 'Latin / Reggaeton', parent: 'pop', aliases: ['reggaeton', 'urbano latino', 'pop latino'], typicalEnergy: 70 },
  { id: 'afrobeats', label: 'Afrobeats', parent: 'pop', aliases: ['afropop'], typicalEnergy: 66 },
];

const DEF_BY_ID = new Map<string, CanonicalGenreDef>();
const ALIAS_TO_CANONICAL = new Map<string, string>();

for (const def of CANONICAL_GENRES) {
  DEF_BY_ID.set(def.id, def);
  ALIAS_TO_CANONICAL.set(def.id, def.id);
  for (const a of def.aliases) {
    ALIAS_TO_CANONICAL.set(a.toLowerCase(), def.id);
  }
}

export function normalizeGenreName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, '/');
  if (!cleaned) return '';
  return ALIAS_TO_CANONICAL.get(cleaned) ?? cleaned;
}

export function getCanonicalDef(genre: string): CanonicalGenreDef | undefined {
  return DEF_BY_ID.get(normalizeGenreName(genre));
}

export type GenreParentValue = string | string[] | null;

export function loadGenreParentMap(): Record<string, GenreParentValue> {
  try {
    const raw = localStorage.getItem(GENRE_PARENTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, GenreParentValue>) : {};
  } catch {
    return {};
  }
}

export function saveGenreParentMap(map: Record<string, GenreParentValue>): void {
  try {
    localStorage.setItem(GENRE_PARENTS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getGenreParents(
  genre: string,
  overrides?: Record<string, GenreParentValue>
): string[] {
  const norm = genre.trim().toLowerCase();
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, norm)) {
    const val = overrides[norm];
    if (!val) return [];
    const arr = Array.isArray(val) ? val : [val];
    return Array.from(
      new Set(arr.map((x) => x.trim().toLowerCase()).filter((x) => Boolean(x) && x !== norm))
    );
  }
  const canon = getCanonicalDef(norm);
  if (canon) {
    const parents: string[] = [];
    if (canon.parent && canon.parent !== norm) parents.push(canon.parent);
    if (canon.defaultWeights?.length) {
      for (const w of canon.defaultWeights) {
        if (w.target !== norm && !parents.includes(w.target)) {
          parents.push(w.target);
        }
      }
    }
    return parents.slice(0, 2);
  }
  // Heuristic fallback for unknown compound genres like "japanese alt rock", "synth rock", etc.
  const guessed: string[] = [];
  if (norm.includes('metal') && norm !== 'metal') guessed.push('metal');
  if (norm.includes('rock') && norm !== 'rock') guessed.push('rock');
  if (norm.includes('pop') && norm !== 'pop') guessed.push('pop');
  if (norm.includes('rap') || norm.includes('hip hop') || norm.includes('hip-hop')) {
    guessed.push('hip-hop/rap');
  }
  if (norm.includes('r&b') || norm.includes('soul')) guessed.push('r&b/soul');
  if (norm.includes('jazz') && norm !== 'jazz') guessed.push('jazz');
  if (norm.includes('indie') && norm !== 'indie') guessed.push('indie');
  if (
    norm.includes('edm') ||
    norm.includes('house') ||
    norm.includes('techno') ||
    norm.includes('bass') ||
    norm.includes('electro') ||
    norm.includes('synth') ||
    norm.includes('core')
  ) {
    if (norm !== 'electronic') guessed.push('electronic');
  }
  return Array.from(new Set(guessed)).slice(0, 2);
}

export function getGenreParent(
  genre: string,
  overrides?: Record<string, GenreParentValue>
): string | null {
  return getGenreParents(genre, overrides)[0] ?? null;
}

export interface GenreSuggestion {
  genre: string;
  score: number;
  reason: string;
  isNewToSystem: boolean;
  suggestedParent: string | null;
}

const VIETNAMESE_CHAR_RE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const JAPANESE_CHAR_RE = /[\u3040-\u309f\u30a0-\u30ff]/;
const HANGUL_CHAR_RE = /[\uac00-\ud7af]/;
const VOCALOID_VOICEBANK_RE =
  /(hatsune miku|初音ミク|kasane teto|teto kasane|重音テト|kaai yuki|yuki kaai|歌愛ユキ|miyamai moca|宮舞モカ|kagamine|鏡音|megurine luka|巡音ルカ|gumi\b|megpoid|kafu\b|可不|v flower|v4 flower|ci flower|zundamon|ずんだもん|ia\b|kaito\b|meiko\b|camui gakupo|gackpoid|yuzuki yukari|結月ゆかり|kizuna akari|紲星あかり|otomachi una|音街ウナ|adachi rei|足立レイ|namine ritsu|utane uta|defoko|tsurumaki maki|haruno sora|fukase\b|eleanor forte|solaria\b|chis-a|yi xi\b|vocaloid|utau\b|synthesizer v|synthv|cevio|voicevox|voicepeak)/i;
const JAPANESE_ROMAJI_RE =
  /\b(ikanaide|shounen|syoujo|shoujo|kotoba|kokoro|sayonara|yume|hikari|sekai|mirai|sora|kaze|sakura|yoru|namida|koi|kimi|boku|watashi|arigatou|hontou|zenbu|itsumo|dake|kono|ano|monogatari|utau|uta)\b/i;

/**
 * Infers rich, metadata-backed genre suggestions (including genres NOT yet in the user's library!)
 * from track title, album title, featured artists, audio BPM/loudness, mood energy, and existing artist genres.
 */
export function suggestTrackGenresFromMetadata(
  track: SpotifyTrackItem,
  artistGenresMap: Record<string, string[]>,
  options: {
    bpm?: number | null;
    energy?: number;
    existingSystemGenres?: Set<string>;
    parentOverrides?: Record<string, GenreParentValue>;
    artistTracksText?: string; // Concatenated titles/albums/co-artists from other songs by the same artist
    onlineSignals?: Array<{ genre: string; reason: string; weight: number }>;
    artistCalibratedCount?: number; // Number of manually calibrated/tiered tracks for this artist
    artistCalibratedAvgEnergy?: number | null;
  } = {}
): GenreSuggestion[] {
  const existingSystem = options.existingSystemGenres ?? new Set<string>();
  const suggestions = new Map<string, { score: number; reasons: string[] }>();
  const calibratedCount = options.artistCalibratedCount ?? 0;
  const hasFiveCalibrated = calibratedCount >= 5;

  const add = (rawGenre: string, score: number, reason: string) => {
    const g = normalizeGenreName(rawGenre);
    if (!g) return;
    const prev = suggestions.get(g);
    if (prev) {
      prev.score = Math.max(prev.score, score) + 4;
      if (!prev.reasons.includes(reason)) prev.reasons.push(reason);
    } else {
      suggestions.set(g, { score, reasons: [reason] });
    }
  };

  const title = (track.name ?? '').toLowerCase();
  const album = (track.album?.name ?? '').toLowerCase();
  const artistsText = (track.artists ?? []).map((a) => a.name).join(' ').toLowerCase();
  const fullText = `${title} ${album} ${artistsText}`;
  const siblingText = (options.artistTracksText ?? '').toLowerCase();
  const combinedArtistText = `${fullText} ${siblingText}`;

  const curArtistGenres = new Set<string>();
  for (const a of track.artists ?? []) {
    const rawList = [
      ...(artistGenresMap[a.name.toLowerCase()] ?? []),
      ...(a.id ? artistGenresMap[a.id] ?? [] : []),
    ];
    for (const r of rawList) {
      const lower = r.trim().toLowerCase();
      if (lower) curArtistGenres.add(lower);
      const norm = normalizeGenreName(r);
      if (norm && norm !== lower) {
        add(norm, 95, `Chuẩn hóa từ "${r}"`);
      }
    }
  }

  // 0) Live Online Signals (MusicBrainz country/tags + iTunes Song metadata)
  for (const sig of options.onlineSignals ?? []) {
    add(sig.genre, sig.weight, sig.reason);
  }

  // 1) Direct unambiguous metadata on THIS track (or sibling voicebanks once artist has >= 5 calibrated tracks)
  if (VOCALOID_VOICEBANK_RE.test(fullText) || (hasFiveCalibrated && VOCALOID_VOICEBANK_RE.test(siblingText))) {
    const isDirect = VOCALOID_VOICEBANK_RE.test(fullText);
    add(
      'vocaloid',
      isDirect ? 98 : 82,
      isDirect ? 'Metadata ca sĩ Vocaloid / SynthV' : `Hồ sơ ${calibratedCount} bài cân tay (Vocaloid)`
    );
    if (hasFiveCalibrated) {
      add('electronic', 66, 'Nền synth Vocaloid');
      add('j-pop', 64, 'Thị trường nhạc Vocaloid');
    }
  }
  if (/(original soundtrack|\bost\b|opening|ending|theme song|insert song|tv size|anime soundtrack)/i.test(fullText)) {
    add('anime', 92, 'Từ khóa OST / Opening / Ending');
    add('soundtrack', 80, 'Nhạc phim / Soundtrack');
  }
  if (/(video game|game ost|game soundtrack|boss theme|battle theme|\bbgm\b|genshin|honkai|arknights|blue archive|touhou|undertale|persona \d)/i.test(fullText)) {
    add('game ost', 90, 'Từ khóa Game OST / BGM');
    add('soundtrack', 74, 'Nhạc nền Game');
  }
  if (/(nightcore|sped up|eurobeat|\+\d+%|1\.\d+x)/i.test(title)) {
    add('nightcore', 92, 'Biến thể tốc độ cao');
  }
  if (/(remix|vip mix|club mix|bootleg|flip|mashup|edit\))/i.test(title)) {
    add('edm', 82, 'Metadata bản Remix / Club');
    add('electronic', 76, 'Sản xuất điện tử');
  }
  if (/(acoustic|unplugged|stripped|piano ver|campfire)/i.test(title)) {
    add('acoustic', 92, 'Từ khóa Acoustic / Unplugged');
  }
  if (/(lo-fi|lofi|slowed|reverb|chillhop|study beats)/i.test(fullText)) {
    add('lo-fi', 90, 'Metadata Lo-Fi / Slowed');
  }
  if (/(phonk|drift|cowbell|brazilian)/i.test(fullText)) {
    add('phonk', 90, 'Metadata Phonk');
  }

  // 2) Script / Language signals directly on THIS track (or via sibling tracks when calibrated >= 5)
  if (JAPANESE_CHAR_RE.test(fullText) || (hasFiveCalibrated && (JAPANESE_CHAR_RE.test(siblingText) || JAPANESE_ROMAJI_RE.test(fullText)))) {
    const srcReason = JAPANESE_CHAR_RE.test(fullText)
      ? 'Tiếng Nhật trực tiếp trên bài'
      : `Hồ sơ ${calibratedCount} bài cân tay (Tiếng Nhật)`;
    add('j-pop', 78, srcReason);
  }
  if (HANGUL_CHAR_RE.test(fullText) || (hasFiveCalibrated && HANGUL_CHAR_RE.test(siblingText))) {
    add('k-pop', 82, HANGUL_CHAR_RE.test(fullText) ? 'Tiếng Hàn trực tiếp trên bài' : `Hồ sơ ${calibratedCount} bài cân tay (K-Pop)`);
  }
  if (VIETNAMESE_CHAR_RE.test(fullText) || (hasFiveCalibrated && VIETNAMESE_CHAR_RE.test(siblingText))) {
    const srcReason = VIETNAMESE_CHAR_RE.test(fullText)
      ? 'Tiếng Việt trực tiếp trên bài'
      : `Hồ sơ ${calibratedCount} bài cân tay (Tiếng Việt)`;
    add('v-pop', 84, srcReason);
  }

  // 3 & 4) Co-occurrence, Mood profile & BPM inferences ONLY unlock when the artist has >= 5 manually calibrated tracks!
  const hasExact = (tag: string) => curArtistGenres.has(tag);
  const hasWord = (kw: string) =>
    Array.from(curArtistGenres).some((g) => g.split(/[\s/-]+/).includes(kw));
  const eVal = options.artistCalibratedAvgEnergy ?? options.energy ?? 55;
  const bpm = options.bpm ?? 0;

  if (hasFiveCalibrated) {
    const moodSrc = `Hồ sơ ${calibratedCount} bài cân tay (TB ${Math.round(eVal)})`;
    if (hasExact('pop') && !hasExact('indie pop') && eVal < 56) {
      add('indie pop', 70, moodSrc);
    }
    if ((hasExact('pop') || hasExact('indie pop')) && eVal <= 52) {
      add('lo-fi', 66, moodSrc);
      add('ballad', 64, moodSrc);
      add('dream pop', 60, moodSrc);
    }
    if (hasExact('pop') && eVal >= 65) {
      add('synthpop', 70, moodSrc);
    }
    if (hasExact('j-pop')) {
      add('city pop', 60, moodSrc);
      add('j-rock', eVal >= 68 ? 68 : 54, moodSrc);
      add('anime', 62, moodSrc);
    }
    if (hasExact('anime') || hasExact('soundtrack')) {
      add('j-pop', 68, moodSrc);
      add('j-rock', eVal >= 66 ? 66 : 54, moodSrc);
      add('vocaloid', 62, moodSrc);
    }
    if (hasExact('vocaloid')) {
      add('j-pop', 68, moodSrc);
      add('j-rock', eVal >= 68 ? 70 : 54, moodSrc);
      add('electronic', 66, moodSrc);
    }
    if (hasWord('rock') || hasWord('metal')) {
      add('alternative rock', 72, moodSrc);
      add('hard rock', eVal >= 76 ? 80 : 60, moodSrc);
      add('indie rock', 68, moodSrc);
      add('j-rock', JAPANESE_CHAR_RE.test(combinedArtistText) ? 84 : 52, moodSrc);
    }
    if (hasExact('electronic') || hasExact('edm')) {
      add('house', 64, moodSrc);
      add('future bass', 66, moodSrc);
      add('drum and bass', bpm >= 160 || eVal >= 82 ? 84 : 58, moodSrc);
      add('hyperpop', eVal >= 82 ? 75 : 54, moodSrc);
    }
    if (hasWord('hip') || hasWord('rap')) {
      add('hip-hop/rap', 88, moodSrc);
      add('trap', 68, moodSrc);
      add('r&b/soul', 60, moodSrc);
    }
    if (hasExact('indie') || hasExact('alternative')) {
      add('indie pop', 72, moodSrc);
      if (eVal >= 54) add('indie rock', 68, moodSrc);
      add('dream pop', 62, moodSrc);
      if (eVal >= 50) add('shoegaze', 56, moodSrc);
    }
    if (VIETNAMESE_CHAR_RE.test(combinedArtistText) && eVal <= 50) {
      add('vietnamese indie', 82, moodSrc);
    }

    if (bpm >= 165) {
      add('drum and bass', 56, `Nhịp ${bpm} BPM + ${calibratedCount} bài cân tay`);
      add('breakcore', eVal >= 86 ? 60 : 44, moodSrc);
    } else if (
      bpm >= 120 &&
      bpm <= 135 &&
      eVal >= 66 &&
      !hasExact('anime') &&
      !hasExact('vocaloid') &&
      !hasWord('rock')
    ) {
      add('house', 52, `Nhịp ${bpm} BPM + ${calibratedCount} bài cân tay`);
      add('synthpop', 50, moodSrc);
    } else if (bpm > 0 && bpm <= 92 && eVal <= 44) {
      add('lo-fi', 54, moodSrc);
      add('ballad', 52, moodSrc);
    }
  }

  // Real-audio calm/ballad nuance when track has slow measured tempo/energy alongside melodic genres
  const hasMelodicContext =
    hasExact('pop') ||
    hasExact('synthpop') ||
    hasExact('indie') ||
    hasExact('indie pop') ||
    hasExact('r&b/soul') ||
    hasExact('acoustic') ||
    suggestions.has('synthpop') ||
    suggestions.has('pop') ||
    suggestions.has('electronic');
  if (bpm > 0 && bpm <= 98 && eVal <= 50 && hasMelodicContext) {
    add('ballad', 74, `Nhịp chậm ${bpm} BPM • sắc thái trầm`);
    if (hasExact('synthpop') || suggestions.has('synthpop') || hasExact('indie')) {
      add('dream pop', 66, `Synthpop/Indie nhịp chậm (${bpm} BPM)`);
    }
    // Suppress false 'edm' / 'dance-pop' noise on genuinely slow ballads unless explicitly remixed
    if (!/(remix|club mix|vip mix|edm|big room)/i.test(title)) {
      suggestions.delete('edm');
      if (bpm <= 92 && eVal <= 45) suggestions.delete('dance-pop');
    }
  }

  return Array.from(suggestions.entries())
    .filter(([g]) => !curArtistGenres.has(g))
    .map(([g, info]) => ({
      genre: g,
      score: info.score,
      reason: info.reasons.slice(0, 2).join(' • '),
      isNewToSystem: !existingSystem.has(g),
      suggestedParent: getGenreParent(g, options.parentOverrides),
    }))
    .sort((a, b) => b.score - a.score || a.genre.localeCompare(b.genre));
}

export function isGenreMetaKey(key: string): boolean {
  return key.startsWith('__');
}

const NON_MUSICAL_IDENTITY_EXACT = new Set([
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

const NON_MUSICAL_IDENTITY_RE =
  /\b(vtuber|virtual\s*(youtuber|singer|idol|artist|talent)|vsinger|utaite|hololive|nijisanji|seiyuu|youtuber)\b/i;

/**
 * Returns true when a tag describes artist persona/medium (e.g. vtuber, virtual singer, utaite)
 * rather than musical genre — excluded from Race % allocation and Primary ★ priority.
 */
export function isNonMusicalIdentityTag(raw: string): boolean {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!cleaned) return false;
  return NON_MUSICAL_IDENTITY_EXACT.has(cleaned) || NON_MUSICAL_IDENTITY_RE.test(cleaned);
}

export interface ComputedGenreShare {
  genre: string;
  pct: number;
  isIdentity: boolean;
  isPrimary: boolean;
}

/**
 * Computes normalized Race % shares for an artist's genre list, giving 0% to non-musical
 * identity tags (vtuber, virtual singer, etc.) whenever musical genres are present.
 */
export function computeArtistGenreShares(
  genres: string[],
  customParts?: GenreWeightPart[],
  allocMode: 'primary_60_40' | 'primary_100' | 'equal' = 'primary_60_40'
): ComputedGenreShare[] {
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const raw of genres) {
    const g = raw.trim().toLowerCase();
    if (g && !seen.has(g)) {
      seen.add(g);
      deduped.push(g);
    }
  }
  const musical = deduped.filter((g) => !isNonMusicalIdentityTag(g));
  const musicalCount = musical.length;
  const primaryGenre = musical[0] ?? null;

  const customMusicalTotal =
    musicalCount > 0 && customParts
      ? musical.reduce((sum, g) => {
          const hit = customParts.find((p) => p.target.trim().toLowerCase() === g);
          return sum + (hit && hit.pct > 0 ? hit.pct : 0);
        }, 0)
      : 0;

  return deduped.map((g) => {
    const isIdentity = isNonMusicalIdentityTag(g);
    if (isIdentity || musicalCount === 0) {
      return { genre: g, pct: 0, isIdentity: true, isPrimary: false };
    }
    const isPrimary = g === primaryGenre;
    if (customParts && customMusicalTotal > 0) {
      const hit = customParts.find((p) => p.target.trim().toLowerCase() === g);
      const rawPct = hit && hit.pct > 0 ? hit.pct : 0;
      return {
        genre: g,
        pct: Math.round((rawPct / customMusicalTotal) * 100),
        isIdentity: false,
        isPrimary,
      };
    }
    let pct: number;
    if (musicalCount === 1 || allocMode === 'primary_100') {
      pct = isPrimary ? 100 : 0;
    } else if (allocMode === 'equal') {
      pct = Math.round(100 / musicalCount);
    } else {
      pct = isPrimary ? 60 : Math.round(40 / (musicalCount - 1));
    }
    return { genre: g, pct, isIdentity: false, isPrimary };
  });
}

export interface TrackClassificationHealth {
  status: 'verified' | 'uncertain' | 'warning' | 'ok';
  reasons: string[];
  suggestedFixTags: string[];
}

/**
 * Evaluates whether a track's assigned genres match its measured BPM / calibrated Mood
 * and online tool signals (MusicBrainz / VocaDB), surfacing suspicious or missing classifications.
 */
export function analyzeTrackClassificationHealth(
  track: SpotifyTrackItem,
  artistGenresMap: Record<string, string[]>,
  options: {
    energy: number;
    isCalibrated?: boolean;
    bpm?: number | null;
    genreVerify?: 'verified' | 'uncertain' | null;
    onlineSignals?: Array<{ genre: string; reason: string; weight: number }>;
  }
): TrackClassificationHealth {
  const primary = track.artists?.[0];
  const curRaw =
    (primary?.name ? artistGenresMap[primary.name.toLowerCase()] : undefined) ??
    (primary?.id ? artistGenresMap[primary.id] : undefined) ??
    [];
  const curGenres = Array.from(
    new Set(curRaw.map((g) => g.trim().toLowerCase()).filter(Boolean))
  );
  const musicalGenres = curGenres.filter((g) => !isNonMusicalIdentityTag(g));

  const onlineTags = Array.from(
    new Set(
      (options.onlineSignals ?? [])
        .map((s) => normalizeGenreName(s.genre))
        .filter((g) => Boolean(g) && g !== 'music' && !isNonMusicalIdentityTag(g))
    )
  );

  if (options.genreVerify === 'verified') {
    return { status: 'verified', reasons: ['Đã xác nhận phân loại đúng'], suggestedFixTags: [] };
  }

  const reasons: string[] = [];
  const suggestedFixTags: string[] = [];

  if (curGenres.length === 0) {
    reasons.push('Nghệ sĩ chưa có thẻ thể loại nào');
    for (const t of onlineTags) suggestedFixTags.push(t);
  } else if (musicalGenres.length === 0) {
    reasons.push(
      `Chỉ có nhãn danh tính (${curGenres.slice(0, 2).join(', ')}) — chưa có thể loại âm nhạc`
    );
    for (const t of onlineTags) suggestedFixTags.push(t);
  } else {
    // 1) Coarse iTunes / generic single tag check (like Galdive -> ['ambient'])
    if (
      musicalGenres.length === 1 &&
      ['ambient', 'pop', 'alternative', 'rock', 'music'].includes(musicalGenres[0])
    ) {
      if (onlineTags.length > 0 && !onlineTags.includes(musicalGenres[0])) {
        reasons.push(
          `Đang gắn thẻ rộng "${musicalGenres[0]}" nhưng Tool quét ra: ${onlineTags.slice(0, 3).join(', ')}`
        );
        for (const t of onlineTags) suggestedFixTags.push(t);
      } else if (musicalGenres[0] === 'ambient' && ((options.bpm ?? 0) >= 100 || options.energy >= 42)) {
        reasons.push('Đang gắn "ambient" nhưng nhịp/năng lượng bài hát không trầm như ambient');
      }
    }

    // 2) Genre expectation vs Measured BPM / Calibrated Mood contradiction
    const knownEnergies = musicalGenres
      .map((g) => getCanonicalDef(normalizeGenreName(g))?.typicalEnergy)
      .filter((e): e is number => typeof e === 'number');
    if (knownEnergies.length > 0 && (options.isCalibrated || typeof options.bpm === 'number')) {
      const expected =
        knownEnergies.length === 1
          ? knownEnergies[0]
          : knownEnergies[0] * 0.6 +
            (knownEnergies.slice(1).reduce((a, b) => a + b, 0) / (knownEnergies.length - 1)) * 0.4;
      const diff = options.energy - expected;
      if (diff >= 28 && options.energy >= 60) {
        reasons.push(
          `Thẻ (${musicalGenres[0]}) thiên nhẹ (~${Math.round(expected)}) nhưng bài đo được mạnh (${options.energy}/100)`
        );
      } else if (diff <= -28 && options.energy <= 45) {
        reasons.push(
          `Thẻ (${musicalGenres[0]}) thiên mạnh (~${Math.round(expected)}) nhưng bài khá nhẹ (${options.energy}/100)`
        );
      }
    }

    // 3) Online Tool contradiction (0 overlap with strong online genres)
    if (
      reasons.length === 0 &&
      onlineTags.length >= 2 &&
      !musicalGenres.some((g) => onlineTags.includes(normalizeGenreName(g)))
    ) {
      reasons.push(
        `Chưa khớp gợi ý Tool (${onlineTags.slice(0, 3).join(', ')})`
      );
      for (const t of onlineTags) suggestedFixTags.push(t);
    }
  }

  if (options.genreVerify === 'uncertain') {
    return {
      status: 'uncertain',
      reasons: reasons.length > 0 ? reasons : ['Bạn đã đánh dấu bài này "Chưa chắc / Cần kiểm tra"'],
      suggestedFixTags: Array.from(new Set(suggestedFixTags)).slice(0, 4),
    };
  }

  if (reasons.length > 0) {
    return {
      status: 'warning',
      reasons,
      suggestedFixTags: Array.from(new Set(suggestedFixTags)).slice(0, 4),
    };
  }

  return { status: 'ok', reasons: [], suggestedFixTags: [] };
}

/**
 * Finds exact alias clusters in an artistGenresMap (e.g., "hip hop", "rap", "hip-hop" -> "hip-hop/rap")
 * so the user can normalize their dataset cleanly in 1 click.
 */
export function findStandardizableAliases(
  artistGenresMap: Record<string, string[]>
): Array<{ canonical: string; variants: string[]; artistCount: number }> {
  const byCanon = new Map<string, { variants: Set<string>; artists: Set<string> }>();
  for (const [artistKey, list] of Object.entries(artistGenresMap)) {
    if (isGenreMetaKey(artistKey)) continue;
    for (const raw of list ?? []) {
      const lower = raw.trim().toLowerCase();
      if (!lower) continue;
      const canon = normalizeGenreName(lower);
      if (!canon) continue;
      const entry = byCanon.get(canon) ?? { variants: new Set<string>(), artists: new Set<string>() };
      entry.variants.add(lower);
      entry.artists.add(artistKey);
      byCanon.set(canon, entry);
    }
  }
  const out: Array<{ canonical: string; variants: string[]; artistCount: number }> = [];
  for (const [canonical, info] of byCanon.entries()) {
    const nonCanonical = Array.from(info.variants).filter((v) => v !== canonical);
    if (nonCanonical.length > 0) {
      out.push({
        canonical,
        variants: Array.from(info.variants),
        artistCount: info.artists.size,
      });
    }
  }
  return out.sort((a, b) => b.artistCount - a.artistCount);
}
