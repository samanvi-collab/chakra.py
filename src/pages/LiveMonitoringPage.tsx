import React from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  FlaskConical,
  MapPin,
  Radio,
  ShieldAlert,
  Square,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import { TelemetryWaveChart } from '../components/TelemetryWaveChart';
import type { WorkflowStatus } from '../types/telemetry';

const WORKFLOW_LABELS: Record<WorkflowStatus, string> = {
  NORMAL: 'Normal',
  ROAD_DISTURBANCE: 'Road Disturbance',
  SUSPICIOUS_MOVEMENT: 'Suspicious Movement',
  POSSIBLE_ACCIDENT: 'Possible Accident',
  WARNING_COUNTDOWN: 'Warning Countdown',
  ACCIDENT_CONFIRMED: 'Accident Confirmed',
  WARNING_CANCELLED: 'Warning Cancelled',
  MANUAL_SOS: 'Manual SOS',
};

export const LiveMonitoringPage: React.FC = () => {
  const {
    snapshot,
    simRunning,
    setBenchModalOpen,
    stopBenchSimulation,
    setActiveSection,
  } = useSafeRoute();

  if (!snapshot) return null;

  const {
    connectionStatus,
    hardwareConnectionLabel,
    demoModeActive,
    gpsAvailable,
    lastTelemetryAt,
    latestAnalysis,
    workflowStatus,
    activeCountdown,
    currentTelemetry,
    telemetryHistory,
    thresholds,
  } = snapshot;

  const isOffline = connectionStatus === 'DISCONNECTED';
  const mpu = currentTelemetry?.mpu6050 ?? null;
  const sw = currentTelemetry?.sw420 ?? null;
  const gps = currentTelemetry?.gps ?? null;
  const io = currentTelemetry?.io ?? null;

  const connLabelText =
    hardwareConnectionLabel === 'DEVICE_ONLINE'
      ? 'CONNECTED'
      : hardwareConnectionLabel === 'DEVICE_OFFLINE'
      ? 'DISCONNECTED'
      : 'WAITING FOR DATA';

  const workflowLabel = WORKFLOW_LABELS[workflowStatus] ?? 'Normal';
  const workflowColor =
    workflowStatus === 'ACCIDENT_CONFIRMED' || workflowStatus === 'MANUAL_SOS'
      ? 'text-red-400'
      : workflowStatus === 'POSSIBLE_ACCIDENT' || workflowStatus === 'WARNING_COUNTDOWN'
      ? 'text-orange-400'
      : workflowStatus === 'SUSPICIOUS_MOVEMENT' || workflowStatus === 'ROAD_DISTURBANCE'
      ? 'text-amber-400'
      : workflowStatus === 'WARNING_CANCELLED'
      ? 'text-sky-400'
      : 'text-emerald-400';

  const tiltMax = mpu ? Math.max(Math.abs(mpu.pitch), Math.abs(mpu.roll)) : null;

  return (
    <div className="space-y-6">
      {mpu?.mpuReady === false && (
        <div className="p-3.5 rounded-xl bg-red-950/50 border border-red-500/60 flex items-center gap-2.5 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>
            <strong>MPU6050 Sensor Warning:</strong> Arduino reported{' '}
            <code className="font-mono">mpuReady: false</code>. Verify I2C connection on pins A4/A5.
          </span>
        </div>
      )}

      {/* Stream Status Header */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {isOffline ? (
            <WifiOff className="w-5 h-5 text-slate-400 mt-0.5 shrink-0" />
          ) : (
            <Radio
              className={`w-5 h-5 mt-0.5 shrink-0 ${
                demoModeActive ? 'text-amber-400' : 'text-emerald-400'
              }`}
            />
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-white">
                {connectionStatus === 'CONNECTED'
                  ? 'Live Arduino UNO Telemetry Stream (USB Serial → Python Bridge)'
                  : demoModeActive
                  ? 'DEMONSTRATION MODE — Simulated Telemetry Stream'
                  : 'Device Disconnected — No Live Hardware Data'}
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
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {isOffline
                ? 'Connect your Arduino UNO R3 via USB cable and start the Laptop Python Bridge (saferoute_bridge.py) or open Demo Mode.'
                : `Receiving multi-sensor frames from ${currentTelemetry?.deviceId ?? 'SAFEROUTE_001'} · Source: ${
                    demoModeActive
                      ? 'DEMO SIMULATION'
                      : `ARDUINO UNO (${io?.serialPort ?? 'USB_SERIAL'} → ${io?.bridgeName ?? 'PYTHON_BRIDGE'})`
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

      {/* Explicit Required Live Readout Grid (MPU6050, SW-420, NEO-6M GPS, Workflow & Buzzer) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* MPU6050 Acceleration Magnitude & 3-Axis */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>MPU6050 Acceleration Magnitude</span>
            <Activity className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white">
            {mpu ? `${mpu.totalG.toFixed(3)} g` : 'No Live Hardware Data'}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {mpu
              ? `Ax: ${mpu.ax.toFixed(3)} · Ay: ${mpu.ay.toFixed(3)} · Az: ${mpu.az.toFixed(3)}`
              : 'Awaiting accelX / accelY / accelZ'}
          </div>
        </div>

        {/* MPU6050 Tilt / Orientation & Gyro */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>MPU6050 Tilt / Orientation &amp; Gyro</span>
            <Activity className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white">
            {mpu && tiltMax !== null
              ? `${(mpu.tiltAngle ?? tiltMax).toFixed(1)}° (P:${mpu.pitch.toFixed(1)}° / R:${mpu.roll.toFixed(1)}°)`
              : '--'}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {mpu
              ? mpu.mpuReady === false
                ? 'MPU6050 NOT READY (mpuReady: false)'
                : `Gyro ${mpu.gx.toFixed(1)}/${mpu.gy.toFixed(1)}/${mpu.gz.toFixed(1)} °/s`
              : 'Awaiting MPU6050 readings'}
          </div>
        </div>

        {/* SW-420 Vibration Sensor */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>SW-420 Vibration Sensor (Pin D2)</span>
            <ShieldAlert
              className={`w-4 h-4 ${sw?.triggered ? 'text-red-400' : 'text-amber-400'}`}
            />
          </div>
          <div
            className={`text-lg font-bold font-mono ${
              sw ? (sw.triggered ? 'text-red-400' : 'text-emerald-400') : 'text-slate-400'
            }`}
          >
            {sw ? `Detected: ${sw.triggered ? 'YES' : 'NO'}` : 'DISCONNECTED'}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {sw
              ? `Live: ${sw.vibrationLive ? 'HIGH' : 'LOW'} · Recent (1.5s): ${
                  sw.recentVibration ? 'YES' : 'NO'
                }`
              : 'SW-420 pin D2 awaiting Arduino UNO'}
          </div>
        </div>

        {/* NEO-6M GPS Coordinates & Location on Map */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>NEO-6M GPS (Pins D4/D3)</span>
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
              ? `Lat ${gps.latitude.toFixed(6)}, Lng ${gps.longitude.toFixed(6)}`
              : 'No GPS fix'}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            <span className="truncate">
              {gpsAvailable
                ? demoModeActive
                  ? 'Available (DEMO)'
                  : `Available · ${gps?.satellites ?? 0} sats`
                : `No GPS fix (${gps?.satellites ?? 0} sats)`}
            </span>
            <button
              type="button"
              onClick={() => setActiveSection('gps-tracking')}
              className="text-sky-400 hover:text-sky-300 font-semibold whitespace-nowrap shrink-0"
            >
              Location on Map →
            </button>
          </div>
        </div>

        {/* Accident Detection Workflow State */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Accident Detection Workflow</span>
            <ShieldAlert className="w-4 h-4 text-sky-400" />
          </div>
          <div className={`text-base font-bold font-mono ${workflowColor}`}>
            {latestAnalysis?.classification === 'TEST_EVENT' ? 'TEST EVENT' : workflowLabel}
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            {activeCountdown && workflowStatus === 'WARNING_COUNTDOWN'
              ? `Countdown active: ${activeCountdown.remainingSeconds}s remaining`
              : currentTelemetry?.accidentConfirmed
              ? 'ACCIDENT_CONFIRMED reported by Arduino UNO'
              : currentTelemetry?.manualSOS
              ? 'MANUAL_SOS reported by Arduino UNO'
              : latestAnalysis
              ? latestAnalysis.explanation
              : 'Normal baseline — awaiting sensor telemetry.'}
          </div>
        </div>

        {/* Buzzer & Emergency Warning Status + Timestamp */}
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Buzzer &amp; Bridge Status (Pin D8)</span>
            <Volume2 className={`w-4 h-4 ${io?.buzzerActive ? 'text-red-400' : 'text-slate-400'}`} />
          </div>
          <div
            className={`text-sm font-bold font-mono ${
              io?.buzzerActive
                ? 'text-red-400'
                : hardwareConnectionLabel === 'DEVICE_ONLINE'
                ? 'text-emerald-400'
                : 'text-slate-300'
            }`}
          >
            {io
              ? io.buzzerActive
                ? 'BUZZER ACTIVE · EMERGENCY WARNING'
                : 'Buzzer Standby'
              : 'Device Disconnected'}
          </div>
          <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5 truncate">
            <Clock className="w-3 h-3 shrink-0" />
            <span>
              Last packet: {lastTelemetryAt ? new Date(lastTelemetryAt).toLocaleString() : 'Never received'}
            </span>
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
          series={[{ key: 'totalG', label: 'Total G', color: '#38BDF8', unit: 'g' }]}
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
