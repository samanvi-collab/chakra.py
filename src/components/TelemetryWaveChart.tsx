import React, { useMemo, useState } from 'react';
import type { TelemetryHistoryPoint } from '../types/telemetry';

export interface WaveSeriesConfig {
  key: keyof Pick<
    TelemetryHistoryPoint,
    'totalG' | 'ax' | 'ay' | 'az' | 'gx' | 'gy' | 'gz' | 'pitch' | 'roll' | 'vibration' | 'speedKmh'
  >;
  label: string;
  color: string;
  unit: string;
  dashed?: boolean;
}

interface TelemetryWaveChartProps {
  title: string;
  subtitle: string;
  data: TelemetryHistoryPoint[];
  series: WaveSeriesConfig[];
  yMin: number;
  yMax: number;
  thresholdLine?: { value: number; label: string; color: string };
  height?: number;
}

export const TelemetryWaveChart: React.FC<TelemetryWaveChartProps> = ({
  title,
  subtitle,
  data,
  series,
  yMin,
  yMax,
  thresholdLine,
  height = 210,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 680;
  const padLeft = 44;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 26;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const yToPx = (v: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, v));
    const ratio = (clamped - yMin) / Math.max(0.0001, yMax - yMin);
    return padTop + innerH - ratio * innerH;
  };

  const xToPx = (idx: number, count: number) => {
    if (count <= 1) return padLeft + innerW;
    return padLeft + (idx / (count - 1)) * innerW;
  };

  const paths = useMemo(() => {
    if (data.length === 0) return [];
    return series.map((s) => {
      const pts = data.map((pt, i) => {
        const x = xToPx(i, data.length);
        const y = yToPx(Number(pt[s.key]));
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      });
      return {
        ...s,
        d: pts.join(' '),
      };
    });
  }, [data, series, yMin, yMax]);

  const yTicks = useMemo(() => {
    const steps = 4;
    return Array.from({ length: steps + 1 }, (_, i) => {
      const v = yMin + ((yMax - yMin) * i) / steps;
      return { value: v, y: yToPx(v) };
    });
  }, [yMin, yMax]);

  const hoveredPoint =
    hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : data[data.length - 1] ?? null;

  return (
    <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">{title}</h3>
          <p className="text-xs text-slate-400">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5 text-slate-300">
              <span
                className="inline-block w-2.5 h-0.5"
                style={{ backgroundColor: s.color }}
              />
              <span>{s.label}:</span>
              <span className="text-white font-semibold">
                {hoveredPoint ? `${Number(hoveredPoint[s.key]).toFixed(2)}${s.unit}` : '--'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {data.length === 0 ? (
        <div
          style={{ height }}
          className="rounded-lg border border-dashed border-slate-800 bg-[#070B15] flex items-center justify-center text-xs text-slate-500 font-mono"
        >
          Awaiting live telemetry packets to plot waveform
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto cursor-crosshair select-none"
            onMouseLeave={() => setHoverIdx(null)}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / rect.width) * width;
              const clamped = Math.max(padLeft, Math.min(padLeft + innerW, relX));
              const ratio = (clamped - padLeft) / innerW;
              const idx = Math.round(ratio * (data.length - 1));
              setHoverIdx(Math.max(0, Math.min(data.length - 1, idx)));
            }}
          >
            {/* Horizontal Grid Lines */}
            {yTicks.map((t, i) => (
              <g key={i}>
                <line
                  x1={padLeft}
                  y1={t.y}
                  x2={padLeft + innerW}
                  y2={t.y}
                  stroke="rgba(148,163,184,0.12)"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 6}
                  y={t.y + 3}
                  textAnchor="end"
                  fill="#64748B"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {t.value.toFixed(1)}
                </text>
              </g>
            ))}

            {/* Optional Threshold Line */}
            {thresholdLine &&
              thresholdLine.value >= yMin &&
              thresholdLine.value <= yMax && (
                <g>
                  <line
                    x1={padLeft}
                    y1={yToPx(thresholdLine.value)}
                    x2={padLeft + innerW}
                    y2={yToPx(thresholdLine.value)}
                    stroke={thresholdLine.color}
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <text
                    x={padLeft + innerW - 4}
                    y={yToPx(thresholdLine.value) - 4}
                    textAnchor="end"
                    fill={thresholdLine.color}
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {thresholdLine.label} ({thresholdLine.value})
                  </text>
                </g>
              )}

            {/* Series Paths */}
            {paths.map((p) => (
              <path
                key={p.key}
                d={p.d}
                fill="none"
                stroke={p.color}
                strokeWidth="1.8"
                strokeDasharray={p.dashed ? '4 3' : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}

            {/* Crosshair Cursor */}
            {hoverIdx !== null && data[hoverIdx] && (
              <line
                x1={xToPx(hoverIdx, data.length)}
                y1={padTop}
                x2={xToPx(hoverIdx, data.length)}
                y2={padTop + innerH}
                stroke="#38BDF8"
                strokeOpacity="0.5"
                strokeWidth="1"
              />
            )}

            {/* Time Axis Labels */}
            <text
              x={padLeft}
              y={height - 6}
              fill="#64748B"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              {data[0]?.timestamp.slice(11, 19)}
            </text>
            <text
              x={padLeft + innerW}
              y={height - 6}
              textAnchor="end"
              fill="#64748B"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              {hoveredPoint?.timestamp.slice(11, 19)}
            </text>
          </svg>
        </div>
      )}
    </div>
  );
};
