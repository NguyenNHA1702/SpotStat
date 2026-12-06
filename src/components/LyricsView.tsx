import { useEffect, useMemo, useRef, useState } from 'react';
import { Disc3, Mic2 } from 'lucide-react';

interface LyricsViewProps {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  durationMs?: number;
  progressMs?: number;
  compact?: boolean;
}

interface SyncedLine {
  timeMs: number;
  text: string;
}

function parseSyncedLyrics(raw: string): SyncedLine[] {
  const lines: SyncedLine[] = [];
  const regex = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/;
  for (const line of raw.split('\n')) {
    const m = line.trim().match(regex);
    if (!m) continue;
    const min = Number(m[1]);
    const sec = Number(m[2]);
    const frac = m[3] ? Number(m[3].padEnd(3, '0')) : 0;
    const text = m[4].trim();
    lines.push({
      timeMs: min * 60_000 + sec * 1000 + frac,
      text: text || '♪',
    });
  }
  return lines;
}

export function LyricsView({
  trackName,
  artistName,
  albumName,
  durationMs,
  progressMs = 0,
  compact = false,
}: LyricsViewProps) {
  const [loading, setLoading] = useState(false);
  const [syncedRaw, setSyncedRaw] = useState<string | null>(null);
  const [plainRaw, setPlainRaw] = useState<string | null>(null);
  const activeLineRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!trackName || !artistName || !window.spotifyBridge?.getLyrics) {
      setSyncedRaw(null);
      setPlainRaw(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    void window.spotifyBridge
      .getLyrics({
        trackName,
        artistName,
        albumName,
        durationSec: durationMs ? Math.round(durationMs / 1000) : undefined,
      })
      .then((res) => {
        if (cancelled) return;
        setSyncedRaw(res.syncedLyrics);
        setPlainRaw(res.plainLyrics);
      })
      .catch(() => {
        if (!cancelled) {
          setSyncedRaw(null);
          setPlainRaw(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [trackName, artistName, albumName, durationMs]);

  const syncedLines = useMemo(
    () => (syncedRaw ? parseSyncedLyrics(syncedRaw) : []),
    [syncedRaw]
  );

  const activeIdx = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < syncedLines.length; i++) {
      if (syncedLines[i].timeMs <= progressMs + 300) idx = i;
      else break;
    }
    return idx;
  }, [syncedLines, progressMs]);

  useEffect(() => {
    activeLineRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeIdx]);

  if (!trackName) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-zinc-400 gap-2">
        <Mic2 className="w-6 h-6 opacity-50" />
        <span>Phát một bài hát để xem lời bài hát.</span>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8 text-xs text-zinc-400 gap-2">
        <Disc3 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
        <span>Đang tìm lời bài hát...</span>
      </div>
    );
  }

  if (syncedLines.length > 0) {
    return (
      <div className="space-y-2 overflow-y-auto pr-1 h-full">
        {syncedLines.map((line, i) => {
          const isCurrent = i === activeIdx;
          const isPast = i < activeIdx;
          return (
            <div
              key={`${line.timeMs}-${i}`}
              ref={isCurrent ? activeLineRef : undefined}
              className={`transition-all duration-200 leading-snug ${
                compact ? 'text-xs' : 'text-sm'
              } ${
                isCurrent
                  ? 'text-white font-bold scale-[1.02] origin-left drop-shadow-[0_0_10px_rgba(255,255,255,0.3)]'
                  : isPast
                    ? 'text-white/40'
                    : 'text-white/65'
              }`}
            >
              {line.text}
            </div>
          );
        })}
      </div>
    );
  }

  if (plainRaw) {
    return (
      <div
        className={`whitespace-pre-line leading-relaxed text-white/80 overflow-y-auto pr-1 h-full ${
          compact ? 'text-xs' : 'text-[13px]'
        }`}
      >
        {plainRaw}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-zinc-400 gap-2">
      <Mic2 className="w-5 h-5 opacity-40" />
      <span>Chưa tìm thấy lời cho bài hát này.</span>
    </div>
  );
}
