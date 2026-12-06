import { useEffect, useState } from 'react';
import {
  Disc3,
  Laptop2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AuthTokens } from '../types/spotify';
import type { SpotifyPlaybackState, SpotifyTrackItem } from '../types/recap';
import {
  controlPlayback,
  fetchPlaybackState,
  seekPlayback,
  setPlaybackVolume,
} from '../lib/spotifyApi';

interface PlayerBarProps {
  clientId: string;
  tokens: AuthTokens;
  playback: SpotifyPlaybackState | null;
  onPlaybackChange: (state: SpotifyPlaybackState | null) => void;
  onTokensUpdated: (tokens: AuthTokens) => void;
  onInspectTrack?: (track: SpotifyTrackItem) => void;
}

function formatTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PlayerBar({
  clientId,
  tokens,
  playback,
  onPlaybackChange,
  onTokensUpdated,
  onInspectTrack,
}: PlayerBarProps) {
  const [busy, setBusy] = useState(false);
  const [localProgress, setLocalProgress] = useState(0);
  const [volume, setVolume] = useState(playback?.device?.volume_percent ?? 70);

  useEffect(() => {
    setLocalProgress(playback?.progress_ms ?? 0);
    if (playback?.device?.volume_percent !== null && playback?.device?.volume_percent !== undefined) {
      setVolume(playback.device.volume_percent);
    }
  }, [playback]);

  // Smooth local progress ticker when playing
  useEffect(() => {
    if (!playback?.is_playing || !playback.item) return;
    const id = setInterval(() => {
      setLocalProgress((prev) => Math.min(prev + 1000, playback.item?.duration_ms ?? prev));
    }, 1000);
    return () => clearInterval(id);
  }, [playback?.is_playing, playback?.item]);

  function refreshStateSoon() {
    for (const delay of [300, 950]) {
      setTimeout(async () => {
        try {
          const { state, tokens: updated } = await fetchPlaybackState(clientId, tokens);
          onTokensUpdated(updated);
          onPlaybackChange(state);
        } catch {
          // Ignore transient polling error
        }
      }, delay);
    }
  }

  async function handleAction(action: 'play' | 'pause' | 'next' | 'previous') {
    if (busy) return;
    setBusy(true);
    try {
      const updated = await controlPlayback(clientId, tokens, action);
      onTokensUpdated(updated);
      if (action === 'play' || action === 'pause') {
        onPlaybackChange(
          playback ? { ...playback, is_playing: action === 'play' } : playback
        );
      }
      void refreshStateSoon();
    } catch {
      // No active device
    } finally {
      setBusy(false);
    }
  }

  async function handleSeek(e: React.MouseEvent<HTMLDivElement>) {
    if (!playback?.item) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetMs = Math.floor(ratio * playback.item.duration_ms);
    setLocalProgress(targetMs);
    try {
      const updated = await seekPlayback(clientId, tokens, targetMs);
      onTokensUpdated(updated);
    } catch {
      // Ignore
    }
  }

  async function handleVolumeChange(val: number) {
    setVolume(val);
    try {
      const updated = await setPlaybackVolume(clientId, tokens, val);
      onTokensUpdated(updated);
    } catch {
      // Ignore
    }
  }

  const item = playback?.item;
  const duration = item?.duration_ms ?? 0;
  const pct = duration > 0 ? Math.min(100, (localProgress / duration) * 100) : 0;

  return (
    <footer className="relative z-10 h-[76px] shrink-0 mx-2.5 mb-2 rounded-2xl glass-panel px-4 flex items-center justify-between gap-4 select-none">
      {/* Left: Track Info (click to inspect full stats) */}
      <div
        onClick={() => item && onInspectTrack?.(item)}
        className={`flex items-center gap-3 w-[30%] min-w-[180px] ${
          item && onInspectTrack ? 'cursor-pointer hover:opacity-85 transition' : ''
        }`}
        title={item ? 'Bấm để xem thống kê chi tiết bài đang phát' : undefined}
      >
        {item?.album.images?.[0]?.url ? (
          <img
            src={item.album.images[0].url}
            alt={item.name}
            className="w-12 h-12 rounded object-cover shrink-0 shadow"
          />
        ) : (
          <div className="w-12 h-12 rounded bg-[#1e1e24] flex items-center justify-center shrink-0">
            <Disc3 className="w-5 h-5 text-zinc-500" />
          </div>
        )}
        <div className="min-w-0">
          <div className="text-sm font-medium text-white truncate">
            {item ? item.name : 'Chưa có bài đang phát'}
          </div>
          <div className="text-xs text-zinc-400 truncate">
            {item
              ? item.artists.map((a) => a.name).join(', ')
              : 'Mở Spotify trên máy hoặc bấm Play 1 bài'}
          </div>
        </div>
      </div>

      {/* Center: Controls & Seek */}
      <div className="flex flex-col items-center gap-1.5 w-[40%] max-w-[540px]">
        <div className="flex items-center gap-4">
          <button
            onClick={() => void handleAction('previous')}
            disabled={!playback || busy}
            className="text-zinc-400 hover:text-white disabled:opacity-30 transition cursor-pointer"
            title="Bài trước"
          >
            <SkipBack className="w-4 h-4 fill-current" />
          </button>

          <button
            onClick={() => void handleAction(playback?.is_playing ? 'pause' : 'play')}
            disabled={!playback || busy}
            className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 disabled:opacity-30 transition cursor-pointer"
            title={playback?.is_playing ? 'Tạm dừng' : 'Phát'}
          >
            {playback?.is_playing ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            onClick={() => void handleAction('next')}
            disabled={!playback || busy}
            className="text-zinc-400 hover:text-white disabled:opacity-30 transition cursor-pointer"
            title="Bài tiếp"
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>
        </div>

        <div className="w-full flex items-center gap-2 text-[11px] text-zinc-400 tabular-nums">
          <span className="w-9 text-right">{formatTime(localProgress)}</span>
          <div
            onClick={handleSeek}
            className="flex-1 h-1.5 bg-zinc-700/80 rounded-full overflow-hidden cursor-pointer group relative"
          >
            <div
              className="h-full bg-white group-hover:bg-[var(--accent-primary)] transition-colors rounded-full"
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="w-9">{formatTime(duration)}</span>
        </div>
      </div>

      {/* Right: Device & Volume */}
      <div className="flex items-center justify-end gap-3 w-[30%] min-w-[160px]">
        {playback?.device && (
          <div
            className="hidden md:flex items-center gap-1.5 text-xs text-[var(--accent-primary)] truncate max-w-[140px]"
            title={playback.device.name}
          >
            <Laptop2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{playback.device.name}</span>
          </div>
        )}

        <div className="flex items-center gap-2 w-28">
          <button
            onClick={() => void handleVolumeChange(volume === 0 ? 70 : 0)}
            className="text-zinc-400 hover:text-white cursor-pointer"
          >
            {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={volume}
            onChange={(e) => void handleVolumeChange(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)] h-1 cursor-pointer"
          />
        </div>
      </div>
    </footer>
  );
}
