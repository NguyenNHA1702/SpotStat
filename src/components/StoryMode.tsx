import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { toPng } from 'html-to-image';
import {
  Award,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  Disc3,
  Download,
  Flame,
  Maximize2,
  Minimize2,
  Moon,
  Music2,
  Play,
  RotateCw,
  Shuffle,
  SkipForward,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type { HistoryStats, ScreenTimeStats, YearlySummaryItem } from '../types/history';
import type { SpotifyArtistItem, SpotifyTrackItem, TimeRange } from '../types/recap';
import type { SpotifyUser } from '../types/spotify';
import { formatMinutes, formatShortDate } from '../lib/statFormat';
import { estimateTrackMood, getSkipMetrics, getTrackTags } from '../lib/mixAnalysis';
import { analyzeSingleTrackAudio, getTrackAudioKey, useAudioAnalysisCache } from '../lib/audioWaveform';
import { getTrackUserMeta, useTrackUserMetaMap } from '../lib/userTrackMeta';
import { ExplosionBurst } from './ExplosionBurst';

interface StoryModeProps {
  user: SpotifyUser;
  timeRange: TimeRange;
  topTracks: SpotifyTrackItem[];
  topArtists: SpotifyArtistItem[];
  historyStats: HistoryStats | null;
  periodScreenTime?: ScreenTimeStats | null;
  yearlyOverview?: YearlySummaryItem[];
  artistImagesCache?: Record<string, string>;
  artistGenresMap?: Record<string, string[]>;
  themeId?: string;
  onChangeTimeRange?: (range: TimeRange) => void;
  onPlayTrack: (uri: string) => void;
}

const RANGE_LABELS: Record<TimeRange, string> = {
  short_term: '4 tuần qua',
  medium_term: '6 tháng qua',
  long_term: '1 năm qua',
  all_time: 'Full Time',
};

const RANGE_THEMES: Record<
  TimeRange,
  { badge: string; title: string; accent: string; secondary: string; gradient: string }
> = {
  short_term: {
    badge: 'THE 28-DAY PULSE',
    title: 'Nhịp Sóng 4 Tuần',
    accent: '#c9e265',
    secondary: '#22d3ee',
    gradient: 'from-[#c9e265] via-[#22d3ee] to-[#34d399]',
  },
  medium_term: {
    badge: 'THE 6-MONTH SHIFT',
    title: 'Chuyển Mình Bán Niên',
    accent: '#f29a86',
    secondary: '#a5a6f6',
    gradient: 'from-[#f29a86] via-[#a5a6f6] to-[#facc15]',
  },
  long_term: {
    badge: 'WRAPPED 365 EDITION',
    title: 'Trọn Vẹn 1 Năm',
    accent: '#ff4d8d',
    secondary: '#c9e265',
    gradient: 'from-[#c9e265] via-[#ff4d8d] to-[#a5a6f6]',
  },
  all_time: {
    badge: 'THE LIFETIME ARCHIVE',
    title: 'Di Sản Đa Năm',
    accent: '#facc15',
    secondary: '#10b981',
    gradient: 'from-[#facc15] via-[#10b981] to-[#6366f1]',
  },
};

const THEME_GENRE_KEYWORDS: Record<string, string[]> = {
  'spotify-dark': ['pop', 'dance', 'electronic', 'indie', 'v-pop'],
  'neon-cyberpunk': ['electronic', 'edm', 'synth', 'electro', 'dubstep', 'j-pop', 'anime', 'vocaloid'],
  'midnight-ocean': ['chill', 'lofi', 'ambient', 'r&b', 'soul', 'jazz', 'acoustic', 'ballad'],
  'sunset-amber': ['rock', 'indie', 'alternative', 'hip-hop', 'rap', 'folk'],
  'emerald-matrix': ['metal', 'rock', 'hard rock', 'punk', 'game', 'soundtrack'],
};

const GENRE_COLORS = ['#ff4d8d', '#22d3ee', '#c9e265', '#a5a6f6', '#f59e0b', '#34d399'];

function FourPointStar({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <path
        d="M18 0C19.6 11.4 24.6 16.4 36 18C24.6 19.6 19.6 24.6 18 36C16.4 24.6 11.4 19.6 0 18C11.4 16.4 16.4 11.4 18 0Z"
        fill="url(#starSparkGrad)"
      />
      <defs>
        <linearGradient id="starSparkGrad" x1="0" y1="0" x2="36" y2="36">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="50%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#a5a6f6" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function CountUpNumber({ value }: { value: number }) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (value <= 0) {
      setDisplay(0);
      return;
    }
    let raf = 0;
    const duration = 850;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(value * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <>{display > 0 ? display.toLocaleString('vi-VN') : '—'}</>;
}

function ArtistFanCard({
  artist,
  rank,
  stat,
  topSongName,
  topSongCover,
  badgeLabel,
  genreLabel,
  rankDelta,
  accentColor = '#22d3ee',
  secondaryColor = '#ff4d8d',
  compact = false,
  interactiveFlip = false,
}: {
  artist: SpotifyArtistItem;
  rank: number;
  stat?: {
    msPlayed: number;
    plays: number;
    uniqueTracksCount?: number;
    firstPlayedTs?: number;
    lastPlayedTs?: number;
    activeDaysCount?: number;
    skippedCount?: number;
    sharePct?: number;
  };
  topSongName?: string;
  topSongCover?: string;
  badgeLabel: string;
  genreLabel?: string;
  rankDelta?: number | null;
  accentColor?: string;
  secondaryColor?: string;
  compact?: boolean;
  interactiveFlip?: boolean;
}) {
  const [flipped, setFlipped] = useState(false);
  const rankOrd = rank < 10 ? `0${rank}` : String(rank);
  const roleTag = (genreLabel || artist.genres?.[0] || 'ARTIST').toUpperCase();
  const avgMins =
    stat && stat.plays > 0 ? Math.round((stat.msPlayed / stat.plays / 60_000) * 10) / 10 : null;

  const cardSizeClass = compact
    ? 'w-full min-h-[425px] rounded-[24px]'
    : 'w-[400px] min-h-[540px] mx-auto rounded-[28px]';

  return (
    <div style={{ perspective: 1200 }} className={compact ? 'w-full' : 'w-[400px] mx-auto'}>
      <motion.div
        onClick={() => interactiveFlip && setFlipped((f) => !f)}
        animate={{ rotateY: flipped ? 180 : 0 }}
        whileHover={{ y: -4 }}
        transition={{ type: 'spring', stiffness: 260, damping: 24 }}
        style={{ transformStyle: 'preserve-3d' }}
        className={`relative ${cardSizeClass} ${interactiveFlip ? 'cursor-pointer select-none' : ''}`}
      >
        {/* FRONT: Editorial Swiss-Grid & Magazine Poster Card */}
        <div
          style={{
            backfaceVisibility: 'hidden',
            borderColor: rank === 1 ? `${accentColor}88` : 'rgba(255,255,255,0.18)',
            background: `linear-gradient(160deg, ${accentColor}2e 0%, #131622 46%, #0d0f17 78%, ${secondaryColor}24 100%)`,
            boxShadow:
              rank === 1
                ? `0 24px 60px rgba(0,0,0,0.65), 0 0 32px ${accentColor}28`
                : '0 20px 50px rgba(0,0,0,0.58)',
          }}
          className={`absolute inset-0 text-left overflow-hidden border ${cardSizeClass} flex flex-col justify-between text-white`}
        >
          {/* Top Editorial Masthead */}
          <div className={`border-b border-white/15 flex items-start justify-between gap-2 ${compact ? 'p-3' : 'p-4'}`}>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className="px-2 py-0.5 rounded-full font-black text-black text-[9px]"
                  style={{ backgroundColor: rank === 1 ? accentColor : '#e4e4e7' }}
                >
                  #{rankOrd}
                </span>
                <span className="px-2 py-0.5 rounded-full border border-white/30 text-[9px] font-semibold text-white/90 truncate max-w-[95px]">
                  {roleTag}
                </span>
                {typeof rankDelta === 'number' && rankDelta !== 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${
                      rankDelta > 0
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                        : 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                    }`}
                  >
                    {rankDelta > 0 ? `▲+${rankDelta}` : `▼${rankDelta}`}
                  </span>
                )}
              </div>
              <h3
                className={`font-black tracking-tight leading-tight truncate text-white ${
                  compact ? 'text-lg' : 'text-3xl'
                }`}
              >
                {artist.name}
              </h3>
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              <span
                className={`font-black leading-none select-none ${compact ? 'text-xl' : 'text-3xl'}`}
                style={{ color: accentColor }}
                aria-hidden="true"
              >
                ✳
              </span>
              {interactiveFlip && (
                <RotateCw className="w-3 h-3 text-white/55" />
              )}
            </div>
          </div>

          {/* Framed Portrait Area */}
          <div className={`relative flex-1 min-h-0 overflow-hidden ${compact ? 'mx-3 my-2.5' : 'mx-4 my-3'} rounded-xl border border-white/15 bg-black/40`}>
            {artist.images?.[0]?.url ? (
              <img
                src={artist.images[0].url}
                alt={artist.name}
                className="w-full h-full object-cover object-center"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Crown className="w-10 h-10 text-white/30" />
              </div>
            )}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 to-transparent flex items-end px-2.5 pb-2"
            >
              <span className="text-[9px] font-mono uppercase tracking-widest text-white/80 truncate">
                {badgeLabel}
              </span>
            </div>
          </div>

          {/* Bottom Swiss-Grid Hairline Stats */}
          <div className={`border-t border-white/15 grid grid-cols-3 divide-x divide-white/15 bg-black/25 ${compact ? 'text-[10px]' : 'text-xs'}`}>
            <div className={compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5'}>
              <div className="text-[8px] uppercase tracking-wider text-zinc-400">Thời gian</div>
              <div className="font-extrabold whitespace-nowrap">
                {stat
                  ? stat.msPlayed >= 3_600_000
                    ? `${Math.round(stat.msPlayed / 3_600_000)}h`
                    : `${Math.round(stat.msPlayed / 60_000)}p`
                  : `#${rank}`}
              </div>
            </div>
            <div className={compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5'}>
              <div className="text-[8px] uppercase tracking-wider text-zinc-400">Số bài</div>
              <div className="font-extrabold whitespace-nowrap">
                {stat?.uniqueTracksCount ? `${stat.uniqueTracksCount} bài` : '—'}
              </div>
            </div>
            <div className={compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5'}>
              <div className="text-[8px] uppercase tracking-wider text-zinc-400">Lượt</div>
              <div className="font-extrabold whitespace-nowrap">
                {stat ? `${stat.plays.toLocaleString('vi-VN')}` : '—'}
              </div>
            </div>
          </div>
        </div>

        {/* BACK: Portrait Corner-Split Editorial Magazine Dossier */}
        <div
          style={{
            backfaceVisibility: 'hidden',
            transform: 'rotateY(180deg)',
            borderColor: `${accentColor}77`,
            background: `linear-gradient(160deg, rgba(19,22,34,0.98), rgba(12,14,22,0.99) 62%, ${accentColor}26)`,
          }}
          className={`absolute inset-0 text-left overflow-hidden border shadow-[0_24px_60px_rgba(0,0,0,0.65)] ${cardSizeClass} flex flex-col justify-between text-white`}
        >
          {/* Subtle atmospheric artist background watermark */}
          {artist.images?.[0]?.url && (
            <img
              src={artist.images[0].url}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-[0.12] blur-[2px] scale-105"
            />
          )}

          {/* Top Editorial Masthead Corners */}
          <div className={`relative z-10 shrink-0 border-b border-white/15 flex items-start justify-between gap-2 bg-black/25 ${compact ? 'p-3' : 'p-4'}`}>
            <div className="min-w-0">
              <div className="text-[9px] font-mono uppercase tracking-widest" style={{ color: accentColor }}>
                ISSUE // {badgeLabel}
              </div>
              <h3 className={`font-black tracking-tight truncate ${compact ? 'text-base' : 'text-2xl'}`}>
                {artist.name}
              </h3>
            </div>
            <div className="shrink-0 flex flex-col items-end gap-0.5">
              <span
                className="px-2 py-0.5 rounded-full font-black text-black text-[10px]"
                style={{ backgroundColor: rank === 1 ? accentColor : '#e4e4e7' }}
              >
                #{rankOrd}
              </span>
              <span className="text-[9px] font-semibold text-zinc-400 truncate max-w-[80px]">
                {roleTag}
              </span>
            </div>
          </div>

          {/* Asymmetric 56% / 44% Vertical Portrait Split */}
          <div
            className="relative z-10 flex-1 min-h-0 overflow-hidden grid border-b border-white/15"
            style={{ gridTemplateColumns: '56% 44%' }}
          >
            {/* Left 56%: Portrait Thumbnail (spotlight) + Hero Duration + Share/Skip + First Stream */}
            <div className={`border-r border-white/15 flex flex-col justify-between gap-1.5 min-h-0 ${compact ? 'p-2.5' : 'p-3.5'}`}>
              <div className="space-y-1.5 min-h-0">
                {!compact && artist.images?.[0]?.url && (
                  <div className="overflow-hidden rounded-xl border border-white/15 bg-black/40 h-32">
                    <img
                      src={artist.images[0].url}
                      alt={artist.name}
                      className="w-full h-full object-cover object-center"
                    />
                  </div>
                )}
                <div>
                  <div className="text-[8px] uppercase tracking-wider text-zinc-400">Tổng thời lượng</div>
                  <div className={`font-black leading-none mt-0.5 ${compact ? 'text-xl' : 'text-3xl'}`} style={{ color: accentColor }}>
                    {stat ? formatMinutes(stat.msPlayed) : `#${rank}`}
                  </div>
                  <div className="text-[10px] text-zinc-300 mt-1 flex flex-wrap items-center gap-x-2">
                    <span>{avgMins ? `TB ${avgMins}p/lượt` : '—'}</span>
                    {typeof stat?.sharePct === 'number' && stat.sharePct > 0 && (
                      <span className="text-zinc-400">• {stat.sharePct}% mốc</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-white/10 grid grid-cols-2 gap-1.5">
                <div>
                  <div className="text-[8px] uppercase tracking-wider text-zinc-400">Nghe từ</div>
                  <div className={`font-black text-white ${compact ? 'text-[10px]' : 'text-xs'}`}>
                    {formatShortDate(stat?.firstPlayedTs)}
                  </div>
                </div>
                <div>
                  <div className="text-[8px] uppercase tracking-wider text-zinc-400">Skip</div>
                  <div className={`font-black text-amber-300 ${compact ? 'text-[10px]' : 'text-xs'}`}>
                    {stat && stat.plays > 0 && typeof stat.skippedCount === 'number'
                      ? `${Math.round((stat.skippedCount / stat.plays) * 100)}%`
                      : '—'}
                  </div>
                </div>
              </div>
            </div>

            {/* Right 44%: Tightly Packed Corner Stats */}
            <div className="flex flex-col divide-y divide-white/15 bg-black/20">
              <div className={`${compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5'} flex-1 flex flex-col justify-center`}>
                <div className="text-[8px] uppercase tracking-wider text-zinc-400">Lượt phát</div>
                <div className={`font-black text-white leading-tight ${compact ? 'text-base' : 'text-xl'}`}>
                  {stat ? stat.plays.toLocaleString('vi-VN') : '—'}
                </div>
                {stat && stat.activeDaysCount && stat.activeDaysCount > 0 && (
                  <div className="text-[9px] text-zinc-400 mt-0.5">
                    ~{(stat.plays / stat.activeDaysCount).toFixed(1)} lượt/ngày
                  </div>
                )}
              </div>
              <div className={`${compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5'} flex-1 flex flex-col justify-center`}>
                <div className="text-[8px] uppercase tracking-wider text-zinc-400">Số bài đã nghe</div>
                <div className={`font-black text-emerald-300 leading-tight ${compact ? 'text-base' : 'text-xl'}`}>
                  {stat?.uniqueTracksCount ?? '—'}
                </div>
                {stat && stat.uniqueTracksCount && stat.uniqueTracksCount > 0 && (
                  <div className="text-[9px] text-zinc-400 mt-0.5">
                    TB {Math.round(stat.msPlayed / stat.uniqueTracksCount / 60_000)}p/bài
                  </div>
                )}
              </div>
              <div className={`${compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5'} flex-1 flex flex-col justify-center`}>
                <div className="text-[8px] uppercase tracking-wider text-zinc-400">Ngày active</div>
                <div className={`font-black text-cyan-300 leading-tight ${compact ? 'text-base' : 'text-xl'}`}>
                  {stat?.activeDaysCount ?? '—'}
                </div>
                {stat?.lastPlayedTs && (
                  <div className="text-[9px] text-zinc-400 mt-0.5">
                    Gần nhất: {formatShortDate(stat.lastPlayedTs)}
                  </div>
                )}
              </div>
              {typeof rankDelta === 'number' && rankDelta !== 0 && (
                <div className={`${compact ? 'px-2.5 py-1.5' : 'px-3.5 py-2'} flex items-center justify-between`}>
                  <span className="text-[8px] uppercase text-zinc-400">Biến động</span>
                  <span className={`font-black text-[11px] ${rankDelta > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {rankDelta > 0 ? `▲ +${rankDelta} hạng` : `▼ ${rankDelta} hạng`}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Full-Width Bottom Signature Track Banner (never truncated!) */}
          <div className={`relative z-10 shrink-0 flex items-center justify-between gap-2.5 bg-black/35 ${compact ? 'p-2.5' : 'p-3.5'}`}>
            {topSongName ? (
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {topSongCover && (
                  <img
                    src={topSongCover}
                    alt={topSongName}
                    className={`${compact ? 'w-9 h-9' : 'w-11 h-11'} rounded-lg object-cover shrink-0 border border-white/15`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[8px] uppercase tracking-wider font-bold" style={{ color: accentColor }}>
                    Bài tiêu biểu
                  </div>
                  <div className={`font-black text-white leading-snug ${compact ? 'text-[11px] line-clamp-2' : 'text-sm break-words'}`}>
                    {topSongName}
                  </div>
                </div>
              </div>
            ) : (
              <span className="text-[10px] text-zinc-400">SPOTSTATS // ARCHIVE</span>
            )}
            <RotateCw className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          </div>
        </div>
      </motion.div>
    </div>
  );
}

/** SVG Hourly Smooth Waveform (24h rhythm) */
function HourlyWaveformSvg({
  hourly,
  accent,
  secondary,
}: {
  hourly: ScreenTimeStats['hourly'];
  accent: string;
  secondary: string;
}) {
  const w = 600;
  const h = 130;
  const maxMs = Math.max(1, ...hourly.map((b) => b.msPlayed));
  const pts = hourly.map((b, i) => {
    const x = (i / 23) * (w - 24) + 12;
    const y = h - 18 - (b.msPlayed / maxMs) * (h - 32);
    return { x, y, hour: b.hour, mins: Math.round(b.msPlayed / 60_000) };
  });

  const linePath = pts
    .map((p, i) => (i === 0 ? `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}` : `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`))
    .join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${h - 18} L ${pts[0].x.toFixed(1)} ${h - 18} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-36 overflow-visible">
      <defs>
        <linearGradient id="waveAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accent} stopOpacity="0.45" />
          <stop offset="100%" stopColor={secondary} stopOpacity="0.02" />
        </linearGradient>
        <linearGradient id="waveStrokeGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={secondary} />
          <stop offset="100%" stopColor={accent} />
        </linearGradient>
      </defs>
      <motion.path
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6 }}
        d={areaPath}
        fill="url(#waveAreaGrad)"
      />
      <motion.path
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        d={linePath}
        fill="none"
        stroke="url(#waveStrokeGrad)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {[0, 6, 12, 18, 23].map((hr) => (
        <text
          key={hr}
          x={pts[hr].x}
          y={h - 2}
          textAnchor="middle"
          fill="rgba(161,161,170,0.8)"
          fontSize="11"
          fontWeight="600"
        >
          {hr}h
        </text>
      ))}
    </svg>
  );
}

/** SVG Circadian 4-Quadrant Ring */
function CircadianRing({ hourly }: { hourly: ScreenTimeStats['hourly'] }) {
  const buckets = [
    { label: 'Sáng (6-11h)', hours: [6, 7, 8, 9, 10, 11], color: '#facc15' },
    { label: 'Chiều (12-17h)', hours: [12, 13, 14, 15, 16, 17], color: '#22d3ee' },
    { label: 'Tối (18-22h)', hours: [18, 19, 20, 21, 22], color: '#ff4d8d' },
    { label: 'Đêm (23-5h)', hours: [23, 0, 1, 2, 3, 4, 5], color: '#a5a6f6' },
  ];

  const totals = buckets.map((b) => {
    const ms = b.hours.reduce((s, hr) => s + (hourly[hr]?.msPlayed ?? 0), 0);
    return { ...b, ms };
  });
  const sum = Math.max(1, totals.reduce((s, t) => s + t.ms, 0));
  const r = 64;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="grid sm:grid-cols-2 gap-6 items-center">
      <div className="relative w-44 h-44 mx-auto">
        <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90">
          <circle cx="80" cy="80" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="18" />
          {totals.map((seg) => {
            const frac = seg.ms / sum;
            const dash = frac * circ;
            const curOff = offset;
            offset += dash;
            return (
              <motion.circle
                key={seg.label}
                cx="80"
                cy="80"
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth="18"
                strokeDasharray={`${dash} ${circ - dash}`}
                strokeDashoffset={-curOff}
                initial={{ strokeOpacity: 0 }}
                animate={{ strokeOpacity: 1 }}
                transition={{ duration: 0.6 }}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[10px] uppercase tracking-wider text-zinc-400">Đỉnh điểm</span>
          <span className="text-xl font-black text-white">
            {[...totals].sort((a, b) => b.ms - a.ms)[0]?.label.split(' ')[0]}
          </span>
        </div>
      </div>

      <div className="space-y-2.5 text-left">
        {totals.map((seg) => {
          const pct = Math.round((seg.ms / sum) * 100);
          return (
            <div key={seg.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-200 flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: seg.color }} />
                  {seg.label}
                </span>
                <span className="font-bold text-white tabular-nums">
                  {pct}% ({Math.round(seg.ms / 3_600_000)}h)
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.6 }}
                  className="h-full rounded-full"
                  style={{ backgroundColor: seg.color }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type SlideId =
  | 'intro'
  | 'spotlight'
  | 'volume_wave'
  | 'movers'
  | 'top_songs'
  | 'album_crate'
  | 'genres'
  | 'top1_artist'
  | 'top5_or_podium'
  | 'circadian'
  | 'yoy_curve'
  | 'seasons'
  | 'averages'
  | 'annual_champions'
  | 'genre_evolution'
  | 'artist_shifts'
  | 'skip_behavior'
  | 'tempo_songs'
  | 'most_tracks_artist'
  | 'poster';

function getDeckForRange(range: TimeRange): SlideId[] {
  if (range === 'short_term') {
    return [
      'intro',
      'spotlight',
      'volume_wave',
      'movers',
      'top_songs',
      'genres',
      'top1_artist',
      'top5_or_podium',
      'skip_behavior',
      'tempo_songs',
      'most_tracks_artist',
      'poster',
    ];
  }
  if (range === 'medium_term') {
    return [
      'intro',
      'spotlight',
      'yoy_curve',
      'movers',
      'top_songs',
      'album_crate',
      'top5_or_podium',
      'circadian',
      'skip_behavior',
      'tempo_songs',
      'most_tracks_artist',
      'poster',
    ];
  }
  if (range === 'long_term') {
    return [
      'intro',
      'spotlight',
      'volume_wave',
      'seasons',
      'top_songs',
      'album_crate',
      'genres',
      'top1_artist',
      'artist_shifts',
      'circadian',
      'skip_behavior',
      'tempo_songs',
      'most_tracks_artist',
      'poster',
    ];
  }
  return [
    'intro',
    'spotlight',
    'volume_wave',
    'averages',
    'yoy_curve',
    'annual_champions',
    'genre_evolution',
    'artist_shifts',
    'top_songs',
    'top5_or_podium',
    'skip_behavior',
    'tempo_songs',
    'most_tracks_artist',
    'poster',
  ];
}

export function StoryMode({
  user,
  timeRange,
  topTracks,
  topArtists,
  historyStats,
  periodScreenTime = null,
  yearlyOverview = [],
  artistImagesCache = {},
  artistGenresMap = {},
  themeId = 'spotify-dark',
  onChangeTimeRange,
  onPlayTrack,
}: StoryModeProps) {
  const [slide, setSlide] = useState(0);
  const [burstKey, setBurstKey] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [crateIdx, setCrateIdx] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(true);
  const [fetchedRangeSt, setFetchedRangeSt] = useState<ScreenTimeStats | null>(null);
  const [fetchedYearly, setFetchedYearly] = useState<YearlySummaryItem[]>([]);
  const [themeTrackLabel, setThemeTrackLabel] = useState<string | null>(null);
  const [shiftFocusYear, setShiftFocusYear] = useState<string>('multi');
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [scanningTopAudio, setScanningTopAudio] = useState<{ done: number; total: number } | null>(null);
  const autoScannedRef = useRef<Set<string>>(new Set());
  const isScanningRef = useRef(false);
  const posterRef = useRef<HTMLDivElement>(null);
  const audioCache = useAudioAnalysisCache();
  const userMetaMap = useTrackUserMetaMap();

  const toggleExpand = (key: string) =>
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));

  async function scanTopTracksWaveform(force = false) {
    if (isScanningRef.current) return;
    const candidates = topTracks.slice(0, 20);
    const targets = force
      ? candidates
      : candidates.filter((t) => !audioCache[getTrackAudioKey(t)]);
    if (targets.length === 0) return;
    isScanningRef.current = true;
    setScanningTopAudio({ done: 0, total: targets.length });
    let done = 0;
    try {
      for (let i = 0; i < targets.length; i += 4) {
        await Promise.all(
          targets.slice(i, i + 4).map((tr) => analyzeSingleTrackAudio(tr).catch(() => null))
        );
        done = Math.min(targets.length, i + 4);
        setScanningTopAudio({ done, total: targets.length });
      }
    } finally {
      isScanningRef.current = false;
      setScanningTopAudio(null);
    }
  }

  // Auto-scan uncached Top Tracks waveform once when Story Mode loads or topTracks change
  useEffect(() => {
    if (isScanningRef.current || topTracks.length === 0) return;
    const candidates = topTracks.slice(0, 20).filter((t) => {
      const k = getTrackAudioKey(t);
      return !audioCache[k] && !autoScannedRef.current.has(k);
    });
    if (candidates.length === 0) return;

    for (const t of candidates) autoScannedRef.current.add(getTrackAudioKey(t));
    isScanningRef.current = true;
    setScanningTopAudio({ done: 0, total: candidates.length });

    void (async () => {
      let done = 0;
      try {
        for (let i = 0; i < candidates.length; i += 4) {
          await Promise.all(
            candidates.slice(i, i + 4).map((tr) => analyzeSingleTrackAudio(tr).catch(() => null))
          );
          done = Math.min(candidates.length, i + 4);
          setScanningTopAudio({ done, total: candidates.length });
        }
      } finally {
        isScanningRef.current = false;
        setScanningTopAudio(null);
      }
    })();
  }, [topTracks]);

  const skipAndTempoSummary = useMemo(() => {
    // 1) Skip behavior across deduplicated track stats
    const seen = new Set<string>();
    let sumPlays = 0;
    let sumSkipped = 0;
    let sumRecentPlays = 0;
    let sumRecentSkipped = 0;
    const skipCandidates: Array<{
      uri: string;
      name: string;
      artist: string;
      pct: number;
      plays: number;
      skipped: number;
    }> = [];

    for (const st of Object.values(historyStats?.trackStatsByKey ?? {})) {
      const k = st.uri || `${st.name.toLowerCase()}::${st.artist.toLowerCase()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      sumPlays += st.plays;
      sumSkipped += st.skippedCount;
      sumRecentPlays += st.recentPlays ?? 0;
      sumRecentSkipped += st.recentSkippedCount ?? 0;

      if (st.plays >= 6) {
        const pct = Math.round((st.skippedCount / st.plays) * 1000) / 10;
        skipCandidates.push({
          uri: st.uri,
          name: st.name,
          artist: st.artist,
          pct,
          plays: st.plays,
          skipped: st.skippedCount,
        });
      }
    }

    const topSkippedList = [...skipCandidates]
      .sort((a, b) => b.pct - a.pct || b.plays - a.plays)
      .slice(0, 15);
    const topLoyalList = [...skipCandidates]
      .filter((c) => c.plays >= 8)
      .sort((a, b) => a.pct - b.pct || b.plays - a.plays)
      .slice(0, 15);

    const peakSkipItem = topSkippedList[0] ?? null;

    const allTimeSkipPct = sumPlays > 0 ? Math.round((sumSkipped / sumPlays) * 1000) / 10 : null;
    const recentSkipPct =
      sumRecentPlays > 0 ? Math.round((sumRecentSkipped / sumRecentPlays) * 1000) / 10 : null;
    const skipDelta =
      allTimeSkipPct !== null && recentSkipPct !== null
        ? Math.round((recentSkipPct - allTimeSkipPct) * 10) / 10
        : null;
    const peakGapPct =
      peakSkipItem && (recentSkipPct ?? allTimeSkipPct) !== null
        ? Math.round((peakSkipItem.pct - (recentSkipPct ?? allTimeSkipPct ?? 0)) * 10) / 10
        : null;

    // 2) Best High Tempo & Best Chill Songs from topTracks
    const mooded = topTracks.map((track) => {
      const uMeta = getTrackUserMeta(track, userMetaMap);
      const aEntry = audioCache[getTrackAudioKey(track)];
      const skip = getSkipMetrics(track, historyStats);
      const mood = estimateTrackMood(
        track,
        getTrackTags(track, artistGenresMap, uMeta),
        skip,
        { audio: aEntry, userMeta: uMeta }
      );
      return { track, mood, skip };
    });

    const highTempoPool = mooded.filter((m) => m.mood.bucket === 'peak');
    const topHighTempoList = (
      highTempoPool.length > 0
        ? highTempoPool
        : [...mooded].sort((a, b) => b.mood.energy - a.mood.energy)
    ).slice(0, 10);

    const chillPool = mooded.filter((m) => m.mood.bucket === 'chill');
    const topChillList = (
      chillPool.length > 0
        ? chillPool
        : [...mooded].sort((a, b) => a.mood.energy - b.mood.energy)
    ).slice(0, 10);

    return {
      sumPlays,
      sumSkipped,
      sumRecentPlays,
      sumRecentSkipped,
      allTimeSkipPct,
      recentSkipPct,
      skipDelta,
      peakSkipItem,
      peakGapPct,
      topSkippedList,
      topLoyalList,
      topHighTempoList,
      topChillList,
    };
  }, [historyStats, topTracks, artistGenresMap, audioCache, userMetaMap]);

  const deck = useMemo(() => getDeckForRange(timeRange), [timeRange]);
  const totalSlides = deck.length;
  const activeSlideId = deck[Math.min(slide, totalSlides - 1)] ?? 'intro';
  const rangeTheme = RANGE_THEMES[timeRange];

  const screenTimeRangeKey =
    timeRange === 'short_term'
      ? '4w'
      : timeRange === 'medium_term'
        ? '6m'
        : timeRange === 'long_term'
          ? '1y'
          : 'all';

  // Clamp/reset slide smoothly when changing range
  useEffect(() => {
    setSlide(0);
    setBurstKey((k) => k + 1);
  }, [timeRange]);

  const rangeScreenTime =
    periodScreenTime?.range === screenTimeRangeKey
      ? periodScreenTime
      : fetchedRangeSt?.range === screenTimeRangeKey
        ? fetchedRangeSt
        : null;

  const yearlyHistory = yearlyOverview.length > 0 ? yearlyOverview : fetchedYearly;

  useEffect(() => {
    let cancelled = false;
    if (periodScreenTime?.range !== screenTimeRangeKey && window.spotifyBridge?.getScreenTime) {
      window.spotifyBridge
        .getScreenTime(screenTimeRangeKey, artistGenresMap)
        .then((res) => {
          if (!cancelled && res) {
            setFetchedRangeSt(res);
            if (screenTimeRangeKey === 'all' && res.yearlyHistory) {
              setFetchedYearly(res.yearlyHistory);
            }
          }
        })
        .catch(() => {});
    }
    if (yearlyOverview.length === 0 && screenTimeRangeKey !== 'all' && window.spotifyBridge?.getScreenTime) {
      window.spotifyBridge
        .getScreenTime('all', artistGenresMap)
        .then((res) => {
          if (!cancelled && res?.yearlyHistory) {
            setFetchedYearly(res.yearlyHistory);
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [screenTimeRangeKey, artistGenresMap, periodScreenTime?.range, yearlyOverview.length]);

  // Period-accurate tracks & artists enriched with Spotify covers/images
  const activeTracks = useMemo<
    Array<{ item: SpotifyTrackItem; plays: number; msPlayed: number; percent: number }>
  >(() => {
    const byUri = new Map<string, SpotifyTrackItem>();
    const byKey = new Map<string, SpotifyTrackItem>();
    for (const t of topTracks) {
      if (t.uri) byUri.set(t.uri, t);
      byKey.set(`${t.name.toLowerCase()}__${(t.artists?.[0]?.name ?? '').toLowerCase()}`, t);
    }
    if (rangeScreenTime?.topTracks?.length) {
      return rangeScreenTime.topTracks.slice(0, 30).map((entry, idx) => {
        const key = `${entry.name.toLowerCase()}__${(entry.subtitle ?? '').toLowerCase()}`;
        const matched = (entry.uri ? byUri.get(entry.uri) : undefined) ?? byKey.get(key);
        const item: SpotifyTrackItem = matched ?? {
          id: entry.uri?.replace('spotify:track:', '') || `st-tr-${idx}`,
          uri: entry.uri || `st:track:${idx}:${entry.name}`,
          name: entry.name,
          duration_ms: entry.plays > 0 ? Math.round(entry.msPlayed / entry.plays) : 180_000,
          popularity: 50,
          explicit: false,
          external_urls: { spotify: '' },
          album: { id: `st-alb-${idx}`, name: '', release_date: '', images: [] },
          artists: [{ id: `st-art-${idx}`, name: entry.subtitle ?? '' }],
        };
        return { item, plays: entry.plays, msPlayed: entry.msPlayed, percent: entry.percent };
      });
    }
    return topTracks.slice(0, 30).map((t) => {
      const st = historyStats?.trackStatsByKey?.[t.uri];
      return { item: t, plays: st?.plays ?? 0, msPlayed: st?.msPlayed ?? 0, percent: 0 };
    });
  }, [rangeScreenTime, topTracks, historyStats]);

  const activeArtists = useMemo<
    Array<{
      item: SpotifyArtistItem;
      plays: number;
      msPlayed: number;
      uniqueTracksCount: number;
      percent: number;
    }>
  >(() => {
    const byName = new Map<string, SpotifyArtistItem>();
    for (const a of topArtists) byName.set(a.name.toLowerCase(), a);
    if (rangeScreenTime?.topArtists?.length) {
      return rangeScreenTime.topArtists.slice(0, 20).map((entry, idx) => {
        const lower = entry.name.toLowerCase();
        const matched = byName.get(lower);
        const img = matched?.images?.[0]?.url || artistImagesCache[lower];
        const genres = matched?.genres?.length ? matched.genres : artistGenresMap[lower] ?? [];
        const item: SpotifyArtistItem = matched
          ? {
              ...matched,
              images: img ? [{ url: img, height: null, width: null }] : matched.images ?? [],
              genres,
            }
          : {
              id: `st-artist-${idx}-${lower}`,
              uri: '',
              name: entry.name,
              genres,
              popularity: 0,
              followers: { total: 0 },
              external_urls: { spotify: '' },
              images: img ? [{ url: img, height: null, width: null }] : [],
            };
        return {
          item,
          plays: entry.plays,
          msPlayed: entry.msPlayed,
          uniqueTracksCount:
            entry.uniqueTracksCount ?? historyStats?.artistStatsByName?.[lower]?.uniqueTracksCount ?? 0,
          percent: entry.percent,
        };
      });
    }
    return topArtists.slice(0, 20).map((a) => {
      const st = historyStats?.artistStatsByName?.[a.name.toLowerCase()];
      return {
        item: a,
        plays: st?.plays ?? 0,
        msPlayed: st?.msPlayed ?? 0,
        uniqueTracksCount: st?.uniqueTracksCount ?? 0,
        percent: 0,
      };
    });
  }, [rangeScreenTime, topArtists, artistImagesCache, artistGenresMap, historyStats]);

  const topGenres = useMemo(() => {
    if (rangeScreenTime?.topGenres?.length) {
      return rangeScreenTime.topGenres.slice(0, 6).map((g) => ({
        name: g.name,
        percent: g.percent,
        hours: Math.round((g.msPlayed / 3_600_000) * 10) / 10,
        minutes: Math.round(g.msPlayed / 60_000),
      }));
    }
    const counts = new Map<string, number>();
    for (const { item: artist } of activeArtists) {
      const genres =
        (artist.genres?.length ?? 0) > 0
          ? artist.genres
          : artistGenresMap[artist.name.toLowerCase()] ?? [];
      for (const g of genres) counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    const total = Math.max(1, Array.from(counts.values()).reduce((s, n) => s + n, 0));
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, c]) => ({
        name,
        percent: Math.round((c / total) * 100),
        hours: 0,
        minutes: c,
      }));
  }, [rangeScreenTime, activeArtists, artistGenresMap]);

  const topAlbums = useMemo(() => {
    const seen = new Map<string, { name: string; artist: string; image: string; trackUri: string }>();
    for (const { item: t } of activeTracks) {
      const albumName = t.album?.name;
      const image = t.album?.images?.[0]?.url ?? '';
      if (!albumName || !image || seen.has(albumName)) continue;
      seen.set(albumName, {
        name: albumName,
        artist: (t.artists ?? []).map((a) => a.name).join(', '),
        image,
        trackUri: t.uri,
      });
    }
    if (seen.size === 0) {
      for (const t of topTracks) {
        const albumName = t.album?.name;
        const image = t.album?.images?.[0]?.url ?? '';
        if (!albumName || !image || seen.has(albumName)) continue;
        seen.set(albumName, {
          name: albumName,
          artist: (t.artists ?? []).map((a) => a.name).join(', '),
          image,
          trackUri: t.uri,
        });
      }
    }
    return Array.from(seen.values()).slice(0, 10);
  }, [activeTracks, topTracks]);

  const top1TrackEntry = activeTracks[0];
  const top1ArtistEntry = activeArtists[0];
  const top1ArtistGlobal = top1ArtistEntry
    ? historyStats?.artistStatsByName?.[top1ArtistEntry.item.name.toLowerCase()]
    : undefined;
  const top1ArtistTopSong = useMemo(() => {
    if (!top1ArtistEntry) return undefined;
    const target = top1ArtistEntry.item.name.toLowerCase();
    return activeTracks.find(({ item: t }) =>
      (t.artists ?? []).some((a) => a.name.toLowerCase().includes(target))
    )?.item;
  }, [top1ArtistEntry, activeTracks]);

  const peakHour = useMemo(() => {
    if (rangeScreenTime?.hourly?.length) {
      let best = rangeScreenTime.hourly[0];
      for (const h of rangeScreenTime.hourly) {
        if (h.msPlayed > best.msPlayed) best = h;
      }
      if (best && best.msPlayed > 0) {
        return { hour: best.hour, minutes: Math.round(best.msPlayed / 60_000) };
      }
    }
    return null;
  }, [rangeScreenTime]);

  const totalMinutesNum = rangeScreenTime
    ? Math.round(rangeScreenTime.totalMsPlayed / 60_000)
    : historyStats
      ? Math.round(historyStats.totalMsPlayed / 60_000)
      : 0;
  const rangePlaysCount = rangeScreenTime?.totalPlays ?? historyStats?.totalPlays ?? 0;
  const rangeUniqueTracksCount =
    rangeScreenTime?.uniqueTracks ?? (historyStats?.uniqueTracks || activeTracks.length);
  const rangeUniqueArtistsCount =
    rangeScreenTime?.uniqueArtists ?? (historyStats?.uniqueArtists || activeArtists.length);

  // Rank climbers for 4w (4T vs 6T) & 6m (6T vs 1N)
  const periodMovers = useMemo(() => {
    const curKey = timeRange === 'short_term' ? '4w' : '6m';
    const baseKey = timeRange === 'short_term' ? '6m' : '1y';
    const curLabel = timeRange === 'short_term' ? '4T' : '6T';
    const baseLabel = timeRange === 'short_term' ? '6T' : '1N';

    const artistMovers: Array<{ name: string; curRank: number; baseRank: number; delta: number; mins: number }> = [];
    for (const a of activeArtists) {
      const ph = historyStats?.artistPeriodRankHistory?.[a.item.name.toLowerCase()] ?? [];
      const cur = ph.find((p) => p.period === curKey);
      const base = ph.find((p) => p.period === baseKey);
      if (cur && base && base.rank - cur.rank > 0) {
        artistMovers.push({
          name: a.item.name,
          curRank: cur.rank,
          baseRank: base.rank,
          delta: base.rank - cur.rank,
          mins: Math.round(a.msPlayed / 60_000),
        });
      }
    }
    artistMovers.sort((a, b) => b.delta - a.delta);

    const trackMovers: Array<{ name: string; artist: string; curRank: number; baseRank: number; delta: number; plays: number }> = [];
    for (const t of activeTracks) {
      const key = `${t.item.name.toLowerCase()}::${(t.item.artists?.[0]?.name ?? '').toLowerCase()}`;
      const ph =
        historyStats?.trackPeriodRankHistory?.[t.item.uri] ??
        historyStats?.trackPeriodRankHistory?.[key] ??
        [];
      const cur = ph.find((p) => p.period === curKey);
      const base = ph.find((p) => p.period === baseKey);
      if (cur && base && base.rank - cur.rank > 0) {
        trackMovers.push({
          name: t.item.name,
          artist: (t.item.artists ?? []).map((a) => a.name).join(', '),
          curRank: cur.rank,
          baseRank: base.rank,
          delta: base.rank - cur.rank,
          plays: t.plays,
        });
      }
    }
    trackMovers.sort((a, b) => b.delta - a.delta);

    return {
      curLabel,
      baseLabel,
      artists: artistMovers.slice(0, 10),
      tracks: trackMovers.slice(0, 10),
    };
  }, [timeRange, activeArtists, activeTracks, historyStats]);

  function handlePlayRandomThemeTrack() {
    if (activeTracks.length === 0) return;
    const keywords = THEME_GENRE_KEYWORDS[themeId] ?? [];
    const matched = activeTracks.filter(({ item: t }) =>
      (t.artists ?? []).some((a) => {
        const gs = artistGenresMap[a.name.toLowerCase()] ?? [];
        return gs.some((g) => keywords.some((kw) => g.toLowerCase().includes(kw)));
      })
    );
    const pool = matched.length > 0 ? matched : activeTracks;
    const picked = pool[Math.floor(Math.random() * pool.length)]?.item;
    if (!picked) return;
    setThemeTrackLabel(`${picked.name} — ${(picked.artists ?? []).map((a) => a.name).join(', ')}`);
    onPlayTrack(picked.uri);
  }

  function goSlide(next: number) {
    const clamped = Math.max(0, Math.min(totalSlides - 1, next));
    setSlide(clamped);
    setBurstKey((k) => k + 1);
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'ArrowRight') goSlide(slide + 1);
      else if (e.key === 'ArrowLeft') goSlide(slide - 1);
      else if (e.key === 'Escape' && isFullscreen) setIsFullscreen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slide, isFullscreen, totalSlides]);

  async function handleExportPoster() {
    if (!posterRef.current || exporting) return;
    setExporting(true);
    try {
      const dataUrl = await toPng(posterRef.current, { pixelRatio: 2 });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `spotify-wrapped-${timeRange}.png`;
      a.click();
    } finally {
      setExporting(false);
    }
  }

  const activeCrateAlbum = topAlbums[crateIdx] ?? topAlbums[0];
  const visibleCrateStack = useMemo(() => {
    if (topAlbums.length === 0) return [];
    const stackCount = Math.min(4, topAlbums.length);
    return Array.from({ length: stackCount }, (_, offset) => ({
      offset,
      album: topAlbums[(crateIdx + offset) % topAlbums.length],
    }));
  }, [topAlbums, crateIdx]);

  const storyContent = (
    <div
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[9999] bg-[#101014] p-6 sm:p-8 pt-10'
          : 'relative rounded-2xl border border-white/10 min-h-[580px] p-6'
      } overflow-hidden bg-[#121216] wrapped-grain flex flex-col justify-between shadow-2xl`}
    >
      {/* Static Lightweight Chromatic Halos (zero 60fps blur re-rasterization) */}
      <div
        className="pointer-events-none absolute -top-28 -left-24 w-[460px] h-[340px] rounded-full opacity-55"
        style={{
          background: `radial-gradient(circle, ${rangeTheme.accent}44 0%, transparent 70%)`,
        }}
      />
      <div
        className="pointer-events-none absolute -bottom-28 -right-24 w-[460px] h-[340px] rounded-full opacity-50"
        style={{
          background: `radial-gradient(circle, ${rangeTheme.secondary}44 0%, transparent 70%)`,
        }}
      />

      <ExplosionBurst triggerKey={burstKey} />

      {/* Top Controls & Now Playing Pill */}
      <div
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className="relative z-50 space-y-2.5 max-w-5xl w-full mx-auto"
      >
        <div className="flex items-center gap-2">
          <div className="flex-1 flex items-center gap-1.5">
            {deck.map((sId, idx) => (
              <button
                key={`${sId}-${idx}`}
                onClick={() => goSlide(idx)}
                className="flex-1 h-1.5 rounded-full bg-white/15 overflow-hidden cursor-pointer"
                title={`Slide ${idx + 1}`}
              >
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: idx <= slide ? '100%' : '0%',
                    backgroundColor: rangeTheme.accent,
                  }}
                />
              </button>
            ))}
          </div>

          {onChangeTimeRange && (
            <div className="hidden sm:flex items-center gap-1 bg-black/45 p-0.5 rounded-full border border-white/10">
              {(['short_term', 'medium_term', 'long_term', 'all_time'] as TimeRange[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => onChangeTimeRange(r)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                    timeRange === r ? 'text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                  style={timeRange === r ? { backgroundColor: rangeTheme.accent } : undefined}
                >
                  {r === 'short_term'
                    ? '4 Tuần'
                    : r === 'medium_term'
                      ? '6 Tháng'
                      : r === 'long_term'
                        ? '1 Năm'
                        : 'Full Time'}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handlePlayRandomThemeTrack}
            disabled={activeTracks.length === 0}
            className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            title={themeTrackLabel ? `Đang phát: ${themeTrackLabel}` : 'Phát ngẫu nhiên 1 bài hợp Theme'}
          >
            <Shuffle className="w-3 h-3" style={{ color: rangeTheme.accent }} />
            Nhạc Theme
          </button>

          <button
            onClick={() => setBurstKey((k) => k + 1)}
            className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
          >
            <Zap className="w-3 h-3" style={{ color: rangeTheme.accent }} />
            Burst
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3 h-3" />
                <span>Thu gọn</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3 h-3" />
                <span>Full Screen</span>
              </>
            )}
          </button>
        </div>

        {top1TrackEntry && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => onPlayTrack(top1TrackEntry.item.uri)}
              className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-black/50 hover:bg-black/70 border border-white/10 text-[11px] text-zinc-200 cursor-pointer"
            >
              <Music2 className="w-3 h-3" style={{ color: rangeTheme.accent }} />
              <span className="font-semibold truncate max-w-[220px]">{top1TrackEntry.item.name}</span>
              <span className="text-zinc-400 truncate max-w-[160px]">
                · {(top1TrackEntry.item.artists ?? []).map((a) => a.name).join(', ')}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Slide Content */}
      <div className="relative z-30 my-auto py-3 max-w-7xl w-full mx-auto overflow-y-auto max-h-[calc(100vh-175px)]">
        <AnimatePresence mode="wait">
          {/* 1. INTRO SLIDE (Unique per timeRange!) */}
          {activeSlideId === 'intro' && (
            <motion.div
              key={`intro-${timeRange}`}
              initial={{ opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -10 }}
              transition={{ duration: 0.25 }}
              className="max-w-2xl mx-auto text-center space-y-6 py-6"
            >
              {timeRange === 'short_term' && (
                <div className="inline-flex items-end gap-1.5 h-20 px-6 py-4 rounded-3xl bg-black/35 border border-white/10">
                  {[0.45, 0.9, 0.65, 1, 0.55, 0.85, 0.4].map((ratio, idx) => (
                    <motion.div
                      key={idx}
                      initial={{ scaleY: 0.2 }}
                      animate={{ scaleY: [ratio * 0.5, ratio, ratio * 0.6, ratio] }}
                      transition={{ duration: 1.4, delay: idx * 0.08, repeat: Infinity }}
                      className="w-2.5 h-12 rounded-full origin-bottom"
                      style={{ backgroundColor: idx % 2 === 0 ? rangeTheme.accent : rangeTheme.secondary }}
                    />
                  ))}
                </div>
              )}

              {timeRange === 'medium_term' && (
                <div className="relative inline-flex items-center justify-center w-28 h-28 rounded-3xl rotate-12 bg-gradient-to-tr from-[#f29a86] via-[#a5a6f6] to-[#facc15] shadow-2xl">
                  <TrendingUp className="w-12 h-12 text-black -rotate-12" />
                </div>
              )}

              {timeRange === 'long_term' && (
                <div className="relative inline-flex items-center justify-center w-28 h-28 rounded-full bg-gradient-to-tr from-[#c9e265] via-[#ff4d8d] to-[#a5a6f6] shadow-[0_0_50px_rgba(255,77,141,0.35)]">
                  <Sparkles className="w-12 h-12 text-[#121216]" />
                </div>
              )}

              {timeRange === 'all_time' && (
                <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-amber-400/15 border border-amber-300/35 text-amber-300 text-xs font-extrabold tracking-widest uppercase">
                  <Calendar className="w-4 h-4" />
                  {yearlyHistory[0]?.year ?? '2019'} — {yearlyHistory[yearlyHistory.length - 1]?.year ?? '2026'} • {yearlyHistory.length || 1} NĂM
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs uppercase tracking-[0.28em] font-bold" style={{ color: rangeTheme.secondary }}>
                  {rangeTheme.badge} • {RANGE_LABELS[timeRange]}
                </div>
                <h2
                  className={`text-5xl sm:text-6xl font-black italic tracking-tight bg-gradient-to-r ${rangeTheme.gradient} bg-clip-text text-transparent chromatic-text`}
                >
                  {rangeTheme.title.toUpperCase()}
                </h2>
              </div>

              <div className="grid grid-cols-3 gap-3 max-w-md mx-auto pt-2">
                <div className="p-3 rounded-xl glass-card">
                  <div className="text-lg font-black text-white">{Math.round(totalMinutesNum / 60).toLocaleString('vi-VN')}h</div>
                  <div className="text-[10px] text-zinc-400">Giờ nghe</div>
                </div>
                <div className="p-3 rounded-xl glass-card">
                  <div className="text-lg font-black text-white">{rangePlaysCount.toLocaleString('vi-VN')}</div>
                  <div className="text-[10px] text-zinc-400">Lượt phát</div>
                </div>
                <div className="p-3 rounded-xl glass-card">
                  <div className="text-lg font-black text-white">{rangeUniqueArtistsCount.toLocaleString('vi-VN')}</div>
                  <div className="text-[10px] text-zinc-400">Nghệ sĩ</div>
                </div>
              </div>

              <p className="text-xs text-zinc-400">
                Hành trình của <strong className="text-white">{user.display_name ?? user.id}</strong>
              </p>
            </motion.div>
          )}

          {/* 2. SPOTLIGHT / GENESIS SLIDE */}
          {activeSlideId === 'spotlight' && (
            <motion.div
              key={`spotlight-${timeRange}`}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25 }}
              className="max-w-xl mx-auto text-center space-y-5"
            >
              {timeRange === 'all_time' && (historyStats?.allTimeFirstRecord ?? historyStats?.firstRecord) ? (
                (() => {
                  const originRec = (historyStats?.allTimeFirstRecord ?? historyStats?.firstRecord)!;
                  return (
                    <>
                      <div className="text-xs font-bold uppercase tracking-[0.22em] text-amber-300">
                        Khởi Nguyên Ngày Đầu • {new Date(originRec.tsMs).toLocaleString('vi-VN')}
                      </div>
                      {topTracks.find((t) => t.uri === originRec.trackUri)?.album?.images?.[0]?.url && (
                        <img
                          src={topTracks.find((t) => t.uri === originRec.trackUri)?.album?.images?.[0]?.url}
                          alt={originRec.trackName}
                          className="w-48 h-48 rounded-2xl object-cover mx-auto shadow-2xl border border-amber-300/30"
                        />
                      )}
                      <h2 className="text-3xl sm:text-4xl font-black text-white chromatic-text">
                        {originRec.trackName}
                      </h2>
                      <p className="text-sm text-zinc-300">
                        <strong className="text-amber-300">{originRec.artistName}</strong> — ca khúc đầu tiên được ghi nhận mở đầu kho nhạc {yearlyHistory.length} năm của bạn.
                      </p>
                    </>
                  );
                })()
              ) : top1TrackEntry ? (
                <>
                  <div className="text-xs font-bold uppercase tracking-[0.22em]" style={{ color: rangeTheme.accent }}>
                    {timeRange === 'short_term'
                      ? 'Ca Khúc Gây Nghiện 28 Ngày Qua'
                      : timeRange === 'medium_term'
                        ? 'Bài Hát Đinh Của 6 Tháng'
                        : 'Quán Quân 365 Ngày Qua'}
                  </div>

                  {/* Spinning Vinyl for 4w, Sleek Framed Card for 6m/1y */}
                  <div className="relative inline-flex items-center justify-center">
                    {timeRange === 'short_term' && (
                      <motion.div
                        animate={{ rotate: 360 }}
                        transition={{ duration: 14, repeat: Infinity, ease: 'linear' }}
                        className="w-56 h-56 rounded-full bg-gradient-to-tr from-zinc-950 via-zinc-800 to-zinc-950 p-6 border border-white/15 shadow-2xl flex items-center justify-center"
                      >
                        {top1TrackEntry.item.album?.images?.[0]?.url ? (
                          <img
                            src={top1TrackEntry.item.album.images[0].url}
                            alt={top1TrackEntry.item.name}
                            className="w-36 h-36 rounded-full object-cover ring-4 ring-black"
                          />
                        ) : (
                          <Disc3 className="w-24 h-24 text-zinc-500" />
                        )}
                      </motion.div>
                    )}
                    {timeRange !== 'short_term' && top1TrackEntry.item.album?.images?.[0]?.url && (
                      <img
                        src={top1TrackEntry.item.album.images[0].url}
                        alt={top1TrackEntry.item.name}
                        className="w-52 h-52 rounded-2xl object-cover shadow-2xl border border-white/15"
                      />
                    )}
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-3xl font-black text-white chromatic-text">
                      {top1TrackEntry.item.name}
                    </h2>
                    <div className="text-sm text-zinc-300">
                      {(top1TrackEntry.item.artists ?? []).map((a) => a.name).join(', ')}
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-3 px-4 py-2 rounded-full glass-card text-xs">
                    <span className="font-bold" style={{ color: rangeTheme.accent }}>
                      {top1TrackEntry.plays} lượt nghe
                    </span>
                    <span className="text-zinc-500">•</span>
                    <span className="text-zinc-200">{formatMinutes(top1TrackEntry.msPlayed)}</span>
                    <button
                      type="button"
                      onClick={() => onPlayTrack(top1TrackEntry.item.uri)}
                      className="ml-1 px-2.5 py-0.5 rounded-full text-black font-bold cursor-pointer"
                      style={{ backgroundColor: rangeTheme.accent }}
                    >
                      Phát ngay
                    </button>
                  </div>
                </>
              ) : null}
            </motion.div>
          )}

          {/* 3. VOLUME + WAVEFORM / STREAK MILESTONES */}
          {activeSlideId === 'volume_wave' && (
            <motion.div
              key={`volume-${timeRange}`}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="max-w-3xl mx-auto text-center space-y-5 py-3"
            >
              <div className="text-xs font-bold uppercase tracking-widest" style={{ color: rangeTheme.accent }}>
                {timeRange === 'short_term'
                  ? 'Cường Độ 28 Ngày'
                  : timeRange === 'long_term'
                    ? 'Sức Bền 365 Ngày'
                    : 'Quy Mô Kho Nhạc Trọn Đời'}
              </div>
              <div
                className="text-6xl sm:text-7xl font-black tracking-tight chromatic-text tabular-nums"
                style={{ color: rangeTheme.accent }}
              >
                <CountUpNumber value={totalMinutesNum} />
              </div>
              <div className="text-base font-bold text-zinc-200">
                phút ({Math.round(totalMinutesNum / 60).toLocaleString('vi-VN')} giờ) •{' '}
                {rangePlaysCount.toLocaleString('vi-VN')} lượt phát
              </div>

              {rangeScreenTime?.hourly?.length ? (
                <div className="p-4 rounded-2xl glass-card space-y-2">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Đường sóng năng lượng theo giờ (0h–23h)</span>
                    {peakHour && (
                      <span className="font-bold text-white">
                        Giờ vàng: {peakHour.hour}:00 ({peakHour.minutes}p)
                      </span>
                    )}
                  </div>
                  <HourlyWaveformSvg
                    hourly={rangeScreenTime.hourly}
                    accent={rangeTheme.accent}
                    secondary={rangeTheme.secondary}
                  />
                </div>
              ) : null}

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-xl glass-card">
                  <div className="text-[11px] text-zinc-400">Ngày Active</div>
                  <div className="text-xl font-black text-white">
                    {rangeScreenTime?.activeDays?.toLocaleString('vi-VN') ?? '—'}
                  </div>
                </div>
                <div className="p-3 rounded-xl glass-card">
                  <div className="text-[11px] text-zinc-400">Phút / ngày nghe</div>
                  <div className="text-xl font-black" style={{ color: rangeTheme.secondary }}>
                    {rangeScreenTime?.avgMinutesPerActiveDay ?? '—'}p
                  </div>
                </div>
                <div className="p-3 rounded-xl glass-card">
                  <div className="text-[11px] text-zinc-400">
                    {timeRange === 'all_time' ? 'Album khác nhau' : 'Bài hát khác nhau'}
                  </div>
                  <div className="text-xl font-black text-white">
                    {timeRange === 'all_time'
                      ? (historyStats?.uniqueAlbums ?? topAlbums.length).toLocaleString('vi-VN')
                      : rangeUniqueTracksCount.toLocaleString('vi-VN')}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* 4. BREAKOUT / MOMENTUM MOVERS (Exclusive to 4w & 6m!) */}
          {activeSlideId === 'movers' && (
            <motion.div
              key={`movers-${timeRange}`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="max-w-3xl mx-auto space-y-4"
            >
              <div className="text-center space-y-1">
                <div className="text-xs font-bold uppercase tracking-widest" style={{ color: rangeTheme.accent }}>
                  So sánh {periodMovers.curLabel} vs {periodMovers.baseLabel}
                </div>
                <h2 className="text-3xl font-black text-white chromatic-text">
                  {timeRange === 'short_term'
                    ? 'Nhân tố bứt phá 4 tuần qua'
                    : 'Động lực tăng hạng 6 tháng qua'}
                </h2>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 text-left">
                <div className="p-4 rounded-2xl glass-card space-y-3 border border-emerald-400/20">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                      Nghệ sĩ leo hạng mạnh
                    </div>
                    {periodMovers.artists.length > 4 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand('movers_artists')}
                        className="text-[10px] font-semibold text-emerald-300 hover:underline cursor-pointer"
                      >
                        {expandedSections['movers_artists'] ? 'Thu gọn' : `Mở rộng (${periodMovers.artists.length})`}
                      </button>
                    )}
                  </div>
                  {periodMovers.artists.length > 0 ? (
                    <div className={`space-y-2.5 ${expandedSections['movers_artists'] ? 'max-h-56 overflow-y-auto pr-1' : ''}`}>
                      {(expandedSections['movers_artists'] ? periodMovers.artists : periodMovers.artists.slice(0, 4)).map((m) => (
                        <div key={m.name} className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-bold text-white truncate">{m.name}</div>
                            <div className="text-[10px] text-zinc-400">
                              {periodMovers.baseLabel}: #{m.baseRank} → {periodMovers.curLabel}: #{m.curRank} ({m.mins}p)
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-extrabold shrink-0">
                            ▲{m.delta}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-400">Thứ hạng nghệ sĩ ổn định ở đỉnh bảng.</div>
                  )}
                </div>

                <div className="p-4 rounded-2xl glass-card space-y-3 border border-cyan-400/20">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                      Bài hát vọt top
                    </div>
                    {periodMovers.tracks.length > 4 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand('movers_tracks')}
                        className="text-[10px] font-semibold text-cyan-300 hover:underline cursor-pointer"
                      >
                        {expandedSections['movers_tracks'] ? 'Thu gọn' : `Mở rộng (${periodMovers.tracks.length})`}
                      </button>
                    )}
                  </div>
                  {periodMovers.tracks.length > 0 ? (
                    <div className={`space-y-2.5 ${expandedSections['movers_tracks'] ? 'max-h-56 overflow-y-auto pr-1' : ''}`}>
                      {(expandedSections['movers_tracks'] ? periodMovers.tracks : periodMovers.tracks.slice(0, 4)).map((m) => (
                        <div key={`${m.name}-${m.curRank}`} className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-bold text-white truncate">{m.name}</div>
                            <div className="text-[10px] text-zinc-400 truncate">
                              {m.artist} • #{m.baseRank} → #{m.curRank} ({m.plays} lượt)
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 font-extrabold shrink-0">
                            ▲{m.delta}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-400">Chưa có cú nhảy vọt lớn so với mốc trước.</div>
                  )}
                </div>
              </div>

              {topGenres.length > 0 && (
                <div className="p-3.5 rounded-2xl glass-card border border-white/10 text-left space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                      Top 5 Thể loại ({RANGE_LABELS[timeRange]})
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {topGenres.slice(0, 5).map((g, idx) => (
                      <div key={g.name} className="p-2 rounded-xl bg-white/[0.04] border border-white/10">
                        <div className="text-[10px] text-zinc-400 font-bold">#{idx + 1}</div>
                        <div className="text-xs font-bold text-white capitalize truncate">{g.name}</div>
                        <div className="text-[10px] font-semibold" style={{ color: GENRE_COLORS[idx % GENRE_COLORS.length] }}>
                          {g.percent}% {g.hours > 0 ? `• ${g.hours}h` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {/* 5. TOP 5 SONGS (Proportional Kinetic Bars) */}
          {activeSlideId === 'top_songs' && (
            <motion.div
              key={`top-songs-${timeRange}`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="max-w-2xl mx-auto space-y-4"
            >
              <div className="text-center space-y-1">
                <div className="text-xs font-bold uppercase tracking-widest" style={{ color: rangeTheme.accent }}>
                  {RANGE_LABELS[timeRange]}
                </div>
                <div className="flex items-center justify-center gap-3 flex-wrap">
                  <h2 className="text-3xl font-black text-white chromatic-text">
                    Top {expandedSections['top_songs'] ? Math.min(15, activeTracks.length) : 5} Bài Hát Nổi Bật
                  </h2>
                  {activeTracks.length > 5 && (
                    <button
                      type="button"
                      onClick={() => toggleExpand('top_songs')}
                      className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      {expandedSections['top_songs'] ? 'Thu gọn Top 5' : `Mở rộng (Top ${Math.min(15, activeTracks.length)})`}
                    </button>
                  )}
                </div>
              </div>

              <div className={`space-y-2.5 ${expandedSections['top_songs'] ? 'max-h-[54vh] overflow-y-auto pr-1' : ''}`}>
                {(() => {
                  const list = activeTracks.slice(0, expandedSections['top_songs'] ? 15 : 5);
                  const maxMs = Math.max(1, ...list.map((x) => x.msPlayed));
                  return list.map(({ item: track, plays, msPlayed }, idx) => {
                    const wPct = msPlayed > 0 ? Math.max(22, Math.round((msPlayed / maxMs) * 100)) : 100 - idx * 14;
                    return (
                      <motion.div
                        key={`${track.id}-${idx}`}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.07 }}
                        onClick={() => onPlayTrack(track.uri)}
                        className="p-2.5 rounded-xl glass-card hover:bg-white/[0.08] cursor-pointer space-y-1.5"
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-black w-5 text-center" style={{ color: rangeTheme.accent }}>
                            {idx + 1}
                          </span>
                          {track.album?.images?.[0]?.url && (
                            <img
                              src={track.album.images[0].url}
                              alt={track.name}
                              className="w-11 h-11 rounded-lg object-cover shrink-0"
                            />
                          )}
                          <div className="flex-1 min-w-0 text-left">
                            <div className="font-bold text-sm text-white truncate">{track.name}</div>
                            <div className="text-[11px] text-zinc-400 truncate">
                              {(track.artists ?? []).map((a) => a.name).join(', ')}
                            </div>
                          </div>
                          <div className="text-right text-[11px] text-zinc-300 shrink-0 tabular-nums">
                            <div className="font-bold">{plays > 0 ? `${plays} lượt` : 'Top'}</div>
                            {msPlayed > 0 && <div className="text-zinc-400">{formatMinutes(msPlayed)}</div>}
                          </div>
                          <Play className="w-4 h-4 text-zinc-400 shrink-0" />
                        </div>
                        <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${wPct}%` }}
                            transition={{ duration: 0.5, delay: idx * 0.07 }}
                            className="h-full rounded-full"
                            style={{ backgroundColor: idx === 0 ? rangeTheme.accent : rangeTheme.secondary }}
                          />
                        </div>
                      </motion.div>
                    );
                  });
                })()}
              </div>
            </motion.div>
          )}

          {/* 6. ALBUM CRATE */}
          {activeSlideId === 'album_crate' && (
            <motion.div
              key={`crate-${timeRange}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="max-w-md mx-auto text-center space-y-5"
            >
              <div className="relative h-60 flex items-center justify-center">
                {visibleCrateStack
                  .slice()
                  .reverse()
                  .map(({ album, offset }) => (
                    <motion.img
                      key={album.name}
                      src={album.image}
                      alt={album.name}
                      onClick={() => offset === 0 && onPlayTrack(album.trackUri)}
                      animate={{
                        x: offset * 14,
                        y: -offset * 9,
                        scale: 1 - offset * 0.06,
                        opacity: 1 - offset * 0.16,
                        rotate: offset * 1.5,
                      }}
                      transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                      style={{ zIndex: 30 - offset }}
                      className="w-48 h-48 rounded-xl object-cover shadow-2xl border border-white/15 cursor-pointer absolute"
                    />
                  ))}
              </div>
              {topAlbums.length > 1 && (
                <div className="flex items-center justify-center gap-4 text-xs text-zinc-200">
                  <button
                    type="button"
                    onClick={() => setCrateIdx((c) => (c - 1 + topAlbums.length) % topAlbums.length)}
                    className="p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="truncate max-w-[240px] font-bold">
                    {crateIdx + 1}/{topAlbums.length} • {activeCrateAlbum?.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCrateIdx((c) => (c + 1) % topAlbums.length)}
                    className="p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
              <div className="space-y-1">
                <h2 className="text-2xl font-black text-white chromatic-text">Album Gây Thương Nhớ</h2>
                <p className="text-xs text-zinc-400">
                  {activeCrateAlbum ? `${activeCrateAlbum.name} — ${activeCrateAlbum.artist}` : 'Chọn bìa đĩa để phát'}
                </p>
              </div>
            </motion.div>
          )}

          {/* 7. GENRES SPECTRUM + LOYALTY RATIO */}
          {activeSlideId === 'genres' && (
            <motion.div
              key={`genres-${timeRange}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="max-w-xl mx-auto space-y-5"
            >
              <div className="text-center space-y-1">
                <div className="text-xs font-bold uppercase tracking-widest" style={{ color: rangeTheme.accent }}>
                  Phổ Âm Thanh • {RANGE_LABELS[timeRange]}
                </div>
                <h2 className="text-3xl font-black text-white chromatic-text">Gu Thể Loại Chủ Đạo</h2>
              </div>

              <div className="p-5 rounded-2xl glass-card space-y-3.5 text-left">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Top {expandedSections['genres'] ? Math.min(10, topGenres.length) : Math.min(5, topGenres.length)} Thể loại
                  </span>
                  {topGenres.length > 5 && (
                    <button
                      type="button"
                      onClick={() => toggleExpand('genres')}
                      className="text-[11px] font-semibold text-cyan-300 hover:underline cursor-pointer"
                    >
                      {expandedSections['genres'] ? 'Thu gọn Top 5' : `Mở rộng (${Math.min(10, topGenres.length)})`}
                    </button>
                  )}
                </div>
                {topGenres.slice(0, expandedSections['genres'] ? 10 : 5).map((g, idx) => (
                  <div key={g.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white capitalize">
                        #{idx + 1} {g.name}
                      </span>
                      <span className="text-zinc-300 tabular-nums">
                        {g.percent}% {g.hours > 0 ? `(${g.hours}h)` : ''}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(8, g.percent)}%` }}
                        transition={{ duration: 0.55, delay: idx * 0.06 }}
                        className="h-full rounded-full"
                        style={{ backgroundColor: GENRE_COLORS[idx % GENRE_COLORS.length] }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {/* 8. TOP 1 ARTIST 3D COLLECTIBLE CARD */}
          {activeSlideId === 'top1_artist' && top1ArtistEntry && (
            <motion.div
              key={`top1-art-${timeRange}`}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative max-w-md mx-auto text-center space-y-3"
            >
              <h2 className="text-3xl font-black text-white chromatic-text">Nghệ Sĩ #1 Của Bạn</h2>
              <p className="text-xs text-zinc-300">
                {formatMinutes(top1ArtistEntry.msPlayed)} • {top1ArtistEntry.plays} lượt nghe •{' '}
                {top1ArtistEntry.uniqueTracksCount} bài khác nhau ({RANGE_LABELS[timeRange]})
              </p>
              <div className="relative py-2">
                <div className="absolute top-0 right-4 z-20">
                  <FourPointStar className="w-8 h-8" />
                </div>
                <ArtistFanCard
                  artist={top1ArtistEntry.item}
                  rank={1}
                  badgeLabel={RANGE_LABELS[timeRange].toUpperCase()}
                  genreLabel={artistGenresMap[top1ArtistEntry.item.name.toLowerCase()]?.[0]}
                  accentColor={rangeTheme.accent}
                  secondaryColor={rangeTheme.secondary}
                  rankDelta={(() => {
                    const hist = historyStats?.artistPeriodRankHistory?.[top1ArtistEntry.item.name.toLowerCase()];
                    if (!hist || hist.length < 2) return null;
                    const idx = hist.findIndex((p) => p.period === screenTimeRangeKey);
                    if (idx < 0 || idx + 1 >= hist.length) return null;
                    return hist[idx + 1].rank - hist[idx].rank;
                  })()}
                  stat={{
                    msPlayed: top1ArtistEntry.msPlayed,
                    plays: top1ArtistEntry.plays,
                    uniqueTracksCount: top1ArtistEntry.uniqueTracksCount,
                    firstPlayedTs: top1ArtistGlobal?.firstPlayedTs,
                    lastPlayedTs: top1ArtistGlobal?.lastPlayedTs,
                    activeDaysCount: top1ArtistGlobal?.activeDaysCount,
                    skippedCount: top1ArtistGlobal?.skippedCount,
                    sharePct:
                      totalMinutesNum > 0
                        ? Math.round((top1ArtistEntry.msPlayed / 60_000 / totalMinutesNum) * 1000) / 10
                        : undefined,
                  }}
                  topSongName={top1ArtistTopSong?.name ?? top1TrackEntry?.item.name}
                  topSongCover={top1ArtistTopSong?.album?.images?.[0]?.url}
                  interactiveFlip
                />
              </div>
              <div className="text-[11px] text-zinc-400">Bấm vào thẻ để lật mặt sau xem chi tiết</div>
            </motion.div>
          )}

          {/* 9. TOP 5 ARTISTS (Podium for 6m, Cards for 4w / All Time) */}
          {activeSlideId === 'top5_or_podium' && (
            <motion.div
              key={`top5-${timeRange}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="max-w-4xl mx-auto space-y-5"
            >
              <h2 className="text-3xl font-black text-center text-white chromatic-text">
                {timeRange === 'medium_term'
                  ? 'Bục Vinh Danh Nghệ Sĩ Bán Niên'
                  : timeRange === 'all_time'
                    ? 'Top 5 Nghệ Sĩ Huyền Thoại'
                    : `Top 5 Nghệ Sĩ (${RANGE_LABELS[timeRange]})`}
              </h2>

              {timeRange === 'medium_term' && activeArtists.length >= 3 ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 items-end max-w-2xl mx-auto pt-4">
                    {[1, 0, 2].map((pos) => {
                      const entry = activeArtists[pos];
                      if (!entry) return null;
                      const hClass = pos === 0 ? 'h-40' : pos === 1 ? 'h-32' : 'h-24';
                      const crownColor = pos === 0 ? '#facc15' : pos === 1 ? '#e4e4e7' : '#fb923c';
                      return (
                        <div key={entry.item.id} className="flex flex-col items-center gap-2">
                          {entry.item.images?.[0]?.url ? (
                            <img
                              src={entry.item.images[0].url}
                              alt={entry.item.name}
                              className={`rounded-full object-cover ring-2 shadow-xl ${
                                pos === 0 ? 'w-20 h-20 ring-amber-300' : 'w-16 h-16 ring-white/30'
                              }`}
                            />
                          ) : (
                            <div className="w-16 h-16 rounded-full bg-zinc-800 flex items-center justify-center">
                              <Crown className="w-6 h-6 text-zinc-400" />
                            </div>
                          )}
                          <div className="text-xs font-extrabold text-white truncate max-w-full">
                            {entry.item.name}
                          </div>
                          <motion.div
                            initial={{ height: 0 }}
                            animate={{ height: 'auto' }}
                            className={`w-full ${hClass} rounded-t-2xl glass-card flex flex-col items-center justify-center p-2 border-t-2`}
                            style={{ borderTopColor: crownColor }}
                          >
                            <span className="text-2xl font-black" style={{ color: crownColor }}>
                              #{pos + 1}
                            </span>
                            <span className="text-[11px] font-bold text-zinc-200">
                              {formatMinutes(entry.msPlayed)}
                            </span>
                            <span className="text-[10px] text-zinc-400">
                              {entry.uniqueTracksCount} bài
                            </span>
                          </motion.div>
                        </div>
                      );
                    })}
                  </div>
                  {activeArtists.length > 3 && (
                    <div className="grid grid-cols-2 gap-3 max-w-md mx-auto">
                      {activeArtists.slice(3, 5).map((entry, i) => (
                        <div key={entry.item.id} className="p-3 rounded-xl glass-card flex items-center gap-2.5 text-left">
                          <span className="text-xs font-black text-zinc-400">#{i + 4}</span>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">{entry.item.name}</div>
                            <div className="text-[10px] text-zinc-400">
                              {formatMinutes(entry.msPlayed)} • {entry.uniqueTracksCount} bài
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="max-w-7xl mx-auto space-y-2.5">
                  <div className="text-[11px] text-zinc-400 text-center">
                    Bấm vào từng thẻ nghệ sĩ để lật mặt sau xem chi tiết
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                  {activeArtists.slice(0, 5).map((entry, idx) => {
                    const hist = historyStats?.artistPeriodRankHistory?.[entry.item.name.toLowerCase()];
                    const pIdx = hist ? hist.findIndex((p) => p.period === screenTimeRangeKey) : -1;
                    const rDelta =
                      hist && pIdx >= 0 && pIdx + 1 < hist.length
                        ? hist[pIdx + 1].rank - hist[pIdx].rank
                        : null;
                    const globalArtist = (historyStats?.topArtists ?? []).find(
                      (a) => a.name.toLowerCase() === entry.item.name.toLowerCase()
                    );
                    const artistTopSong = topTracks.find((tr) =>
                      (tr.artists ?? []).some(
                        (a) => a.name.toLowerCase() === entry.item.name.toLowerCase()
                      )
                    );
                    return (
                      <ArtistFanCard
                        key={entry.item.id}
                        artist={entry.item}
                        rank={idx + 1}
                        badgeLabel={RANGE_LABELS[timeRange].toUpperCase()}
                        genreLabel={artistGenresMap[entry.item.name.toLowerCase()]?.[0]}
                        accentColor={rangeTheme.accent}
                        secondaryColor={rangeTheme.secondary}
                        rankDelta={rDelta}
                        stat={{
                          msPlayed: entry.msPlayed,
                          plays: entry.plays,
                          uniqueTracksCount: entry.uniqueTracksCount,
                          firstPlayedTs: globalArtist?.firstPlayedTs,
                          lastPlayedTs: globalArtist?.lastPlayedTs,
                          activeDaysCount: globalArtist?.activeDaysCount,
                          skippedCount: globalArtist?.skippedCount,
                          sharePct:
                            totalMinutesNum > 0
                              ? Math.round((entry.msPlayed / 60_000 / totalMinutesNum) * 1000) / 10
                              : undefined,
                        }}
                        topSongName={artistTopSong?.name}
                        topSongCover={artistTopSong?.album?.images?.[0]?.url}
                        compact
                        interactiveFlip
                      />
                    );
                  })}
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {/* 10. CIRCADIAN CLOCK 24H (Exclusive 6m & 1y Visual Ring) */}
          {activeSlideId === 'circadian' && (
            <motion.div
              key={`clock-${timeRange}`}
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="max-w-2xl mx-auto space-y-5"
            >
              <div className="text-center space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest" style={{ color: rangeTheme.accent }}>
                  <Clock className="w-4 h-4" />
                  Nhịp Sinh Học 24H ({RANGE_LABELS[timeRange]})
                </div>
                <h2 className="text-3xl font-black text-white chromatic-text">
                  Bạn thường bật nhạc vào lúc nào?
                </h2>
              </div>
              {rangeScreenTime?.hourly?.length ? (
                <div className="p-6 rounded-2xl glass-card">
                  <CircadianRing hourly={rangeScreenTime.hourly} />
                </div>
              ) : (
                <p className="text-center text-sm text-zinc-400">Chưa có dữ liệu theo giờ.</p>
              )}
            </motion.div>
          )}

          {/* 11. 4 SEASONS OF 1 YEAR (Exclusive 1y Slide) */}
          {activeSlideId === 'seasons' && (
            <motion.div
              key="seasons-1y"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="max-w-3xl mx-auto space-y-5"
            >
              <div className="text-center space-y-1">
                <div className="text-xs font-bold uppercase tracking-widest text-[#ff4d8d]">
                  365 Ngày Qua 4 Mùa
                </div>
                <h2 className="text-3xl font-black text-white chromatic-text">
                  Mùa Nhạc Rực Rỡ Nhất Năm
                </h2>
              </div>
              {(() => {
                const months = rangeScreenTime?.monthlyMinutes ?? [];
                const seasons = [
                  { name: 'Xuân (Thg 1–3)', mNums: [1, 2, 3], color: '#34d399' },
                  { name: 'Hạ (Thg 4–6)', mNums: [4, 5, 6], color: '#facc15' },
                  { name: 'Thu (Thg 7–9)', mNums: [7, 8, 9], color: '#f29a86' },
                  { name: 'Đông (Thg 10–12)', mNums: [10, 11, 12], color: '#22d3ee' },
                ].map((s) => {
                  const matched = months.filter((m) => s.mNums.includes(Number(m.period.slice(5, 7))));
                  const mins = matched.reduce((acc, m) => acc + m.minutes, 0);
                  const plays = matched.reduce((acc, m) => acc + m.plays, 0);
                  return { ...s, hours: Math.round(mins / 60), plays };
                });
                const maxH = Math.max(1, ...seasons.map((s) => s.hours));
                return (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left">
                    {seasons.map((s) => (
                      <div key={s.name} className="p-4 rounded-2xl glass-card space-y-2 border-t-2" style={{ borderTopColor: s.color }}>
                        <div className="text-xs font-bold" style={{ color: s.color }}>{s.name}</div>
                        <div className="text-3xl font-black text-white tabular-nums">{s.hours}h</div>
                        <div className="text-[11px] text-zinc-400">{s.plays.toLocaleString('vi-VN')} lượt phát</div>
                        <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${Math.round((s.hours / maxH) * 100)}%`, backgroundColor: s.color }} />
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </motion.div>
          )}

          {/* 12. 6-MONTH OR MULTI-YEAR CURVE */}
          {activeSlideId === 'yoy_curve' && (
            <motion.div
              key={`curve-${timeRange}`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="max-w-3xl mx-auto space-y-4"
            >
              {timeRange === 'medium_term' ? (
                <>
                  <div className="text-center space-y-1">
                    <div className="text-xs font-bold uppercase tracking-widest text-[#f29a86]">
                      Biểu Đồ 6 Tháng Gần Nhất
                    </div>
                    <h2 className="text-3xl font-black text-white chromatic-text">
                      Nhịp Sóng Thời Lượng Qua Từng Tháng
                    </h2>
                  </div>
                  {(() => {
                    const months = (rangeScreenTime?.monthlyMinutes ?? []).slice(-6);
                    const maxM = Math.max(1, ...months.map((m) => m.minutes));
                    return (
                      <div className="p-5 rounded-2xl glass-card">
                        <div className="h-44 flex items-end gap-3">
                          {months.map((m, idx) => {
                            const hPct = Math.max(10, Math.round((m.minutes / maxM) * 100));
                            return (
                              <div key={m.period} className="h-full flex-1 flex flex-col items-center justify-end gap-1.5">
                                <div className="text-[10px] font-bold text-zinc-200">{Math.round(m.minutes / 60)}h</div>
                                <div className="w-full flex-1 flex items-end">
                                  <motion.div
                                    initial={{ height: '0%' }}
                                    animate={{ height: `${hPct}%` }}
                                    transition={{ duration: 0.45, delay: idx * 0.05 }}
                                    className="w-full rounded-t-lg bg-gradient-to-t from-[#a5a6f6] to-[#f29a86]"
                                  />
                                </div>
                                <div className="text-xs font-extrabold text-white">{m.period}</div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </>
              ) : (
                <>
                  <div className="text-center space-y-1">
                    <div className="text-xs font-bold uppercase tracking-widest text-amber-300">
                      Toàn Cảnh {yearlyHistory.length} Năm
                    </div>
                    <h2 className="text-3xl font-black text-white chromatic-text">
                      Đường Cong Nghe Nhạc Qua Các Năm
                    </h2>
                  </div>
                  <div className="p-5 rounded-2xl glass-card">
                    <div className="h-44 flex items-end gap-2.5">
                      {(() => {
                        const asc = [...yearlyHistory].sort((a, b) => Number(a.year) - Number(b.year));
                        const maxMs = Math.max(1, ...asc.map((y) => y.msPlayed));
                        return asc.map((y, idx) => {
                          const hPct = Math.max(10, Math.round((y.msPlayed / maxMs) * 100));
                          const hours = Math.round(y.msPlayed / 3_600_000);
                          return (
                            <div key={y.year} className="h-full flex-1 flex flex-col items-center justify-end gap-1.5">
                              <div className="text-[10px] font-bold text-zinc-200">{hours}h</div>
                              <div className="w-full flex-1 flex items-end">
                                <motion.div
                                  initial={{ height: '0%' }}
                                  animate={{ height: `${hPct}%` }}
                                  transition={{ duration: 0.5, delay: idx * 0.04 }}
                                  className="w-full rounded-t-lg bg-gradient-to-t from-indigo-500 via-emerald-400 to-amber-300"
                                />
                              </div>
                              <div className="text-xs font-extrabold text-white">{y.year}</div>
                              {y.deltaPercentFromPrevYear !== null ? (
                                <span className={`text-[10px] font-bold ${y.deltaPercentFromPrevYear >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                                  {y.deltaPercentFromPrevYear >= 0 ? '+' : ''}
                                  {y.deltaPercentFromPrevYear}%
                                </span>
                              ) : (
                                <span className="text-[10px] text-zinc-500">Khởi đầu</span>
                              )}
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          )}

          {/* 13. ACCOUNT AVERAGES & TURNING POINT YEAR (Full Time) */}
          {activeSlideId === 'averages' && (
            <motion.div
              key="averages-all"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="max-w-3xl mx-auto space-y-5"
            >
              {(() => {
                const yearsCount = Math.max(1, yearlyHistory.length);
                const totalHrs = Math.round((historyStats?.totalMsPlayed ?? 0) / 3_600_000);
                const avgHrsPerYear = Math.round(totalHrs / yearsCount);
                const totalActiveDays = yearlyHistory.reduce((s, y) => s + y.activeDays, 0) || 1;
                const avgMinsPerDay = Math.round((historyStats?.totalMsPlayed ?? 0) / 60_000 / totalActiveDays);
                const avgPlaysPerDay = Math.round((historyStats?.totalPlays ?? 0) / totalActiveDays);
                const avgArtistsPerYear = Math.round(
                  yearlyHistory.reduce((s, y) => s + y.uniqueArtists, 0) / yearsCount
                );
                const turningYear = [...yearlyHistory]
                  .filter((y) => y.deltaPercentFromPrevYear !== null)
                  .sort((a, b) => (b.deltaPercentFromPrevYear ?? 0) - (a.deltaPercentFromPrevYear ?? 0))[0];
                const latestY = [...yearlyHistory].sort((a, b) => Number(b.year) - Number(a.year))[0];
                const topSurgeGenre = [...(latestY?.topGenresList ?? [])]
                  .filter((g) => g.deltaPercentFromPrevYear !== null && g.deltaPercentFromPrevYear > 0)
                  .sort((a, b) => (b.deltaPercentFromPrevYear ?? 0) - (a.deltaPercentFromPrevYear ?? 0))[0];

                return (
                  <>
                    <div className="text-center space-y-1">
                      <div className="text-xs font-bold uppercase tracking-widest text-amber-300">
                        Nhịp Trung Bình Tài Khoản ({yearsCount} năm)
                      </div>
                      <h2 className="text-3xl font-black text-white chromatic-text">
                        Thống Kê Đều Đặn & Năm Bước Ngoặt
                      </h2>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {[
                        { label: 'Trung bình / năm', value: `${avgHrsPerYear} giờ`, sub: `${totalHrs.toLocaleString('vi-VN')}h tổng` },
                        { label: 'Phút / ngày nghe', value: `${avgMinsPerDay} phút`, sub: `${totalActiveDays.toLocaleString('vi-VN')} ngày active` },
                        { label: 'Lượt phát / ngày', value: `${avgPlaysPerDay} lượt`, sub: 'Trung bình mỗi ngày' },
                        { label: 'Nghệ sĩ / năm', value: `${avgArtistsPerYear}`, sub: 'Độ đa dạng gu nhạc' },
                      ].map((c) => (
                        <div key={c.label} className="p-4 rounded-2xl glass-card text-center space-y-1">
                          <div className="text-[10px] uppercase tracking-wider text-zinc-400">{c.label}</div>
                          <div className="text-2xl font-black text-amber-300">{c.value}</div>
                          <div className="text-[10px] text-zinc-400">{c.sub}</div>
                        </div>
                      ))}
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3 text-left">
                      {turningYear && (
                        <div className="p-4 rounded-2xl glass-card space-y-1 border border-emerald-400/25">
                          <div className="text-[11px] font-bold uppercase text-emerald-300">
                            Năm bứt phá mạnh nhất: {turningYear.year}
                          </div>
                          <div className="text-xl font-black text-white">+{turningYear.deltaPercentFromPrevYear}% giờ nghe</div>
                          <div className="text-xs text-zinc-300">
                            Dẫn đầu: <strong>{turningYear.topArtist?.name}</strong> • {turningYear.topGenre?.name}
                          </div>
                        </div>
                      )}
                      {topSurgeGenre && latestY && (
                        <div className="p-4 rounded-2xl glass-card space-y-1 border border-amber-400/25">
                          <div className="text-[11px] font-bold uppercase text-amber-300">
                            Thể loại bùng nổ {latestY.year}
                          </div>
                          <div className="text-xl font-black text-white">
                            {topSurgeGenre.name}: +{topSurgeGenre.deltaPercentFromPrevYear}%
                          </div>
                          <div className="text-xs text-zinc-300">
                            Tổng {Math.round(topSurgeGenre.msPlayed / 3_600_000)}h trong năm {latestY.year}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </motion.div>
          )}

          {/* 14. ANNUAL CHAMPIONS HALL OF FAME (Full Time) */}
          {activeSlideId === 'annual_champions' && (
            <motion.div
              key="champions-all"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="max-w-4xl mx-auto space-y-4"
            >
              <div className="text-center space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-amber-300">
                  <Award className="w-4 h-4" />
                  Bảng Vàng Từng Năm
                </div>
                <h2 className="text-3xl font-black text-white chromatic-text">
                  Nghệ Sĩ & Bài Hát #1 Mỗi Năm
                </h2>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-left">
                {[...yearlyHistory]
                  .sort((a, b) => Number(b.year) - Number(a.year))
                  .slice(0, 8)
                  .map((y) => (
                    <div key={y.year} className="p-3 rounded-xl glass-card space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-black text-amber-300">{y.year}</span>
                        <span className="text-[10px] text-zinc-400">{Math.round(y.msPlayed / 3_600_000)}h</span>
                      </div>
                      <div className="text-xs font-bold text-white truncate">{y.topArtist?.name ?? '—'}</div>
                      <div className="text-[11px] text-zinc-300 truncate">{y.topTrack?.name ?? '—'}</div>
                      <div className="text-[10px] text-emerald-300 truncate">{y.topGenre?.name ?? ''}</div>
                    </div>
                  ))}
              </div>
            </motion.div>
          )}

          {/* 15. MULTI-YEAR GENRE EVOLUTION STACKED BARS (Full Time) */}
          {activeSlideId === 'genre_evolution' && (
            <motion.div
              key="genre-evo-all"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="max-w-4xl mx-auto space-y-4"
            >
              <div className="text-center space-y-1">
                <div className="text-xs font-bold uppercase tracking-widest text-emerald-300">
                  Dịch Chuyển Gu Nhạc ({yearlyHistory.length} Năm)
                </div>
                <h2 className="text-3xl font-black text-white chromatic-text">
                  Thể Loại Chiếm Lĩnh Từng Năm
                </h2>
              </div>
              <div className="p-4 rounded-2xl glass-card space-y-2.5 text-left">
                {[...yearlyHistory]
                  .sort((a, b) => Number(a.year) - Number(b.year))
                  .map((y) => {
                    const top3 = (y.topGenresList ?? []).slice(0, 3);
                    const topSum = Math.max(1, top3.reduce((s, g) => s + g.percent, 0));
                    return (
                      <div key={y.year} className="flex items-center gap-3">
                        <span className="w-11 text-xs font-black text-amber-300 shrink-0">{y.year}</span>
                        <div className="flex-1 h-6 rounded-md overflow-hidden flex bg-white/[0.05]">
                          {top3.map((g, gi) => (
                            <div
                              key={g.name}
                              style={{
                                width: `${(g.percent / topSum) * 100}%`,
                                backgroundColor: GENRE_COLORS[gi % GENRE_COLORS.length],
                              }}
                              className="h-full flex items-center px-2 text-[10px] font-bold text-black truncate"
                              title={`${g.name}: ${g.percent}%`}
                            >
                              {g.name} ({g.percent}%)
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </motion.div>
          )}

          {/* 16. ARTIST YOY / MULTI-YEAR SHIFTS */}
          {activeSlideId === 'artist_shifts' && (
            <motion.div
              key={`artist-shifts-${timeRange}-${shiftFocusYear}`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="max-w-4xl mx-auto space-y-4"
            >
              {(() => {
                const descYears = [...yearlyHistory].sort((a, b) => Number(b.year) - Number(a.year));
                const ascYears = [...descYears].reverse();
                const latestY = descYears[0];
                const isAllTimeMulti = timeRange === 'all_time' && shiftFocusYear === 'multi';
                const targetYearObj =
                  timeRange === 'all_time' && shiftFocusYear !== 'multi'
                    ? descYears.find((y) => y.year === shiftFocusYear) ?? latestY
                    : latestY;

                const findTopSong = (artistName: string, yearObj?: YearlySummaryItem) =>
                  yearObj?.topTracksList?.find((t) =>
                    (t.subtitle ?? '').toLowerCase().includes(artistName.toLowerCase())
                  )?.name ??
                  latestY?.topTracksList?.find((t) =>
                    (t.subtitle ?? '').toLowerCase().includes(artistName.toLowerCase())
                  )?.name ??
                  historyStats?.topTracks?.find((t) =>
                    t.artist.toLowerCase().includes(artistName.toLowerCase())
                  )?.name;

                type ShiftDisplayItem = {
                  name: string;
                  badge: string;
                  song?: string;
                };

                let col1: ShiftDisplayItem[] = [];
                let col2: ShiftDisplayItem[] = [];
                let col3: ShiftDisplayItem[] = [];
                let col1Title = 'Tăng trưởng nhanh';
                let col2Title = 'Nghe ít hơn năm trước';
                let col3Title = 'Bền bỉ ít thay đổi';

                if (isAllTimeMulti && ascYears.length > 1) {
                  col1Title = 'Cú bứt phá qua các năm';
                  col2Title = 'Lắng xuống qua các năm';
                  col3Title = 'Bền bỉ nhiều năm nhất';

                  const bestSurgeByArtist = new Map<string, { name: string; delta: number; span: string; yearObj: YearlySummaryItem }>();
                  const worstDropByArtist = new Map<string, { name: string; delta: number; span: string; yearObj: YearlySummaryItem }>();
                  const multiYearPresence = new Map<string, { name: string; yearsActive: number; totalMs: number; swings: number[] }>();

                  for (let yi = 0; yi < ascYears.length; yi++) {
                    const yObj = ascYears[yi];
                    const prevYearLabel = yi > 0 ? ascYears[yi - 1].year : '';
                    for (const a of yObj.topArtistsList ?? []) {
                      const lower = a.name.toLowerCase();
                      if (a.msPlayed >= 1_200_000) {
                        const pres = multiYearPresence.get(lower) ?? {
                          name: a.name,
                          yearsActive: 0,
                          totalMs: 0,
                          swings: [],
                        };
                        pres.yearsActive += 1;
                        pres.totalMs += a.msPlayed;
                        if (a.deltaPercentFromPrevYear !== null && (a.prevYearMsPlayed ?? 0) >= 1_800_000) {
                          pres.swings.push(Math.abs(a.deltaPercentFromPrevYear));
                        }
                        multiYearPresence.set(lower, pres);
                      }

                      if (
                        yi > 0 &&
                        a.deltaPercentFromPrevYear !== null &&
                        (a.prevYearMsPlayed ?? 0) >= 1_800_000 &&
                        a.msPlayed >= 600_000
                      ) {
                        const d = a.deltaPercentFromPrevYear;
                        const span = `${prevYearLabel.slice(2)}→${yObj.year.slice(2)}`;
                        if (d > 0) {
                          const prevBest = bestSurgeByArtist.get(lower);
                          if (!prevBest || d > prevBest.delta) {
                            bestSurgeByArtist.set(lower, { name: a.name, delta: d, span, yearObj: yObj });
                          }
                        } else if (d < 0 && (a.prevYearMsPlayed ?? 0) >= 3_600_000) {
                          const prevWorst = worstDropByArtist.get(lower);
                          if (!prevWorst || d < prevWorst.delta) {
                            worstDropByArtist.set(lower, { name: a.name, delta: d, span, yearObj: yObj });
                          }
                        }
                      }
                    }
                  }

                  col1 = Array.from(bestSurgeByArtist.values())
                    .sort((a, b) => b.delta - a.delta)
                    .slice(0, 4)
                    .map((it) => ({
                      name: it.name,
                      badge: `${it.span} +${it.delta}%`,
                      song: findTopSong(it.name, it.yearObj),
                    }));

                  col2 = Array.from(worstDropByArtist.values())
                    .sort((a, b) => a.delta - b.delta)
                    .slice(0, 4)
                    .map((it) => ({
                      name: it.name,
                      badge: `${it.span} ${it.delta}%`,
                      song: findTopSong(it.name, it.yearObj),
                    }));

                  col3 = Array.from(multiYearPresence.values())
                    .filter((it) => it.yearsActive >= Math.min(3, ascYears.length))
                    .sort((a, b) => b.yearsActive - a.yearsActive || b.totalMs - a.totalMs)
                    .slice(0, 4)
                    .map((it) => ({
                      name: it.name,
                      badge: `${it.yearsActive}/${ascYears.length} năm • ${Math.round(it.totalMs / 3_600_000)}h`,
                      song: findTopSong(it.name),
                    }));
                } else {
                  const artistsWithDelta = (targetYearObj?.topArtistsList ?? []).filter(
                    (a) =>
                      a.deltaPercentFromPrevYear !== null &&
                      (a.prevYearMsPlayed ?? 0) >= 1_800_000 &&
                      a.msPlayed >= 600_000
                  );
                  col1 = [...artistsWithDelta]
                    .filter((a) => (a.deltaPercentFromPrevYear ?? 0) > 0)
                    .sort((a, b) => (b.deltaPercentFromPrevYear ?? 0) - (a.deltaPercentFromPrevYear ?? 0))
                    .slice(0, 4)
                    .map((a) => ({
                      name: a.name,
                      badge: `+${a.deltaPercentFromPrevYear}%`,
                      song: findTopSong(a.name, targetYearObj),
                    }));
                  col2 = [...artistsWithDelta]
                    .filter((a) => (a.deltaPercentFromPrevYear ?? 0) < 0)
                    .sort((a, b) => (a.deltaPercentFromPrevYear ?? 0) - (b.deltaPercentFromPrevYear ?? 0))
                    .slice(0, 4)
                    .map((a) => ({
                      name: a.name,
                      badge: `${a.deltaPercentFromPrevYear}%`,
                      song: findTopSong(a.name, targetYearObj),
                    }));
                  col3 = [...artistsWithDelta]
                    .filter((a) => Math.abs(a.deltaPercentFromPrevYear ?? 100) <= 25)
                    .sort((a, b) => Math.abs(a.deltaPercentFromPrevYear ?? 0) - Math.abs(b.deltaPercentFromPrevYear ?? 0))
                    .slice(0, 4)
                    .map((a) => {
                      const d = a.deltaPercentFromPrevYear ?? 0;
                      return {
                        name: a.name,
                        badge: `${d > 0 ? '+' : ''}${d}%`,
                        song: findTopSong(a.name, targetYearObj),
                      };
                    });
                }

                return (
                  <>
                    <div className="text-center space-y-2">
                      <div className="text-xs font-bold uppercase tracking-widest text-[#f29a86]">
                        {isAllTimeMulti
                          ? `Biến Động Nghệ Sĩ Đa Năm (${ascYears[0]?.year ?? ''}–${latestY?.year ?? ''})`
                          : `Biến Động Nghệ Sĩ (${targetYearObj ? `${targetYearObj.year} vs ${Number(targetYearObj.year) - 1}` : ''})`}
                      </div>
                      <h2 className="text-3xl font-black text-white chromatic-text">
                        {isAllTimeMulti
                          ? 'Ai bứt phá, ai lắng xuống & ai đồng hành nhiều năm nhất?'
                          : 'Ai tăng nhanh, ai giảm & ai bền bỉ nhất?'}
                      </h2>

                      {timeRange === 'all_time' && ascYears.length > 1 && (
                        <div className="flex flex-wrap items-center justify-center gap-1 pt-1">
                          <button
                            type="button"
                            onClick={() => setShiftFocusYear('multi')}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                              shiftFocusYear === 'multi'
                                ? 'bg-amber-300 text-black'
                                : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                            }`}
                          >
                            Tổng hợp {ascYears.length} năm
                          </button>
                          {descYears.slice(0, -1).map((y) => (
                            <button
                              key={y.year}
                              type="button"
                              onClick={() => setShiftFocusYear(y.year)}
                              className={`px-2 py-1 rounded-full text-[10px] font-semibold cursor-pointer ${
                                shiftFocusYear === y.year
                                  ? 'bg-[#f29a86] text-black'
                                  : 'bg-white/10 text-zinc-400 hover:text-white'
                              }`}
                            >
                              {y.year} vs {Number(y.year) - 1}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid md:grid-cols-3 gap-3 text-left">
                      {[
                        { title: col1Title, items: col1, color: 'text-emerald-300', border: 'border-emerald-400/20' },
                        { title: col2Title, items: col2, color: 'text-rose-300', border: 'border-rose-400/20' },
                        { title: col3Title, items: col3, color: 'text-cyan-300', border: 'border-cyan-400/20' },
                      ].map((col) => (
                        <div key={col.title} className={`p-4 rounded-2xl glass-card space-y-2.5 border ${col.border}`}>
                          <div className={`text-xs font-bold uppercase ${col.color}`}>{col.title}</div>
                          {col.items.length > 0 ? (
                            col.items.map((a) => (
                              <div key={`${a.name}-${a.badge}`} className="space-y-0.5">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-semibold text-white truncate">{a.name}</span>
                                  <span className={`font-bold shrink-0 tabular-nums ${col.color}`}>
                                    {a.badge}
                                  </span>
                                </div>
                                {a.song && <div className="text-[10px] text-zinc-400 truncate">Bài tiêu biểu: {a.song}</div>}
                              </div>
                            ))
                          ) : (
                            <div className="text-xs text-zinc-400">Chưa có dữ liệu phù hợp.</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
            </motion.div>
          )}

          {/* 16B. SLIDE 1: DETAILED SKIP BEHAVIOR */}
          {activeSlideId === 'skip_behavior' && (
            <motion.div
              key={`skip-behavior-${timeRange}`}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -18 }}
              className="w-full max-w-4xl mx-auto space-y-5"
            >
              <div className="text-center space-y-2">
                <div className="text-xs font-bold uppercase tracking-widest text-amber-300 flex items-center justify-center gap-1.5">
                  <SkipForward className="w-3.5 h-3.5" />
                  Phân tích Hành vi Skip
                </div>
                <h2 className="text-3xl font-black text-white chromatic-text">
                  {skipAndTempoSummary.skipDelta !== null
                    ? skipAndTempoSummary.skipDelta > 2
                      ? `Gần đây bạn skip nhiều hơn (+${skipAndTempoSummary.skipDelta}%)`
                      : skipAndTempoSummary.skipDelta < -2
                        ? `Gần đây bạn ít skip hơn (${skipAndTempoSummary.skipDelta}%)`
                        : 'Nhịp skip của bạn giữ mức ổn định'
                    : 'Thống kê tỉ lệ Skip của bạn'}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-w-3xl mx-auto text-left pt-1">
                  <div className="p-2.5 rounded-xl bg-white/[0.05] border border-white/10">
                    <div className="text-[9px] uppercase tracking-wider text-zinc-400">Skip All-Time</div>
                    <div className="text-lg font-black text-white tabular-nums">
                      {skipAndTempoSummary.allTimeSkipPct ?? '—'}%
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      {skipAndTempoSummary.sumSkipped.toLocaleString('vi-VN')}/{skipAndTempoSummary.sumPlays.toLocaleString('vi-VN')} lượt
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/[0.05] border border-white/10">
                    <div className="text-[9px] uppercase tracking-wider text-zinc-400">Skip 90 ngày</div>
                    <div className="text-lg font-black text-amber-300 tabular-nums">
                      {skipAndTempoSummary.recentSkipPct ?? '—'}%
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      {skipAndTempoSummary.sumRecentSkipped.toLocaleString('vi-VN')}/{skipAndTempoSummary.sumRecentPlays.toLocaleString('vi-VN')} lượt
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/[0.05] border border-white/10">
                    <div className="text-[9px] uppercase tracking-wider text-zinc-400">Biến đổi vs trước</div>
                    <div
                      className={`text-lg font-black tabular-nums ${
                        (skipAndTempoSummary.skipDelta ?? 0) > 0 ? 'text-rose-300' : 'text-emerald-300'
                      }`}
                    >
                      {skipAndTempoSummary.skipDelta !== null
                        ? `${skipAndTempoSummary.skipDelta > 0 ? '+' : ''}${skipAndTempoSummary.skipDelta}%`
                        : '—'}
                    </div>
                    <div className="text-[10px] text-zinc-400">90 ngày vs All-Time</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/[0.05] border border-white/10">
                    <div className="text-[9px] uppercase tracking-wider text-zinc-400">So với Peak Skip</div>
                    <div className="text-lg font-black text-cyan-300 tabular-nums">
                      {skipAndTempoSummary.peakGapPct !== null ? `-${skipAndTempoSummary.peakGapPct}%` : '—'}
                    </div>
                    <div className="text-[10px] text-zinc-400 truncate">
                      {skipAndTempoSummary.peakSkipItem
                        ? `Peak: ${skipAndTempoSummary.peakSkipItem.pct}% (${skipAndTempoSummary.peakSkipItem.name})`
                        : 'Chưa có peak'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-rose-300">
                      Top bài hay skip nhất (≥ 6 lượt)
                    </div>
                    {skipAndTempoSummary.topSkippedList.length > 3 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand('skip_most')}
                        className="text-[10px] font-semibold text-rose-200 hover:underline cursor-pointer"
                      >
                        {expandedSections['skip_most']
                          ? 'Thu gọn'
                          : `Mở rộng (${skipAndTempoSummary.topSkippedList.length})`}
                      </button>
                    )}
                  </div>
                  {skipAndTempoSummary.topSkippedList.length > 0 ? (
                    <div className={`space-y-2 ${expandedSections['skip_most'] ? 'max-h-56 overflow-y-auto pr-1' : ''}`}>
                      {(expandedSections['skip_most']
                        ? skipAndTempoSummary.topSkippedList
                        : skipAndTempoSummary.topSkippedList.slice(0, 3)
                      ).map((item, i) => (
                        <div
                          key={`${item.uri}-${i}`}
                          className="p-2.5 rounded-xl bg-black/35 border border-white/10 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              #{i + 1} {item.name}
                            </div>
                            <div className="text-[10px] text-zinc-400 truncate">
                              {item.artist} • {item.skipped}/{item.plays} lần skip
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 text-[11px] font-black tabular-nums">
                              {item.pct}%
                            </span>
                            {item.uri && (
                              <button
                                type="button"
                                onClick={() => onPlayTrack(item.uri)}
                                className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                              >
                                <Play className="w-3 h-3 fill-current" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-400">Chưa có dữ liệu skip đủ lượt.</div>
                  )}
                </div>

                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                      Top bài nghe trọn vẹn nhất (≥ 8 lượt)
                    </div>
                    {skipAndTempoSummary.topLoyalList.length > 3 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand('skip_loyal')}
                        className="text-[10px] font-semibold text-emerald-200 hover:underline cursor-pointer"
                      >
                        {expandedSections['skip_loyal']
                          ? 'Thu gọn'
                          : `Mở rộng (${skipAndTempoSummary.topLoyalList.length})`}
                      </button>
                    )}
                  </div>
                  {skipAndTempoSummary.topLoyalList.length > 0 ? (
                    <div className={`space-y-2 ${expandedSections['skip_loyal'] ? 'max-h-56 overflow-y-auto pr-1' : ''}`}>
                      {(expandedSections['skip_loyal']
                        ? skipAndTempoSummary.topLoyalList
                        : skipAndTempoSummary.topLoyalList.slice(0, 3)
                      ).map((item, i) => (
                        <div
                          key={`${item.uri}-${i}`}
                          className="p-2.5 rounded-xl bg-black/35 border border-white/10 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              #{i + 1} {item.name}
                            </div>
                            <div className="text-[10px] text-zinc-400 truncate">
                              {item.artist} • {item.plays} lượt nghe
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 text-[11px] font-black tabular-nums">
                              {item.pct}% skip
                            </span>
                            {item.uri && (
                              <button
                                type="button"
                                onClick={() => onPlayTrack(item.uri)}
                                className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                              >
                                <Play className="w-3 h-3 fill-current" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-400">Chưa có dữ liệu bài nghe trọn vẹn.</div>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {/* 16C. SLIDE 2: BEST HIGH TEMPO & BEST CHILL SONGS */}
          {activeSlideId === 'tempo_songs' && (
            <motion.div
              key={`tempo-songs-${timeRange}`}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -18 }}
              className="w-full max-w-4xl mx-auto space-y-4"
            >
              <div className="text-center space-y-1.5">
                <div className="text-xs font-bold uppercase tracking-widest text-cyan-300">
                  Hai Thái Cực Năng Lượng • {RANGE_LABELS[timeRange]}
                </div>
                <div className="flex items-center justify-center gap-3 flex-wrap">
                  <h2 className="text-3xl font-black text-white chromatic-text">
                    Best High Tempo & Best Chill Song
                  </h2>
                  <button
                    type="button"
                    disabled={Boolean(scanningTopAudio)}
                    onClick={() => void scanTopTracksWaveform(true)}
                    className="px-3 py-1 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/35 text-[11px] font-semibold text-cyan-200 disabled:opacity-50 cursor-pointer"
                    title="Quét lại sóng âm 30s (BPM & dBFS) cho Top Tracks để phân loại chuẩn hơn"
                  >
                    {scanningTopAudio
                      ? `Đang quét Waveform (${scanningTopAudio.done}/${scanningTopAudio.total})...`
                      : 'Quét lại Waveform'}
                  </button>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                {/* High Tempo Column */}
                <div className="p-5 rounded-2xl bg-gradient-to-br from-rose-500/15 via-black/45 to-amber-500/10 border border-rose-400/30 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
                      <Flame className="w-4 h-4" />
                      Best High Tempo Songs
                    </div>
                    {skipAndTempoSummary.topHighTempoList.length > 3 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand('tempo_high')}
                        className="text-[10px] font-semibold text-rose-200 hover:underline cursor-pointer"
                      >
                        {expandedSections['tempo_high']
                          ? 'Thu gọn'
                          : `Mở rộng (${skipAndTempoSummary.topHighTempoList.length})`}
                      </button>
                    )}
                  </div>
                  {skipAndTempoSummary.topHighTempoList.length > 0 ? (
                    <div className={`space-y-2.5 ${expandedSections['tempo_high'] ? 'max-h-64 overflow-y-auto pr-1' : ''}`}>
                      {(expandedSections['tempo_high']
                        ? skipAndTempoSummary.topHighTempoList
                        : skipAndTempoSummary.topHighTempoList.slice(0, 3)
                      ).map(({ track, mood }, i) => (
                        <div
                          key={`${track.uri}-${i}`}
                          className={`p-2.5 rounded-xl border flex items-center gap-3 ${
                            i === 0
                              ? 'bg-rose-500/15 border-rose-400/40'
                              : 'bg-black/35 border-white/10'
                          }`}
                        >
                          {track.album?.images?.[0]?.url && (
                            <img
                              src={track.album.images[0].url}
                              alt={track.name}
                              className={`${i === 0 ? 'w-14 h-14' : 'w-10 h-10'} rounded-lg object-cover shrink-0`}
                            />
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-black text-white truncate">
                              #{i + 1} {track.name}
                            </div>
                            <div className="text-[10px] text-zinc-300 truncate">
                              {(track.artists ?? []).map((a) => a.name).join(', ')}
                            </div>
                            <div className="flex flex-wrap gap-1 mt-1 text-[10px]">
                              <span className="px-1.5 py-0.2 rounded bg-rose-500/25 text-rose-200 font-bold">
                                Năng lượng {mood.energy}/100
                              </span>
                              {mood.bpm && (
                                <span className="px-1.5 py-0.2 rounded bg-white/10 text-zinc-200">
                                  {mood.bpm} BPM
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onPlayTrack(track.uri)}
                            className="p-2 rounded-full bg-rose-400 text-black hover:brightness-110 cursor-pointer shrink-0"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-400">Chưa có dữ liệu bài High Tempo.</div>
                  )}
                </div>

                {/* Chill Column */}
                <div className="p-5 rounded-2xl bg-gradient-to-br from-indigo-500/15 via-black/45 to-cyan-500/10 border border-indigo-400/30 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                      <Moon className="w-4 h-4" />
                      Best Chill Songs
                    </div>
                    {skipAndTempoSummary.topChillList.length > 3 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand('tempo_chill')}
                        className="text-[10px] font-semibold text-indigo-200 hover:underline cursor-pointer"
                      >
                        {expandedSections['tempo_chill']
                          ? 'Thu gọn'
                          : `Mở rộng (${skipAndTempoSummary.topChillList.length})`}
                      </button>
                    )}
                  </div>
                  {skipAndTempoSummary.topChillList.length > 0 ? (
                    <div className={`space-y-2.5 ${expandedSections['tempo_chill'] ? 'max-h-64 overflow-y-auto pr-1' : ''}`}>
                      {(expandedSections['tempo_chill']
                        ? skipAndTempoSummary.topChillList
                        : skipAndTempoSummary.topChillList.slice(0, 3)
                      ).map(({ track, mood }, i) => (
                        <div
                          key={`${track.uri}-${i}`}
                          className={`p-2.5 rounded-xl border flex items-center gap-3 ${
                            i === 0
                              ? 'bg-indigo-500/15 border-indigo-400/40'
                              : 'bg-black/35 border-white/10'
                          }`}
                        >
                          {track.album?.images?.[0]?.url && (
                            <img
                              src={track.album.images[0].url}
                              alt={track.name}
                              className={`${i === 0 ? 'w-14 h-14' : 'w-10 h-10'} rounded-lg object-cover shrink-0`}
                            />
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-black text-white truncate">
                              #{i + 1} {track.name}
                            </div>
                            <div className="text-[10px] text-zinc-300 truncate">
                              {(track.artists ?? []).map((a) => a.name).join(', ')}
                            </div>
                            <div className="flex flex-wrap gap-1 mt-1 text-[10px]">
                              <span className="px-1.5 py-0.2 rounded bg-indigo-500/25 text-indigo-200 font-bold">
                                Năng lượng {mood.energy}/100
                              </span>
                              {mood.bpm && (
                                <span className="px-1.5 py-0.2 rounded bg-white/10 text-zinc-200">
                                  {mood.bpm} BPM
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onPlayTrack(track.uri)}
                            className="p-2 rounded-full bg-indigo-400 text-black hover:brightness-110 cursor-pointer shrink-0"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-400">Chưa có dữ liệu bài Chill.</div>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {/* 16D. SLIDE 3: ARTIST WITH MOST UNIQUE TRACKS EXPLORED */}
          {activeSlideId === 'most_tracks_artist' && (
            <motion.div
              key={`most-tracks-artist-${timeRange}`}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -18 }}
              className="w-full max-w-4xl mx-auto space-y-5"
            >
              {(() => {
                const rawPool =
                  rangeScreenTime?.topArtists && rangeScreenTime.topArtists.length > 0
                    ? rangeScreenTime.topArtists.map((a) => ({
                        name: a.name,
                        uniqueTracks: a.uniqueTracksCount ?? 0,
                        msPlayed: a.msPlayed,
                        plays: a.plays,
                      }))
                    : (historyStats?.topArtists ?? []).map((a) => ({
                        name: a.name,
                        uniqueTracks: a.uniqueTracksCount ?? 0,
                        msPlayed: a.msPlayed,
                        plays: a.plays,
                      }));

                const rankedAll = [...rawPool]
                  .filter((a) => a.uniqueTracks > 0)
                  .sort((a, b) => b.uniqueTracks - a.uniqueTracks || b.msPlayed - a.msPlayed)
                  .slice(0, 12);

                const getRankDelta = (name: string) => {
                  const hist = historyStats?.artistPeriodRankHistory?.[name.toLowerCase()];
                  if (!hist || hist.length < 2) return null;
                  const idx = hist.findIndex((p) => p.period === screenTimeRangeKey);
                  if (idx < 0 || idx + 1 >= hist.length) return null;
                  return hist[idx + 1].rank - hist[idx].rank;
                };

                const leader = rankedAll[0];
                const leaderDelta = leader ? getRankDelta(leader.name) : null;
                const leaderImg = leader
                  ? topArtists.find((ta) => ta.name.toLowerCase() === leader.name.toLowerCase())
                      ?.images?.[0]?.url ?? artistImagesCache[leader.name.toLowerCase()]
                  : undefined;

                const visibleList = expandedSections['most_tracks_artist']
                  ? rankedAll
                  : rankedAll.slice(0, 5);

                return (
                  <>
                    <div className="text-center space-y-1.5">
                      <div className="text-xs font-bold uppercase tracking-widest text-emerald-300">
                        Khám phá Sâu nhất • {RANGE_LABELS[timeRange]}
                      </div>
                      <h2 className="text-3xl font-black text-white chromatic-text">
                        Nghệ sĩ bạn nghe nhiều bài nhất
                      </h2>
                    </div>

                    {leader ? (
                      <div className="grid md:grid-cols-12 gap-4 items-stretch">
                        <div className="md:col-span-5 p-5 rounded-2xl bg-gradient-to-br from-emerald-500/20 via-black/45 to-cyan-500/15 border border-emerald-400/35 flex flex-col items-center justify-center text-center space-y-3">
                          {leaderImg ? (
                            <img
                              src={leaderImg}
                              alt={leader.name}
                              className="w-28 h-28 rounded-full object-cover shadow-2xl ring-2 ring-emerald-400/50"
                            />
                          ) : (
                            <div className="w-28 h-28 rounded-full bg-emerald-500/20 flex items-center justify-center text-3xl font-black text-emerald-300">
                              {leader.name.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div className="text-[10px] font-bold uppercase tracking-widest text-emerald-300">
                              #1 Đa dạng bài hát nhất
                            </div>
                            <div className="text-2xl font-black text-white mt-0.5">{leader.name}</div>
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-1.5">
                            <div className="px-4 py-1 rounded-full bg-emerald-400 text-black text-sm font-black tabular-nums">
                              {leader.uniqueTracks} bài khác nhau
                            </div>
                            {leaderDelta !== null && leaderDelta !== 0 && (
                              <span
                                className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                                  leaderDelta > 0
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                                    : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                                }`}
                              >
                                {leaderDelta > 0 ? `▲ +${leaderDelta} hạng` : `▼ ${leaderDelta} hạng`}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-300">
                            {formatMinutes(leader.msPlayed)} • {leader.plays.toLocaleString('vi-VN')} lượt phát
                          </div>
                        </div>

                        <div className="md:col-span-7 p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2.5 flex flex-col justify-center">
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                              Top {visibleList.length} nghệ sĩ theo số bài đã nghe
                            </div>
                            {rankedAll.length > 5 && (
                              <button
                                type="button"
                                onClick={() => toggleExpand('most_tracks_artist')}
                                className="text-[11px] font-semibold text-emerald-300 hover:underline cursor-pointer"
                              >
                                {expandedSections['most_tracks_artist']
                                  ? 'Thu gọn Top 5'
                                  : `Mở rộng (Top ${rankedAll.length})`}
                              </button>
                            )}
                          </div>
                          <div className={`space-y-2.5 ${expandedSections['most_tracks_artist'] ? 'max-h-60 overflow-y-auto pr-1' : ''}`}>
                            {visibleList.map((item, idx) => {
                              const maxTr = Math.max(1, leader.uniqueTracks);
                              const pct = Math.max(12, Math.round((item.uniqueTracks / maxTr) * 100));
                              const rDelta = getRankDelta(item.name);
                              return (
                                <div key={item.name} className="space-y-1">
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold text-white truncate">
                                      #{idx + 1} {item.name}
                                    </span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {rDelta !== null && rDelta !== 0 && (
                                        <span
                                          className={`text-[10px] font-bold ${
                                            rDelta > 0 ? 'text-emerald-300' : 'text-rose-300'
                                          }`}
                                        >
                                          {rDelta > 0 ? `▲+${rDelta}` : `▼${rDelta}`}
                                        </span>
                                      )}
                                      <span className="text-emerald-300 font-bold tabular-nums">
                                        {item.uniqueTracks} bài • {formatMinutes(item.msPlayed)}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-center text-sm text-zinc-400">
                        Chưa có dữ liệu lịch sử để thống kê số bài theo nghệ sĩ.
                      </div>
                    )}
                  </>
                );
              })()}
            </motion.div>
          )}

          {/* 17. SHAREABLE POSTER (Editorial Swiss-Grid & Magazine Poster) */}
          {activeSlideId === 'poster' && (
            <motion.div
              key={`poster-${timeRange}`}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="flex flex-col items-center gap-4 w-full"
            >
              <div
                ref={posterRef}
                className="w-full max-w-[580px] rounded-2xl overflow-hidden border border-white/20 shadow-[0_32px_90px_rgba(0,0,0,0.75)] relative text-white"
                style={{
                  background: `linear-gradient(155deg, ${rangeTheme.accent}30 0%, #141724 42%, #0e1018 72%, ${rangeTheme.secondary}26 100%)`,
                }}
              >
                {/* Top Editorial Masthead */}
                <div className="px-6 pt-6 pb-4 border-b border-white/15 flex items-start justify-between gap-4">
                  <div className="min-w-0 text-left space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-[0.26em] text-white/75">
                      SPOTSTATS ARCHIVE • {RANGE_LABELS[timeRange].toUpperCase()}
                    </div>
                    <h3 className="text-3xl sm:text-4xl font-black tracking-tight leading-[0.98] text-white break-words">
                      {user.display_name ?? user.id}
                    </h3>
                    {/* Outlined Pill Tags (inspired by editorial bio cards) */}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <span className="px-2.5 py-0.5 rounded-full border border-white/35 text-[10px] font-semibold text-white/90 capitalize">
                        {topGenres[0]?.name ?? 'Music'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full border border-white/35 text-[10px] font-semibold text-white/90 tabular-nums">
                        {totalMinutesNum > 0
                          ? `${Math.round(totalMinutesNum / 60).toLocaleString('vi-VN')} giờ`
                          : '—'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full border border-white/35 text-[10px] font-semibold text-white/90 tabular-nums">
                        Skip {skipAndTempoSummary.recentSkipPct ?? skipAndTempoSummary.allTimeSkipPct ?? '—'}%
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 flex flex-col items-end gap-1">
                    <span
                      className="text-4xl font-black leading-none select-none"
                      style={{ color: rangeTheme.accent }}
                      aria-hidden="true"
                    >
                      ✳
                    </span>
                    <span className="text-[10px] font-mono text-white/60">
                      {new Date().getFullYear()}
                    </span>
                  </div>
                </div>

                {/* Middle Asymmetric Swiss Grid */}
                <div className="grid sm:grid-cols-12 border-b border-white/15 text-left">
                  {/* Left Column: Hero Portrait + Narrative */}
                  <div className="sm:col-span-5 p-5 sm:border-r border-white/15 flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="relative rounded-xl overflow-hidden border border-white/15 aspect-[4/4.2] bg-black/40">
                        {top1ArtistEntry?.item.images?.[0]?.url ? (
                          <img
                            src={top1ArtistEntry.item.images[0].url}
                            alt={top1ArtistEntry.item.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Sparkles className="w-10 h-10" style={{ color: rangeTheme.accent }} />
                          </div>
                        )}
                        <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/90 via-black/55 to-transparent">
                          <div className="text-[9px] font-bold uppercase tracking-wider" style={{ color: rangeTheme.accent }}>
                            #1 Nghệ sĩ chủ đạo
                          </div>
                          <div className="text-sm font-black text-white truncate">
                            {top1ArtistEntry?.item.name ?? '—'}
                          </div>
                        </div>
                      </div>

                      <p className="text-[11px] leading-relaxed text-zinc-300">
                        <strong className="text-white">
                          {totalMinutesNum > 0 ? totalMinutesNum.toLocaleString('vi-VN') : '—'} phút
                        </strong>{' '}
                        đồng hành cùng âm nhạc, dẫn đầu bởi{' '}
                        <strong style={{ color: rangeTheme.secondary }}>
                          {top1TrackEntry?.item.name ?? '—'}
                        </strong>
                        .
                      </p>
                    </div>

                    {/* 3-Cover Strip of Top 3 Tracks */}
                    <div className="space-y-1.5">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                        Top 3 Bìa Đĩa
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {activeTracks.slice(0, 3).map((t, i) => (
                          <div
                            key={`${t.item.id}-${i}`}
                            className="aspect-square rounded-lg overflow-hidden border border-white/15 bg-black/40"
                          >
                            {t.item.album?.images?.[0]?.url ? (
                              <img
                                src={t.item.album.images[0].url}
                                alt={t.item.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-[10px] font-bold text-zinc-500">
                                #{i + 1}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Structured Hairline Lists */}
                  <div className="sm:col-span-7 divide-y divide-white/15">
                    <div className="p-4 space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        Top 5 Nghệ Sĩ
                      </div>
                      <ol className="space-y-1.5 text-xs font-extrabold" style={{ color: rangeTheme.accent }}>
                        {activeArtists.slice(0, 5).map((a, i) => (
                          <li key={a.item.id} className="flex items-center justify-between gap-2">
                            <span className="truncate">
                              <span className="text-zinc-500 mr-1.5">{i + 1}.</span>
                              {a.item.name}
                            </span>
                            <span className="text-[10px] font-semibold text-zinc-300 shrink-0 tabular-nums">
                              {formatMinutes(a.msPlayed)}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>

                    <div className="p-4 space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        Top 5 Bài Hát
                      </div>
                      <ol className="space-y-1.5 text-xs font-extrabold" style={{ color: rangeTheme.secondary }}>
                        {activeTracks.slice(0, 5).map((t, i) => (
                          <li key={t.item.id} className="flex items-center justify-between gap-2">
                            <span className="truncate">
                              <span className="text-zinc-500 mr-1.5">{i + 1}.</span>
                              {t.item.name}
                            </span>
                            <span className="text-[10px] font-semibold text-zinc-300 shrink-0 tabular-nums">
                              {t.plays > 0 ? `${t.plays} lượt` : ''}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>

                    <div className="grid grid-cols-2 divide-x divide-white/15">
                      <div className="p-3.5">
                        <div className="text-[9px] uppercase tracking-wider text-rose-300 font-bold">
                          High Tempo
                        </div>
                        <div className="text-xs font-black text-white mt-0.5 break-words">
                          {skipAndTempoSummary.topHighTempoList[0]?.track.name ?? '—'}
                        </div>
                      </div>
                      <div className="p-3.5">
                        <div className="text-[9px] uppercase tracking-wider text-indigo-300 font-bold">
                          Chill Song
                        </div>
                        <div className="text-xs font-black text-white mt-0.5 break-words">
                          {skipAndTempoSummary.topChillList[0]?.track.name ?? '—'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Editorial Footer */}
                <div className="px-6 py-3 flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-white/70 bg-black/30">
                  <span>SPOTSTATS // PERSONAL EDITION</span>
                  <span style={{ color: rangeTheme.accent }}>
                    {topGenres.slice(0, 3).map((g) => g.name).join(' · ') || 'MUSIC'}
                  </span>
                </div>
              </div>

              <button
                onClick={() => void handleExportPoster()}
                disabled={exporting}
                className="flex items-center gap-2 px-5 py-2.5 rounded-full text-black font-bold text-xs hover:brightness-110 transition cursor-pointer"
                style={{ backgroundColor: rangeTheme.accent }}
              >
                <Download className="w-4 h-4" />
                {exporting ? 'Đang xuất ảnh...' : 'Tải Recap Poster (PNG)'}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Slide Controls */}
      <div
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className="relative z-50 flex items-center justify-between gap-2 pt-2 max-w-5xl w-full mx-auto"
      >
        <button
          onClick={() => goSlide(slide - 1)}
          disabled={slide === 0}
          className="flex items-center gap-1 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 text-xs font-semibold cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          Trước
        </button>
        <div className="flex items-center gap-3">
          <span className="text-xs text-zinc-400">
            Slide {slide + 1} / {totalSlides} • {RANGE_LABELS[timeRange]} • Phím ← / →
          </span>
          {isFullscreen && (
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white cursor-pointer"
            >
              <Minimize2 className="w-3 h-3" />
              Thu gọn (Esc)
            </button>
          )}
        </div>
        <button
          onClick={() => goSlide(slide + 1)}
          disabled={slide >= totalSlides - 1}
          className="flex items-center gap-1 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 text-xs font-semibold cursor-pointer"
        >
          Tiếp
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return isFullscreen ? createPortal(storyContent, document.body) : storyContent;
}
