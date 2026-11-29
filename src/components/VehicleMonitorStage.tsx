import React from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Navigation,
  PhoneCall,
  Radio,
  ShieldAlert,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import type { AlertState, ConnectionStatus, WorkflowStatus } from '../types/telemetry';

interface StateVisualConfig {
  label: string;
  headline: string;
  description: string;
  borderClass: string;
  surfaceClass: string;
  textClass: string;
  strokeHex: string;
  glowHex: string;
  icon: React.ReactNode;
}

const WORKFLOW_STATUS_LABELS: Record<WorkflowStatus, string> = {
  NORMAL: 'Normal',
  ROAD_DISTURBANCE: 'Road Disturbance',
  SUSPICIOUS_MOVEMENT: 'Suspicious Movement',
  POSSIBLE_ACCIDENT: 'Possible Accident',
  WARNING_COUNTDOWN: 'Warning Countdown',
  ACCIDENT_CONFIRMED: 'Accident Confirmed',
  WARNING_CANCELLED: 'Warning Cancelled',
  MANUAL_SOS: 'Manual SOS',
};

function getStateConfig(
  alertState: AlertState,
  connectionStatus: ConnectionStatus,
  workflowStatus: WorkflowStatus
): StateVisualConfig {
  if (connectionStatus === 'DISCONNECTED' && alertState === 'NORMAL') {
    return {
      label:
        workflowStatus === 'WARNING_CANCELLED' ? 'WARNING CANCELLED' : 'DEVICE DISCONNECTED',
      headline: 'Arduino UNO Disconnected — No Live Hardware Data',
      description:
        'Connect your Arduino UNO R3 via USB Serial and start the Laptop Python Bridge (saferoute_bridge.py) or open Demo Mode.',
      borderClass: 'border-slate-700/80',
      surfaceClass: 'bg-slate-900/50',
      textClass: 'text-slate-300',
      strokeHex: '#64748B',
      glowHex: 'rgba(100,116,139,0.12)',
      icon: <WifiOff className="w-5 h-5 text-slate-400" />,
    };
  }

  switch (alertState) {
    case 'EMERGENCY_ALERT_SENT':
      return {
        label: 'EMERGENCY ALERT SENT',
        headline: 'Emergency SOS dispatched to active responders',
        description:
          'Critical impact or manual SOS confirmed. GPS coordinates and peak sensor snapshot transmitted.',
        borderClass: 'border-red-500/70',
        surfaceClass: 'bg-red-950/30',
        textClass: 'text-red-400',
        strokeHex: '#EF4444',
        glowHex: 'rgba(239,68,68,0.22)',
        icon: <AlertOctagon className="w-5 h-5 text-red-400" />,
      };
    case 'POSSIBLE_ACCIDENT':
      return {
        label: 'POSSIBLE ACCIDENT',
        headline: 'Crash threshold exceeded — cancellation window active',
        description:
          'Active buzzer sounding on vehicle node. Press the physical push button or Cancel Alert below if false trigger.',
        borderClass: 'border-orange-500/70',
        surfaceClass: 'bg-orange-950/25',
        textClass: 'text-orange-400',
        strokeHex: '#F97316',
        glowHex: 'rgba(249,115,22,0.2)',
        icon: <ShieldAlert className="w-5 h-5 text-orange-400" />,
      };
    case 'WARNING':
      return {
        label: 'WARNING',
        headline: 'Elevated vibration or chassis tilt detected',
        description:
          'Telemetry exceeded nominal baseline without triggering full crash fusion criteria.',
        borderClass: 'border-amber-500/60',
        surfaceClass: 'bg-amber-950/20',
        textClass: 'text-amber-400',
        strokeHex: '#F59E0B',
        glowHex: 'rgba(245,158,11,0.16)',
        icon: <AlertTriangle className="w-5 h-5 text-amber-400" />,
      };
    case 'NORMAL':
    default:
      return {
        label: 'NORMAL',
        headline: 'Vehicle motion and sensor envelopes nominal',
        description:
          'MPU6050 orientation, SW-420 vibration, and NEO-6M positioning operating within safe thresholds.',
        borderClass: 'border-emerald-500/40',
        surfaceClass: 'bg-emerald-950/15',
        textClass: 'text-emerald-400',
        strokeHex: '#10B981',
        glowHex: 'rgba(16,185,129,0.14)',
        icon: <CheckCircle2 className="w-5 h-5 text-emerald-400" />,
      };
  }
}

