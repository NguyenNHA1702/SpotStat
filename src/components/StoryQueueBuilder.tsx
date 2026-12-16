import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Film,
  Globe,
  GripVertical,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  Waves,
  X,
} from 'lucide-react';
import type { SpotifyTrackItem } from '../types/recap';
import type { AudioAnalysisEntry, TrackEnergyShape } from '../types/spotify';
import {
  analyzeSingleTrackAudio,
  analyzeTracksBatchAudio,
  getTrackAudioKey,
} from '../lib/audioWaveform';
import {
  CANONICAL_GENRES,
  normalizeGenreName,
  suggestTrackGenresFromMetadata,
} from '../lib/genreOntology';
import {
  findNearestCalibratedAnchors,
  formatDurationLong,
  formatMmSs,
  type AnalyzedMixTrack,
} from '../lib/mixAnalysis';
import {
  ACT_RATIO_OPTIONS,
  autoFillStorySlots,
  buildStorySlotSpecs,
  CLIMAX_ARC_OPTIONS,
  ENDING_OPTIONS,
  getEmotionMeta,
  getStoryRoleMeta,
  inferTrackStoryProfile,
  recommendCandidatesForSlot,
  scoreCandidateForSlot,
  STORY_EMOTION_OPTIONS,
  STORY_ROLE_OPTIONS,
  TRACK_SHAPE_OPTIONS,
  type StoryBlueprint,
  type StoryCohesion,
  type StoryRole,
  type StorySlotState,
} from '../lib/storyBuilder';
import {
  getTrackMetaKey,
  getTrackUserMeta,
  MOOD_COMPARE_REASONS,
  recordSmartRelativeMood,
  removeRelativeMoodNote,
  saveTrackUserMeta,
  type StoryEmotion,
  type TrackTier,
  type TrackUserMeta,
} from '../lib/userTrackMeta';

interface StoryQueueBuilderProps {
  pool: AnalyzedMixTrack[];
  userMetaMap: Record<string, TrackUserMeta>;
  audioCache: Record<string, AudioAnalysisEntry>;
  artistGenresMap?: Record<string, string[]>;
  playingTrack: SpotifyTrackItem | null;
  blueprint: StoryBlueprint;
  onBlueprintChange: (next: StoryBlueprint) => void;
  slots: StorySlotState[];
  onSlotsChange: (next: StorySlotState[]) => void;
  onPreviewTrack: (uri: string) => void;
  onBackToMixSetup: () => void;
  onUpdateArtistGenres?: (artistKeys: string[], genres: string[]) => void;
}

interface QuickRatePanelProps {
  analyzed: AnalyzedMixTrack;
  prevRef?: AnalyzedMixTrack | null;
  poolTracks: SpotifyTrackItem[];
  userMetaMap: Record<string, TrackUserMeta>;
  userMeta?: TrackUserMeta;
  audio?: AudioAnalysisEntry;
  artistGenresMap?: Record<string, string[]>;
  allKnownGenres: string[];
  onUpdateArtistGenres?: (artistKeys: string[], genres: string[]) => void;
  onClose: () => void;
}

