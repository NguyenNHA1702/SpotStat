import { useEffect, useState } from 'react';
import type { AudioAnalysisEntry, TrackEnergyShape } from '../types/spotify';
import type { SpotifyTrackItem } from '../types/recap';

const AUDIO_EVENT = 'spotify-recap:audio-cache-changed';
let sharedAudioCtx: AudioContext | null = null;
let memoryCache: Record<string, AudioAnalysisEntry> | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctx) sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export function getTrackAudioKey(track: SpotifyTrackItem): string {
  if (track.uri) return track.uri;
  return `${track.name.toLowerCase()}::${(track.artists ?? []).map((a) => a.name).join(', ').toLowerCase()}`;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Estimates BPM via onset energy envelope autocorrelation in [62 .. 195] BPM.
 */
function estimateBpmFromEnvelope(env: Float32Array, frameRateHz: number): number | null {
  if (env.length < frameRateHz * 6) return null;

  // Compute onset flux (positive half-wave difference)
  const flux = new Float32Array(env.length);
  let mean = 0;
  for (let i = 1; i < env.length; i++) {
    const diff = env[i] - env[i - 1];
    flux[i] = diff > 0 ? diff : 0;
    mean += flux[i];
  }
  mean /= flux.length;
  for (let i = 0; i < flux.length; i++) {
    flux[i] = Math.max(0, flux[i] - mean * 0.5);
  }

  const minLag = Math.max(1, Math.floor((60 / 195) * frameRateHz));
  const maxLag = Math.min(flux.length - 1, Math.ceil((60 / 62) * frameRateHz));
  if (maxLag <= minLag) return null;

  const corrByLag = new Float32Array(maxLag + 1);
  let bestLag = -1;
  let bestCorr = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    const count = flux.length - lag;
    for (let i = 0; i < count; i++) {
      sum += flux[i] * flux[i + lag];
    }
    const norm = sum / count;
    corrByLag[lag] = norm;
    if (norm > bestCorr) {
      bestCorr = norm;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr <= 0) return null;

  // Prefer double-time lag when strong sub-beat peak exists (prevents 136 BPM tracks locking at 68 BPM)
  const halfLag = Math.round(bestLag / 2);
  if (halfLag >= minLag && corrByLag[halfLag] >= bestCorr * 0.78) {
    bestLag = halfLag;
  }

  let bpm = (60 * frameRateHz) / bestLag;
  // Fold half/double-time gently into common 76..188 band
  while (bpm < 76) bpm *= 2;
  while (bpm > 188) bpm /= 2;
  return Math.round(bpm);
}

function analyzeAudioBuffer(buf: AudioBuffer): {
  bpm: number | null;
  rmsDb: number;
  crestDb: number;
  zcr: number;
  energyShape: TrackEnergyShape;
} {
  const ch = buf.getChannelData(0);
  const len = ch.length;
  const sr = buf.sampleRate || 44100;

  let sumSq = 0;
  let peak = 0;
  let crossings = 0;

  // 20ms frames for onset envelope (50 Hz)
  const frameSize = Math.max(1, Math.round(sr * 0.02));
  const numFrames = Math.floor(len / frameSize);
  const env = new Float32Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const start = f * frameSize;
    let frameSq = 0;
    for (let j = 0; j < frameSize; j++) {
      const idx = start + j;
      const v = ch[idx];
      const av = v < 0 ? -v : v;
      if (av > peak) peak = av;
      sumSq += v * v;
      frameSq += v * v;
      if (idx > 0 && ((ch[idx - 1] >= 0 && v < 0) || (ch[idx - 1] < 0 && v >= 0))) {
        crossings += 1;
      }
    }
    env[f] = Math.sqrt(frameSq / frameSize);
  }

  const rms = Math.sqrt(sumSq / Math.max(1, len));
  const rmsDb = Math.round(20 * Math.log10(Math.max(rms, 1e-6)) * 10) / 10;
  const peakDb = 20 * Math.log10(Math.max(peak, 1e-6));
  const crestDb = Math.round(Math.max(0, peakDb - rmsDb) * 10) / 10;
  const zcr = Math.round((crossings / Math.max(1, len)) * 10000) / 10000;
  const bpm = estimateBpmFromEnvelope(env, sr / frameSize);

  let energyShape: TrackEnergyShape = 'steady';
  if (numFrames >= 20) {
    const split = Math.max(1, Math.floor(numFrames * 0.4));
    let firstSq = 0;
    let lastSq = 0;
    let envMean = 0;
    let envMax = 0;
    for (let f = 0; f < numFrames; f++) {
      const e = env[f];
      envMean += e;
      if (e > envMax) envMax = e;
      if (f < split) firstSq += e * e;
      if (f >= numFrames - split) lastSq += e * e;
    }
    const firstRms = Math.sqrt(firstSq / split);
    const lastRms = Math.sqrt(lastSq / split);
    const meanVal = envMean / Math.max(1, numFrames);
    const peakRatio = meanVal > 0 ? envMax / meanVal : 1;

    if (lastRms > firstRms * 1.22) energyShape = 'rising';
    else if (firstRms > lastRms * 1.22) energyShape = 'falling';
    else if (peakRatio >= 2.6 && crestDb >= 9.5) energyShape = 'drop';
  }

  return { bpm, rmsDb, crestDb, zcr, energyShape };
}