export const VehicleMonitorStage: React.FC = () => {
  const {
    snapshot,
    cancelActiveAlert,
    triggerManualSos,
    setBenchModalOpen,
    setSosModalOpen,
    setActiveSection,
  } = useSafeRoute();

  if (!snapshot) return null;

  const {
    connectionStatus,
    alertState,
    workflowStatus,
    latestAnalysis,
    activeCountdown,
    currentTelemetry,
    device,
    gpsAvailable,
  } = snapshot;

  const cfg = getStateConfig(alertState, connectionStatus, workflowStatus);
  const pitch = currentTelemetry?.mpu6050.pitch ?? 0;
  const roll = currentTelemetry?.mpu6050.roll ?? 0;
  const totalG = currentTelemetry?.mpu6050.totalG ?? null;
  const vib = currentTelemetry?.sw420.intensity ?? null;
  const speed = currentTelemetry?.gps.speedKmh ?? null;
  const buzzerActive = currentTelemetry?.io.buzzerActive ?? false;

  const isOffline = connectionStatus === 'DISCONNECTED';

  return (
    <section
      className={`bg-[#0C1322] border rounded-xl overflow-hidden transition-colors duration-200 ${cfg.borderClass}`}
    >
      {/* Top State Banner */}
      <div
        className={`px-5 py-4 border-b border-slate-800/80 flex flex-col md:flex-row md:items-center justify-between gap-4 ${cfg.surfaceClass}`}
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 shrink-0">{cfg.icon}</div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className={`text-xs font-bold tracking-wider font-mono ${cfg.textClass}`}>
                WORKFLOW: {WORKFLOW_STATUS_LABELS[workflowStatus].toUpperCase()}
              </span>
              {latestAnalysis && (
                <>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-xs font-mono text-sky-300">
                    Class: {latestAnalysis.label}
                  </span>
                </>
              )}
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span
                className={`text-xs font-mono font-semibold ${
                  snapshot.hardwareConnectionLabel === 'DEVICE_ONLINE'
                    ? 'text-emerald-400'
                    : snapshot.hardwareConnectionLabel === 'DEVICE_OFFLINE'
                    ? 'text-red-400'
                    : 'text-slate-400'
                }`}
              >
                {snapshot.hardwareConnectionLabel === 'DEVICE_ONLINE'
                  ? 'CONNECTED'
                  : snapshot.hardwareConnectionLabel === 'DEVICE_OFFLINE'
                  ? 'DISCONNECTED'
                  : 'WAITING FOR DATA'}{' '}
                ({device.id})
              </span>
              {currentTelemetry?.source === 'arduino' && (
                <>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold ${
                      currentTelemetry.testMode
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                    }`}
                  >
                    {currentTelemetry.testMode ? 'TEST' : 'LIVE'}
                  </span>
                </>
              )}
              {snapshot.demoModeActive && (
                <>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-xs font-mono font-semibold text-amber-400">
                    DEMO SIMULATION (NON-HARDWARE)
                  </span>
                </>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-semibold text-white mt-0.5">
              {latestAnalysis?.classification === 'TEST_EVENT'
                ? 'TEST EVENT — Emergency Dispatch Suppressed (testMode=true)'
                : cfg.headline}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {latestAnalysis ? latestAnalysis.explanation : cfg.description}
            </p>
          </div>
        </div>

        {/* Contextual Action Controls */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {alertState === 'POSSIBLE_ACCIDENT' && activeCountdown && (
            <button
              type="button"
              onClick={() => cancelActiveAlert('operator')}
              className="px-4 py-2 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              CANCEL FALSE ALERT ({activeCountdown.remainingSeconds}s)
            </button>
          )}

          {alertState === 'EMERGENCY_ALERT_SENT' && (
            <button
              type="button"
              onClick={() => cancelActiveAlert('operator')}
              className="px-4 py-2 text-xs font-semibold bg-slate-200 hover:bg-white text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Acknowledge &amp; Clear Alert
            </button>
          )}

          {isOffline && (
            <button
              type="button"
              onClick={() => setBenchModalOpen(true)}
              className="px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Open Demo Mode
            </button>
          )}

          <button
            type="button"
            onClick={() => setSosModalOpen(true)}
            disabled={alertState === 'EMERGENCY_ALERT_SENT'}
            className="px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            <span>Emergency SOS</span>
          </button>
        </div>
      </div>

      {/* Central Vehicle Telemetry Stage */}
      <div className="grid grid-cols-1 xl:grid-cols-12">
        {/* Left: Interactive CAD Vehicle Schematic */}
        <div className="xl:col-span-8 p-5 sm:p-6 relative bg-[#070B15] flex flex-col justify-between min-h-[360px]">
          {currentTelemetry?.mpu6050?.mpuReady === false && (
            <div className="mb-3 p-2.5 rounded-lg bg-red-950/50 border border-red-500/50 flex items-center gap-2 text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>
                <strong>MPU6050 Sensor Warning:</strong> Arduino reported{' '}
                <code className="font-mono">mpuReady: false</code>. Inertial readings are unavailable.
              </span>
            </div>
          )}

          {/* Telemetry Top Overlay */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono text-slate-400">
            <div className="flex items-center gap-2">
              <Cpu className="w-3.5 h-3.5 text-sky-400" />
              <span>{device.vehicleLabel}</span>
              <span aria-hidden="true">/</span>
              <span>{device.vehiclePlate}</span>
            </div>
            <div className="flex items-center gap-4">
              <span>
                Tilt: {isOffline ? '--' : `${(currentTelemetry?.mpu6050.tiltAngle ?? Math.max(Math.abs(pitch), Math.abs(roll))).toFixed(1)}°`}
              </span>
              <span>Pitch: {isOffline ? '--' : `${pitch.toFixed(1)}°`}</span>
              <span>Roll: {isOffline ? '--' : `${roll.toFixed(1)}°`}</span>
              <span>
                {gpsAvailable
                  ? snapshot.demoModeActive
                    ? 'GPS AVAILABLE (DEMO)'
                    : 'GPS AVAILABLE'
                  : 'No GPS fix'}
              </span>
            </div>
          </div>

          {/* Vehicle Top-Down & Side Attitude Vector Illustration */}
          <div className="my-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            {/* Top-Down Chassis Sensor Layout */}
            <div className="md:col-span-8 flex items-center justify-center relative">
              <svg
                viewBox="0 0 520 260"
                className="w-full max-w-[500px] h-auto select-none"
                role="img"
                aria-label="Vehicle chassis telemetry illustration showing Arduino UNO R3, MPU6050, SW-420, NEO-6M GPS, buzzer, and push button positions"
              >
                <defs>
                  <pattern
                    id="telemetryGrid"
                    width="24"
                    height="24"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 24 0 L 0 0 0 24"
                      fill="none"
                      stroke="rgba(148,163,184,0.07)"
                      strokeWidth="1"
                    />
                  </pattern>
                </defs>

                <rect width="520" height="260" fill="url(#telemetryGrid)" rx="10" />

                {/* Impact / Status Field Ring */}
                <circle
                  cx="260"
                  cy="130"
                  r={alertState === 'EMERGENCY_ALERT_SENT' || alertState === 'POSSIBLE_ACCIDENT' ? 112 : 96}
                  fill={cfg.glowHex}
                  stroke={cfg.strokeHex}
                  strokeOpacity="0.35"
                  strokeDasharray={isOffline ? '5 5' : 'none'}
                  strokeWidth="1.2"
                />

                {/* Secondary Shockwave Ring on Impact States */}
                {(alertState === 'POSSIBLE_ACCIDENT' ||
                  alertState === 'EMERGENCY_ALERT_SENT' ||
                  alertState === 'WARNING') && (
                  <circle
                    cx="260"
                    cy="130"
                    r="122"
                    fill="none"
                    stroke={cfg.strokeHex}
                    strokeOpacity="0.4"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                )}

                {/* Vehicle Chassis Group (tilts slightly with roll) */}
                <g
                  transform={`translate(260 130) rotate(${Math.max(
                    -14,
                    Math.min(14, roll * 0.18)
                  )}) translate(-260 -130)`}
                >
                  {/* Wheels */}
                  <rect x="148" y="64" width="38" height="14" rx="4" fill="#1E293B" stroke="#475569" />
                  <rect x="334" y="64" width="38" height="14" rx="4" fill="#1E293B" stroke="#475569" />
                  <rect x="148" y="182" width="38" height="14" rx="4" fill="#1E293B" stroke="#475569" />
                  <rect x="334" y="182" width="38" height="14" rx="4" fill="#1E293B" stroke="#475569" />

                  {/* Outer Vehicle Body */}
                  <path
                    d="M 116 96 Q 118 76 144 74 L 366 74 Q 402 76 410 100 L 410 160 Q 402 184 366 186 L 144 186 Q 118 184 116 164 Z"
                    fill="#0F172A"
                    stroke={cfg.strokeHex}
                    strokeWidth="2"
                  />

                  {/* Windshield & Cabin */}
                  <path
                    d="M 186 86 L 326 86 Q 344 88 348 106 L 348 154 Q 344 172 326 174 L 186 174 Q 170 170 168 154 L 168 106 Q 170 90 186 86 Z"
                    fill="#162238"
                    stroke="#334155"
                    strokeWidth="1.2"
                  />

                  {/* Front Bumper Impact Zone Highlight */}
                  <path
                    d="M 402 92 Q 414 130 402 168"
                    fill="none"
                    stroke={
                      alertState === 'EMERGENCY_ALERT_SENT' || alertState === 'POSSIBLE_ACCIDENT'
                        ? '#EF4444'
                        : '#38BDF8'
                    }
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeOpacity="0.85"
                  />

                  {/* Forward Direction Arrow */}
                  <path
                    d="M 426 130 L 444 130 M 438 124 L 444 130 L 438 136"
                    stroke="#64748B"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* Wiring Bus Lines */}
                  <path
                    d="M 254 130 L 204 112 M 254 130 L 308 130 M 254 130 L 210 152 M 254 130 L 298 106 M 254 130 L 298 154"
                    stroke="#38BDF8"
                    strokeOpacity="0.45"
                    strokeWidth="1.2"
                    strokeDasharray="3 2"
                  />

                  {/* Node 1: Arduino UNO R3 Controller (Center Roof/Bay) */}
                  <rect
                    x="238"
                    y="118"
                    width="32"
                    height="24"
                    rx="3"
                    fill="#0B1324"
                    stroke="#38BDF8"
                    strokeWidth="1.5"
                  />
                  <text
                    x="254"
                    y="133"
                    textAnchor="middle"
                    fill="#E2E8F0"
                    fontSize="7"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    UNO R3
                  </text>

                  {/* Node 2: MPU6050 IMU */}
                  <circle cx="308" cy="130" r="9" fill="#0B1324" stroke="#10B981" strokeWidth="1.4" />
                  <text
                    x="308"
                    y="151"
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="7.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    MPU6050
                  </text>

                  {/* Node 3: SW-420 Vibration */}
                  <circle
                    cx="298"
                    cy="104"
                    r="7"
                    fill="#0B1324"
                    stroke={
                      currentTelemetry?.sw420.triggered ? '#EF4444' : '#F59E0B'
                    }
                    strokeWidth="1.4"
                  />
                  <text
                    x="304"
                    y="92"
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="7.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    SW-420
                  </text>

                  {/* Node 4: NEO-6M GPS */}
                  <circle
                    cx="202"
                    y="110"
                    cy="110"
                    r="7"
                    fill="#0B1324"
                    stroke={gpsAvailable ? '#38BDF8' : '#64748B'}
                    strokeWidth="1.4"
                  />
                  <text
                    x="202"
                    y="97"
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="7.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    NEO-6M
                  </text>

                  {/* Node 5: Active Buzzer */}
                  <circle
                    cx="210"
                    cy="152"
                    r="6.5"
                    fill={buzzerActive ? '#EF4444' : '#0B1324'}
                    stroke={buzzerActive ? '#FCA5A5' : '#64748B'}
                    strokeWidth="1.3"
                  />
                  <text
                    x="208"
                    y="168"
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="7.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    BUZZER
                  </text>

                  {/* Node 6: Push Button */}
                  <circle cx="298" cy="154" r="6.5" fill="#0B1324" stroke="#94A3B8" strokeWidth="1.3" />
                  <text
                    x="302"
                    y="170"
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="7.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    BTN
                  </text>
                </g>
              </svg>
            </div>

            {/* Side Attitude Horizon Gauge (Roll & Pitch from MPU6050) */}
            <div className="md:col-span-4 bg-[#0C1322] border border-slate-800/90 rounded-lg p-4 flex flex-col items-center justify-center">
              <div className="text-[11px] font-mono text-slate-400 uppercase tracking-wider mb-3">
                MPU6050 Attitude Horizon
              </div>
              <svg viewBox="0 0 140 140" className="w-32 h-32">
                <circle
                  cx="70"
                  cy="70"
                  r="60"
                  fill="#060A13"
                  stroke="#334155"
                  strokeWidth="1.5"
                />
                <g
                  transform={`translate(70 70) rotate(${Math.max(
                    -75,
                    Math.min(75, roll)
                  )}) translate(0 ${Math.max(-24, Math.min(24, pitch * 0.4))})`}
                >
                  <line
                    x1="-48"
                    y1="0"
                    x2="48"
                    y2="0"
                    stroke={cfg.strokeHex}
                    strokeWidth="2"
                  />
                  <line x1="-22" y1="-14" x2="22" y2="-14" stroke="#334155" strokeWidth="1" />
                  <line x1="-22" y1="14" x2="22" y2="14" stroke="#334155" strokeWidth="1" />
                </g>
                <path
                  d="M 46 70 L 62 70 L 70 76 L 78 70 L 94 70"
                  fill="none"
                  stroke="#F8FAFC"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              <div className="mt-3 w-full grid grid-cols-2 gap-2 text-center font-mono text-xs border-t border-slate-800 pt-2.5">
                <div>
                  <div className="text-[10px] text-slate-500">PITCH</div>
                  <div className="text-slate-200 font-semibold">
                    {isOffline ? '--' : `${pitch.toFixed(1)}°`}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">ROLL</div>
                  <div className="text-slate-200 font-semibold">
                    {isOffline ? '--' : `${roll.toFixed(1)}°`}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Legend / State Strip */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-800/70 text-xs text-slate-400">
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-emerald-400 font-medium">● Normal</span>
              <span className="text-amber-400 font-medium">▲ Warning</span>
              <span className="text-orange-400 font-medium">◆ Possible Accident</span>
              <span className="text-red-400 font-medium">✖ Emergency Alert Sent</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('live-monitoring')}
              className="text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap"
            >
              Inspect Live Waveforms →
            </button>
          </div>
        </div>

        {/* Right: Active State & Countdown / Sensor Fusion Summary */}
        <div className="xl:col-span-4 border-t xl:border-t-0 xl:border-l border-slate-800/80 p-5 sm:p-6 flex flex-col justify-between gap-5 bg-[#0C1322]">
          <div>
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400">
              Live Sensor Fusion Telemetry
            </h3>

            {activeCountdown && alertState === 'POSSIBLE_ACCIDENT' ? (
              <div className="mt-4 p-4 rounded-xl bg-orange-950/30 border border-orange-500/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-orange-300">
                    Dispatch Countdown Active
                  </span>
                  <span className="text-2xl font-bold font-mono text-orange-400">
                    {activeCountdown.remainingSeconds}s
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-orange-500 transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        (activeCountdown.remainingSeconds / activeCountdown.totalSeconds) * 100
                      )}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-slate-300">{activeCountdown.reason}</p>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => cancelActiveAlert('button')}
                    className="px-3 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg transition-colors"
                  >
                    Simulate Push-Button Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerManualSos('Operator escalated countdown immediately.')}
                    className="px-3 py-2 text-xs font-semibold bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors"
                  >
                    Dispatch Now
                  </button>
                </div>
              </div>
            ) : null}

            <div className="mt-4 divide-y divide-slate-800/80">
              <div className="py-3 flex items-center justify-between">
                <span className="text-xs text-slate-400">Resultant Acceleration</span>
                <span className="text-sm font-mono font-semibold text-white">
                  {totalG !== null ? `${totalG.toFixed(2)} g` : 'No reading'}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-xs text-slate-400">SW-420 Shock Intensity</span>
                <span className="text-sm font-mono font-semibold text-white">
                  {vib !== null
                    ? `${Math.round(vib)}% ${currentTelemetry?.sw420.triggered ? '(TRIGGERED)' : ''}`
                    : 'No reading'}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-xs text-slate-400">Vehicle Speed (NEO-6M)</span>
                <span className="text-sm font-mono font-semibold text-white">
                  {speed !== null && gpsAvailable ? `${speed.toFixed(1)} km/h` : 'Unavailable'}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-xs text-slate-400">Active Buzzer Output</span>
                <span
                  className={`text-xs font-mono font-semibold flex items-center gap-1.5 ${
                    buzzerActive ? 'text-red-400' : 'text-slate-300'
                  }`}
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  {isOffline ? 'Offline' : buzzerActive ? 'ACTIVE (ALARM)' : 'Standby'}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-xs text-slate-400">Coordinates</span>
                <span className="text-xs font-mono text-slate-200">
                  {gpsAvailable &&
                  currentTelemetry &&
                  currentTelemetry.gps.latitude !== null &&
                  currentTelemetry.gps.longitude !== null
                    ? `${currentTelemetry.gps.latitude.toFixed(5)}, ${currentTelemetry.gps.longitude.toFixed(5)}`
                    : 'No GPS fix'}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-xs text-slate-400">Last Packet</span>
                <span className="text-xs font-mono text-slate-300">
                  {snapshot.lastTelemetryAt
                    ? new Date(snapshot.lastTelemetryAt).toLocaleTimeString()
                    : 'Never'}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => setActiveSection('gps-tracking')}
              className="text-sky-400 hover:text-sky-300 font-medium flex items-center gap-1.5"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Open GPS Tracker</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('accident-detection')}
              className="text-slate-400 hover:text-slate-200 font-medium flex items-center gap-1.5"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Thresholds</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