function InlineTrackQuickRate({
  analyzed,
  prevRef,
  poolTracks,
  userMetaMap,
  userMeta,
  audio,
  artistGenresMap,
  allKnownGenres,
  onUpdateArtistGenres,
  onClose,
}: QuickRatePanelProps) {
  const [genreDraft, setGenreDraft] = useState('');
  const [measuringAudio, setMeasuringAudio] = useState(false);
  const [compareReason, setCompareReason] = useState<string | null>(null);
  const [compareToast, setCompareToast] = useState<string | null>(null);
  const [scanningOnline, setScanningOnline] = useState(false);
  const [onlineSignals, setOnlineSignals] = useState<
    Array<{ genre: string; reason: string; weight: number }>
  >([]);

  const track = analyzed.track;
  const trackKey = getTrackMetaKey(track);
  const inferred = useMemo(
    () => inferTrackStoryProfile(analyzed, userMeta, audio),
    [analyzed, userMeta, audio]
  );
  const currentEmotions = userMeta?.emotions ?? [];
  const activeShape = userMeta?.energyShape ?? inferred.energyShape;
  const energy = analyzed.mood.energy;

  const anchorRuler = useMemo(
    () => findNearestCalibratedAnchors(energy, trackKey, poolTracks, userMetaMap),
    [energy, trackKey, poolTracks, userMetaMap]
  );

  const artistKeys = useMemo(
    () =>
      (track.artists ?? [])
        .flatMap((a) => [a.name.toLowerCase(), a.id ?? ''])
        .filter(Boolean),
    [track.artists]
  );

  const artistGenres = useMemo(() => {
    const map = artistGenresMap ?? {};
    const out: string[] = [];
    for (const k of artistKeys) {
      for (const g of map[k] ?? []) {
        if (!out.includes(g)) out.push(g);
      }
    }
    return out;
  }, [artistGenresMap, artistKeys]);

  const smartGenreSuggestions = useMemo(() => {
    const existingSet = new Set(allKnownGenres);
    const list = suggestTrackGenresFromMetadata(track, artistGenresMap ?? {}, {
      bpm: audio?.bpm ?? analyzed.mood.bpm,
      energy: analyzed.mood.energy,
      existingSystemGenres: existingSet,
      onlineSignals,
    });
    const curSet = new Set(artistGenres.map((g) => g.toLowerCase()));
    return list.filter((s) => !curSet.has(s.genre.toLowerCase())).slice(0, 6);
  }, [
    track,
    artistGenresMap,
    audio?.bpm,
    analyzed.mood.bpm,
    analyzed.mood.energy,
    allKnownGenres,
    onlineSignals,
    artistGenres,
  ]);

  const setEnergy = (val: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(val * 10) / 10));
    saveTrackUserMeta(track, {
      manualEnergy: clamped,
      manualMood: clamped >= 68 ? 'peak' : clamped >= 42 ? 'mid' : 'chill',
    });
  };

  const toggleEmotion = (emo: StoryEmotion) => {
    // Only edit explicit user selections so guessed tags don't auto-lock by mistake
    const base = userMeta?.emotions ?? [];
    const exists = base.includes(emo);
    const next = exists ? base.filter((x) => x !== emo) : [...base, emo].slice(-3);
    saveTrackUserMeta(track, { emotions: next.length > 0 ? next : null });
  };

  const addGenreToArtist = (rawGenre: string) => {
    const norm = normalizeGenreName(rawGenre) || rawGenre.trim().toLowerCase();
    if (!norm) return;
    if (onUpdateArtistGenres && artistKeys.length > 0) {
      if (!artistGenres.includes(norm)) {
        onUpdateArtistGenres(artistKeys, [...artistGenres, norm]);
      }
    } else {
      const prevTags = userMeta?.customTags ?? [];
      if (!prevTags.includes(norm)) {
        saveTrackUserMeta(track, { customTags: [...prevTags, norm] });
      }
    }
  };

  const handleAddGenreSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!genreDraft.trim()) return;
    addGenreToArtist(genreDraft);
    setGenreDraft('');
  };

  const handleScanOnlineGenres = async () => {
    const inspect = window.spotifyBridge?.inspectTrackGenres;
    if (!inspect || scanningOnline) return;
    setScanningOnline(true);
    try {
      const res = await inspect({
        trackName: track.name,
        artistName: track.artists?.[0]?.name ?? '',
        artistNames: (track.artists ?? []).map((a) => a.name),
      });
      setOnlineSignals(res?.signals ?? []);
    } catch {
      // Ignore network failure
    } finally {
      setScanningOnline(false);
    }
  };

  const handleRelativeCompare = (delta: number) => {
    if (!prevRef) return;
    const res = recordSmartRelativeMood(
      track,
      prevRef.track,
      { energy: prevRef.mood.energy, isManual: prevRef.mood.isManual },
      delta,
      compareReason
    );
    setCompareToast(
      res.mode === 'locked'
        ? `🔒 Chốt theo mốc: ${res.energy}/100`
        : `📝 Đã ghi Note tự học (${delta >= 0 ? `+${delta}` : delta})`
    );
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="mt-2 p-2.5 rounded-xl bg-black/60 border border-cyan-400/35 space-y-2 text-[10px]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-cyan-200 flex items-center gap-1">
          <SlidersHorizontal className="w-3 h-3" />
          Chỉnh Stat, Thể loại &amp; Cảm xúc (tự học toàn app)
        </span>
        <button
          type="button"
          onClick={onClose}
          className="text-zinc-400 hover:text-white cursor-pointer"
          title="Đóng chỉnh sửa"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Row 1: Tier S/A/B/C/D + Mood Slider & Presets */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <span className="text-zinc-400 font-semibold">Tier:</span>
          {(['S', 'A', 'B', 'C', 'D'] as TrackTier[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() =>
                saveTrackUserMeta(track, { tier: userMeta?.tier === t ? null : t })
              }
              className={`w-5 h-5 rounded font-black cursor-pointer ${
                userMeta?.tier === t
                  ? 'bg-amber-400 text-black'
                  : 'bg-white/10 text-zinc-300 hover:bg-white/20'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="flex-1 min-w-[200px] flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setEnergy(energy - 8)}
            className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 font-bold cursor-pointer hover:bg-cyan-500/30"
          >
            -8
          </button>
          <div
            className="relative flex-1 h-2 rounded-full bg-black/55 border border-white/10 overflow-hidden"
            title="Thanh Mood tham khảo — chỉnh nhanh bằng So với bài trước, Thước mốc đã cân, hoặc nút -8/+8"
          >
            <div
              className="h-full bg-gradient-to-r from-indigo-400 via-cyan-400 via-amber-400 to-rose-500 rounded-full transition-all"
              style={{ width: `${Math.max(2, Math.min(100, energy))}%` }}
            />
          </div>
          <button
            type="button"
            onClick={() => setEnergy(energy + 8)}
            className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 font-bold cursor-pointer hover:bg-rose-500/30"
          >
            +8
          </button>
          <span className="w-10 text-right font-mono font-bold text-amber-300" title="Chỉ số Mood tham khảo">
            {energy}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setEnergy(energy)}
            className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 font-bold cursor-pointer"
            title="Khóa mức Mood hiện tại"
          >
            ✓ Hợp lý
          </button>
          <button
            type="button"
            onClick={() =>
              saveTrackUserMeta(track, { manualEnergy: null, manualMood: null })
            }
            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-zinc-200 cursor-pointer"
            title="Quay về tính tự động"
          >
            ↺ Tự động
          </button>
          <button
            type="button"
            disabled={measuringAudio}
            onClick={async () => {
              setMeasuringAudio(true);
              await analyzeSingleTrackAudio(track).catch(() => null);
              setMeasuringAudio(false);
            }}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/35 text-cyan-200 font-semibold cursor-pointer disabled:opacity-50"
            title="Đo sóng âm 30s (BPM, dBFS, dạng năng lượng bài)"
          >
            <Waves className="w-2.5 h-2.5" />
            {measuringAudio ? '...' : 'Đo sóng'}
          </button>
        </div>
      </div>

      {/* Row 1b: Anchor Ruler (2-3 nearest manually calibrated tracks so user has real landmarks) */}
      <div className="px-2 py-1 rounded-lg bg-white/[0.03] border border-white/[0.08] flex flex-wrap items-center justify-between gap-1.5 text-[9px]">
        <span className="text-zinc-400 font-semibold shrink-0">Thước mốc đã cân:</span>
        {anchorRuler.lower || anchorRuler.upper ? (
          <div className="flex flex-wrap items-center gap-1.5 flex-1 justify-end">
            {anchorRuler.lower && (
              <button
                type="button"
                onClick={() => setEnergy(Math.max(0, anchorRuler.lower!.energy - 5))}
                className="px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-cyan-200 truncate max-w-[140px] cursor-pointer"
                title={`Đặt nhẹ hơn "${anchorRuler.lower.track.name}" (${anchorRuler.lower.energy})`}
              >
                ← {anchorRuler.lower.track.name} ({anchorRuler.lower.energy})
              </button>
            )}
            {anchorRuler.lower && anchorRuler.upper && (
              <button
                type="button"
                onClick={() =>
                  setEnergy((anchorRuler.lower!.energy + anchorRuler.upper!.energy) / 2)
                }
                className="px-1.5 py-0.5 rounded bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 font-bold cursor-pointer"
                title="Chốt nằm chính giữa 2 bài mốc"
              >
                Nằm giữa ({Math.round(((anchorRuler.lower.energy + anchorRuler.upper.energy) / 2) * 10) / 10})
              </button>
            )}
            {anchorRuler.upper && (
              <button
                type="button"
                onClick={() => setEnergy(Math.min(100, anchorRuler.upper!.energy + 5))}
                className="px-1.5 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-200 truncate max-w-[140px] cursor-pointer"
                title={`Đặt mạnh hơn "${anchorRuler.upper.track.name}" (${anchorRuler.upper.energy})`}
              >
                {anchorRuler.upper.track.name} ({anchorRuler.upper.energy}) →
              </button>
            )}
          </div>
        ) : (
          <span className="text-zinc-500">
            Cân tay vài bài quen (✓ Hợp lý) để tạo thước mốc ướm nhanh
          </span>
        )}
      </div>

      {/* Row 2: Compare vs Prev Track (Locked Anchor vs Self-Learning Relative Note) */}
      {prevRef && (
        <div className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.08] space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[9px]">
            <span className="text-zinc-300 truncate">
              So với bài trước:{' '}
              <strong className="text-white">{prevRef.track.name}</strong>{' '}
              <span className="text-cyan-300 font-mono">({prevRef.mood.energy})</span>
            </span>
            <span
              className={`px-1.5 py-0.2 rounded font-bold shrink-0 ${
                prevRef.mood.isManual
                  ? 'bg-emerald-500/20 text-emerald-200'
                  : 'bg-purple-500/20 text-purple-200'
              }`}
            >
              {prevRef.mood.isManual ? '🔒 Đã cân → chốt thẳng' : '📝 Chưa cân → Note tự học'}
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {MOOD_COMPARE_REASONS.map((rs) => (
              <button
                key={rs}
                type="button"
                onClick={() => setCompareReason((cur) => (cur === rs ? null : rs))}
                className={`px-1.5 py-0.2 rounded-full border text-[9px] cursor-pointer ${
                  compareReason === rs
                    ? 'bg-cyan-400/20 border-cyan-400 text-cyan-200 font-semibold'
                    : 'bg-black/30 border-white/10 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {rs}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-5 gap-1">
            {[
              { label: 'Nhẹ hẳn (-14)', delta: -14, cls: 'bg-indigo-500/20 text-indigo-200' },
              { label: 'Nhẹ (-6)', delta: -6, cls: 'bg-cyan-500/20 text-cyan-200' },
              { label: 'Ngang (=)', delta: 0, cls: 'bg-white/10 text-white' },
              { label: 'Mạnh (+6)', delta: 6, cls: 'bg-amber-500/20 text-amber-200' },
              { label: 'Mạnh hẳn (+14)', delta: 14, cls: 'bg-rose-500/20 text-rose-200' },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => handleRelativeCompare(opt.delta)}
                className={`py-1 rounded text-[9px] font-bold cursor-pointer hover:brightness-125 ${opt.cls}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {compareToast && <div className="text-[9px] text-emerald-300 font-semibold">{compareToast}</div>}

          {userMeta?.relativeMoodNotes && userMeta.relativeMoodNotes.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {userMeta.relativeMoodNotes.map((n) => (
                <span
                  key={n.refKey}
                  className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-purple-500/15 border border-purple-400/30 text-[9px] text-purple-200"
                >
                  Note: {n.delta >= 0 ? `+${n.delta}` : n.delta} so với {n.refName}
                  {n.reason ? ` (${n.reason})` : ''}
                  <button
                    type="button"
                    onClick={() => removeRelativeMoodNote(track, n.refKey)}
                    className="hover:text-rose-300 cursor-pointer font-bold"
                    title="Xóa note này"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Row 3: 9 Emotion Chips (Fixed single-click + Confirm Inferred button) */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1 text-zinc-400">
          <span>
            Cảm xúc bài này{' '}
            {currentEmotions.length === 0
              ? '(viền đứt: suy luận — bấm để gán đúng):'
              : `(đã gán ${currentEmotions.length}):`}
          </span>
          <div className="flex items-center gap-2">
            {currentEmotions.length === 0 && inferred.topEmotions.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  saveTrackUserMeta(track, { emotions: inferred.topEmotions })
                }
                className="px-1.5 py-0.2 rounded bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 font-semibold cursor-pointer hover:brightness-110"
              >
                ✓ Khớp suy luận
              </button>
            )}
            {currentEmotions.length > 0 && (
              <button
                type="button"
                onClick={() => saveTrackUserMeta(track, { emotions: null })}
                className="text-zinc-500 hover:text-zinc-200 underline cursor-pointer"
              >
                Về suy luận
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {STORY_EMOTION_OPTIONS.map((emo) => {
            const explicit = currentEmotions.includes(emo.id);
            const guessed = currentEmotions.length === 0 && inferred.topEmotions.includes(emo.id);
            return (
              <button
                key={emo.id}
                type="button"
                onClick={() => toggleEmotion(emo.id)}
                className={`px-1.5 py-0.5 rounded-full border text-[10px] font-semibold cursor-pointer transition ${
                  explicit
                    ? emo.chipCls
                    : guessed
                      ? 'bg-white/10 border-dashed border-white/30 text-zinc-200'
                      : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {emo.icon} {emo.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 4: Unified Artist Genre Tagging (Primary ★ + Smart Suggestions + Online Scan + Autocomplete) */}
      <div className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.08] space-y-1.5">
        <div className="flex items-center justify-between gap-1">
          <span className="font-semibold text-purple-200">
            Thể loại ({track.artists?.[0]?.name ?? 'Nghệ sĩ'}) • Đồng bộ Bar Chart &amp; Mood:
          </span>
          <button
            type="button"
            disabled={scanningOnline}
            onClick={() => void handleScanOnlineGenres()}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/35 text-purple-200 font-semibold cursor-pointer disabled:opacity-50"
            title="Tra cứu MusicBrainz / Deezer / iTunes"
          >
            <Globe className="w-2.5 h-2.5" />
            {scanningOnline ? 'Đang quét...' : 'Quét Online'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {artistGenres.length === 0 ? (
            <span className="text-zinc-500 text-[9px]">Chưa có thể loại nghệ sĩ</span>
          ) : (
            artistGenres.map((g, idx) => (
              <span
                key={g}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[9px] font-semibold ${
                  idx === 0
                    ? 'bg-amber-400/20 border-amber-400/45 text-amber-200'
                    : 'bg-purple-500/20 border-purple-400/35 text-purple-200'
                }`}
              >
                {idx !== 0 && onUpdateArtistGenres && artistKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateArtistGenres(artistKeys, [g, ...artistGenres.filter((x) => x !== g)])
                    }
                    className="hover:text-amber-300 cursor-pointer"
                    title="Đặt làm thể loại chính (Primary #1)"
                  >
                    ★
                  </button>
                )}
                {idx === 0 && <span title="Primary #1">★</span>}
                {g}
                {onUpdateArtistGenres && artistKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateArtistGenres(artistKeys, artistGenres.filter((x) => x !== g))
                    }
                    className="hover:text-rose-300 cursor-pointer font-bold"
                    title="Xóa thể loại"
                  >
                    ×
                  </button>
                )}
              </span>
            ))
          )}
        </div>

        {smartGenreSuggestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[9px] text-zinc-500">Gợi ý:</span>
            {smartGenreSuggestions.map((s) => (
              <button
                key={s.genre}
                type="button"
                onClick={() => addGenreToArtist(s.genre)}
                title={s.reason}
                className="px-1.5 py-0.2 rounded-full bg-white/10 hover:bg-purple-500/30 border border-white/10 text-[9px] text-zinc-200 cursor-pointer"
              >
                + {s.genre}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-zinc-400">Dạng bài:</span>
            {TRACK_SHAPE_OPTIONS.filter((s) => s.id !== 'any').map((sh) => (
              <button
                key={sh.id}
                type="button"
                onClick={() =>
                  saveTrackUserMeta(track, {
                    energyShape:
                      userMeta?.energyShape === sh.id ? null : (sh.id as TrackEnergyShape),
                  })
                }
                className={`px-1.5 py-0.5 rounded-full border text-[9px] font-semibold cursor-pointer ${
                  activeShape === sh.id
                    ? 'bg-purple-500/25 border-purple-400/50 text-purple-100'
                    : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {sh.shortLabel}
              </button>
            ))}
          </div>

          <form onSubmit={handleAddGenreSubmit} className="inline-flex items-center gap-1">
            <input
              type="text"
              list="story-genre-datalist"
              value={genreDraft}
              onChange={(e) => setGenreDraft(e.target.value)}
              placeholder="+ thể loại (Enter)..."
              className="w-36 bg-black/50 border border-purple-400/30 rounded-full px-2 py-0.5 text-[10px] text-white focus:outline-none focus:border-purple-400"
            />
            <button
              type="submit"
              className="px-2 py-0.5 rounded-full bg-purple-500/25 hover:bg-purple-500/40 text-purple-100 font-semibold cursor-pointer"
            >
              + Thêm
            </button>
          </form>
        </div>
      </div>

      {/* Row 5: Persistent Story Role Tags */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
        <span className="text-zinc-400 font-semibold">Vai trò trong truyện:</span>
        <div className="flex flex-wrap items-center gap-1">
          {STORY_ROLE_OPTIONS.map((role) => {
            const active = Boolean(userMeta?.storyRoles?.includes(role.id));
            return (
              <button
                key={role.id}
                type="button"
                title={role.desc}
                onClick={() => {
                  const cur = userMeta?.storyRoles ?? [];
                  const next = cur.includes(role.id)
                    ? cur.filter((r) => r !== role.id)
                    : [...cur, role.id].slice(-2);
                  saveTrackUserMeta(track, { storyRoles: next.length > 0 ? next : null });
                }}
                className={`px-1.5 py-0.5 rounded-full border text-[9px] font-semibold cursor-pointer ${
                  active
                    ? role.chipCls
                    : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {role.icon} {role.shortLabel}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function StoryQueueBuilder({
  pool,
  userMetaMap,
  audioCache,
  artistGenresMap,
  playingTrack,
  blueprint,
  onBlueprintChange,
  slots,
  onSlotsChange,
  onPreviewTrack,
  onBackToMixSetup,
  onUpdateArtistGenres,
}: StoryQueueBuilderProps) {
  const [blueprintOpen, setBlueprintOpen] = useState(true);
  const [activeSlotIdx, setActiveSlotIdx] = useState(0);
  const [recOffset, setRecOffset] = useState(0);
  const [candidateTab, setCandidateTab] = useState<'recommend' | 'tray' | 'search'>('recommend');
  const [manualQuery, setManualQuery] = useState('');
  const [onlyScannedFilter, setOnlyScannedFilter] = useState(false);
  const [pinnedUris, setPinnedUris] = useState<string[]>([]);
  const [recentReviewedUris, setRecentReviewedUris] = useState<string[]>([]);
  const [assignPickerUri, setAssignPickerUri] = useState<string | null>(null);
  const [editingUri, setEditingUri] = useState<string | null>(null);
  const [draggedSlotIdx, setDraggedSlotIdx] = useState<number | null>(null);
  const [dragOverSlotIdx, setDragOverSlotIdx] = useState<number | null>(null);
  const [batchScanProgress, setBatchScanProgress] = useState<{
    done: number;
    total: number;
    trackName: string;
  } | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  const measuredAttemptRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      batchAbortRef.current?.abort();
    };
  }, []);

  const poolV2Stats = useMemo(() => {
    let v2 = 0;
    let needsScan = 0;
    for (const item of pool) {
      const e = audioCache[getTrackAudioKey(item.track)];
      if (e && e.dspVersion === 2) v2 += 1;
      else needsScan += 1;
    }
    return { v2, needsScan };
  }, [pool, audioCache]);

  const specs = useMemo(() => buildStorySlotSpecs(blueprint), [blueprint]);

  const poolByUri = useMemo(
    () => new Map(pool.map((item) => [item.track.uri, item])),
    [pool]
  );

  const poolTracks = useMemo(() => pool.map((p) => p.track), [pool]);

  const allKnownGenres = useMemo(() => {
    const s = new Set<string>();
    for (const c of CANONICAL_GENRES) s.add(c.id);
    for (const gs of Object.values(artistGenresMap ?? {})) {
      for (const g of gs) s.add(g);
    }
    for (const item of pool) {
      for (const t of item.mood.tags) s.add(t);
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [artistGenresMap, pool]);

  const safeActiveIdx = Math.max(0, Math.min(specs.length - 1, activeSlotIdx));
  const activeSpec = specs[safeActiveIdx];
  const activeSlot = slots[safeActiveIdx];

  const usedUrisExcludingActive = useMemo(() => {
    const set = new Set<string>();
    slots.forEach((sl, idx) => {
      if (idx !== safeActiveIdx && sl.trackUri) set.add(sl.trackUri);
    });
    return set;
  }, [slots, safeActiveIdx]);

  const prevPlacedItem =
    safeActiveIdx > 0 && slots[safeActiveIdx - 1]?.trackUri
      ? poolByUri.get(slots[safeActiveIdx - 1].trackUri!) ?? null
      : null;
  const nextPlacedItem =
    safeActiveIdx < slots.length - 1 && slots[safeActiveIdx + 1]?.trackUri
      ? poolByUri.get(slots[safeActiveIdx + 1].trackUri!) ?? null
      : null;

  const placedTracks = useMemo(() => {
    return slots
      .map((s) => (s.trackUri ? poolByUri.get(s.trackUri) ?? null : null))
      .filter(Boolean) as AnalyzedMixTrack[];
  }, [slots, poolByUri]);

  const recommendations = useMemo(() => {
    if (!activeSpec) return [];
    const excluded = new Set(usedUrisExcludingActive);
    if (activeSlot?.trackUri) excluded.add(activeSlot.trackUri);
    return recommendCandidatesForSlot(pool, activeSpec, blueprint, {
      excludedUris: excluded,
      prevItem: prevPlacedItem,
      nextItem: nextPlacedItem,
      placedItems: placedTracks,
      onlyMeasuredOrManual: onlyScannedFilter,
      userMetaMap,
      audioCache,
      limit: 5,
      offset: recOffset,
    });
  }, [
    pool,
    activeSpec,
    blueprint,
    usedUrisExcludingActive,
    activeSlot?.trackUri,
    prevPlacedItem,
    nextPlacedItem,
    placedTracks,
    onlyScannedFilter,
    userMetaMap,
    audioCache,
    recOffset,
  ]);

  // Background-measure up to 3 unmeasured recommended tracks so visible cards upgrade to real BPM/RMS/ReplayGain scores
  useEffect(() => {
    if (batchScanProgress) return;
    const missing = recommendations
      .filter((r) => {
        const key = getTrackAudioKey(r.item.track);
        return !audioCache[key] && !measuredAttemptRef.current.has(key);
      })
      .slice(0, 3);
    if (missing.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const r of missing) {
        if (cancelled) break;
        const key = getTrackAudioKey(r.item.track);
        measuredAttemptRef.current.add(key);
        await analyzeSingleTrackAudio(r.item.track).catch(() => null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [recommendations, audioCache, batchScanProgress]);

  const manualCandidates = useMemo(() => {
    if (candidateTab !== 'search') return [];
    const q = manualQuery.trim().toLowerCase();
    return pool
      .filter((item) => {
        if (usedUrisExcludingActive.has(item.track.uri)) return false;
        if (!q) return true;
        return (
          item.track.name.toLowerCase().includes(q) ||
          (item.track.artists ?? []).some((a) => a.name.toLowerCase().includes(q)) ||
          item.mood.tags.some((t) => t.includes(q))
        );
      })
      .slice(0, 30);
  }, [candidateTab, manualQuery, pool, usedUrisExcludingActive]);

  const trayItems = useMemo(() => {
    const pinnedSet = new Set(pinnedUris);
    const orderedUris = Array.from(new Set([...pinnedUris, ...recentReviewedUris]));
    const items: Array<{ item: AnalyzedMixTrack; pinned: boolean; matchPct: number | null }> = [];
    for (const uri of orderedUris) {
      if (usedUrisExcludingActive.has(uri) || activeSlot?.trackUri === uri) continue;
      const item = poolByUri.get(uri);
      if (!item) continue;
      const score = activeSpec
        ? scoreCandidateForSlot(item, activeSpec, blueprint, {
            prevItem: prevPlacedItem,
            nextItem: nextPlacedItem,
            placedItems: placedTracks,
            userMeta: getTrackUserMeta(item.track, userMetaMap),
            audio: audioCache[getTrackAudioKey(item.track)],
          }).matchPct
        : null;
      items.push({ item, pinned: pinnedSet.has(uri), matchPct: score });
    }
    return items;
  }, [
    pinnedUris,
    recentReviewedUris,
    usedUrisExcludingActive,
    activeSlot?.trackUri,
    poolByUri,
    activeSpec,
    blueprint,
    prevPlacedItem,
    nextPlacedItem,
    placedTracks,
    userMetaMap,
    audioCache,
  ]);

  const totalDurationMs = useMemo(
    () => placedTracks.reduce((sum, x) => sum + (x.track.duration_ms || 0), 0),
    [placedTracks]
  );

  // Target vs Actual Energy Curve SVG
  const curveSvg = useMemo(() => {
    if (specs.length < 2) return null;
    const width = 540;
    const height = 74;
    const padX = 10;
    const padY = 12;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const act1End = specs.findIndex((s) => s.act === 2);
    const act2End = specs.findIndex((s) => s.act === 3);

    const nodes = specs.map((sp, i) => {
      const x = padX + (i / (specs.length - 1)) * innerW;
      const targetY = padY + (1 - sp.targetEnergy / 100) * innerH;
      const slotUri = slots[i]?.trackUri;
      const placed = slotUri ? poolByUri.get(slotUri) ?? null : null;
      const actualY = placed ? padY + (1 - placed.mood.energy / 100) * innerH : null;
      return { x, targetY, actualY, sp, placed, locked: Boolean(slots[i]?.locked), i };
    });

    const targetPath = nodes
      .map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x.toFixed(1)} ${n.targetY.toFixed(1)}`)
      .join(' ');
    const actualNodes = nodes.filter((n) => n.actualY !== null);
    const actualPath =
      actualNodes.length >= 2
        ? actualNodes
            .map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x.toFixed(1)} ${n.actualY!.toFixed(1)}`)
            .join(' ')
        : '';

    const div1X =
      act1End > 0 ? (nodes[act1End - 1].x + nodes[act1End].x) / 2 : width * 0.25;
    const div2X =
      act2End > 0 ? (nodes[act2End - 1].x + nodes[act2End].x) / 2 : width * 0.75;

    return { width, height, nodes, targetPath, actualPath, div1X, div2X };
  }, [specs, slots, poolByUri]);

  const selectTrackForSlot = (slotIdx: number, uri: string) => {
    const next = slots.map((s, idx) =>
      idx === slotIdx ? { ...s, trackUri: uri } : s
    );
    onSlotsChange(next);
    setRecOffset(0);

    // Auto-advance to the next empty slot like a Survey
    const nextEmptyAfter = next.findIndex((s, idx) => idx > slotIdx && !s.trackUri);
    if (nextEmptyAfter !== -1) {
      setActiveSlotIdx(nextEmptyAfter);
      return;
    }
    const anyEmpty = next.findIndex((s) => !s.trackUri);
    if (anyEmpty !== -1) {
      setActiveSlotIdx(anyEmpty);
    } else if (slotIdx < next.length - 1) {
      setActiveSlotIdx(slotIdx + 1);
    }
  };

  const recordReviewed = (uri: string) => {
    setRecentReviewedUris((prev) => [uri, ...prev.filter((u) => u !== uri)].slice(0, 14));
  };

  const togglePinned = (uri: string) => {
    setPinnedUris((prev) =>
      prev.includes(uri) ? prev.filter((u) => u !== uri) : [uri, ...prev]
    );
  };

  const findBestSlotForRole = (role: StoryRole): number => {
    const emptyMatching = specs.findIndex(
      (sp, idx) => sp.role === role && !slots[idx]?.trackUri
    );
    if (emptyMatching !== -1) return emptyMatching;
    const anyMatching = specs.findIndex((sp) => sp.role === role);
    if (anyMatching !== -1) return anyMatching;
    if (role === 'opener') return 0;
    if (role === 'ending') return Math.max(0, specs.length - 1);
    return Math.floor(specs.length / 2);
  };

  const assignTrackToRoleOrSlot = (
    track: SpotifyTrackItem,
    targetSlotIdx: number,
    tagRole?: StoryRole,
    stayOnCurrentSlot = true
  ) => {
    if (targetSlotIdx < 0 || targetSlotIdx >= slots.length) return;
    if (tagRole) {
      const meta = getTrackUserMeta(track, userMetaMap);
      const cur = meta?.storyRoles ?? [];
      if (!cur.includes(tagRole)) {
        saveTrackUserMeta(track, { storyRoles: [...cur, tagRole].slice(-2) });
      }
    }
    const next = slots.map((s, idx) => {
      if (idx === targetSlotIdx) return { ...s, trackUri: track.uri, locked: true };
      if (s.trackUri === track.uri) return { ...s, trackUri: null, locked: false };
      return s;
    });
    onSlotsChange(next);
    setAssignPickerUri(null);
    if (!stayOnCurrentSlot) {
      setActiveSlotIdx(targetSlotIdx);
      setRecOffset(0);
    }
  };

  const handleAutoFill = (replaceUnlocked: boolean) => {
    const filled = autoFillStorySlots(
      pool,
      slots,
      specs,
      blueprint,
      userMetaMap,
      audioCache,
      {
        replaceUnlocked,
        varietyJitter: replaceUnlocked,
        onlyMeasuredOrManual: onlyScannedFilter,
      }
    );
    onSlotsChange(filled);
  };

  const handleClearUnlocked = () => {
    onSlotsChange(
      slots.map((s) => (s.locked ? s : { ...s, trackUri: null }))
    );
    const firstUnlocked = slots.findIndex((s) => !s.locked);
    if (firstUnlocked !== -1) setActiveSlotIdx(firstUnlocked);
  };

  const handleMoveSlot = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    const copy = [...slots];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    onSlotsChange(copy);
    setActiveSlotIdx(toIdx);
  };

  const handleInsertAfter = (afterIdx: number) => {
    const newSlot: StorySlotState = {
      id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      trackUri: null,
      locked: false,
    };
    const nextSlots = [...slots];
    nextSlots.splice(afterIdx + 1, 0, newSlot);
    onBlueprintChange({ ...blueprint, trackCount: nextSlots.length });
    onSlotsChange(nextSlots);
    setActiveSlotIdx(afterIdx + 1);
    setRecOffset(0);
  };

  const handleToggleEmotion = (emo: StoryEmotion) => {
    const cur = blueprint.coreEmotions;
    if (cur.includes(emo)) {
      if (cur.length === 1) return;
      onBlueprintChange({ ...blueprint, coreEmotions: cur.filter((x) => x !== emo) });
    } else if (cur.length < 2) {
      onBlueprintChange({ ...blueprint, coreEmotions: [...cur, emo] });
    } else {
      onBlueprintChange({ ...blueprint, coreEmotions: [cur[1], emo] });
    }
  };

  const handleToggleAct1Emotion = (emo: StoryEmotion) => {
    const cur = blueprint.act1Emotions ?? [];
    if (cur.includes(emo)) {
      const next = cur.filter((x) => x !== emo);
      onBlueprintChange({ ...blueprint, act1Emotions: next.length > 0 ? next : null });
    } else if (cur.length < 2) {
      onBlueprintChange({ ...blueprint, act1Emotions: [...cur, emo] });
    } else {
      onBlueprintChange({ ...blueprint, act1Emotions: [cur[1], emo] });
    }
  };

  const handleBatchScanPool = async () => {
    if (batchScanProgress) return;
    const ctrl = new AbortController();
    batchAbortRef.current = ctrl;
    setBatchScanProgress({ done: 0, total: poolV2Stats.needsScan, trackName: '' });
    try {
      await analyzeTracksBatchAudio(
        pool.map((p) => p.track),
        {
          maxTracks: pool.length,
          concurrency: 3,
          signal: ctrl.signal,
          onProgress: (info) => setBatchScanProgress(info),
        }
      );
    } finally {
      batchAbortRef.current = null;
      setBatchScanProgress(null);
    }
  };

  const arcMeta = CLIMAX_ARC_OPTIONS.find((a) => a.id === blueprint.climaxArc);
  const endingMeta = ENDING_OPTIONS.find((e) => e.id === blueprint.ending);
  const ratioMeta = ACT_RATIO_OPTIONS.find((r) => r.id === blueprint.actRatio);

  if (pool.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3 min-h-0">
        <Film className="w-10 h-10 text-cyan-300 opacity-80" />
        <h4 className="text-base font-bold text-white">Chưa có bài nào trong Nguồn nhạc đang chọn</h4>
        <p className="text-xs text-zinc-400 max-w-md">
          Hãy quay lại chọn ít nhất 1 Playlist, Top Tracks hoặc Liked Songs (hoặc nới bộ lọc Skip/Tag), rồi Story Builder sẽ tính điểm và gợi ý từng bài cho câu chuyện 3 Hồi của bạn.
        </p>
        <button
          type="button"
          onClick={onBackToMixSetup}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-cyan-400 text-black text-xs font-black cursor-pointer hover:brightness-110"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Chọn Playlist / Nguồn nhạc
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Collapsible Story Blueprint Header */}
      <div className="px-4 py-2.5 border-b border-white/10 bg-black/30 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackToMixSetup}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-zinc-200 cursor-pointer shrink-0"
              title="Quay lại chọn Playlist nguồn / bộ lọc"
            >
              <ArrowLeft className="w-3 h-3" />
              Nguồn nhạc ({pool.length} bài)
            </button>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 text-[11px] font-bold">
              <Film className="w-3 h-3" />
              {arcMeta?.label}
            </span>
            <span className="px-2 py-1 rounded-full bg-purple-500/15 border border-purple-400/35 text-purple-200 text-[11px] font-semibold">
              {blueprint.coreEmotions.map((e) => `${getEmotionMeta(e).icon} ${getEmotionMeta(e).shortLabel}`).join(' + ')}
            </span>
            <span className="px-2 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[11px] font-semibold">
              Kết: {endingMeta?.icon} {endingMeta?.label}
            </span>
            <span className="text-[11px] text-zinc-400 hidden sm:inline">
              {blueprint.trackCount} bài • {ratioMeta?.label}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {batchScanProgress ? (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-[10px] text-cyan-200 font-semibold max-w-[260px]">
                <Waves className="w-3 h-3 animate-pulse shrink-0" />
                <span className="truncate">
                  Đo sóng {batchScanProgress.done}/{batchScanProgress.total}
                  {batchScanProgress.trackName ? ` • ${batchScanProgress.trackName}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => batchAbortRef.current?.abort()}
                  className="px-1.5 py-0.2 rounded-full bg-rose-500/25 hover:bg-rose-500/40 text-rose-200 font-bold cursor-pointer shrink-0"
                >
                  Dừng
                </button>
              </div>
            ) : poolV2Stats.needsScan > 0 ? (
              <button
                type="button"
                onClick={() => void handleBatchScanPool()}
                title={`Đo sóng âm DSP v2 cho toàn bộ ${poolV2Stats.needsScan} bài chưa đo (${poolV2Stats.v2}/${pool.length} đã chuẩn v2)`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-[11px] font-bold text-cyan-200 cursor-pointer"
              >
                <Waves className="w-3 h-3" />
                Quét toàn kho ({poolV2Stats.needsScan})
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-semibold text-emerald-200">
                <Waves className="w-3 h-3" />
                {poolV2Stats.v2}/{pool.length} DSP v2
              </span>
            )}

            <button
              type="button"
              onClick={() => setBlueprintOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white cursor-pointer"
            >
              {blueprintOpen ? (
                <>
                  Thu gọn kịch bản <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  ⚙ Sửa kịch bản <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {blueprintOpen && (
          <div className="grid md:grid-cols-12 gap-3 pt-1 text-[11px]">
            {/* Col 1: Climax Arc + Track Shape */}
            <div className="md:col-span-4 space-y-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08]">
              <div className="font-bold text-cyan-300">1. Đường cong Cao trào &amp; Nhịp bài</div>
              <div className="grid grid-cols-1 gap-1">
                {CLIMAX_ARC_OPTIONS.map((arc) => (
                  <button
                    key={arc.id}
                    type="button"
                    onClick={() => onBlueprintChange({ ...blueprint, climaxArc: arc.id })}
                    className={`px-2 py-1 rounded-lg border text-left transition cursor-pointer flex items-center justify-between gap-2 ${
                      blueprint.climaxArc === arc.id
                        ? 'bg-cyan-400/20 border-cyan-400/60 text-white font-bold'
                        : 'bg-black/25 border-white/[0.06] text-zinc-300 hover:bg-white/[0.06]'
                    }`}
                    title={arc.desc}
                  >
                    <span className="truncate">{arc.label}</span>
                    <span className="text-[9px] text-zinc-400 truncate max-w-[155px]">{arc.desc}</span>
                  </button>
                ))}
              </div>
              <div className="pt-1 space-y-1">
                <div className="text-[10px] text-zinc-400 font-semibold">Ưu tiên nhịp bên trong bài hát:</div>
                <div className="flex flex-wrap gap-1">
                  {TRACK_SHAPE_OPTIONS.map((sh) => (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => onBlueprintChange({ ...blueprint, preferredTrackShape: sh.id })}
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold cursor-pointer ${
                        blueprint.preferredTrackShape === sh.id
                          ? 'bg-cyan-400 text-black border-cyan-300'
                          : 'bg-black/30 border-white/10 text-zinc-300 hover:text-white'
                      }`}
                    >
                      {sh.shortLabel}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Col 2: 9 Core Emotions + 5 Endings */}
            <div className="md:col-span-5 space-y-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08]">
              <div className="flex items-center justify-between">
                <span className="font-bold text-purple-300">2. Cảm xúc chủ đạo (chọn 1–2)</span>
                <span className="text-[10px] text-zinc-400">Act 1 → Act 2</span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {STORY_EMOTION_OPTIONS.map((emo) => {
                  const active = blueprint.coreEmotions.includes(emo.id);
                  return (
                    <button
                      key={emo.id}
                      type="button"
                      onClick={() => handleToggleEmotion(emo.id)}
                      title={emo.desc}
                      className={`px-2 py-1 rounded-lg border text-left text-[10px] font-semibold transition cursor-pointer truncate ${
                        active
                          ? emo.chipCls
                          : 'bg-black/25 border-white/[0.07] text-zinc-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      {emo.icon} {emo.shortLabel}
                    </button>
                  );
                })}
              </div>

              <div className="pt-1 space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-zinc-400 font-semibold">
                    Cảm xúc Act 1 khởi đầu (tùy chọn):
                  </span>
                  {blueprint.act1Emotions && blueprint.act1Emotions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onBlueprintChange({ ...blueprint, act1Emotions: null })}
                      className="text-cyan-300 hover:underline cursor-pointer"
                    >
                      Theo Act 2
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {STORY_EMOTION_OPTIONS.map((emo) => {
                    const active = Boolean(blueprint.act1Emotions?.includes(emo.id));
                    return (
                      <button
                        key={emo.id}
                        type="button"
                        onClick={() => handleToggleAct1Emotion(emo.id)}
                        className={`px-1.5 py-0.5 rounded-md border text-[9px] font-semibold cursor-pointer ${
                          active
                            ? emo.chipCls
                            : 'bg-black/25 border-white/[0.06] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {emo.icon} {emo.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-1 space-y-1">
                <div className="font-bold text-amber-300 text-[10px]">3. Cảm giác kết cục (Act 3 Ending):</div>
                <div className="flex flex-wrap gap-1">
                  {ENDING_OPTIONS.map((end) => (
                    <button
                      key={end.id}
                      type="button"
                      onClick={() => onBlueprintChange({ ...blueprint, ending: end.id })}
                      title={end.desc}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-semibold cursor-pointer ${
                        blueprint.ending === end.id
                          ? 'bg-amber-400 text-black border-amber-300 font-bold'
                          : 'bg-black/30 border-white/10 text-zinc-300 hover:text-white'
                      }`}
                    >
                      {end.icon} {end.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Col 3: Scale, Transition, Ratio & Guardrails */}
            <div className="md:col-span-3 space-y-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] flex flex-col justify-between">
              <div className="space-y-2">
                <div className="font-bold text-emerald-300">4. Quy mô &amp; Luật dựng</div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-zinc-400">
                    <span>Số bài:</span>
                    <div className="flex items-center gap-1">
                      {[9, 12, 15, 20, 24].map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => onBlueprintChange({ ...blueprint, trackCount: cnt })}
                          className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                            blueprint.trackCount === cnt
                              ? 'bg-emerald-400 text-black'
                              : 'bg-white/10 text-zinc-300 hover:text-white'
                          }`}
                        >
                          {cnt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-zinc-400">
                    <span>Tỉ lệ Hồi:</span>
                    <select
                      value={blueprint.actRatio}
                      onChange={(e) =>
                        onBlueprintChange({
                          ...blueprint,
                          actRatio: e.target.value as StoryBlueprint['actRatio'],
                        })
                      }
                      className="bg-black/60 border border-white/15 rounded px-2 py-0.5 text-[10px] text-white"
                    >
                      {ACT_RATIO_OPTIONS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-1 pt-0.5">
                    {(
                      [
                        { id: 'smooth', label: 'Chuyển mượt' },
                        { id: 'dramatic', label: 'Cắt kịch tính' },
                      ] as const
                    ).map((tr) => (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => onBlueprintChange({ ...blueprint, transitionStyle: tr.id })}
                        className={`py-1 rounded-lg border text-[10px] font-semibold cursor-pointer ${
                          blueprint.transitionStyle === tr.id
                            ? 'bg-cyan-400/20 border-cyan-400 text-cyan-200'
                            : 'bg-black/30 border-white/10 text-zinc-400'
                        }`}
                      >
                        {tr.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-1 pt-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() =>
                        onBlueprintChange({
                          ...blueprint,
                          tierPref:
                            blueprint.tierPref === 'prefer_sa'
                              ? 'only_sa'
                              : blueprint.tierPref === 'only_sa'
                                ? 'all'
                                : 'prefer_sa',
                        })
                      }
                      className={`px-2 py-0.5 rounded-full border cursor-pointer ${
                        blueprint.tierPref !== 'all'
                          ? 'bg-amber-400/20 border-amber-400/45 text-amber-200'
                          : 'bg-white/5 border-white/10 text-zinc-400'
                      }`}
                    >
                      {blueprint.tierPref === 'only_sa'
                        ? '★ Chỉ Tier S/A'
                        : blueprint.tierPref === 'prefer_sa'
                          ? '★ Ưu tiên S/A'
                          : 'Mọi Tier'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onBlueprintChange({
                          ...blueprint,
                          avoidRepeatArtist: !blueprint.avoidRepeatArtist,
                        })
                      }
                      className={`px-2 py-0.5 rounded-full border cursor-pointer ${
                        blueprint.avoidRepeatArtist
                          ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                          : 'bg-white/5 border-white/10 text-zinc-400'
                      }`}
                    >
                      {blueprint.avoidRepeatArtist ? '✓ Tránh trùng ca sĩ' : 'Trùng ca sĩ: Bật'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-1 text-[10px] text-zinc-400 pt-0.5">
                    <span>Chất âm:</span>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'tight', label: 'Đồng nhất' },
                          { id: 'balanced', label: 'Cân bằng' },
                          { id: 'diverse', label: 'Đa dạng' },
                        ] as Array<{ id: StoryCohesion; label: string }>
                      ).map((c) => {
                        const active = (blueprint.cohesion ?? 'balanced') === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => onBlueprintChange({ ...blueprint, cohesion: c.id })}
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold cursor-pointer ${
                              active
                                ? 'bg-purple-500/25 border-purple-400/50 text-purple-200'
                                : 'bg-black/30 border-white/10 text-zinc-400 hover:text-white'
                            }`}
                          >
                            {c.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setBlueprintOpen(false)}
                className="w-full py-1.5 rounded-xl bg-cyan-400 text-black text-[11px] font-black cursor-pointer hover:brightness-110"
              >
                Bắt đầu dựng truyện →
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main 2-Column Interactive Workspace */}
      <div className="flex-1 grid lg:grid-cols-12 min-h-0 overflow-hidden">
        {/* LEFT COLUMN: Survey-style Recommender for Active Slot */}
        <div className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-white/10 p-3.5 flex flex-col gap-2.5 min-h-0 overflow-y-auto">
          {activeSpec && (
            <>
              {/* Active Slot Spotlight */}
              <div className="p-3 rounded-2xl bg-gradient-to-r from-cyan-500/15 via-purple-500/10 to-amber-500/10 border border-white/15 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                        activeSpec.act === 1
                          ? 'bg-cyan-400 text-black'
                          : activeSpec.act === 2
                            ? 'bg-rose-400 text-black'
                            : 'bg-indigo-300 text-black'
                      }`}
                    >
                      ACT {activeSpec.act === 1 ? 'I' : activeSpec.act === 2 ? 'II' : 'III'}
                    </span>
                    <span className="text-sm font-black text-white truncate">
                      Cảnh {safeActiveIdx + 1}/{specs.length} • {activeSpec.beatLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={safeActiveIdx === 0}
                      onClick={() => {
                        setActiveSlotIdx((i) => Math.max(0, i - 1));
                        setRecOffset(0);
                      }}
                      className="p-1 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={safeActiveIdx >= specs.length - 1}
                      onClick={() => {
                        setActiveSlotIdx((i) => Math.min(specs.length - 1, i + 1));
                        setRecOffset(0);
                      }}
                      className="p-1 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="px-2 py-0.5 rounded-full bg-black/45 border border-white/15 text-cyan-200 font-bold">
                    Mood mục tiêu: ~{Math.round(activeSpec.targetEnergy)}/100
                  </span>
                  {activeSpec.targetEmotions.map((emo) => {
                    const m = getEmotionMeta(emo);
                    return (
                      <span
                        key={emo}
                        className={`px-2 py-0.5 rounded-full border font-semibold ${m.chipCls}`}
                      >
                        {m.icon} {m.shortLabel}
                      </span>
                    );
                  })}
                  {prevPlacedItem && (
                    <span className="text-zinc-300 truncate max-w-[210px]">
                      Nối sau: <strong>{prevPlacedItem.track.name}</strong> ({prevPlacedItem.mood.energy})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {candidateTab === 'recommend' && (
                      <button
                        type="button"
                        onClick={() => setRecOffset((o) => o + 1)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Đổi gợi ý khác
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setCandidateTab((t) => (t === 'tray' ? 'recommend' : 'tray'))
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold cursor-pointer ${
                        candidateTab === 'tray'
                          ? 'bg-amber-400 text-black border-amber-300'
                          : 'bg-black/35 border-white/15 text-amber-200 hover:bg-white/10'
                      }`}
                      title="Xem lại các bài đã ghim hoặc vừa nghe thử khi chuyển cảnh"
                    >
                      <Bookmark className="w-3 h-3" />
                      Giữ &amp; Vừa nghe ({trayItems.length})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCandidateTab((t) => (t === 'search' ? 'recommend' : 'search'))
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold cursor-pointer ${
                        candidateTab === 'search'
                          ? 'bg-purple-400 text-black border-purple-300'
                          : 'bg-black/35 border-white/15 text-zinc-200 hover:bg-white/10'
                      }`}
                    >
                      <Search className="w-3 h-3" />
                      Tìm thủ công
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAutoFill(false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/45 text-[11px] font-bold text-amber-200 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    Tự điền slot trống
                  </button>
                </div>

                {/* Pre-scan status + Only Measured/Manual Filter */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10 text-[10px]">
                  <span className="text-zinc-300">
                    Sóng âm DSP v2:{' '}
                    <strong className="text-cyan-300">
                      {poolV2Stats.v2}/{pool.length}
                    </strong>{' '}
                    bài
                    {batchScanProgress && (
                      <span className="text-cyan-200 ml-1.5">
                        (đang quét {batchScanProgress.done}/{batchScanProgress.total}...)
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {poolV2Stats.v2 > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setOnlyScannedFilter((v) => !v);
                          setRecOffset(0);
                        }}
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold cursor-pointer ${
                          onlyScannedFilter
                            ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-200'
                            : 'bg-black/35 border-white/15 text-zinc-300 hover:text-white'
                        }`}
                        title="Chỉ đề xuất và tự điền từ những bài đã đo sóng hoặc đã cân tay"
                      >
                        {onlyScannedFilter ? '✓ Chỉ bài đã đo / tự cân' : 'Lọc: Bài đã đo / tự cân'}
                      </button>
                    )}
                    {!batchScanProgress && poolV2Stats.needsScan > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleBatchScanPool()}
                        className="px-2 py-0.5 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-bold cursor-pointer"
                      >
                        🌊 Quét tất cả ({poolV2Stats.needsScan})
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Currently Playing Quick-Tag & Role Assign Strip */}
              {playingTrack && (() => {
                const nowMeta = getTrackUserMeta(playingTrack, userMetaMap);
                const nowRoles = nowMeta?.storyRoles ?? [];
                const inPool = poolByUri.has(playingTrack.uri);
                return (
                  <div className="px-2.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-400/30 space-y-1.5 text-[10px] shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="px-1.5 py-0.2 rounded bg-emerald-400 text-black font-black text-[9px] shrink-0">
                          ĐANG NGHE
                        </span>
                        <span className="font-bold text-white truncate">
                          {playingTrack.name}
                        </span>
                      </div>
                      {inPool && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => togglePinned(playingTrack.uri)}
                            className={`px-1.5 py-0.5 rounded-full border text-[9px] font-semibold cursor-pointer ${
                              pinnedUris.includes(playingTrack.uri)
                                ? 'bg-amber-400 text-black border-amber-300'
                                : 'bg-black/40 border-white/15 text-zinc-300'
                            }`}
                            title="Ghim vào Khay giữ bài"
                          >
                            🔖
                          </button>
                          <button
                            type="button"
                            onClick={() => selectTrackForSlot(safeActiveIdx, playingTrack.uri)}
                            className="px-2 py-0.5 rounded-full bg-emerald-400 text-black font-black text-[9px] cursor-pointer hover:brightness-110"
                          >
                            + Cảnh #{safeActiveIdx + 1}
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[9px] text-emerald-200/80 font-semibold mr-0.5">
                        Đặt nhanh vai trò{inPool ? ' & đưa vào cảnh' : ''}:
                      </span>
                      {STORY_ROLE_OPTIONS.map((role) => {
                        const targetSlot = findBestSlotForRole(role.id);
                        const hasRole = nowRoles.includes(role.id);
                        return (
                          <button
                            key={role.id}
                            type="button"
                            onClick={() => {
                              if (inPool) {
                                assignTrackToRoleOrSlot(playingTrack, targetSlot, role.id, true);
                              } else {
                                const next = hasRole
                                  ? nowRoles.filter((r) => r !== role.id)
                                  : [...nowRoles, role.id].slice(-2);
                                saveTrackUserMeta(playingTrack, {
                                  storyRoles: next.length > 0 ? next : null,
                                });
                              }
                            }}
                            title={
                              inPool
                                ? `Gán "${role.label}" & đưa thẳng vào Cảnh #${targetSlot + 1} (không mất Cảnh #${safeActiveIdx + 1})`
                                : `Gắn vai trò "${role.label}" cho bài đang phát`
                            }
                            className={`px-1.5 py-0.2 rounded-full border text-[9px] font-semibold cursor-pointer ${
                              hasRole
                                ? role.chipCls
                                : 'bg-black/35 border-white/15 text-zinc-200 hover:bg-white/10'
                            }`}
                          >
                            {role.icon} {role.shortLabel}
                            {inPool ? ` → #${targetSlot + 1}` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Tray (Pinned + Recently Reviewed) / Manual Search / Recommended Candidates */}
              {candidateTab === 'tray' ? (
                <div className="space-y-2">
                  <div className="text-[10px] uppercase tracking-wider font-bold text-amber-300 flex items-center justify-between">
                    <span>🔖 Bài đã ghim &amp; Vừa nghe thử (không bị mất khi đổi Cảnh)</span>
                    <button
                      type="button"
                      onClick={() => setCandidateTab('recommend')}
                      className="text-zinc-300 hover:text-white underline normal-case cursor-pointer"
                    >
                      ← Quay lại Đề xuất
                    </button>
                  </div>
                  {trayItems.length === 0 ? (
                    <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-zinc-400 text-center">
                      Chưa có bài nào trong Khay giữ. Bấm nút <strong>🔖</strong> hoặc bấm <strong>Nghe</strong> / <strong>Stat</strong> ở bất kỳ bài nào để giữ lại đây xuyên suốt mọi Cảnh!
                    </div>
                  ) : (
                    trayItems.map(({ item, pinned, matchPct }) => {
                      const tr = item.track;
                      const uMeta = getTrackUserMeta(tr, userMetaMap);
                      const isEditing = editingUri === tr.uri;
                      const isAssigning = assignPickerUri === tr.uri;
                      const isPlaying = playingTrack?.uri === tr.uri;
                      return (
                        <div
                          key={tr.uri}
                          className={`p-2.5 rounded-xl border transition space-y-2 ${
                            isPlaying
                              ? 'bg-emerald-500/10 border-emerald-400/45'
                              : 'bg-white/[0.03] border-white/10 hover:border-amber-400/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {tr.album?.images?.[0]?.url && (
                                <img
                                  src={tr.album.images[0].url}
                                  alt={tr.name}
                                  className="w-10 h-10 rounded-lg object-cover shrink-0"
                                />
                              )}
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {pinned && (
                                    <span className="px-1.5 py-0.2 rounded-full bg-amber-400/20 text-amber-200 text-[9px] font-bold">
                                      Đã ghim
                                    </span>
                                  )}
                                  {matchPct !== null && (
                                    <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/15 text-emerald-200 text-[9px] font-bold">
                                      {matchPct}% khớp #{safeActiveIdx + 1}
                                    </span>
                                  )}
                                  <span className="text-xs font-bold text-white truncate">
                                    {tr.name}
                                  </span>
                                </div>
                                <div className="text-[10px] text-zinc-400 truncate">
                                  {(tr.artists ?? []).map((a) => a.name).join(', ')} •{' '}
                                  <span className="text-cyan-300 font-semibold">{item.mood.energy}/100</span>{' '}
                                  ({item.mood.valenceLabel})
                                  {uMeta?.storyRoles && uMeta.storyRoles.length > 0 && (
                                    <span className="text-amber-200 ml-1">
                                      • {uMeta.storyRoles.map((r) => getStoryRoleMeta(r).shortLabel).join(', ')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => togglePinned(tr.uri)}
                                  className={`p-1 rounded-full border cursor-pointer ${
                                    pinned
                                      ? 'bg-amber-400 text-black border-amber-300'
                                      : 'bg-white/10 border-white/15 text-zinc-300'
                                  }`}
                                  title={pinned ? 'Bỏ ghim' : 'Ghim giữ bài'}
                                >
                                  <Bookmark className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAssignPickerUri((u) => (u === tr.uri ? null : tr.uri))
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold cursor-pointer ${
                                    isAssigning
                                      ? 'bg-purple-400 text-black border-purple-300'
                                      : 'bg-white/10 border-white/15 text-purple-200 hover:bg-white/20'
                                  }`}
                                  title="Đưa thẳng bài này sang Vai trò / Cảnh khác"
                                >
                                  <ArrowRightLeft className="w-2.5 h-2.5" />
                                  Cảnh khác
                                </button>
                                <button
                                  type="button"
                                  onClick={() => selectTrackForSlot(safeActiveIdx, tr.uri)}
                                  className="px-2.5 py-0.5 rounded-full bg-[var(--accent-primary)] text-black text-[10px] font-black cursor-pointer hover:brightness-110"
                                >
                                  + #{safeActiveIdx + 1}
                                </button>
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    recordReviewed(tr.uri);
                                    onPreviewTrack(tr.uri);
                                  }}
                                  className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Play className="w-2.5 h-2.5 fill-current" />
                                  Nghe
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    recordReviewed(tr.uri);
                                    setEditingUri((u) => (u === tr.uri ? null : tr.uri));
                                  }}
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1 ${
                                    isEditing
                                      ? 'bg-cyan-400 text-black'
                                      : 'bg-white/10 hover:bg-white/20 text-cyan-200'
                                  }`}
                                >
                                  <SlidersHorizontal className="w-2.5 h-2.5" />
                                  Stat
                                </button>
                              </div>
                            </div>
                          </div>

                          {isAssigning && (
                            <div className="p-2 rounded-lg bg-black/55 border border-purple-400/35 space-y-1.5 text-[9px]">
                              <div className="flex items-center justify-between text-purple-200 font-bold">
                                <span>Đưa vào Vai trò / Cảnh khác (vẫn giữ nguyên Cảnh #{safeActiveIdx + 1}):</span>
                                <button
                                  type="button"
                                  onClick={() => setAssignPickerUri(null)}
                                  className="text-zinc-400 hover:text-white cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {STORY_ROLE_OPTIONS.map((role) => {
                                  const targetIdx = findBestSlotForRole(role.id);
                                  return (
                                    <button
                                      key={role.id}
                                      type="button"
                                      onClick={() =>
                                        assignTrackToRoleOrSlot(tr, targetIdx, role.id, true)
                                      }
                                      className={`px-2 py-0.5 rounded-full border font-semibold cursor-pointer ${role.chipCls}`}
                                    >
                                      {role.icon} {role.shortLabel} → #{targetIdx + 1}
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {slots.map((sl, sIdx) => (
                                  <button
                                    key={sl.id}
                                    type="button"
                                    onClick={() => assignTrackToRoleOrSlot(tr, sIdx, undefined, true)}
                                    className={`px-1.5 py-0.5 rounded border font-bold cursor-pointer ${
                                      sl.trackUri
                                        ? 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'
                                        : 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/30'
                                    }`}
                                    title={sl.trackUri ? 'Thay bài ở cảnh này' : 'Đặt vào cảnh trống này'}
                                  >
                                    #{sIdx + 1}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {isEditing && (
                            <InlineTrackQuickRate
                              analyzed={item}
                              prevRef={prevPlacedItem}
                              poolTracks={poolTracks}
                              userMetaMap={userMetaMap}
                              userMeta={uMeta}
                              audio={audioCache[getTrackAudioKey(tr)]}
                              artistGenresMap={artistGenresMap}
                              allKnownGenres={allKnownGenres}
                              onUpdateArtistGenres={onUpdateArtistGenres}
                              onClose={() => setEditingUri(null)}
                            />
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              ) : candidateTab === 'search' ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={manualQuery}
                    onChange={(e) => setManualQuery(e.target.value)}
                    placeholder="Gõ tên bài hát, nghệ sĩ hoặc tag để tự chọn..."
                    className="w-full bg-black/50 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-purple-400"
                  />
                  <div className="space-y-1.5">
                    {manualCandidates.map((item) => {
                      const uMeta = getTrackUserMeta(item.track, userMetaMap);
                      const isEditing = editingUri === item.track.uri;
                      const isAssigning = assignPickerUri === item.track.uri;
                      const isPlaying = playingTrack?.uri === item.track.uri;
                      const pinned = pinnedUris.includes(item.track.uri);
                      return (
                        <div
                          key={item.track.uri}
                          className={`p-2 rounded-xl border transition space-y-1.5 ${
                            isPlaying
                              ? 'bg-emerald-500/10 border-emerald-400/40'
                              : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {item.track.album?.images?.[0]?.url && (
                                <img
                                  src={item.track.album.images[0].url}
                                  alt={item.track.name}
                                  className="w-9 h-9 rounded-lg object-cover shrink-0"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-white truncate">
                                  {item.track.name}
                                </div>
                                <div className="text-[10px] text-zinc-400 truncate">
                                  {(item.track.artists ?? []).map((a) => a.name).join(', ')} •{' '}
                                  <span className="text-cyan-300 font-semibold">{item.mood.energy}/100</span>
                                  {uMeta?.tier ? ` • Tier ${uMeta.tier}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => togglePinned(item.track.uri)}
                                className={`p-1.5 rounded-full cursor-pointer ${
                                  pinned
                                    ? 'bg-amber-400 text-black'
                                    : 'bg-white/10 hover:bg-white/20 text-zinc-300'
                                }`}
                                title={pinned ? 'Bỏ ghim' : 'Ghim vào Khay giữ'}
                              >
                                <Bookmark className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  recordReviewed(item.track.uri);
                                  onPreviewTrack(item.track.uri);
                                }}
                                className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                                title="Nghe thử bài này"
                              >
                                <Play className="w-3 h-3 fill-current" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  recordReviewed(item.track.uri);
                                  setEditingUri((u) => (u === item.track.uri ? null : item.track.uri));
                                }}
                                className={`p-1.5 rounded-full cursor-pointer ${
                                  isEditing
                                    ? 'bg-cyan-400 text-black'
                                    : 'bg-white/10 hover:bg-white/20 text-zinc-200'
                                }`}
                                title="Rate / sửa stat bài này"
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setAssignPickerUri((u) =>
                                    u === item.track.uri ? null : item.track.uri
                                  )
                                }
                                className={`p-1.5 rounded-full cursor-pointer ${
                                  isAssigning
                                    ? 'bg-purple-400 text-black'
                                    : 'bg-white/10 hover:bg-white/20 text-purple-200'
                                }`}
                                title="Đưa vào Vai trò / Cảnh khác"
                              >
                                <ArrowRightLeft className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => selectTrackForSlot(safeActiveIdx, item.track.uri)}
                                className="px-2.5 py-1 rounded-full bg-[var(--accent-primary)] text-black text-[11px] font-black cursor-pointer hover:brightness-110"
                              >
                                Chọn #{safeActiveIdx + 1}
                              </button>
                            </div>
                          </div>
                          {isAssigning && (
                            <div className="p-2 rounded-lg bg-black/55 border border-purple-400/35 space-y-1.5 text-[9px]">
                              <div className="flex items-center justify-between text-purple-200 font-bold">
                                <span>Đưa thẳng vào Vai trò / Cảnh khác:</span>
                                <button
                                  type="button"
                                  onClick={() => setAssignPickerUri(null)}
                                  className="text-zinc-400 hover:text-white cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {STORY_ROLE_OPTIONS.map((role) => {
                                  const targetIdx = findBestSlotForRole(role.id);
                                  return (
                                    <button
                                      key={role.id}
                                      type="button"
                                      onClick={() =>
                                        assignTrackToRoleOrSlot(item.track, targetIdx, role.id, true)
                                      }
                                      className={`px-2 py-0.5 rounded-full border font-semibold cursor-pointer ${role.chipCls}`}
                                    >
                                      {role.icon} {role.shortLabel} → #{targetIdx + 1}
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {slots.map((sl, sIdx) => (
                                  <button
                                    key={sl.id}
                                    type="button"
                                    onClick={() =>
                                      assignTrackToRoleOrSlot(item.track, sIdx, undefined, true)
                                    }
                                    className={`px-1.5 py-0.5 rounded border font-bold cursor-pointer ${
                                      sl.trackUri
                                        ? 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'
                                        : 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/30'
                                    }`}
                                  >
                                    #{sIdx + 1}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          {isEditing && (
                            <InlineTrackQuickRate
                              analyzed={item}
                              prevRef={prevPlacedItem}
                              poolTracks={poolTracks}
                              userMetaMap={userMetaMap}
                              userMeta={uMeta}
                              audio={audioCache[getTrackAudioKey(item.track)]}
                              artistGenresMap={artistGenresMap}
                              allKnownGenres={allKnownGenres}
                              onUpdateArtistGenres={onUpdateArtistGenres}
                              onClose={() => setEditingUri(null)}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 flex items-center justify-between">
                    <span>Top bài thuật toán đề xuất cho Cảnh {safeActiveIdx + 1}</span>
                    <span>
                      Trang {recOffset + 1} • {pool.length - usedUrisExcludingActive.size} bài sẵn sàng
                    </span>
                  </div>

                  {recommendations.length === 0 ? (
                    <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-zinc-400 text-center">
                      Không còn bài mới chưa dùng trong kho hiện tại. Bạn có thể chọn thêm Playlist nguồn hoặc mở khóa/xóa bớt bài bên Timeline.
                    </div>
                  ) : (
                    recommendations.map((rec) => {
                      const tr = rec.item.track;
                      const uMeta = getTrackUserMeta(tr, userMetaMap);
                      const isEditing = editingUri === tr.uri;
                      const isAssigning = assignPickerUri === tr.uri;
                      const isPlaying = playingTrack?.uri === tr.uri;
                      const pinned = pinnedUris.includes(tr.uri);
                      return (
                        <div
                          key={tr.uri}
                          className={`p-2.5 rounded-xl border transition ${
                            isPlaying
                              ? 'bg-emerald-500/10 border-emerald-400/45'
                              : 'bg-white/[0.03] border-white/10 hover:border-cyan-400/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-start gap-2.5 min-w-0">
                              {tr.album?.images?.[0]?.url && (
                                <img
                                  src={tr.album.images[0].url}
                                  alt={tr.name}
                                  className="w-11 h-11 rounded-lg object-cover shrink-0 shadow"
                                />
                              )}
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-black">
                                    {rec.matchPct}% khớp
                                  </span>
                                  <span className="text-xs font-bold text-white truncate">
                                    {tr.name}
                                  </span>
                                  {uMeta?.storyRoles && uMeta.storyRoles.length > 0 && uMeta.storyRoles.map((roleId) => {
                                    const rm = getStoryRoleMeta(roleId);
                                    return (
                                      <span
                                        key={roleId}
                                        className={`px-1.5 py-0.2 rounded-full border text-[9px] font-bold ${rm.chipCls}`}
                                      >
                                        {rm.icon} {rm.shortLabel}
                                      </span>
                                    );
                                  })}
                                </div>
                                <div className="text-[10px] text-zinc-400 truncate">
                                  {(tr.artists ?? []).map((a) => a.name).join(', ')} •{' '}
                                  <span className="text-cyan-300 font-bold">
                                    Mood {rec.item.mood.energy}/100
                                  </span>{' '}
                                  <span
                                    className={
                                      rec.item.mood.valenceLabel === 'Tươi sáng'
                                        ? 'text-emerald-300'
                                        : rec.item.mood.valenceLabel === 'U tối'
                                          ? 'text-rose-300'
                                          : 'text-zinc-400'
                                    }
                                  >
                                    ({rec.item.mood.valenceLabel})
                                  </span>
                                  {rec.item.mood.bpm ? (
                                    ` • ${rec.item.mood.bpm} BPM`
                                  ) : null}
                                  {rec.item.mood.confidence === 'manual' ? (
                                    <span className="text-amber-200"> • Tự gán</span>
                                  ) : rec.item.mood.confidence === 'audio' ? (
                                    <span className="text-cyan-400"> • Sóng âm</span>
                                  ) : (
                                    <span className="text-zinc-500"> • Chỉ theo tag</span>
                                  )}
                                  {uMeta?.tier ? (
                                    <span className="text-amber-300 font-bold"> • Tier {uMeta.tier}</span>
                                  ) : null}
                                </div>
                                <div className="text-[9px] text-zinc-400 flex items-center gap-1.5 flex-wrap">
                                  <span className="text-cyan-200 font-semibold">
                                    Lực {rec.breakdown.energyPct}%
                                  </span>
                                  <span>•</span>
                                  <span className="text-purple-200 font-semibold">
                                    Cảm {rec.breakdown.emotionPct}%
                                  </span>
                                  <span>•</span>
                                  <span className="text-emerald-200 font-semibold">
                                    Nối {rec.breakdown.transitionPct}%
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {rec.reasons.map((r) => (
                                    <span
                                      key={r}
                                      className="px-1.5 py-0.2 rounded bg-black/45 border border-white/10 text-[9px] text-zinc-300"
                                    >
                                      {r}
                                    </span>
                                  ))}
                                  {rec.profile.topEmotions.slice(0, 2).map((emo) => {
                                    const m = getEmotionMeta(emo);
                                    return (
                                      <span
                                        key={emo}
                                        className="px-1.5 py-0.2 rounded bg-purple-500/15 text-[9px] text-purple-200"
                                      >
                                        {m.icon} {m.shortLabel}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-col items-end gap-1.5 shrink-0">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => togglePinned(tr.uri)}
                                  className={`p-1 rounded-full border cursor-pointer ${
                                    pinned
                                      ? 'bg-amber-400 text-black border-amber-300'
                                      : 'bg-white/10 border-white/15 text-zinc-300 hover:text-white'
                                  }`}
                                  title={pinned ? 'Bỏ ghim khỏi Khay giữ' : 'Ghim lại để không mất khi chuyển Cảnh'}
                                >
                                  <Bookmark className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => selectTrackForSlot(safeActiveIdx, tr.uri)}
                                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--accent-primary)] text-black text-[11px] font-black hover:brightness-110 cursor-pointer"
                                >
                                  <Plus className="w-3 h-3 stroke-[3]" />
                                  Cảnh #{safeActiveIdx + 1}
                                </button>
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    recordReviewed(tr.uri);
                                    onPreviewTrack(tr.uri);
                                  }}
                                  className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                                  title="Phát nghe thử trên Spotify"
                                >
                                  <Play className="w-2.5 h-2.5 fill-current" />
                                  Nghe
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAssignPickerUri((u) => (u === tr.uri ? null : tr.uri))
                                  }
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1 ${
                                    isAssigning
                                      ? 'bg-purple-400 text-black'
                                      : 'bg-white/10 hover:bg-white/20 text-purple-200'
                                  }`}
                                  title="Gửi thẳng bài này sang Vai trò / Cảnh khác (Điểm trầm, Ending, Cao trào...)"
                                >
                                  <ArrowRightLeft className="w-2.5 h-2.5" />
                                  Cảnh khác
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    recordReviewed(tr.uri);
                                    setEditingUri((u) => (u === tr.uri ? null : tr.uri));
                                  }}
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1 ${
                                    isEditing
                                      ? 'bg-cyan-400 text-black'
                                      : 'bg-white/10 hover:bg-white/20 text-cyan-200'
                                  }`}
                                  title="Rate Tier, kéo Mood, gán Cảm xúc / Vai trò / Đo sóng"
                                >
                                  <SlidersHorizontal className="w-2.5 h-2.5" />
                                  Stat
                                </button>
                              </div>
                            </div>
                          </div>

                          {isAssigning && (
                            <div className="mt-2 p-2 rounded-lg bg-black/55 border border-purple-400/35 space-y-1.5 text-[9px]">
                              <div className="flex items-center justify-between text-purple-200 font-bold">
                                <span>Đưa vào Vai trò / Cảnh khác (giữ nguyên Cảnh #{safeActiveIdx + 1}):</span>
                                <button
                                  type="button"
                                  onClick={() => setAssignPickerUri(null)}
                                  className="text-zinc-400 hover:text-white cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {STORY_ROLE_OPTIONS.map((role) => {
                                  const targetIdx = findBestSlotForRole(role.id);
                                  return (
                                    <button
                                      key={role.id}
                                      type="button"
                                      onClick={() =>
                                        assignTrackToRoleOrSlot(tr, targetIdx, role.id, true)
                                      }
                                      className={`px-2 py-0.5 rounded-full border font-semibold cursor-pointer ${role.chipCls}`}
                                    >
                                      {role.icon} {role.shortLabel} → #{targetIdx + 1}
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {slots.map((sl, sIdx) => (
                                  <button
                                    key={sl.id}
                                    type="button"
                                    onClick={() => assignTrackToRoleOrSlot(tr, sIdx, undefined, true)}
                                    className={`px-1.5 py-0.5 rounded border font-bold cursor-pointer ${
                                      sl.trackUri
                                        ? 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'
                                        : 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/30'
                                    }`}
                                    title={sl.trackUri ? 'Thay bài ở cảnh này' : 'Đặt vào cảnh trống này'}
                                  >
                                    #{sIdx + 1}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {isEditing && (
                            <InlineTrackQuickRate
                              analyzed={rec.item}
                              prevRef={prevPlacedItem}
                              poolTracks={poolTracks}
                              userMetaMap={userMetaMap}
                              userMeta={uMeta}
                              audio={audioCache[getTrackAudioKey(tr)]}
                              artistGenresMap={artistGenresMap}
                              allKnownGenres={allKnownGenres}
                              onUpdateArtistGenres={onUpdateArtistGenres}
                              onClose={() => setEditingUri(null)}
                            />
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* RIGHT COLUMN: Live 3-Act Curve + Editable Slot Timeline */}
        <div className="lg:col-span-6 p-3.5 flex flex-col gap-2.5 min-h-0 overflow-y-auto">
          {/* Curve SVG */}
          {curveSvg && (
            <div className="p-2.5 rounded-xl bg-black/40 border border-white/10 space-y-1 shrink-0">
              <div className="flex items-center justify-between text-[10px] text-zinc-400">
                <span className="font-bold text-white">
                  Đường cong 3 Hồi (Nét đứt: Kịch bản • Liền: Bài đã chọn)
                </span>
                <span>
                  {placedTracks.length}/{slots.length} bài • {formatDurationLong(totalDurationMs)}
                </span>
              </div>
              <svg viewBox={`0 0 ${curveSvg.width} ${curveSvg.height}`} className="w-full h-16 overflow-visible">
                <line
                  x1={curveSvg.div1X}
                  y1={0}
                  x2={curveSvg.div1X}
                  y2={curveSvg.height}
                  stroke="rgba(34,211,238,0.3)"
                  strokeDasharray="3 3"
                />
                <line
                  x1={curveSvg.div2X}
                  y1={0}
                  x2={curveSvg.div2X}
                  y2={curveSvg.height}
                  stroke="rgba(251,191,36,0.35)"
                  strokeDasharray="3 3"
                />
                <text x={4} y={9} fontSize="8" fill="#67e8f9" fontWeight="bold">ACT I</text>
                <text x={curveSvg.div1X + 4} y={9} fontSize="8" fill="#fda4af" fontWeight="bold">ACT II</text>
                <text x={curveSvg.div2X + 4} y={9} fontSize="8" fill="#c7d2fe" fontWeight="bold">ACT III</text>

                <path
                  d={curveSvg.targetPath}
                  fill="none"
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
                {curveSvg.actualPath && (
                  <path
                    d={curveSvg.actualPath}
                    fill="none"
                    stroke="#22d3ee"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {curveSvg.nodes.map((n) => (
                  <g
                    key={n.i}
                    onClick={() => {
                      setActiveSlotIdx(n.i);
                      setRecOffset(0);
                    }}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={n.x}
                      cy={n.actualY ?? n.targetY}
                      r={n.i === safeActiveIdx ? 5 : n.placed ? 3.5 : 2.8}
                      fill={
                        n.i === safeActiveIdx
                          ? '#fbbf24'
                          : n.placed
                            ? '#22d3ee'
                            : 'rgba(255,255,255,0.25)'
                      }
                      stroke="#09090b"
                      strokeWidth="1.2"
                    />
                  </g>
                ))}
              </svg>
            </div>
          )}

          {/* Timeline Bulk Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
            <span className="font-bold text-zinc-200">
              Danh sách câu chuyện (Kéo thả để xếp lại thứ tự)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleAutoFill(false)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-bold cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                Điền trống
              </button>
              <button
                type="button"
                onClick={() => handleAutoFill(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 text-purple-200 font-bold cursor-pointer"
                title="Giữ nguyên các bài đã khóa 🔒, bốc lại các bài còn lại"
              >
                <RefreshCw className="w-3 h-3" />
                Đổi bài mở khóa
              </button>
              <button
                type="button"
                onClick={handleClearUnlocked}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/10 hover:bg-rose-500/25 text-zinc-300 hover:text-rose-200 font-semibold cursor-pointer"
                title="Làm trống các slot chưa khóa"
              >
                <Trash2 className="w-3 h-3" />
                Xóa mở khóa
              </button>
            </div>
          </div>

          {/* 3-Act Editable Slot List */}
          <div className="space-y-1.5">
            {slots.map((slot, idx) => {
              const spec = specs[idx];
              if (!spec) return null;
              const isActHeader = idx === 0 || specs[idx - 1]?.act !== spec.act;
              const placed = slot.trackUri ? poolByUri.get(slot.trackUri) ?? null : null;
              const uMeta = placed ? getTrackUserMeta(placed.track, userMetaMap) : undefined;
              const isActive = idx === safeActiveIdx;
              const isEditing = placed && editingUri === placed.track.uri;
              const isDragOver = dragOverSlotIdx === idx && draggedSlotIdx !== idx;

              return (
                <div key={slot.id} className="space-y-1.5">
                  {isActHeader && (
                    <div
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border ${
                        spec.act === 1
                          ? 'bg-cyan-500/10 border-cyan-400/25 text-cyan-300'
                          : spec.act === 2
                            ? 'bg-rose-500/10 border-rose-400/25 text-rose-300'
                            : 'bg-indigo-500/10 border-indigo-400/25 text-indigo-300'
                      }`}
                    >
                      {spec.act === 1
                        ? 'ACT I • Mở đầu & Dẫn truyện'
                        : spec.act === 2
                          ? 'ACT II • Leo thang & Cao trào'
                          : 'ACT III • Hạ màn & Dư âm kết'}
                    </div>
                  )}

                  <div
                    draggable
                    onDragStart={(e) => {
                      setDraggedSlotIdx(idx);
                      e.dataTransfer.setData('text/plain', String(idx));
                    }}
                    onDragEnd={() => {
                      setDraggedSlotIdx(null);
                      setDragOverSlotIdx(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverSlotIdx(idx);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverSlotIdx(null);
                      if (draggedSlotIdx !== null) {
                        handleMoveSlot(draggedSlotIdx, idx);
                        setDraggedSlotIdx(null);
                      }
                    }}
                    onClick={() => {
                      setActiveSlotIdx(idx);
                      setRecOffset(0);
                    }}
                    className={`p-2 rounded-xl border transition cursor-pointer ${
                      isDragOver
                        ? 'border-amber-400 bg-amber-400/15'
                        : isActive
                          ? 'border-cyan-400 bg-cyan-500/10'
                          : placed
                            ? 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                            : 'border-dashed border-white/15 bg-black/25 hover:border-cyan-400/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <GripVertical className="w-3.5 h-3.5 text-zinc-500 shrink-0 cursor-grab" />
                        <span className="w-5 text-center text-[10px] font-black text-zinc-400 tabular-nums shrink-0">
                          {idx + 1}
                        </span>

                        {placed ? (
                          <>
                            {placed.track.album?.images?.[0]?.url && (
                              <img
                                src={placed.track.album.images[0].url}
                                alt={placed.track.name}
                                className="w-8 h-8 rounded object-cover shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {placed.track.name}
                              </div>
                              <div className="text-[10px] text-zinc-400 truncate">
                                {(placed.track.artists ?? []).map((a) => a.name).join(', ')} •{' '}
                                <span className="text-cyan-300 font-semibold">
                                  {placed.mood.energy}/{Math.round(spec.targetEnergy)}
                                </span>
                                {uMeta?.tier ? (
                                  <span className="text-amber-300 font-bold"> • {uMeta.tier}</span>
                                ) : null}
                                {' • '}
                                <span className="text-zinc-500">{formatMmSs(placed.track.duration_ms)}</span>
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-zinc-400 truncate">
                              Cảnh trống — {spec.beatLabel} (Mục tiêu ~{Math.round(spec.targetEnergy)} Mood)
                            </div>
                            <div className="text-[10px] text-zinc-500 truncate">
                              Chọn 1 bài đề xuất bên trái để điền vào đây
                            </div>
                          </div>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {placed && (
                          <>
                            <button
                              type="button"
                              onClick={() => onPreviewTrack(placed.track.uri)}
                              className="p-1 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                              title="Nghe thử"
                            >
                              <Play className="w-2.5 h-2.5 fill-current" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingUri((u) =>
                                  u === placed.track.uri ? null : placed.track.uri
                                )
                              }
                              className={`p-1 rounded-full cursor-pointer ${
                                isEditing
                                  ? 'bg-cyan-400 text-black'
                                  : 'bg-white/10 hover:bg-white/20 text-cyan-200'
                              }`}
                              title="Rate / sửa stat bài này"
                            >
                              <SlidersHorizontal className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveSlotIdx(idx);
                                setRecOffset((o) => o + 1);
                              }}
                              className="p-1 rounded-full bg-white/10 hover:bg-white/20 text-purple-200 cursor-pointer"
                              title="Gợi ý bài khác thay cho cảnh này"
                            >
                              <RefreshCw className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSlotsChange(
                                  slots.map((s, i) =>
                                    i === idx ? { ...s, locked: !s.locked } : s
                                  )
                                )
                              }
                              className={`p-1 rounded-full cursor-pointer ${
                                slot.locked
                                  ? 'bg-amber-400 text-black'
                                  : 'bg-white/10 hover:bg-white/20 text-zinc-300'
                              }`}
                              title={slot.locked ? 'Đã khóa 🔒 (bấm để mở)' : 'Khóa bài này khi đổi lại'}
                            >
                              {slot.locked ? (
                                <Lock className="w-2.5 h-2.5" />
                              ) : (
                                <Unlock className="w-2.5 h-2.5" />
                              )}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleInsertAfter(idx)}
                          className="p-1 rounded-full bg-white/5 hover:bg-cyan-500/25 text-zinc-400 hover:text-cyan-200 cursor-pointer"
                          title="Chèn thêm 1 cảnh ngay sau bài này"
                        >
                          <Plus className="w-2.5 h-2.5" />
                        </button>
                        {placed ? (
                          <button
                            type="button"
                            onClick={() =>
                              onSlotsChange(
                                slots.map((s, i) =>
                                  i === idx ? { ...s, trackUri: null, locked: false } : s
                                )
                              )
                            }
                            className="p-1 rounded-full bg-white/5 hover:bg-rose-500/25 text-zinc-400 hover:text-rose-200 cursor-pointer"
                            title="Gỡ bài khỏi cảnh này"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        ) : (
                          slots.length > 3 && (
                            <button
                              type="button"
                              onClick={() => {
                                const nextSlots = slots.filter((_, i) => i !== idx);
                                onBlueprintChange({ ...blueprint, trackCount: nextSlots.length });
                                onSlotsChange(nextSlots);
                                if (safeActiveIdx >= nextSlots.length) {
                                  setActiveSlotIdx(Math.max(0, nextSlots.length - 1));
                                }
                              }}
                              className="p-1 rounded-full bg-white/5 hover:bg-rose-500/25 text-zinc-500 hover:text-rose-200 cursor-pointer"
                              title="Xóa cảnh trống này"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {isEditing && placed && (() => {
                      let prevTimelineItem: AnalyzedMixTrack | null = null;
                      for (let k = idx - 1; k >= 0; k--) {
                        const uri = slots[k]?.trackUri;
                        const found = uri ? poolByUri.get(uri) : null;
                        if (found) {
                          prevTimelineItem = found;
                          break;
                        }
                      }
                      return (
                        <InlineTrackQuickRate
                          analyzed={placed}
                          prevRef={prevTimelineItem}
                          poolTracks={poolTracks}
                          userMetaMap={userMetaMap}
                          userMeta={uMeta}
                          audio={audioCache[getTrackAudioKey(placed.track)]}
                          artistGenresMap={artistGenresMap}
                          allKnownGenres={allKnownGenres}
                          onUpdateArtistGenres={onUpdateArtistGenres}
                          onClose={() => setEditingUri(null)}
                        />
                      );
                    })()}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <datalist id="story-genre-datalist">
        {allKnownGenres.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
    </div>
  );
}
