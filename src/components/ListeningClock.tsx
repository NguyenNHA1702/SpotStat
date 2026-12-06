import { useState } from 'react';
import type { HourlyDetailBucket } from '../types/history';

interface ListeningClockProps {
  hourly: HourlyDetailBucket[];
  selectedHour: number | null;
  onSelectHour: (hour: number) => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeAnnularSector(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const p1 = polarToCartesian(cx, cy, outerR, startDeg);
  const p2 = polarToCartesian(cx, cy, outerR, endDeg);
  const p3 = polarToCartesian(cx, cy, innerR, endDeg);
  const p4 = polarToCartesian(cx, cy, innerR, startDeg);

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function ListeningClock({ hourly, selectedHour, onSelectHour }: ListeningClockProps) {
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);

  const size = 320;
  const cx = size / 2;
  const cy = size / 2;
  const innerR = 46;
  const maxR = 124;
  const labelR = 142;

  const maxMs = Math.max(1, ...hourly.map((b) => b.msPlayed));
  const activeHour = hoveredHour ?? selectedHour ?? 0;
  const activeBucket = hourly[activeHour];

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full max-w-[320px] h-auto overflow-visible"
        role="img"
        aria-label="Listening Clock 24 giờ"
      >
        <defs>
          <radialGradient id="clockSectorGrad" cx="50%" cy="50%" r="50%">
            <stop offset="25%" stopColor="var(--accent-secondary)" stopOpacity="0.85" />
            <stop offset="100%" stopColor="var(--accent-primary)" stopOpacity="1" />
          </radialGradient>
        </defs>

        {/* Concentric grid rings */}
        {[0.25, 0.5, 0.75, 1].map((step) => {
          const r = innerR + (maxR - innerR) * step;
          return (
            <circle
              key={step}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke="rgba(255,255,255,0.07)"
              strokeDasharray={step < 1 ? '3 3' : undefined}
            />
          );
        })}

        {/* Inner hole border */}
        <circle cx={cx} cy={cy} r={innerR} fill="rgba(0,0,0,0.35)" stroke="rgba(255,255,255,0.1)" />

        {/* 24 Hour Sectors */}
        {hourly.map((bucket) => {
          const centerDeg = bucket.hour * 15 - 90;
          const startDeg = centerDeg - 6.1;
          const endDeg = centerDeg + 6.1;
          const ratio = bucket.msPlayed / maxMs;
          const outerR =
            bucket.msPlayed > 0
              ? innerR + Math.max(10, ratio * (maxR - innerR))
              : innerR + 4;

          const isSelected = selectedHour === bucket.hour;
          const isHovered = hoveredHour === bucket.hour;
          const d = describeAnnularSector(cx, cy, innerR + 2, outerR, startDeg, endDeg);

          const labelPos = polarToCartesian(cx, cy, labelR, centerDeg);

          return (
            <g
              key={bucket.hour}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredHour(bucket.hour)}
              onMouseLeave={() => setHoveredHour(null)}
              onClick={() => onSelectHour(bucket.hour)}
            >
              {/* Invisible full-wedge hit area so even low-value hours are easy to click */}
              <path
                d={describeAnnularSector(cx, cy, innerR, maxR + 6, startDeg - 1, endDeg + 1)}
                fill="transparent"
              />
              <path
                d={d}
                fill={
                  bucket.msPlayed === 0
                    ? 'rgba(255,255,255,0.06)'
                    : isSelected || isHovered
                      ? 'var(--accent-primary)'
                      : 'url(#clockSectorGrad)'
                }
                fillOpacity={
                  bucket.msPlayed === 0 ? 1 : isSelected || isHovered ? 1 : 0.45 + ratio * 0.5
                }
                stroke={isSelected ? '#ffffff' : 'transparent'}
                strokeWidth={isSelected ? 1.5 : 0}
                className="transition-all duration-150"
              />
              <text
                x={labelPos.x}
                y={labelPos.y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={bucket.hour % 3 === 0 || isSelected || isHovered ? '10.5' : '8.5'}
                fontWeight={isSelected || isHovered ? '700' : bucket.hour % 3 === 0 ? '600' : '400'}
                fill={
                  isSelected || isHovered
                    ? 'var(--accent-primary)'
                    : bucket.hour % 3 === 0
                      ? '#d4d4d8'
                      : '#71717a'
                }
              >
                {String(bucket.hour).padStart(2, '0')}
              </text>
            </g>
          );
        })}

        {/* Center Readout */}
        {activeBucket && (
          <g pointerEvents="none">
            <text
              x={cx}
              y={cy - 12}
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill="#a1a1aa"
            >
              {String(activeBucket.hour).padStart(2, '0')}:00
            </text>
            <text
              x={cx}
              y={cy + 6}
              textAnchor="middle"
              fontSize="15"
              fontWeight="800"
              fill="#ffffff"
            >
              {Math.round(activeBucket.msPlayed / 60_000).toLocaleString('vi-VN')}p
            </text>
            <text
              x={cx}
              y={cy + 22}
              textAnchor="middle"
              fontSize="10"
              fontWeight="600"
              fill="var(--accent-primary)"
            >
              {activeBucket.percentOfTotal}%
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
