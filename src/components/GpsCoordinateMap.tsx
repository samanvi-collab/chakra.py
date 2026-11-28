import React, { useMemo, useState } from 'react';
import { Crosshair, ExternalLink, LocateFixed, ZoomIn, ZoomOut } from 'lucide-react';
import type { AlertState, GpsBreadcrumb, IncidentRecord, Neo6mReading } from '../types/telemetry';

interface GpsCoordinateMapProps {
  gps: Neo6mReading | null;
  trail: GpsBreadcrumb[];
  incidents: IncidentRecord[];
  geofenceRadiusM: number;
  alertState: AlertState;
  hardwareOffline: boolean;
  demoFallbackEnabled: boolean;
  demoCoords: { latitude: number; longitude: number };
}

export const GpsCoordinateMap: React.FC<GpsCoordinateMapProps> = ({
  gps,
  trail,
  incidents,
  geofenceRadiusM,
  alertState,
  hardwareOffline,
  demoFallbackEnabled,
  demoCoords,
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ x: number; y: number } | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);

  const width = 760;
  const height = 400;
  const cx = width / 2;
  const cy = height / 2;

  const hasLiveFix = Boolean(gps && gps.fix && gps.latitude !== null && gps.longitude !== null);
  const anchorLat =
    gps?.latitude ??
    trail[trail.length - 1]?.latitude ??
    (demoFallbackEnabled ? demoCoords.latitude : null);
  const anchorLng =
    gps?.longitude ??
    trail[trail.length - 1]?.longitude ??
    (demoFallbackEnabled ? demoCoords.longitude : null);

  const isUsingDemoCoords = !hasLiveFix && trail.length === 0 && demoFallbackEnabled;

  const projectedPoints = useMemo(() => {
    if (anchorLat === null || anchorLng === null || trail.length === 0) return [];
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos((anchorLat * Math.PI) / 180);
    const pxPerMeter = 0.65 * zoom;

    return trail.map((pt) => {
      const dxMeters = (pt.longitude - anchorLng) * metersPerDegLng;
      const dyMeters = (pt.latitude - anchorLat) * metersPerDegLat;
      return {
        ...pt,
        x: cx + pan.x + dxMeters * pxPerMeter,
        y: cy + pan.y - dyMeters * pxPerMeter,
      };
    });
  }, [anchorLat, anchorLng, trail, zoom, pan]);

  const projectedIncidents = useMemo(() => {
    if (anchorLat === null || anchorLng === null) return [];
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos((anchorLat * Math.PI) / 180);
    const pxPerMeter = 0.65 * zoom;

    return incidents
      .filter((inc) => inc.latitude !== null && inc.longitude !== null)
      .map((inc) => {
        const dxMeters = ((inc.longitude ?? anchorLng) - anchorLng) * metersPerDegLng;
        const dyMeters = ((inc.latitude ?? anchorLat) - anchorLat) * metersPerDegLat;
        return {
          ...inc,
          x: cx + pan.x + dxMeters * pxPerMeter,
          y: cy + pan.y - dyMeters * pxPerMeter,
        };
      });
  }, [anchorLat, anchorLng, incidents, zoom, pan]);

  const pathD = useMemo(() => {
    if (projectedPoints.length === 0) return '';
    return projectedPoints
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
  }, [projectedPoints]);

  const geofencePx = Math.max(24, Math.min(260, geofenceRadiusM * 0.35 * zoom));

  const statusColor = isUsingDemoCoords
    ? '#F59E0B'
    : alertState === 'EMERGENCY_ALERT_SENT'
    ? '#EF4444'
    : alertState === 'POSSIBLE_ACCIDENT'
    ? '#F97316'
    : alertState === 'WARNING'
    ? '#F59E0B'
    : '#10B981';

  const mapsHref =
    anchorLat !== null && anchorLng !== null
      ? `https://www.google.com/maps?q=${anchorLat.toFixed(6)},${anchorLng.toFixed(6)}`
      : null;

  const selectedIncident = projectedIncidents.find((i) => i.id === selectedPinId) ?? null;

  return (
    <div className="bg-[#0C1322] border border-slate-800 rounded-xl overflow-hidden flex flex-col">
      {/* Toolbar */}
      <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <LocateFixed className={`w-4 h-4 ${isUsingDemoCoords ? 'text-amber-400' : 'text-sky-400'}`} />
          <div>
            <div className="text-sm font-semibold text-white">
              NEO-6M Tactical Coordinate Plotter
            </div>
            <div className="text-xs font-mono text-slate-400">
              {hasLiveFix && anchorLat !== null && anchorLng !== null
                ? `LIVE GPS: ${anchorLat.toFixed(6)}° N, ${anchorLng.toFixed(6)}° E · ${gps?.satellites ?? 0} Sats`
                : isUsingDemoCoords && anchorLat !== null && anchorLng !== null
                ? `DEMONSTRATION COORDINATES (NOT LIVE GPS): ${anchorLat.toFixed(6)}°, ${anchorLng.toFixed(6)}°`
                : hardwareOffline
                ? 'Module offline — awaiting Arduino UNO USB Serial / Python Bridge'
                : 'Searching for satellite lock (No GPS Fix)'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4, Number((z + 0.35).toFixed(2))))}
            aria-label="Zoom in"
            className="p-2 bg-[#070B15] border border-slate-700/80 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.35).toFixed(2))))}
            aria-label="Zoom out"
            className="p-2 bg-[#070B15] border border-slate-700/80 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="px-3 py-2 bg-[#070B15] border border-slate-700/80 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 flex items-center gap-1.5"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Recenter</span>
          </button>
          {mapsHref && (
            <a
              href={mapsHref}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 bg-sky-500/15 border border-sky-500/30 rounded-lg text-xs font-medium text-sky-300 hover:bg-sky-500/25 flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Open Map</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {isUsingDemoCoords && (
        <div className="px-5 py-2 bg-amber-950/40 border-b border-amber-700/40 text-xs text-amber-200 font-mono">
          DEMONSTRATION MODE — Actual NEO-6M GPS signal is unavailable. Displaying clearly labeled
          demonstration coordinates only.
        </div>
      )}

      {/* Interactive Pan/Zoom Coordinate Viewport */}
      <div className="relative bg-[#060A13] select-none">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-[360px] sm:h-[400px] cursor-grab active:cursor-grabbing"
          onMouseDown={(e) => setDragging({ x: e.clientX, y: e.clientY })}
          onMouseMove={(e) => {
            if (!dragging) return;
            const dx = e.clientX - dragging.x;
            const dy = e.clientY - dragging.y;
            setDragging({ x: e.clientX, y: e.clientY });
            setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
          }}
          onMouseUp={() => setDragging(null)}
          onMouseLeave={() => setDragging(null)}
        >
          <defs>
            <pattern id="gpsGrid" width="38" height="38" patternUnits="userSpaceOnUse">
              <path
                d="M 38 0 L 0 0 0 38"
                fill="none"
                stroke="rgba(148,163,184,0.08)"
                strokeWidth="1"
              />
            </pattern>
          </defs>

          <rect width={width} height={height} fill="url(#gpsGrid)" />

          {/* Cardinal Axis Guides */}
          <line
            x1={cx + pan.x}
            y1="0"
            x2={cx + pan.x}
            y2={height}
            stroke="rgba(56,189,248,0.14)"
            strokeDasharray="4 4"
          />
          <line
            x1="0"
            y1={cy + pan.y}
            x2={width}
            y2={cy + pan.y}
            stroke="rgba(56,189,248,0.14)"
            strokeDasharray="4 4"
          />

          {/* Compass Indicator */}
          <g transform={`translate(${width - 42}, 36)`}>
            <circle cx="0" cy="0" r="18" fill="#0C1322" stroke="#334155" />
            <text
              x="0"
              y="-5"
              textAnchor="middle"
              fill="#38BDF8"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              N
            </text>
            <path d="M 0 -2 L 3 6 L 0 4 L -3 6 Z" fill="#38BDF8" />
          </g>

          {anchorLat !== null && anchorLng !== null ? (
            <>
              <circle
                cx={cx + pan.x}
                cy={cy + pan.y}
                r={geofencePx}
                fill="rgba(56,189,248,0.04)"
                stroke="rgba(56,189,248,0.35)"
                strokeDasharray="6 4"
                strokeWidth="1.2"
              />

              {pathD && (
                <path
                  d={pathD}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {projectedPoints.map((pt, i) => (
                <circle
                  key={`${pt.timestamp}-${i}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={2.5}
                  fill="#38BDF8"
                />
              ))}

              {/* Incident Location Pins */}
              {projectedIncidents.map((inc) => {
                const pinColor =
                  inc.alertState === 'EMERGENCY_ALERT_SENT'
                    ? '#EF4444'
                    : inc.alertState === 'POSSIBLE_ACCIDENT'
                    ? '#F97316'
                    : '#F59E0B';
                return (
                  <g
                    key={inc.id}
                    transform={`translate(${inc.x}, ${inc.y})`}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedPinId(inc.id === selectedPinId ? null : inc.id);
                    }}
                  >
                    <polygon
                      points="0,-10 7,3 -7,3"
                      fill={pinColor}
                      stroke="#060A13"
                      strokeWidth="1.2"
                    />
                  </g>
                );
              })}

              {/* Active Vehicle Marker */}
              <g transform={`translate(${cx + pan.x}, ${cy + pan.y})`}>
                <circle
                  cx="0"
                  cy="0"
                  r="18"
                  fill={statusColor}
                  fillOpacity="0.18"
                  stroke={statusColor}
                  strokeWidth="1.2"
                />
                <circle
                  cx="0"
                  cy="0"
                  r="6"
                  fill={statusColor}
                  stroke="#060A13"
                  strokeWidth="2"
                />
                {isUsingDemoCoords && (
                  <text
                    x="0"
                    y="32"
                    textAnchor="middle"
                    fill="#FBBF24"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    DEMO VEHICLE PIN
                  </text>
                )}
              </g>
            </>
          ) : (
            <g transform={`translate(${cx}, ${cy})`}>
              <circle cx="0" cy="0" r="48" fill="none" stroke="#334155" strokeDasharray="4 4" />
              <text
                x="0"
                y="-4"
                textAnchor="middle"
                fill="#94A3B8"
                fontSize="12"
                fontFamily="DM Sans, sans-serif"
              >
                No GPS coordinates received yet
              </text>
              <text
                x="0"
                y="16"
                textAnchor="middle"
                fill="#64748B"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                Enable Demonstration Coordinates below or connect NEO-6M
              </text>
            </g>
          )}
        </svg>

        {selectedIncident && (
          <div className="px-4 py-2.5 bg-[#0C1322] border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <span className="text-white">
              Pin {selectedIncident.id}: {selectedIncident.triggerReason}
            </span>
            <span className="text-slate-400">
              {selectedIncident.latitude?.toFixed(5)}, {selectedIncident.longitude?.toFixed(5)}
            </span>
          </div>
        )}

        <div className="px-4 py-2 border-t border-slate-800/80 bg-[#080D18] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
          <span>Geofence Radius: {geofenceRadiusM} m</span>
          <span>Incident Pins: {projectedIncidents.length}</span>
          <span>Zoom: {zoom.toFixed(2)}x · Drag canvas to pan</span>
        </div>
      </div>
    </div>
  );
};
