import React from 'react';
import { Activity, Clock, FlaskConical, MapPin, Radio, ShieldAlert, Square, WifiOff } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import { TelemetryWaveChart } from '../components/TelemetryWaveChart';

export const LiveMonitoringPage: React.FC = () => {
  const {
    snapshot,
    simRunning,
    setBenchModalOpen,
    stopBenchSimulation,
  } = useSafeRoute();

  if (!snapshot) return null;

  const {
    connectionStatus,
    hardwareConnectionLabel,
    demoModeActive,
    gpsAvailable,
    lastTelemetryAt,
    latestAnalysis,
    currentTelemetry,
    telemetryHistory,
    thresholds,
  } = snapshot;

  const isOffline = connectionStatus === 'DISCONNECTED';
  const mpu = currentTelemetry?.mpu6050 ?? null;
  const sw = currentTelemetry?.sw420 ?? null;
  const gps = currentTelemetry?.gps ?? null;

  const connLabelText =
    hardwareConnectionLabel === 'DEVICE_ONLINE'
      ? 'DEVICE ONLINE'
      : hardwareConnectionLabel === 'DEVICE_OFFLINE'
      ? 'DEVICE OFFLINE'
      : 'WAITING FOR DATA';

  return (
    <div className="space-y-6">
      {/* Stream Status Header */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {isOffline ? (
            <WifiOff className="w-5 h-5 text-slate-400 mt-0.5 shrink-0" />
          ) : (
            <Radio className={`w-5 h-5 mt-0.5 shrink-0 ${demoModeActive ? 'text-amber-400' : 'text-emerald-400'}`} />
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-white">
                {connectionStatus === 'CONNECTED'
                  ? 'Live ESP32 Hardware Telemetry Stream'
                  : demoModeActive
                  ? 'DEMONSTRATION MODE — Simulated Telemetry Stream'
                  : 'Waiting for Hardware Telemetry'}
              </h2>
              <span
                className={`text-xs font-mono font-semibold ${
                  hardwareConnectionLabel === 'DEVICE_ONLINE'
                    ? 'text-emerald-400'
                    : hardwareConnectionLabel === 'DEVICE_OFFLINE'
                    ? 'text-red-400'
                    : 'text-slate-400'
                }`}
              >
                [{connLabelText}]
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {isOffline
                ? 'Connect an ESP32 node to POST /api/hardware/telemetry or launch Demonstration Mode to test real-time waveforms.'
                : `Receiving multi-sensor frames from ${currentTelemetry?.deviceId ?? 'SAFEROUTE_001'} · Source: ${
                    demoModeActive ? 'DEMO SIMULATION' : 'ESP32 HARDWARE'
                  } · Samples: ${telemetryHistory.length}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {(simRunning || demoModeActive) && (
            <button
              type="button"
              onClick={stopBenchSimulation}
              className="px-3.5 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 rounded-lg flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop Demo</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setBenchModalOpen(true)}
            className="px-4 py-2 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Demo Mode</span>
          </button>
        </div>
      </div>

      {/* Explicit Required Live Readout Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Acceleration Values */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Acceleration (MPU6050)</span>
            <Activity className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white">
            {mpu ? `${mpu.totalG.toFixed(3)} g` : '--'}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {mpu
              ? `Ax: ${mpu.ax.toFixed(3)} · Ay: ${mpu.ay.toFixed(3)} · Az: ${mpu.az.toFixed(3)}`
              : 'Awaiting accelerationX / Y / Z'}
          </div>
        </div>

        {/* Gyroscope Values */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Gyroscope Rate (MPU6050)</span>
            <Activity className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white">
            {mpu
              ? `${Math.max(Math.abs(mpu.gx), Math.abs(mpu.gy), Math.abs(mpu.gz)).toFixed(1)} °/s peak`
              : '--'}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {mpu
              ? `Gx: ${mpu.gx.toFixed(1)} · Gy: ${mpu.gy.toFixed(1)} · Gz: ${mpu.gz.toFixed(1)} °/s`
              : 'Awaiting gyroscopeX / Y / Z'}
          </div>
        </div>

        {/* Vibration Sensor State */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Vibration Sensor (SW-420)</span>
            <ShieldAlert className={`w-4 h-4 ${sw?.triggered ? 'text-red-400' : 'text-amber-400'}`} />
          </div>
          <div
            className={`text-lg font-bold font-mono ${
              sw ? (sw.triggered ? 'text-red-400' : 'text-emerald-400') : 'text-slate-400'
            }`}
          >
            {sw ? (sw.triggered ? 'VIBRATION DETECTED' : 'NO VIBRATION') : 'WAITING FOR DATA'}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {sw ? `Intensity: ${Math.round(sw.intensity)}% · Pulses: ${sw.pulseCount}` : 'SW-420 digital pin idle'}
          </div>
        </div>

        {/* GPS Coordinates & Availability */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>GPS Coordinates (NEO-6M)</span>
            <MapPin className="w-4 h-4 text-sky-400" />
          </div>
          <div
            className={`text-sm font-bold font-mono ${
              gpsAvailable
                ? demoModeActive
                  ? 'text-amber-400'
                  : 'text-emerald-400'
                : 'text-slate-400'
            }`}
          >
            {gpsAvailable && gps && gps.latitude !== null && gps.longitude !== null
              ? `${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)}`
              : 'GPS UNAVAILABLE'}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {gpsAvailable
              ? demoModeActive
                ? 'GPS AVAILABLE (DEMO SIMULATED)'
                : `GPS AVAILABLE · ${gps?.satellites ?? 0} sats · ${gps?.speedKmh.toFixed(1) ?? '0.0'} km/h`
              : 'No valid NEO-6M satellite fix'}
          </div>
        </div>

        {/* Device Connection & Last Timestamp */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Device Connection &amp; Timestamp</span>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <div
            className={`text-sm font-bold font-mono ${
              hardwareConnectionLabel === 'DEVICE_ONLINE'
                ? 'text-emerald-400'
                : hardwareConnectionLabel === 'DEVICE_OFFLINE'
                ? 'text-red-400'
                : 'text-slate-300'
            }`}
          >
            {connLabelText}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            Last packet: {lastTelemetryAt ? new Date(lastTelemetryAt).toLocaleString() : 'Never received'}
          </div>
        </div>

        {/* Current Detection Classification */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Current Classification</span>
            <ShieldAlert className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-sm font-bold font-mono text-white">
            {latestAnalysis ? latestAnalysis.label : 'Normal movement (Idle)'}
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            {latestAnalysis
              ? latestAnalysis.explanation
              : 'Multi-sensor classifier ready for incoming telemetry.'}
          </div>
        </div>
      </div>

      {/* Multi-Channel Real-Time Waveforms */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <TelemetryWaveChart
          title="MPU6050 Resultant G-Force"
          subtitle="Composite linear impact magnitude √(Ax² + Ay² + Az²)"
          data={telemetryHistory}
          yMin={0}
          yMax={6}
          thresholdLine={{
            value: thresholds.accidentGForce,
            label: 'Impact Threshold',
            color: '#EF4444',
          }}
          series={[
            { key: 'totalG', label: 'Total G', color: '#38BDF8', unit: 'g' },
          ]}
        />

        <TelemetryWaveChart
          title="MPU6050 3-Axis Gyroscope Angular Rate"
          subtitle="Rotational velocity along Gx (roll), Gy (pitch), and Gz (yaw) axes"
          data={telemetryHistory}
          yMin={-250}
          yMax={250}
          thresholdLine={{
            value: thresholds.gyroRateThresholdDegS,
            label: 'Gyro Alert Limit',
            color: '#F97316',
          }}
          series={[
            { key: 'gx', label: 'Gx', color: '#38BDF8', unit: '°/s' },
            { key: 'gy', label: 'Gy', color: '#10B981', unit: '°/s' },
            { key: 'gz', label: 'Gz', color: '#F59E0B', unit: '°/s' },
          ]}
        />

        <TelemetryWaveChart
          title="MPU6050 3-Axis Acceleration Vectors"
          subtitle="Longitudinal (Ax), Lateral (Ay), and Vertical (Az) channels"
          data={telemetryHistory}
          yMin={-4}
          yMax={4}
          series={[
            { key: 'ax', label: 'Ax', color: '#38BDF8', unit: 'g' },
            { key: 'ay', label: 'Ay', color: '#10B981', unit: 'g' },
            { key: 'az', label: 'Az', color: '#A78BFA', unit: 'g' },
          ]}
        />

        <TelemetryWaveChart
          title="SW-420 Shock &amp; Chassis Orientation"
          subtitle="Vibration intensity (%) and IMU Pitch/Roll tilt tracking"
          data={telemetryHistory}
          yMin={-90}
          yMax={100}
          thresholdLine={{
            value: thresholds.vibrationImpactThreshold,
            label: 'SW-420 Shock Trigger',
            color: '#F59E0B',
          }}
          series={[
            { key: 'vibration', label: 'Vibration', color: '#F59E0B', unit: '%' },
            { key: 'pitch', label: 'Pitch', color: '#10B981', unit: '°' },
            { key: 'roll', label: 'Roll', color: '#EF4444', unit: '°' },
          ]}
        />
      </div>
    </div>
  );
};
