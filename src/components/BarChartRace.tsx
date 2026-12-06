import { useEffect, useMemo, useRef, useState } from 'react';
import { LineChart, Pause, Play, RotateCcw, Trophy } from 'lucide-react';
import type { RaceDataPayload, RaceFrame, RaceFrameItem } from '../types/recap';

const BAR_COLORS = [
  '#ff4d8d',
  '#1db954',
  '#38bdf8',
  '#f59e0b',
  '#a78bfa',
  '#fb7185',
  '#34d399',
  '#60a5fa',
  '#f97316',
  '#e879f9',
  '#22d3ee',
  '#c9e265',
];

function stableColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return BAR_COLORS[Math.abs(hash) % BAR_COLORS.length];
}

function itemKey(it: Pick<RaceFrameItem, 'name' | 'subtitle'>, entity: RaceEntity): string {
  if (entity === 'tracks') {
    return `${it.name.toLowerCase()}__${(it.subtitle ?? '').toLowerCase()}`;
  }
  return it.name.toLowerCase();
}

function niceStep(maxVal: number, targetTicks = 5): number {
  if (maxVal <= 0) return 10;
  const rough = maxVal / targetTicks;
  const pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / pow10;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return nice * pow10;
}

function formatCompact(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 10_000) return `${(val / 1_000).toFixed(1)}k`;
  return Math.round(val).toLocaleString('vi-VN');
}

type RaceEntity = 'artists' | 'tracks' | 'genres';
type RaceMetric = 'minutes' | 'plays' | 'trackCount';
type RaceWindow = 'cumulative' | 'rolling6m';
type RaceViewMode = 'combined' | 'lines' | 'bars';
type LineScaleMode = 'progressive' | 'adaptive';
type RaceSpeed = 0.25 | 0.5 | 1 | 2 | 4;

interface VisualBarState {
  key: string;
  name: string;
  subtitle?: string;
  color: string;
  y: number;
  val: number;
  alpha: number;
  prevRank: number;
  exiting: boolean;
  glow: number;
}

