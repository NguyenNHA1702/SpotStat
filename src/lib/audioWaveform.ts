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
  onsetRate: number;
  bassRatio: number;
  highRatio: number;
  dynamicRangeDb: number;
} {
  const ch = buf.getChannelData(0);
  const len = ch.length;
  const sr = buf.sampleRate || 44100;

  let sumSq = 0;
  let peak = 0;
  let crossings = 0;

  // Dual 1st-order IIR spectral band filters (<220Hz bass, >2.4kHz highs)
  const dt = 1 / sr;
  const rcLow = 1 / (2 * Math.PI * 220);
  const alphaLow = dt / (rcLow + dt);
  const rcHigh = 1 / (2 * Math.PI * 2400);
  const alphaHigh = rcHigh / (rcHigh + dt);
  let lpState = 0;
  let hpState = 0;
  let prevSample = 0;
  let lowSq = 0;
  let highSq = 0;

  // 20ms frames for onset envelope (50 Hz)
  const frameSize = Math.max(1, Math.round(sr * 0.02));
  const numFrames = Math.floor(len / frameSize);
  const env = new Float32Array(numFrames);
  const frameDbs: number[] = [];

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

      lpState += alphaLow * (v - lpState);
      lowSq += lpState * lpState;

      hpState = alphaHigh * (hpState + v - prevSample);
      prevSample = v;
      highSq += hpState * hpState;

      if (idx > 0 && ((ch[idx - 1] >= 0 && v < 0) || (ch[idx - 1] < 0 && v >= 0))) {
        crossings += 1;
      }
    }
    const frameRms = Math.sqrt(frameSq / frameSize);
    env[f] = frameRms;
    if (frameRms > 1e-4) {
      frameDbs.push(20 * Math.log10(frameRms));
    }
  }

  const rms = Math.sqrt(sumSq / Math.max(1, len));
  const rmsDb = Math.round(20 * Math.log10(Math.max(rms, 1e-6)) * 10) / 10;
  const peakDb = 20 * Math.log10(Math.max(peak, 1e-6));
  const crestDb = Math.round(Math.max(0, peakDb - rmsDb) * 10) / 10;
  const zcr = Math.round((crossings / Math.max(1, len)) * 10000) / 10000;
  const bpm = estimateBpmFromEnvelope(env, sr / frameSize);

  const bassRatio = Math.round(Math.min(1, lowSq / Math.max(1e-9, sumSq)) * 1000) / 1000;
  const highRatio = Math.round(Math.min(1, highSq / Math.max(1e-9, sumSq)) * 1000) / 1000;

  // Macro dynamic range: p90 - p10 across active 20ms frames
  let dynamicRangeDb = crestDb;
  if (frameDbs.length >= 10) {
    frameDbs.sort((a, b) => a - b);
    const p10 = frameDbs[Math.floor(frameDbs.length * 0.1)];
    const p90 = frameDbs[Math.min(frameDbs.length - 1, Math.floor(frameDbs.length * 0.9))];
    dynamicRangeDb = Math.round(Math.max(0, p90 - p10) * 10) / 10;
  }

  // Onset transient rate (beats/hits per second) from positive envelope flux
  let onsetRate = 0;
  if (numFrames >= 8) {
    const flux = new Float32Array(numFrames);
    let fluxSum = 0;
    for (let f = 1; f < numFrames; f++) {
      const df = env[f] - env[f - 1];
      if (df > 0) {
        flux[f] = df;
        fluxSum += df;
      }
    }
    const fluxMean = fluxSum / numFrames;
    const thresh = Math.max(rms * 0.09, fluxMean * 2.15, 0.004);
    let onsets = 0;
    let lastOnsetFrame = -10;
    for (let f = 1; f < numFrames - 1; f++) {
      if (
        f - lastOnsetFrame >= 4 &&
        flux[f] >= thresh &&
        flux[f] >= flux[f - 1] &&
        flux[f] > flux[f + 1]
      ) {
        onsets += 1;
        lastOnsetFrame = f;
      }
    }
    const durationSec = Math.max(1, len / sr);
    onsetRate = Math.round((onsets / durationSec) * 100) / 100;
  }

  // 4-quarter energy envelope shape
  let energyShape: TrackEnergyShape = 'steady';
  if (numFrames >= 20) {
    const qLen = Math.max(1, Math.floor(numFrames / 4));
    const qRms = [0, 0, 0, 0];
    let envMean = 0;
    let envMax = 0;
    for (let q = 0; q < 4; q++) {
      const qStart = q * qLen;
      const qEnd = q === 3 ? numFrames : (q + 1) * qLen;
      let qSq = 0;
      for (let f = qStart; f < qEnd; f++) {
        const e = env[f];
        envMean += e;
        if (e > envMax) envMax = e;
        qSq += e * e;
      }
      qRms[q] = Math.sqrt(qSq / Math.max(1, qEnd - qStart));
    }
    const meanVal = envMean / Math.max(1, numFrames);
    const peakRatio = meanVal > 0 ? envMax / meanVal : 1;
    const q0 = qRms[0];
    const q1 = qRms[1];
    const q2 = qRms[2];
    const q3 = qRms[3];

    if (q3 > q0 * 1.22 && q2 >= q0 * 1.04) energyShape = 'rising';
    else if (q0 > q3 * 1.22 && q1 >= q3 * 1.02) energyShape = 'falling';
    else if (
      Math.max(q2, q3) / Math.max(1e-5, Math.min(q0, q1)) >= 1.55 ||
      (peakRatio >= 2.5 && crestDb >= 9.2)
    ) {
      energyShape = 'drop';
    }
  }

  return {
    bpm,
    rmsDb,
    crestDb,
    zcr,
    energyShape,
    onsetRate,
    bassRatio,
    highRatio,
    dynamicRangeDb,
  };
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
    new Promise<{ gainDb: null; deezerBpm: null; audioBase64: null; source: null }>((resolve) =>
      setTimeout(() => resolve({ gainDb: null, deezerBpm: null, audioBase64: null, source: null }), 6500)
    ),
  ]);

  let entry: AudioAnalysisEntry = {
    bpm:
      typeof fetched.deezerBpm === 'number' && fetched.deezerBpm >= 45 && fetched.deezerBpm <= 230
        ? fetched.deezerBpm
        : null,
    rmsDb: null,
    crestDb: null,
    zcr: null,
    gainDb: fetched.gainDb,
    dspVersion: 2,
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
        const finalBpm =
          typeof fetched.deezerBpm === 'number' && fetched.deezerBpm >= 45 && fetched.deezerBpm <= 230
            ? fetched.deezerBpm
            : metrics.bpm;
        entry = {
          ...entry,
          bpm: finalBpm,
          rmsDb: metrics.rmsDb,
          crestDb: metrics.crestDb,
          zcr: metrics.zcr,
          energyShape: metrics.energyShape,
          onsetRate: metrics.onsetRate,
          bassRatio: metrics.bassRatio,
          highRatio: metrics.highRatio,
          dynamicRangeDb: metrics.dynamicRangeDb,
          dspVersion: 2,
        };
      } catch {
        // Keep Deezer gainDb / BPM if decode fails
      }
    }
  }

  memoryCache = { ...(memoryCache ?? {}), [key]: entry };
  await bridge.saveAudioCache?.({ [key]: entry });
  window.dispatchEvent(new CustomEvent(AUDIO_EVENT));
  return entry;
}

