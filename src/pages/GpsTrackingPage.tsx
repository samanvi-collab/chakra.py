import React, { useState } from 'react';
import { Check, Compass, Copy, MapPin, Navigation, Satellite } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import { GpsCoordinateMap } from '../components/GpsCoordinateMap';

const DEMO_COORDINATES = {
  latitude: 12.971598,
  longitude: 77.594566,
  label: 'Demonstration Test Corridor (Fallback)',
};

export const GpsTrackingPage: React.FC = () => {
  const { snapshot } = useSafeRoute();
  const [copied, setCopied] = useState(false);
  const [demoFallbackEnabled, setDemoFallbackEnabled] = useState(false);

  if (!snapshot) return null;

  const {
    currentTelemetry,
    gpsTrail,
    incidents,
    settings,
    alertState,
    connectionStatus,
    lastTelemetryAt,
  } = snapshot;

  const gps = currentTelemetry?.gps ?? null;
  const isOffline = connectionStatus === 'DISCONNECTED';
  const hasLiveGps = Boolean(gps && gps.fix && gps.latitude !== null && gps.longitude !== null);

  const displayLat =
    hasLiveGps && gps && gps.latitude !== null
      ? gps.latitude
      : demoFallbackEnabled
      ? DEMO_COORDINATES.latitude
      : null;

  const displayLng =
    hasLiveGps && gps && gps.longitude !== null
      ? gps.longitude
      : demoFallbackEnabled
      ? DEMO_COORDINATES.longitude
      : null;

  const isDemoMode = !hasLiveGps && demoFallbackEnabled;

  const handleCopyCoords = () => {
    if (displayLat !== null && displayLng !== null) {
      navigator.clipboard.writeText(`${displayLat.toFixed(6)}, ${displayLng.toFixed(6)}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const incidentsWithLocation = incidents.filter(
    (inc) => inc.latitude !== null && inc.longitude !== null
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8">
          <GpsCoordinateMap
            gps={gps}
            trail={gpsTrail}
            incidents={incidents}
            geofenceRadiusM={settings.geofenceRadiusM}
            alertState={alertState}
            hardwareOffline={isOffline}
            demoFallbackEnabled={demoFallbackEnabled}
            demoCoords={DEMO_COORDINATES}
          />
        </div>

        {/* NEO-6M Satellite & Location Status Sidebar */}
        <div className="xl:col-span-4 bg-[#0C1322] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800/80">
              <div className="flex items-center gap-2">
                <Satellite className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-white">NEO-6M GPS Status</h3>
              </div>
              <span
                className={`text-xs font-mono font-semibold ${
                  hasLiveGps
                    ? currentTelemetry?.source === 'arduino'
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                    : 'text-slate-400'
                }`}
              >
                {hasLiveGps
                  ? currentTelemetry?.source === 'arduino'
                    ? `GPS AVAILABLE (${gps?.fixType.replace('_', ' ')})`
                    : `GPS AVAILABLE (DEMO SIMULATED)`
                  : 'GPS UNAVAILABLE'}
              </span>
            </div>

            {!hasLiveGps && (
              <div className="p-3 rounded-lg bg-amber-950/30 border border-amber-700/40 space-y-2">
                <div className="text-xs font-medium text-amber-200">
                  Actual NEO-6M GPS data is currently unavailable
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={demoFallbackEnabled}
                    onChange={(e) => setDemoFallbackEnabled(e.target.checked)}
                    className="accent-amber-400"
                  />
                  <span>Show clearly labeled demonstration coordinates</span>
                </label>
              </div>
            )}

            <div className="divide-y divide-slate-800/80 text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">
                  Latitude {isDemoMode ? '(Demo)' : ''}
                </span>
                <span className="font-mono text-white font-semibold">
                  {displayLat !== null ? `${displayLat.toFixed(6)}°` : '--'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">
                  Longitude {isDemoMode ? '(Demo)' : ''}
                </span>
                <span className="font-mono text-white font-semibold">
                  {displayLng !== null ? `${displayLng.toFixed(6)}°` : '--'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Last Location Update</span>
                <span className="font-mono text-slate-200">
                  {lastTelemetryAt
                    ? new Date(lastTelemetryAt).toLocaleTimeString()
                    : 'Never received'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Ground Speed</span>
                <span className="font-mono text-white font-semibold">
                  {hasLiveGps && gps ? `${gps.speedKmh.toFixed(1)} km/h` : '--'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Heading / Course</span>
                <span className="font-mono text-white font-semibold flex items-center gap-1">
                  <Compass className="w-3.5 h-3.5 text-slate-500" />
                  {hasLiveGps && gps ? `${gps.courseDeg.toFixed(0)}°` : '--'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Satellites / HDOP</span>
                <span className="font-mono text-white font-semibold">
                  {gps ? `${gps.satellites} sats · ${gps.hdop.toFixed(2)}` : '0 sats · Offline'}
                </span>
              </div>
            </div>

            <div className="p-3 bg-[#070B15] border border-slate-800 rounded-lg space-y-1.5">
              <div className="text-[11px] font-mono text-slate-400">Latest UART NMEA Frame</div>
              <div className="text-[11px] font-mono text-sky-300 break-all leading-relaxed">
                {gps?.nmeaSample ?? '$GPGGA,,,,,,0,00,99.99,,,,,,*48'}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={displayLat === null}
            onClick={handleCopyCoords}
            className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>
              {copied
                ? 'Coordinates Copied'
                : isDemoMode
                ? 'Copy Demonstration Coordinates'
                : 'Copy Responder Coordinates'}
            </span>
          </button>
        </div>
      </div>

      {/* Location Associated with Every Incident */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800/80">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-white">
              Locations Associated With Incidents
            </h3>
          </div>
          <span className="text-xs font-mono text-slate-400">
            {incidentsWithLocation.length} geo-tagged of {incidents.length} total
          </span>
        </div>

        {incidents.length === 0 ? (
          <p className="py-6 text-xs text-slate-500 text-center">
            No incidents logged yet. Every incident records its GPS coordinates and source here.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-400 border-b border-slate-800/80 font-mono">
                <tr>
                  <th className="py-2 pr-4 font-medium">Incident ID</th>
                  <th className="py-2 pr-4 font-medium">Timestamp</th>
                  <th className="py-2 pr-4 font-medium">Classification</th>
                  <th className="py-2 pr-4 font-medium">Latitude / Longitude</th>
                  <th className="py-2 font-medium">Coordinate Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {incidents.slice(0, 10).map((inc) => (
                  <tr key={inc.id} className="text-slate-300">
                    <td className="py-2.5 pr-4 text-white">{inc.id}</td>
                    <td className="py-2.5 pr-4">{new Date(inc.timestamp).toLocaleString()}</td>
                    <td className="py-2.5 pr-4">{inc.classification.replace(/_/g, ' ')}</td>
                    <td className="py-2.5 pr-4">
                      {inc.latitude !== null && inc.longitude !== null
                        ? `${inc.latitude.toFixed(6)}, ${inc.longitude.toFixed(6)}`
                        : 'Unavailable'}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={
                          inc.gpsSource === 'LIVE_NEO6M'
                            ? 'text-emerald-400'
                            : inc.gpsSource === 'SIMULATED_DEMO'
                            ? 'text-amber-400'
                            : 'text-slate-500'
                        }
                      >
                        {inc.gpsSource === 'LIVE_NEO6M'
                          ? 'Live NEO-6M GPS'
                          : inc.gpsSource === 'SIMULATED_DEMO'
                          ? 'Simulated (Demo Mode)'
                          : 'GPS Unavailable'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Breadcrumb Coordinate Log */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5">
        <div className="flex items-center gap-2 pb-3 border-b border-slate-800/80">
          <Navigation className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-white">Breadcrumb Coordinate Log</h3>
        </div>

        {gpsTrail.length === 0 ? (
          <p className="py-6 text-xs text-slate-500 text-center">
            No live GPS breadcrumbs captured yet. Coordinate trail populates once telemetry packets arrive.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-400 border-b border-slate-800/80 font-mono">
                <tr>
                  <th className="py-2 pr-4 font-medium">Timestamp</th>
                  <th className="py-2 pr-4 font-medium">Latitude</th>
                  <th className="py-2 pr-4 font-medium">Longitude</th>
                  <th className="py-2 pr-4 font-medium">Speed</th>
                  <th className="py-2 font-medium">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {gpsTrail
                  .slice(-8)
                  .reverse()
                  .map((pt, i) => (
                    <tr key={`${pt.timestamp}-${i}`} className="text-slate-300">
                      <td className="py-2 pr-4">{new Date(pt.timestamp).toLocaleTimeString()}</td>
                      <td className="py-2 pr-4">{pt.latitude.toFixed(6)}</td>
                      <td className="py-2 pr-4">{pt.longitude.toFixed(6)}</td>
                      <td className="py-2 pr-4">{pt.speedKmh.toFixed(1)} km/h</td>
                      <td className="py-2">{pt.alertState.replace(/_/g, ' ')}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
