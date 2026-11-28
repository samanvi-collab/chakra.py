import React, { useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Car,
  FlaskConical,
  Hand,
  MapPin,
  PhoneCall,
  Siren,
  Square,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import { useSafeRoute, type SimScenario } from '../context/SafeRouteContext';
import { ConfirmDialog } from './ConfirmDialog';

const SCENARIOS: {
  id: SimScenario;
  stepNum: string;
  title: string;
  classificationTarget: string;
  description: string;
  metrics: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}[] = [
  {
    id: 'normal_drive',
    stepNum: '01',
    title: 'Normal Vehicle Movement',
    classificationTarget: 'Normal movement (NORMAL)',
    description:
      'Smooth driving baseline with nominal 1.0g gravity vector, minor gyro jitter, and active NEO-6M GPS coordinates.',
    metrics: '~1.0g · Tilt ±2° · Vib 12% · 36 km/h',
    icon: Car,
    tone: 'border-emerald-500/40 text-emerald-300',
  },
  {
    id: 'road_disturbance',
    stepNum: '02',
    title: 'Road Disturbance (Pothole / Speed Breaker)',
    classificationTarget: 'Road disturbance (False Alert Filtered)',
    description:
      'High SW-420 vibration trigger WITHOUT severe MPU6050 impact or tilt — demonstrates that vibration alone never triggers an accident.',
    metrics: '1.38g · Tilt 6.5° · Vib 84% · 31.5 km/h',
    icon: Waves,
    tone: 'border-amber-500/40 text-amber-300',
  },
  {
    id: 'suspicious_movement',
    stepNum: '03',
    title: 'Sudden Impact / Harsh Braking',
    classificationTarget: 'Suspicious movement (WARNING)',
    description:
      'Sharp deceleration and chassis pitch/roll dip logged as a suspicious movement warning without starting emergency dispatch.',
    metrics: '2.29g · Roll -33.4° · Vib 62% · 22 km/h',
    icon: AlertTriangle,
    tone: 'border-amber-500/40 text-amber-300',
  },
  {
    id: 'impact_crash',
    stepNum: '04A',
    title: 'Possible Accident — High-G Collision',
    classificationTarget: 'Possible accident → Starts 15–20s Countdown',
    description:
      'Corroborated high-G impact + SW-420 shock + sudden drop to 0 km/h activates buzzer and cancellation countdown.',
    metrics: '4.26g · Vib 96% · Speed → 0 km/h',
    icon: AlertOctagon,
    tone: 'border-red-500/50 text-red-300',
  },
  {
    id: 'rollover_crash',
    stepNum: '04B',
    title: 'Possible Accident — Vehicle Rollover',
    classificationTarget: 'Possible accident → Starts 15–20s Countdown',
    description:
      'Extreme MPU6050 roll orientation (>48°) combined with SW-420 shock activates the emergency cancellation countdown.',
    metrics: '3.24g · Roll 67.5° · Vib 91% · Speed → 0',
    icon: Activity,
    tone: 'border-orange-500/50 text-orange-300',
  },
];

export const BenchSimulatorModal: React.FC = () => {
  const {
    benchModalOpen,
    setBenchModalOpen,
    simRunning,
    simScenario,
    startBenchSimulation,
    stopBenchSimulation,
    clearDemoHistory,
    injectSingleTestPacket,
    triggerSimulatedButtonCancel,
    triggerManualSos,
    setActiveSection,
    snapshot,
  } = useSafeRoute();

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  if (!benchModalOpen) return null;

  const activeCountdown =
    snapshot?.alertState === 'POSSIBLE_ACCIDENT' ? snapshot.activeCountdown : null;

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
        <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-[#0C1322] border border-amber-500/40 rounded-xl shadow-2xl">
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between sticky top-0 bg-[#0C1322] z-10">
            <div className="flex items-center gap-2.5">
              <FlaskConical className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-white">
                    DEMONSTRATION MODE — Simulated Prototype Testbed
                  </h2>
                </div>
                <p className="text-xs text-amber-300/90 mt-0.5">
                  All packets generated here are strictly tagged as DEMO SIMULATION and separated
                  from physical Arduino UNO hardware status.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBenchModalOpen(false)}
              aria-label="Close demonstration mode"
              className="p-1.5 text-slate-400 hover:text-white rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6 space-y-6">
            {/* Live Countdown Showcase (Steps 5, 6, 7) */}
            {activeCountdown && (
              <div className="p-4 rounded-xl bg-orange-950/35 border border-orange-500/50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono uppercase text-orange-300">
                      Demo Step 05 · Cancellation Countdown Active
                    </div>
                    <div className="text-sm font-semibold text-white mt-0.5">
                      {activeCountdown.reason}
                    </div>
                  </div>
                  <div className="text-2xl font-bold font-mono text-orange-400">
                    {activeCountdown.remainingSeconds}s / {activeCountdown.totalSeconds}s
                  </div>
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
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={triggerSimulatedButtonCancel}
                    className="px-3.5 py-2 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg flex items-center gap-1.5"
                  >
                    <Hand className="w-3.5 h-3.5" />
                    <span>Step 06: Cancel False Alert (Push Button)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerManualSos(
                        'Demo Step 07: Emergency alert generated after accident detection.',
                        true
                      )
                    }
                    className="px-3.5 py-2 text-xs font-semibold bg-red-600 hover:bg-red-500 text-white rounded-lg flex items-center gap-1.5"
                  >
                    <Siren className="w-3.5 h-3.5" />
                    <span>Step 07: Generate Emergency Alert Now</span>
                  </button>
                </div>
              </div>
            )}

            {/* Scenarios 1 - 4 */}
            <div>
              <div className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-3">
                Motion &amp; Multi-Sensor Fusion Scenarios (Steps 01–04)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {SCENARIOS.map((sc) => {
                  const Icon = sc.icon;
                  const isSelected = simRunning && simScenario === sc.id;
                  return (
                    <div
                      key={sc.id}
                      className={`p-4 rounded-xl bg-[#070B15] border flex flex-col justify-between gap-3 ${
                        isSelected ? sc.tone : 'border-slate-800'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white">
                            <span className="font-mono text-sky-400 mr-1.5">{sc.stepNum}.</span>
                            {sc.title}
                          </span>
                          <Icon className="w-4 h-4 shrink-0 text-slate-300" />
                        </div>
                        <div className="mt-1 text-[11px] font-mono text-sky-400">
                          {sc.classificationTarget}
                        </div>
                        <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                          {sc.description}
                        </p>
                        <div className="mt-2 text-[11px] font-mono text-slate-500">{sc.metrics}</div>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => startBenchSimulation(sc.id)}
                          className="flex-1 px-3 py-1.5 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg transition-colors"
                        >
                          {isSelected ? 'Streaming Loop...' : 'Stream Loop'}
                        </button>
                        <button
                          type="button"
                          onClick={() => injectSingleTestPacket(sc.id)}
                          className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition-colors"
                        >
                          Send 1 Packet
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Steps 7, 8, 9 Direct Demo Actions */}
            <div className="p-4 rounded-xl bg-[#070B15] border border-slate-800 space-y-3">
              <div className="text-xs font-mono uppercase tracking-wider text-slate-400">
                Emergency Dispatch &amp; GPS Location Demonstration (Steps 07–09)
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    triggerManualSos('Demonstration Mode: Simulated Emergency Alert Triggered.', true)
                  }
                  disabled={snapshot?.alertState === 'EMERGENCY_ALERT_SENT'}
                  className="px-3.5 py-2 text-xs font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-lg flex items-center gap-1.5"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>Step 08: Trigger Demo Manual SOS</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('gps-tracking');
                    setBenchModalOpen(false);
                  }}
                  className="px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/30 rounded-lg flex items-center gap-1.5"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Step 09: Open GPS Location Map</span>
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(true)}
                  className="px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg flex items-center gap-1.5 ml-auto"
                >
                  <Trash2 className="w-3.5 h-3.5 text-slate-400" />
                  <span>Clear Demo History</span>
                </button>
              </div>
            </div>

            {/* Footer Status & Stop Control */}
            <div className="pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-400 font-mono space-x-2">
                <span>
                  Hardware Status:{' '}
                  <strong className="text-white">
                    {snapshot?.hardwareConnectionLabel.replace(/_/g, ' ') ?? 'WAITING FOR DATA'}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Alert State: <strong className="text-white">{snapshot?.alertState ?? 'NORMAL'}</strong>
                </span>
              </div>

              {(simRunning || snapshot?.demoModeActive) && (
                <button
                  type="button"
                  onClick={stopBenchSimulation}
                  className="px-3.5 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 rounded-lg flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Exit Demo Stream</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear Simulated Demonstration History?"
        description="This removes simulated demo incidents, notification previews, and demo telemetry waveforms. Any real Arduino UNO hardware records remain preserved."
        confirmLabel="Clear Demo Records"
        danger
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={async () => {
          setConfirmClearOpen(false);
          await clearDemoHistory();
        }}
      />
    </>
  );
};