export async function analyzeTracksBatchAudio(
  tracks: SpotifyTrackItem[],
  options?: {
    maxTracks?: number;
    concurrency?: number;
    signal?: AbortSignal;
    onProgress?: (info: { done: number; total: number; trackName: string }) => void;
  }
): Promise<{ analyzed: number; skipped: number; failed: number }> {
  const existing = await loadInitialAudioCache();
  const maxTracks = options?.maxTracks ?? tracks.length;
  const targets = tracks
    .filter((t) => {
      const e = existing[getTrackAudioKey(t)];
      return !e || (e.dspVersion ?? 1) < 2;
    })
    .slice(0, maxTracks);

  let analyzed = 0;
  let failed = 0;
  let completed = 0;
  let nextIdx = 0;
  const total = targets.length;
  const skipped = Math.max(0, tracks.length - total);
  const concurrency = Math.max(1, Math.min(4, options?.concurrency ?? 3));

  const worker = async () => {
    while (!options?.signal?.aborted) {
      const idx = nextIdx++;
      if (idx >= total) break;
      const tr = targets[idx];
      options?.onProgress?.({ done: completed, total, trackName: tr.name });
      try {
        const res = await analyzeSingleTrackAudio(tr);
        if (res && res.source !== 'none') analyzed += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
      completed += 1;
      options?.onProgress?.({ done: completed, total, trackName: tr.name });
      if (!options?.signal?.aborted && nextIdx < total) {
        await new Promise((r) => setTimeout(r, 80));
      }
    }
  };

  if (total > 0) {
    await Promise.all(
      Array.from({ length: Math.min(concurrency, total) }, () => worker())
    );
  }
  options?.onProgress?.({ done: completed, total, trackName: '' });
  return { analyzed, skipped, failed };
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
