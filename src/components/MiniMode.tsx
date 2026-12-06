import { useEffect, useState } from 'react';
import {
  Disc3,
  Maximize2,
  Minus,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  X,
} from 'lucide-react';
import type { AuthTokens } from '../types/spotify';
import type { SpotifyPlaybackState, SpotifyTrackItem } from '../types/recap';
import {
  controlPlayback,
  seekPlayback,
  setPlaybackVolume,
} from '../lib/spotifyApi';
import { LyricsView } from './LyricsView';

interface MiniModeProps {
  clientId: string;
  tokens: AuthTokens;
  playback: SpotifyPlaybackState | null;
  topTracks: SpotifyTrackItem[];
  onPlayTrack: (uri: string) => void;
  onExitMini: () => void;
  onTokensUpdated: (tokens: AuthTokens) => void;
}

function formatTime(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

export function MiniMode({
  clientId,
  tokens,
  playback,
  topTracks,
  onPlayTrack,
  onExitMini,
  onTokensUpdated,
}: MiniModeProps) {
  const activeTrack = playback?.item ?? topTracks[0] ?? null;
  const coverUrl = activeTrack?.album?.images?.[0]?.url;
  const [progress, setProgress] = useState(playback?.progress_ms ?? 0);
  const [volume, setVolume] = useState(playback?.device?.volume_percent ?? 70);
  const [rightTab, setRightTab] = useState<'queue' | 'lyrics'>('lyrics');

  useEffect(() => {
    setProgress(playback?.progress_ms ?? 0);
    if (playback?.device?.volume_percent != null) {
      setVolume(playback.device.volume_percent);
    }
  }, [playback]);

  useEffect(() => {
    if (!playback?.is_playing || !playback.item) return;
    const id = setInterval(() => {
      setProgress((p) => Math.min(p + 1000, playback.item?.duration_ms ?? p));
    }, 1000);
    return () => clearInterval(id);
  }, [playback?.is_playing, playback?.item]);

  async function handleAction(action: 'play' | 'pause' | 'next' | 'previous') {
    try {
      const updated = await controlPlayback(clientId, tokens, action);
      onTokensUpdated(updated);
    } catch {
      // Ignore if no active device
    }
  }

  async function handleSeek(e: React.MouseEvent<HTMLDivElement>) {
    if (!activeTrack) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetMs = Math.floor(ratio * activeTrack.duration_ms);
    setProgress(targetMs);
    try {
      const updated = await seekPlayback(clientId, tokens, targetMs);
      onTokensUpdated(updated);
    } catch {
      // Ignore
    }
  }

  async function handleVolume(val: number) {
    setVolume(val);
    try {
      const updated = await setPlaybackVolume(clientId, tokens, val);
      onTokensUpdated(updated);
    } catch {
      // Ignore
    }
  }

  const duration = activeTrack?.duration_ms ?? 0;
  const pct = duration > 0 ? Math.min(100, (progress / duration) * 100) : 0;

  return (
    <div className="h-screen w-screen relative overflow-hidden bg-[#0c0a12] text-white select-none flex flex-col">
      {/* Blurred Ambient Album Background */}
      {coverUrl && (
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center scale-125 blur-3xl opacity-50 transition-all duration-700"
          style={{ backgroundImage: `url(${coverUrl})` }}
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-black/45 via-black/35 to-black/70" />

      {/* Top Floating Drag Bar */}
      <div className="relative z-20 flex items-center justify-between px-4 pt-3 pb-1 app-drag">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 backdrop-blur-md app-no-drag">
          <button
            onClick={onExitMini}
            className="p-1 text-zinc-200 hover:text-white transition cursor-pointer"
            title="Mở rộng về giao diện đầy đủ"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void window.spotifyBridge?.minimizeWindow()}
            className="p-1 text-zinc-200 hover:text-white transition cursor-pointer"
            title="Thu nhỏ"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void window.spotifyBridge?.closeWindow()}
            className="p-1 text-zinc-200 hover:text-rose-400 transition cursor-pointer"
            title="Đóng"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <span className="text-[11px] font-medium text-white/60 tracking-wide">
          Spotify Recap • Mini
        </span>
      </div>

      {/* Main 2-Column Content */}
      <div className="relative z-10 flex-1 grid grid-cols-[1.05fr_1fr] gap-5 px-6 pb-5 pt-2 min-h-0">
        {/* Left: Cover + Controls */}
        <div className="flex flex-col justify-between min-h-0">
          <div className="flex-1 flex items-center justify-center min-h-0 py-1">
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={activeTrack?.name ?? 'Cover'}
                className="max-h-full max-w-full aspect-square rounded-xl object-cover shadow-2xl"
              />
            ) : (
              <div className="w-48 h-48 rounded-xl bg-white/10 flex items-center justify-center">
                <Disc3 className="w-12 h-12 text-white/40" />
              </div>
            )}
          </div>

          <div className="space-y-2.5 pt-2">
            <div className="min-w-0">
              <div className="text-base font-bold truncate">
                {activeTrack?.name ?? 'Chưa có bài phát'}
              </div>
              <div className="text-xs text-white/70 truncate">
                {activeTrack?.artists?.map((a) => a.name).join(', ') ?? 'Spotify'}
              </div>
            </div>

            {/* Progress */}
            <div className="space-y-1">
              <div
                onClick={handleSeek}
                className="h-1.5 bg-white/20 rounded-full overflow-hidden cursor-pointer"
              >
                <div
                  className="h-full bg-white rounded-full transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex justify-between text-[10px] text-white/60 tabular-nums">
                <span>{formatTime(progress)}</span>
                <span>{formatTime(duration)}</span>
              </div>
            </div>

            {/* Controls */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => void handleAction('previous')}
                  className="text-white/80 hover:text-white cursor-pointer"
                >
                  <SkipBack className="w-4 h-4 fill-current" />
                </button>
                <button
                  onClick={() => void handleAction(playback?.is_playing ? 'pause' : 'play')}
                  className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 transition cursor-pointer"
                >
                  {playback?.is_playing ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  onClick={() => void handleAction('next')}
                  className="text-white/80 hover:text-white cursor-pointer"
                >
                  <SkipForward className="w-4 h-4 fill-current" />
                </button>
              </div>

              <div className="flex items-center gap-1.5 w-24">
                <Volume2 className="w-3.5 h-3.5 text-white/70 shrink-0" />
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={volume}
                  onChange={(e) => void handleVolume(Number(e.target.value))}
                  className="w-full accent-white h-1 cursor-pointer"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right: Lyrics / Up Next Toggle */}
        <div className="flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="inline-flex items-center p-0.5 rounded-full bg-white/10">
              <button
                type="button"
                onClick={() => setRightTab('lyrics')}
                className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                  rightTab === 'lyrics' ? 'bg-white text-black' : 'text-white/70 hover:text-white'
                }`}
              >
                Lời bài hát
              </button>
              <button
                type="button"
                onClick={() => setRightTab('queue')}
                className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                  rightTab === 'queue' ? 'bg-white text-black' : 'text-white/70 hover:text-white'
                }`}
              >
                Up Next
              </button>
            </div>
          </div>

          {rightTab === 'lyrics' ? (
            <div className="flex-1 min-h-0 overflow-y-auto pr-1">
              <LyricsView
                trackName={activeTrack?.name}
                artistName={activeTrack?.artists?.[0]?.name}
                albumName={activeTrack?.album?.name}
                durationMs={activeTrack?.duration_ms}
                progressMs={progress}
                compact
              />
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto space-y-1 pr-1">
              {topTracks.slice(0, 15).map((t) => {
                const isCurrent = playback?.item?.id === t.id;
                return (
                  <div
                    key={t.id}
                    onClick={() => onPlayTrack(t.uri)}
                    className={`flex items-center gap-2.5 p-1.5 rounded-lg cursor-pointer transition ${
                      isCurrent ? 'bg-white/20' : 'hover:bg-white/10'
                    }`}
                  >
                    {t.album?.images?.[0]?.url && (
                      <img
                        src={t.album.images[0].url}
                        alt={t.name}
                        className="w-9 h-9 rounded object-cover shrink-0"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold truncate">{t.name}</div>
                      <div className="text-[10px] text-white/65 truncate">
                        {t.artists?.map((a) => a.name).join(', ')}
                      </div>
                    </div>
                    <span className="text-[10px] text-white/60 tabular-nums shrink-0">
                      {formatTime(t.duration_ms)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