export function BarChartRace({
  artistGenresMap = {},
}: {
  artistGenresMap?: Record<string, string[]>;
}) {
  const [data, setData] = useState<RaceDataPayload | null>(null);
  const [entity, setEntity] = useState<RaceEntity>('artists');
  const [metric, setMetric] = useState<RaceMetric>('minutes');
  const [raceWindow, setRaceWindow] = useState<RaceWindow>('cumulative');
  const [viewMode, setViewMode] = useState<RaceViewMode>('combined');
  const [lineScale, setLineScale] = useState<LineScaleMode>('progressive');
  const [topLimit, setTopLimit] = useState<number>(12);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<RaceSpeed>(1);
  const [scrubberVal, setScrubberVal] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const periodLabelRef = useRef<HTMLSpanElement>(null);
  const frameCounterRef = useRef<HTMLSpanElement>(null);
  const scrubberRef = useRef<HTMLInputElement>(null);

  const progressRef = useRef(0);
  const playingRef = useRef(false);
  const speedRef = useRef<RaceSpeed>(1);
  const barStatesRef = useRef<Map<string, VisualBarState>>(new Map());
  const smoothBarScaleRef = useRef(100);
  const smoothLineScaleRef = useRef(100);

  playingRef.current = playing;
  speedRef.current = speed;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!window.spotifyBridge) return;
      const race = await window.spotifyBridge.getRaceData(artistGenresMap);
      if (!cancelled) setData(race);
    })();
    return () => {
      cancelled = true;
    };
  }, [artistGenresMap]);

  const effectiveMetric: RaceMetric =
    entity !== 'artists' && metric === 'trackCount' ? 'minutes' : metric;
  const effectiveWindow: RaceWindow =
    effectiveMetric === 'trackCount' ? 'cumulative' : raceWindow;

  const frames: RaceFrame[] = useMemo(() => {
    if (!data) return [];
    if (effectiveWindow === 'rolling6m') {
      if (entity === 'artists') {
        return effectiveMetric === 'plays'
          ? (data.artistsRollingByPlays ?? data.artists)
          : (data.artistsRolling ?? data.artists);
      }
      if (entity === 'tracks') {
        return effectiveMetric === 'plays'
          ? (data.tracksRollingByPlays ?? data.tracks)
          : (data.tracksRolling ?? data.tracks);
      }
      return effectiveMetric === 'plays'
        ? (data.genresRollingByPlays ?? data.genres ?? [])
        : (data.genresRolling ?? data.genres ?? []);
    }

    if (entity === 'artists') {
      if (effectiveMetric === 'trackCount') return data.artistsByTrackCount ?? data.artists;
      if (effectiveMetric === 'plays') return data.artistsByPlays ?? data.artists;
      return data.artists;
    }
    if (entity === 'tracks') {
      return effectiveMetric === 'plays' ? (data.tracksByPlays ?? data.tracks) : data.tracks;
    }
    return effectiveMetric === 'plays'
      ? (data.genresByPlays ?? data.genres ?? [])
      : (data.genres ?? []);
  }, [data, entity, effectiveMetric, effectiveWindow]);

  const unitLabel =
    effectiveMetric === 'trackCount' ? 'bài' : effectiveMetric === 'plays' ? 'lượt' : 'phút';

  // Precompute lookup maps & multi-era line series across ALL eras (2019–2026)
  const precomputed = useMemo(() => {
    if (frames.length === 0) {
      return {
        frameMaps: [] as Array<
          Map<string, { value: number; plays: number; name: string; subtitle?: string }>
        >,
        globalMax: 1,
        allLineKeys: [] as string[],
        seriesByKey: new Map<string, Float64Array>(),
        metaByKey: new Map<string, { name: string; subtitle?: string; color: string }>(),
      };
    }

    const frameMaps = frames.map((f) => {
      const m = new Map<string, { value: number; plays: number; name: string; subtitle?: string }>();
      for (const it of f.items) {
        m.set(itemKey(it, entity), {
          value: it.value,
          plays: it.plays ?? 0,
          name: it.name,
          subtitle: it.subtitle,
        });
      }
      return m;
    });

    let globalMax = 1;
    const contenderSet = new Set<string>();
    // Include every contender that reached Top 6 in ANY frame across all years (so mid/late eras are never missing!)
    for (const f of frames) {
      const top = f.items[0]?.value ?? 0;
      if (top > globalMax) globalMax = top;
      for (const it of f.items.slice(0, 6)) {
        contenderSet.add(itemKey(it, entity));
      }
    }
    const lastFrame = frames[frames.length - 1];
    for (const it of lastFrame.items.slice(0, 10)) {
      contenderSet.add(itemKey(it, entity));
    }

    const allLineKeys = Array.from(contenderSet);
    const seriesByKey = new Map<string, Float64Array>();
    const metaByKey = new Map<string, { name: string; subtitle?: string; color: string }>();

    for (const k of allLineKeys) {
      const arr = new Float64Array(frames.length);
      for (let i = 0; i < frames.length; i++) {
        const hit = frameMaps[i].get(k);
        arr[i] = hit ? hit.value : 0;
        if (hit && !metaByKey.has(k)) {
          metaByKey.set(k, {
            name: hit.name,
            subtitle: hit.subtitle,
            color: stableColor(hit.name),
          });
        }
      }
      seriesByKey.set(k, arr);
    }

    return { frameMaps, globalMax, allLineKeys, seriesByKey, metaByKey };
  }, [frames, entity]);

  // Reset timeline only when underlying dataset changes (entity, metric, window)
  useEffect(() => {
    progressRef.current = 0;
    barStatesRef.current.clear();
    const initialMax = Math.max(10, frames[0]?.items[0]?.value ?? 10);
    smoothBarScaleRef.current = initialMax * 1.1;
    smoothLineScaleRef.current = Math.max(initialMax * 1.3, precomputed.globalMax * 0.16);
    setPlaying(false);
    setScrubberVal(0);
    if (periodLabelRef.current && frames[0]) {
      periodLabelRef.current.textContent = frames[0].period;
    }
    if (frameCounterRef.current) {
      frameCounterRef.current.textContent = `1 / ${Math.max(1, frames.length)} tháng`;
    }
    if (scrubberRef.current) {
      scrubberRef.current.value = '0';
    }
  }, [entity, effectiveMetric, effectiveWindow, frames, precomputed.globalMax]);

  const effectiveBarLimit =
    viewMode === 'combined'
      ? Math.min(topLimit === 0 ? 15 : topLimit, 12)
      : topLimit === 0
        ? Math.min(40, frames[frames.length - 1]?.items.length ?? 20)
        : topLimit;

  const canvasHeightPx = useMemo(() => {
    if (viewMode === 'lines') return 480;
    if (viewMode === 'bars') return Math.max(430, effectiveBarLimit * 36 + 56);
    return 244 + Math.max(300, effectiveBarLimit * 32 + 44);
  }, [viewMode, effectiveBarLimit]);

  // Master 60fps Canvas Loop (zero React state updates per frame)
  useEffect(() => {
    if (frames.length === 0) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lastDomSyncTs = 0;

    const drawFrame = (dtSec: number) => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = container.clientWidth;
      const cssH = canvasHeightPx;
      if (cssW <= 0) return;

      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      const maxIdx = Math.max(0, frames.length - 1);
      if (playingRef.current && maxIdx > 0) {
        const framesPerSec = 1.2 * speedRef.current;
        progressRef.current += dtSec * framesPerSec;
        if (progressRef.current >= maxIdx) {
          progressRef.current = maxIdx;
          playingRef.current = false;
          setPlaying(false);
          setScrubberVal(maxIdx);
        }
      }

      const t = Math.max(0, Math.min(maxIdx, progressRef.current));
      const idx0 = Math.floor(t);
      const idx1 = Math.min(maxIdx, idx0 + 1);
      const frac = t - idx0;

      const nowMs = performance.now();
      if (nowMs - lastDomSyncTs > 45 || !playingRef.current) {
        lastDomSyncTs = nowMs;
        if (periodLabelRef.current) {
          periodLabelRef.current.textContent = frames[idx0]?.period ?? '';
        }
        if (frameCounterRef.current) {
          frameCounterRef.current.textContent = `${idx0 + 1} / ${frames.length} tháng`;
        }
        if (scrubberRef.current && playingRef.current) {
          scrubberRef.current.value = String(idx0);
        }
      }

      // Compute interpolated items deterministically (zero rank tie flicker)
      const map0 = precomputed.frameMaps[idx0];
      const map1 = precomputed.frameMaps[idx1];
      const unionKeys = new Set<string>();
      for (const it of frames[idx0].items.slice(0, effectiveBarLimit + 10)) {
        unionKeys.add(itemKey(it, entity));
      }
      if (frac > 0 && idx1 !== idx0) {
        for (const it of frames[idx1].items.slice(0, effectiveBarLimit + 10)) {
          unionKeys.add(itemKey(it, entity));
        }
      }

      const interpList: Array<{ key: string; name: string; subtitle?: string; value: number }> = [];
      for (const k of unionKeys) {
        const a = map0.get(k);
        const b = map1.get(k);
        const v0 = a?.value ?? 0;
        const v1 = b?.value ?? v0;
        const value = v0 + (v1 - v0) * frac;
        if (value <= 0) continue;
        const meta = b ?? a;
        if (!meta) continue;
        interpList.push({
          key: k,
          name: meta.name,
          subtitle: meta.subtitle,
          value,
        });
      }
      interpList.sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
      const topBarItems = interpList.slice(0, effectiveBarLimit);
      const frameTopVal = Math.max(1, topBarItems[0]?.value ?? 1);

      // Subtle period watermark
      ctx.save();
      ctx.font = '900 42px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(frames[idx0]?.period ?? '', cssW - 18, cssH - 10);
      ctx.restore();

      const drawLineChart = (topY: number, chartH: number) => {
        const padL = 56;
        const padR = 172;
        const padT = topY + 20;
        const padB = topY + chartH - 26;
        const plotW = Math.max(120, cssW - padL - padR);
        const plotH = Math.max(80, padB - padT);

        ctx.font = '700 11px Inter, system-ui, sans-serif';
        ctx.fillStyle = 'rgba(212, 212, 216, 0.78)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const modeText = effectiveWindow === 'rolling6m' ? 'XU HƯỚNG 6 THÁNG' : 'TÍCH LŨY CAO DẦN';
        ctx.fillText(
          `${modeText} (${unitLabel.toUpperCase()}) • ${frames[0]?.period ?? ''} → ${frames[idx0]?.period ?? ''}`,
          padL,
          topY + 2
        );

        let currentContenderMax = 1;
        const tipValues: Array<{ key: string; name: string; color: string; val: number }> = [];
        for (const k of precomputed.allLineKeys) {
          const arr = precomputed.seriesByKey.get(k);
          const meta = precomputed.metaByKey.get(k);
          if (!arr || !meta) continue;
          const v0 = arr[idx0] ?? 0;
          const v1 = arr[idx1] ?? v0;
          const val = v0 + (v1 - v0) * frac;
          if (val > currentContenderMax) currentContenderMax = val;
          tipValues.push({ key: k, name: meta.name, color: meta.color, val });
        }

        // Progressive ceiling starts low (~18% of globalMax) so lines climb steadily higher across years without stagnating
        const targetLineMax =
          lineScale === 'progressive'
            ? Math.max(precomputed.globalMax * 0.18, currentContenderMax * 1.15)
            : Math.max(currentContenderMax * 1.12, precomputed.globalMax * 0.06);
        const damp = Math.min(1, dtSec * 6);
        smoothLineScaleRef.current += (targetLineMax - smoothLineScaleRef.current) * damp;
        const yMax = Math.max(1, smoothLineScaleRef.current);

        // Y gridlines
        const yStep = niceStep(yMax, 4);
        ctx.lineWidth = 1;
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (let tick = 0; tick <= yMax; tick += yStep) {
          const yPos = padB - (tick / yMax) * plotH;
          if (yPos < padT - 4) break;
          ctx.strokeStyle = tick === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
          ctx.beginPath();
          ctx.moveTo(padL, yPos);
          ctx.lineTo(padL + plotW, yPos);
          ctx.stroke();

          ctx.fillStyle = 'rgba(161, 161, 170, 0.78)';
          ctx.fillText(formatCompact(tick), padL - 8, yPos);
        }

        // X-axis year markers
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        let lastYear = '';
        for (let i = 0; i < frames.length; i++) {
          const yr = frames[i].period.slice(0, 4);
          if (yr !== lastYear) {
            lastYear = yr;
            const xPos = padL + (maxIdx > 0 ? (i / maxIdx) * plotW : 0);
            ctx.strokeStyle = 'rgba(255,255,255,0.06)';
            ctx.beginPath();
            ctx.moveTo(xPos, padT);
            ctx.lineTo(xPos, padB);
            ctx.stroke();
            ctx.fillStyle = 'rgba(161, 161, 170, 0.7)';
            ctx.fillText(yr, xPos, padB + 6);
          }
        }

        const playheadX = padL + (maxIdx > 0 ? (t / maxIdx) * plotW : plotW);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(playheadX, padT);
        ctx.lineTo(playheadX, padB);
        ctx.stroke();
        ctx.setLineDash([]);

        // Draw active contenders at time t on top of fading historical traces
        tipValues.sort((a, b) => a.val - b.val || a.key.localeCompare(b.key));
        const activeTopKeys = new Set(tipValues.filter((x) => x.val > 0).slice(-8).map((x) => x.key));
        const leaderKey = tipValues[tipValues.length - 1]?.key;

        for (const item of tipValues) {
          const arr = precomputed.seriesByKey.get(item.key);
          if (!arr) continue;
          const isActiveTop = activeTopKeys.has(item.key);
          if (!isActiveTop && item.val <= 0) continue;

          ctx.save();
          ctx.beginPath();
          let started = false;
          for (let i = 0; i <= idx0; i++) {
            const v = arr[i] ?? 0;
            const x = padL + (maxIdx > 0 ? (i / maxIdx) * plotW : 0);
            const y = padB - Math.min(1, v / yMax) * plotH;
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
          const tipY = padB - Math.min(1, item.val / yMax) * plotH;
          if (!started) ctx.moveTo(padL, tipY);
          ctx.lineTo(playheadX, tipY);

          ctx.strokeStyle = item.color;
          ctx.globalAlpha = isActiveTop ? 0.94 : 0.16;
          ctx.lineWidth = isActiveTop ? (item.key === leaderKey ? 3.0 : 2.2) : 1.0;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.stroke();

          if (item.key === leaderKey && item.val > 0) {
            ctx.lineTo(playheadX, padB);
            ctx.lineTo(padL, padB);
            ctx.closePath();
            const grad = ctx.createLinearGradient(0, padT, 0, padB);
            grad.addColorStop(0, `${item.color}38`);
            grad.addColorStop(1, `${item.color}02`);
            ctx.fillStyle = grad;
            ctx.globalAlpha = 1;
            ctx.fill();
          }

          if (isActiveTop && item.val > 0) {
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.arc(playheadX, tipY, item.key === leaderKey ? 4.8 : 3.6, 0, Math.PI * 2);
            ctx.fillStyle = item.color;
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#09090b';
            ctx.stroke();
          }
          ctx.restore();
        }

        // Collision-avoided tip badges right of playhead
        const labels = tipValues
          .filter((x) => activeTopKeys.has(x.key) && x.val > 0)
          .slice(-7)
          .map((x) => ({
            ...x,
            targetY: padB - Math.min(1, x.val / yMax) * plotH,
            drawY: padB - Math.min(1, x.val / yMax) * plotH,
          }));

        labels.sort((a, b) => a.targetY - b.targetY);
        const minGap = 15;
        for (let i = 1; i < labels.length; i++) {
          if (labels[i].drawY - labels[i - 1].drawY < minGap) {
            labels[i].drawY = labels[i - 1].drawY + minGap;
          }
        }
        for (let i = labels.length - 1; i >= 0; i--) {
          const maxAllow = padB - (labels.length - 1 - i) * minGap;
          if (labels[i].drawY > maxAllow) labels[i].drawY = maxAllow;
          if (labels[i].drawY < padT) labels[i].drawY = padT;
        }

        ctx.font = '700 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        for (const lb of labels) {
          const lx = Math.min(cssW - 164, playheadX + 8);
          ctx.fillStyle = lb.color;
          const shortName = lb.name.length > 15 ? `${lb.name.slice(0, 14)}…` : lb.name;
          ctx.fillText(`${shortName} • ${formatCompact(lb.val)}`, lx, lb.drawY);
        }
      };

      const drawBarsChart = (topY: number, chartH: number) => {
        const padL = 180;
        const padR = 115;
        const padT = topY + 28;
        const availH = Math.max(120, chartH - 34);
        const rowH = Math.min(36, Math.max(24, availH / Math.max(1, effectiveBarLimit)));
        const plotW = Math.max(140, cssW - padL - padR);

        const targetBarMax = Math.max(frameTopVal * 1.08, 1);
        const scaleDamp = Math.min(1, dtSec * 7);
        smoothBarScaleRef.current += (targetBarMax - smoothBarScaleRef.current) * scaleDamp;
        const axisMax = Math.max(1, smoothBarScaleRef.current);

        // Gliding vertical axis ticks
        const step = niceStep(axisMax, 5);
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 1;
        for (let tick = step; tick <= axisMax * 1.02; tick += step) {
          const x = padL + (tick / axisMax) * plotW;
          if (x > padL + plotW + 2) break;
          ctx.strokeStyle = 'rgba(255,255,255,0.07)';
          ctx.beginPath();
          ctx.moveTo(x, padT - 4);
          ctx.lineTo(x, padT + effectiveBarLimit * rowH);
          ctx.stroke();

          ctx.fillStyle = 'rgba(161, 161, 170, 0.72)';
          ctx.fillText(formatCompact(tick), x, padT - 7);
        }

        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.beginPath();
        ctx.moveTo(padL, padT - 4);
        ctx.lineTo(padL, padT + effectiveBarLimit * rowH);
        ctx.stroke();

        // Update spring/lerp bar states without rank jitter
        const states = barStatesRef.current;
        const activeKeys = new Set<string>();
        const posLerp = playingRef.current ? Math.min(1, dtSec * 9.5) : 1;
        const valLerp = playingRef.current ? Math.min(1, dtSec * 14) : 1;

        topBarItems.forEach((it, rankIdx) => {
          activeKeys.add(it.key);
          const targetY = padT + rankIdx * rowH;
          const existing = states.get(it.key);
          if (!existing) {
            states.set(it.key, {
              key: it.key,
              name: it.name,
              subtitle: it.subtitle,
              color: stableColor(it.name),
              y: padT + effectiveBarLimit * rowH,
              val: it.value,
              alpha: 0.05,
              prevRank: rankIdx,
              exiting: false,
              glow: 0.45,
            });
          } else {
            if (!existing.exiting && rankIdx < existing.prevRank) {
              existing.glow = 1;
            }
            existing.exiting = false;
            existing.subtitle = it.subtitle;
            existing.prevRank = rankIdx;
            if (Math.abs(targetY - existing.y) < 0.25) {
              existing.y = targetY;
            } else {
              existing.y += (targetY - existing.y) * posLerp;
            }
            existing.val += (it.value - existing.val) * valLerp;
            existing.alpha += (1 - existing.alpha) * Math.min(1, dtSec * 9);
            existing.glow = Math.max(0, existing.glow - dtSec * 1.8);
          }
        });

        for (const [k, st] of states.entries()) {
          if (!activeKeys.has(k)) {
            st.exiting = true;
            st.alpha -= dtSec * 6;
            st.y += (padT + (effectiveBarLimit + 1) * rowH - st.y) * Math.min(1, dtSec * 8);
            if (st.alpha <= 0.02) {
              states.delete(k);
            }
          }
        }

        const barH = Math.max(16, rowH - 7);
        const sortedStates = Array.from(states.values()).sort((a, b) => a.y - b.y);

        for (const st of sortedStates) {
          if (st.alpha <= 0.02) continue;
          const barW = Math.max(4, (st.val / axisMax) * plotW);

          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, st.alpha));

          const displayRank = st.exiting ? effectiveBarLimit + 1 : st.prevRank + 1;
          ctx.font = '800 11px Inter, system-ui, sans-serif';
          ctx.fillStyle = displayRank <= 3 ? '#facc15' : 'rgba(161, 161, 170, 0.85)';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText(`#${displayRank}`, 28, st.y + barH / 2);

          ctx.textAlign = 'right';
          ctx.font = '700 12px Inter, system-ui, sans-serif';
          ctx.fillStyle = '#ffffff';
          const trimmedName = st.name.length > 19 ? `${st.name.slice(0, 18)}…` : st.name;
          if (st.subtitle && barH >= 24) {
            ctx.fillText(trimmedName, padL - 10, st.y + barH / 2 - 5);
            ctx.font = '500 9.5px Inter, system-ui, sans-serif';
            ctx.fillStyle = 'rgba(161, 161, 170, 0.8)';
            const subTrim = st.subtitle.length > 22 ? `${st.subtitle.slice(0, 21)}…` : st.subtitle;
            ctx.fillText(subTrim, padL - 10, st.y + barH / 2 + 7);
          } else {
            ctx.fillText(trimmedName, padL - 10, st.y + barH / 2);
          }

          ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
          ctx.beginPath();
          ctx.roundRect(padL, st.y, plotW, barH, 6);
          ctx.fill();

          const barGrad = ctx.createLinearGradient(padL, 0, padL + barW, 0);
          barGrad.addColorStop(0, `${st.color}cc`);
          barGrad.addColorStop(1, st.color);
          if (st.glow > 0.05) {
            ctx.shadowColor = st.color;
            ctx.shadowBlur = 12 * st.glow;
          }
          ctx.fillStyle = barGrad;
          ctx.beginPath();
          ctx.roundRect(padL, st.y, barW, barH, 6);
          ctx.fill();
          ctx.shadowBlur = 0;

          ctx.font = '700 11px Inter, system-ui, sans-serif';
          ctx.fillStyle = '#f4f4f5';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const formatted = `${Math.round(st.val).toLocaleString('vi-VN')} ${unitLabel}`;
          ctx.fillText(formatted, Math.min(cssW - 96, padL + barW + 8), st.y + barH / 2);

          ctx.restore();
        }
      };

      if (viewMode === 'combined') {
        drawLineChart(0, 228);
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.beginPath();
        ctx.moveTo(16, 234);
        ctx.lineTo(cssW - 16, 234);
        ctx.stroke();
        drawBarsChart(242, cssH - 242);
      } else if (viewMode === 'lines') {
        drawLineChart(0, cssH - 12);
      } else {
        drawBarsChart(0, cssH - 8);
      }

      ctx.restore();
    };

    const loop = (now: number) => {
      const dtSec = Math.min(0.06, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      drawFrame(dtSec);
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [frames, entity, precomputed, viewMode, lineScale, effectiveBarLimit, canvasHeightPx, unitLabel, effectiveWindow]);

  if (!data || frames.length === 0) {
    return (
      <div className="p-8 rounded-xl bg-[#18181b] border border-white/5 text-center space-y-2">
        <Trophy className="w-8 h-8 text-[var(--accent-primary)] mx-auto" />
        <h3 className="text-base font-semibold">Chưa có dữ liệu theo tháng cho Bar Chart Race</h3>
        <p className="text-xs text-zinc-400">
          Hãy vào mục <strong>Data & Sync</strong> để import file{' '}
          <code>Streaming_History_Audio_*.json</code> của bạn trước nhé.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 p-3.5 rounded-2xl glass-card">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-black/35 p-1 rounded-full">
            {(
              [
                { id: 'artists', label: 'Nghệ sĩ' },
                { id: 'tracks', label: 'Bài hát' },
                { id: 'genres', label: 'Thể loại' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setEntity(opt.id)}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                  entity === opt.id
                    ? 'bg-[var(--accent-primary)] text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-black/35 p-1 rounded-full">
            {(
              [
                { id: 'minutes', label: 'Phút nghe' },
                { id: 'plays', label: 'Lượt phát' },
                ...(entity === 'artists' ? [{ id: 'trackCount' as const, label: 'Số bài' }] : []),
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetric(opt.id)}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                  effectiveMetric === opt.id
                    ? 'bg-white text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {effectiveMetric !== 'trackCount' && (
            <div className="flex items-center gap-1 bg-black/35 p-1 rounded-full text-[11px]">
              {(
                [
                  { id: 'cumulative', label: 'Tích lũy' },
                  { id: 'rolling6m', label: 'Xu hướng 6T' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRaceWindow(opt.id)}
                  className={`px-2.5 py-1 rounded-full font-semibold transition cursor-pointer ${
                    effectiveWindow === opt.id
                      ? 'bg-[#c9e265] text-black'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                  title={
                    opt.id === 'cumulative'
                      ? 'Tổng tích lũy từ đầu tới tháng hiện tại'
                      : 'Sức nóng trong cửa sổ 6 tháng trượt (vượt top liên tục)'
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1 bg-black/35 p-1 rounded-full text-[11px]">
            {(
              [
                { id: 'combined', label: 'Line + Bar' },
                { id: 'lines', label: 'Chỉ Line' },
                { id: 'bars', label: 'Chỉ Bar' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setViewMode(opt.id)}
                className={`px-2.5 py-1 rounded-full font-semibold transition cursor-pointer ${
                  viewMode === opt.id ? 'bg-[#a5a6f6] text-black' : 'text-zinc-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {viewMode !== 'bars' && (
            <button
              type="button"
              onClick={() =>
                setLineScale((m) => (m === 'progressive' ? 'adaptive' : 'progressive'))
              }
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-[11px] font-semibold text-zinc-200 cursor-pointer"
              title="Đổi thang đo trục Y"
            >
              <LineChart className="w-3.5 h-3.5 text-[#c9e265]" />
              {lineScale === 'progressive' ? 'Trục Y: Cao dần' : 'Trục Y: Tự co giãn'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode !== 'lines' && (
            <div className="flex items-center gap-1 bg-zinc-900/80 p-0.5 rounded-full text-[11px]">
              {[
                { value: 12, label: 'Top 12' },
                { value: 20, label: 'Top 20' },
                { value: 35, label: 'Top 35' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTopLimit(opt.value)}
                  className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                    topLimit === opt.value
                      ? 'bg-white text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <button
            onClick={() => {
              if (progressRef.current >= frames.length - 1) {
                progressRef.current = 0;
                barStatesRef.current.clear();
              }
              setPlaying((p) => !p);
            }}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white text-black text-xs font-bold hover:scale-105 transition cursor-pointer"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? 'Tạm dừng' : 'Chạy đua'}
          </button>

          <button
            onClick={() => {
              setPlaying(false);
              progressRef.current = 0;
              barStatesRef.current.clear();
              setScrubberVal(0);
              if (scrubberRef.current) scrubberRef.current.value = '0';
              if (periodLabelRef.current && frames[0]) {
                periodLabelRef.current.textContent = frames[0].period;
              }
              if (frameCounterRef.current) {
                frameCounterRef.current.textContent = `1 / ${frames.length} tháng`;
              }
            }}
            className="p-2 rounded-full bg-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
            title="Về đầu"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {/* Speed Selector Pills (0.25x, 0.5x, 1x, 2x, 4x) */}
          <div className="flex items-center gap-0.5 bg-zinc-900/90 p-0.5 rounded-full text-[11px]">
            {([0.25, 0.5, 1, 2, 4] as RaceSpeed[]).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeed(sp)}
                className={`px-2 py-1 rounded-full font-semibold tabular-nums cursor-pointer ${
                  speed === sp
                    ? 'bg-[var(--accent-primary)] text-black'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Timeline Scrubber */}
      <div className="flex items-center gap-4 px-2">
        <span
          ref={periodLabelRef}
          className="text-2xl font-black tracking-tight text-white tabular-nums w-28"
        >
          {frames[0]?.period ?? ''}
        </span>
        <input
          ref={scrubberRef}
          type="range"
          min={0}
          max={Math.max(0, frames.length - 1)}
          defaultValue={scrubberVal}
          onChange={(e) => {
            const val = Number(e.target.value);
            setPlaying(false);
            progressRef.current = val;
            setScrubberVal(val);
            if (periodLabelRef.current && frames[val]) {
              periodLabelRef.current.textContent = frames[val].period;
            }
            if (frameCounterRef.current) {
              frameCounterRef.current.textContent = `${val + 1} / ${frames.length} tháng`;
            }
          }}
          className="flex-1 accent-[var(--accent-primary)] cursor-pointer"
        />
        <span ref={frameCounterRef} className="text-xs text-zinc-400 tabular-nums">
          1 / {frames.length} tháng
        </span>
      </div>

      {/* 60fps High-DPI Canvas Race Stage */}
      <div ref={containerRef} className="p-4 rounded-2xl glass-card overflow-hidden">
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: `${canvasHeightPx}px`, display: 'block' }}
        />
      </div>
    </div>
  );
}
