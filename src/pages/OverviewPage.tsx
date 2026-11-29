import React from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  FlaskConical,
  History,
  MapPin,
  PhoneCall,
  ShieldAlert,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import { VehicleMonitorStage } from '../components/VehicleMonitorStage';

export const OverviewPage: React.FC = () => {
  const {
    snapshot,
    loadError,
    setActiveSection,
    setSosModalOpen,
    setBenchModalOpen,
  } = useSafeRoute();

  if (!snapshot) {
    return (
      <div className="space-y-6">
        {loadError && (
          <div className="p-4 rounded-xl bg-red-950/40 border border-red-500/40 text-xs text-red-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{loadError}</span>
          </div>
        )}
        <div className="space-y-6 animate-pulse">
          <div className="h-24 rounded-xl bg-[#0C1322] border border-slate-800" />
          <div className="h-96 rounded-xl bg-[#0C1322] border border-slate-800" />
        </div>
      </div>
    );
  }

  const {
    connectionStatus,
    hardwareConnectionLabel,
    demoModeActive,
    activeDataSource,
    alertState,
    workflowStatus,
    gpsAvailable,
    currentTelemetry,
    device,
    incidents,
    stats,
    lastHardwareTelemetryAt,
  } = snapshot;

  const isOffline = connectionStatus === 'DISCONNECTED';
  const mpu = currentTelemetry?.mpu6050;
  const sw = currentTelemetry?.sw420;
  const gps = currentTelemetry?.gps;
  const io = currentTelemetry?.io;

  const connText =
    hardwareConnectionLabel === 'DEVICE_ONLINE'
      ? 'CONNECTED'
      : hardwareConnectionLabel === 'DEVICE_OFFLINE'
      ? 'DISCONNECTED'
      : 'WAITING FOR DATA';

  const connSub =
    hardwareConnectionLabel === 'DEVICE_ONLINE'
      ? `USB Bridge packet ${lastHardwareTelemetryAt ? new Date(lastHardwareTelemetryAt).toLocaleTimeString() : 'just now'}`
      : hardwareConnectionLabel === 'DEVICE_OFFLINE'
      ? `Arduino UNO / Bridge timed out (${lastHardwareTelemetryAt ? new Date(lastHardwareTelemetryAt).toLocaleTimeString() : 'offline'})`
      : 'No Live Hardware Data — awaiting Arduino UNO USB Serial';

  const WORKFLOW_LABELS: Record<string, string> = {
    NORMAL: 'Normal',
    ROAD_DISTURBANCE: 'Road Disturbance',
    SUSPICIOUS_MOVEMENT: 'Suspicious Movement',
    POSSIBLE_ACCIDENT: 'Possible Accident',
    WARNING_COUNTDOWN: 'Warning Countdown',
    ACCIDENT_CONFIRMED: 'Accident Confirmed',
    WARNING_CANCELLED: 'Warning Cancelled',
    MANUAL_SOS: 'Manual SOS',
  };

  return (
    <div className="space-y-6">
      {!snapshot.databaseConnected && (
        <div className="p-3.5 rounded-xl bg-red-950/45 border border-red-500/50 text-xs text-red-200 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>
            <strong>Persistent Database Not Connected ({snapshot.storageMode.replace(/_/g, ' ')}):</strong>{' '}
            {snapshot.databaseError ||
              'Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your environment variables so telemetry, alerts, and user accounts persist.'}
          </span>
        </div>
      )}

      {loadError && (
        <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-500/40 text-xs text-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>Backend sync warning: {loadError}</span>
        </div>
      )}

      {currentTelemetry?.mpu6050?.mpuReady === false && (
        <div className="p-3.5 rounded-xl bg-red-950/50 border border-red-500/60 flex items-center gap-2.5 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>
            <strong>MPU6050 IMU WARNING:</strong> Hardware reported{' '}
            <code className="font-mono">mpuReady: false</code>. Check I2C wiring (Pins A4/A5) on Arduino UNO.
          </span>
        </div>
      )}

      {demoModeActive && (
        <div className="p-3.5 rounded-xl bg-amber-950/35 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-200">
            <FlaskConical className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>DEMONSTRATION MODE ACTIVE:</strong> Displayed sensor readings are simulated
              test packets and do not indicate physical Arduino UNO hardware connectivity ({connText}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setBenchModalOpen(true)}
            className="px-3 py-1.5 text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 rounded-lg shrink-0"
          >
            Manage Demo Mode
          </button>
        </div>
      )}

      {/* KPI Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Hardware Connection Status */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Hardware Connection</span>
            {hardwareConnectionLabel === 'DEVICE_ONLINE' ? (
              <Wifi className="w-4 h-4 text-emerald-400" />
            ) : (
              <WifiOff className="w-4 h-4 text-slate-500" />
            )}
          </div>
          <div
            className={`mt-2 text-base font-bold font-mono ${
              hardwareConnectionLabel === 'DEVICE_ONLINE'
                ? 'text-emerald-400'
                : hardwareConnectionLabel === 'DEVICE_OFFLINE'
                ? 'text-red-400'
                : 'text-slate-300'
            }`}
          >
            {connText}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 truncate">{connSub}</div>
        </div>

        {/* Live Detection Status */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Accident Workflow</span>
            <ShieldAlert className="w-4 h-4 text-sky-400" />
          </div>
          <div
            className={`mt-2 text-base font-bold font-mono truncate ${
              alertState === 'EMERGENCY_ALERT_SENT'
                ? 'text-red-400'
                : alertState === 'POSSIBLE_ACCIDENT'
                ? 'text-orange-400'
                : alertState === 'WARNING'
                ? 'text-amber-400'
                : workflowStatus === 'WARNING_CANCELLED'
                ? 'text-sky-400'
                : 'text-emerald-400'
            }`}
          >
            {WORKFLOW_LABELS[workflowStatus] ?? alertState.replace(/_/g, ' ')}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Source: {activeDataSource === 'ARDUINO_HARDWARE' ? 'ARDUINO UNO' : activeDataSource.replace(/_/g, ' ')}
          </div>
        </div>

        {/* GPS Availability */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>GPS Availability</span>
            <MapPin className="w-4 h-4 text-sky-400" />
          </div>
          <div
            className={`mt-2 text-base font-bold font-mono ${
              gpsAvailable
                ? demoModeActive
                  ? 'text-amber-400'
                  : 'text-emerald-400'
                : 'text-slate-300'
            }`}
          >
            {gpsAvailable ? 'GPS AVAILABLE' : 'No GPS fix'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono truncate">
            {gpsAvailable && gps && gps.latitude !== null && gps.longitude !== null
              ? `${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)} (${
                  demoModeActive ? 'DEMO' : `${gps.satellites} sats`
                })`
              : 'NEO-6M awaiting fix'}
          </div>
        </div>

        {/* Incidents Detected */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Incidents Detected</span>
            <History className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 text-lg font-bold font-mono text-white">
            {stats.totalIncidents}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {stats.criticalAlertsSent} dispatched · {stats.cancelledFalseAlerts} cancelled
          </div>
        </div>

        {/* Emergency Contacts Availability */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Contacts Ready</span>
            <Users className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-lg font-bold font-mono text-white">
            {stats.activeContactsCount} Active
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {stats.verifiedContactsCount} verified responders
          </div>
        </div>
      </div>

      {/* Central Vehicle Illustration & Live Monitoring Section */}
      <VehicleMonitorStage />

      {/* Current Sensor Readings + Vehicle Node Status + Recent Incident Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Current Sensor Readings */}
        <div className="lg:col-span-7 bg-[#0C1322] border border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800/80">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-white">
                Current Hardware Sensor Readings
              </h3>
              {currentTelemetry?.source === 'arduino' && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold ${
                    currentTelemetry.testMode
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                  }`}
                >
                  {currentTelemetry.testMode ? 'TEST' : 'LIVE'}
                </span>
              )}
              {demoModeActive && (
                <span className="text-[11px] font-mono text-amber-400">(DEMO SIMULATED)</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('live-monitoring')}
              className="text-xs text-sky-400 hover:text-sky-300 font-medium"
            >
              Full Telemetry
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div className="p-3.5 rounded-lg bg-[#070B15] border border-slate-800/80">
              <div className="text-[11px] text-slate-400">MPU6050 Total G</div>
              <div className="mt-1 text-xl font-bold font-mono text-white">
                {mpu ? `${mpu.totalG.toFixed(2)} g` : '--'}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500">
                {mpu ? `X:${mpu.ax.toFixed(2)} Y:${mpu.ay.toFixed(2)} Z:${mpu.az.toFixed(2)}` : 'No reading'}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#070B15] border border-slate-800/80">
              <div className="text-[11px] text-slate-400">Orientation (Pitch / Roll)</div>
              <div className="mt-1 text-xl font-bold font-mono text-white">
                {mpu ? `${mpu.pitch.toFixed(1)}° / ${mpu.roll.toFixed(1)}°` : '--'}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500">
                {mpu ? `Gyro ${mpu.gx.toFixed(0)}/${mpu.gy.toFixed(0)}/${mpu.gz.toFixed(0)}°/s` : 'Awaiting IMU'}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#070B15] border border-slate-800/80">
              <div className="text-[11px] text-slate-400">SW-420 Vibration</div>
              <div
                className={`mt-1 text-xl font-bold font-mono ${
                  sw?.triggered ? 'text-red-400' : 'text-white'
                }`}
              >
                {sw ? `${Math.round(sw.intensity)}%` : '--'}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500">
                {sw ? (sw.triggered ? 'Impact Triggered' : `${sw.pulseCount} pulses`) : 'No reading'}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#070B15] border border-slate-800/80">
              <div className="text-[11px] text-slate-400">NEO-6M Velocity</div>
              <div className="mt-1 text-xl font-bold font-mono text-white">
                {gps && gps.fix ? `${gps.speedKmh.toFixed(1)} km/h` : '--'}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500">
                {gps && gps.fix ? `Alt ${gps.altitudeM.toFixed(0)}m · HDOP ${gps.hdop.toFixed(1)}` : 'GPS UNAVAILABLE'}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#070B15] border border-slate-800/80">
              <div className="text-[11px] text-slate-400">Arduino UNO &amp; Python Bridge</div>
              <div className="mt-1 text-base font-bold font-mono text-white truncate">
                {io ? `${io.serialPort} · ${io.baudRate} bps` : 'Disconnected'}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 truncate">
                {io ? io.bridgeName : 'No Live Hardware Data'}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#070B15] border border-slate-800/80">
              <div className="text-[11px] text-slate-400">Buzzer / Push Button</div>
              <div className="mt-1 text-base font-bold font-mono text-white">
                {io ? (io.buzzerActive ? 'BUZZER ON' : 'Standby') : 'Offline'}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500">
                {io
                  ? io.pushButtonPressed
                    ? 'Button Pressed'
                    : 'Button Released'
                  : 'Pins D7/D8 awaiting Arduino UNO'}
              </div>
            </div>
          </div>

          {/* Vehicle / Device Status Bar */}
          <div className="mt-4 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <Cpu className="w-4 h-4 text-sky-400" />
              <span className="font-medium">{device.name}</span>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-slate-400">{device.id}</span>
            </div>
            <div className="flex items-center gap-3">
              {isOffline && (
                <button
                  type="button"
                  onClick={() => setBenchModalOpen(true)}
                  className="text-amber-400 hover:text-amber-300 font-medium"
                >
                  Open Demo Mode
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveSection('device-management')}
                className="text-sky-400 hover:text-sky-300 font-medium"
              >
                Hardware Setup →
              </button>
            </div>
          </div>
        </div>

        {/* Recent Incident Activity & Quick SOS */}
        <div className="lg:col-span-5 bg-[#0C1322] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between pb-4 border-b border-slate-800/80">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-white">Recent Incident Activity</h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('incident-history')}
                className="text-xs text-sky-400 hover:text-sky-300 font-medium"
              >
                View All
              </button>
            </div>

            {incidents.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm text-slate-300 font-medium">No incidents recorded</p>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                  Real Arduino UNO impact alerts, warnings, or manual SOS dispatches will appear
                  here with full sensor telemetry.
                </p>
              </div>
            ) : (
              <div className="mt-3 divide-y divide-slate-800/70">
                {incidents.slice(0, 4).map((inc) => (
                  <div key={inc.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span
                          className={
                            inc.alertState === 'EMERGENCY_ALERT_SENT'
                              ? 'text-red-400 font-semibold'
                              : inc.alertState === 'POSSIBLE_ACCIDENT'
                              ? 'text-orange-400 font-semibold'
                              : 'text-amber-400 font-semibold'
                          }
                        >
                          {inc.alertState.replace(/_/g, ' ')}
                        </span>
                        <span
                          className={
                            inc.dataSource === 'ARDUINO_HARDWARE'
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }
                        >
                          [{inc.dataSource === 'ARDUINO_HARDWARE' ? 'ARDUINO' : 'DEMO'}]
                        </span>
                        {inc.testMode ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold">
                            TEST
                          </span>
                        ) : (
                          inc.dataSource === 'ARDUINO_HARDWARE' && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 font-bold">
                              LIVE
                            </span>
                          )
                        )}
                        <span className="text-slate-500">
                          {new Date(inc.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-xs text-slate-200 mt-1 truncate">
                        {inc.triggerReason}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                        Peak {inc.peakGForce.toFixed(2)}g · Tilt {inc.tiltAngleDeg.toFixed(1)}° ·{' '}
                        {inc.resolution.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Prominent Emergency SOS Action */}
          <div className="pt-4 border-t border-slate-800/80 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-white">Manual SOS Dispatch</div>
              <div className="text-[11px] text-slate-400">
                Immediately notify {stats.activeContactsCount} active responder(s)
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSosModalOpen(true)}
              disabled={alertState === 'EMERGENCY_ALERT_SENT'}
              className="px-4 py-2.5 text-xs font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <PhoneCall className="w-4 h-4" />
              <span>Trigger SOS</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