export async function analyzeSingleTrackAudio(
  track: SpotifyTrackItem
): Promise<AudioAnalysisEntry | null> {
  const bridge = window.spotifyBridge;
  if (!bridge?.fetchTrackAudioPreview) return null;

  const key = getTrackAudioKey(track);
  const artistName = track.artists?.[0]?.name ?? '';
  const fetched = await Promise.race([
    bridge.fetchTrackAudioPreview({
      trackName: track.name,
      artistName,
    }),
    new Promise<{ gainDb: null; audioBase64: null; source: null }>((resolve) =>
      setTimeout(() => resolve({ gainDb: null, audioBase64: null, source: null }), 6000)
    ),
  ]);

  let entry: AudioAnalysisEntry = {
    bpm: null,
    rmsDb: null,
    crestDb: null,
    zcr: null,
    gainDb: fetched.gainDb,
    source: fetched.source ?? 'none',
    analyzedAt: Date.now(),
  };

  if (fetched.audioBase64) {
    const ctx = getAudioContext();
    if (ctx) {
      try {
        const ab = base64ToArrayBuffer(fetched.audioBase64);
        const decoded = await ctx.decodeAudioData(ab);
        const metrics = analyzeAudioBuffer(decoded);
        entry = {
          ...entry,
          bpm: metrics.bpm,
          rmsDb: metrics.rmsDb,
          crestDb: metrics.crestDb,
          zcr: metrics.zcr,
          energyShape: metrics.energyShape,
        };
      } catch {
        // Keep Deezer gainDb if decode fails
      }
    }
  }

  memoryCache = { ...(memoryCache ?? {}), [key]: entry };
  await bridge.saveAudioCache?.({ [key]: entry });
  window.dispatchEvent(new CustomEvent(AUDIO_EVENT));
  return entry;
}

export async function loadInitialAudioCache(): Promise<Record<string, AudioAnalysisEntry>> {
  if (memoryCache) return memoryCache;
  const bridge = window.spotifyBridge;
  if (!bridge?.getAudioCache) {
    memoryCache = {};
    return memoryCache;
  }
  try {
    const data = await bridge.getAudioCache();
    memoryCache = data && typeof data === 'object' ? data : {};
  } catch {
    memoryCache = {};
  }
  return memoryCache;
}

export function useAudioAnalysisCache(): Record<string, AudioAnalysisEntry> {
  const [cache, setCache] = useState<Record<string, AudioAnalysisEntry>>(
    () => memoryCache ?? {}
  );

  useEffect(() => {
    let cancelled = false;
    void loadInitialAudioCache().then((data) => {
      if (!cancelled) setCache({ ...data });
    });
    const sync = () => {
      if (!cancelled && memoryCache) setCache({ ...memoryCache });
    };
    window.addEventListener(AUDIO_EVENT, sync);
    return () => {
      cancelled = true;
      window.removeEventListener(AUDIO_EVENT, sync);
    };
  }, []);

  return cache;
}
