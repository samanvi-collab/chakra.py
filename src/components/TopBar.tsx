import React from 'react';
import { FlaskConical, Menu, PhoneCall } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import type { NavSection } from '../types/telemetry';

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Operations Overview',
  'live-monitoring': 'Live Sensor Monitoring',
  'accident-detection': 'Multi-Sensor Accident Detection',
  'gps-tracking': 'NEO-6M GPS Tracking',
  'emergency-contacts': 'Emergency Contacts & Dispatch',
  'incident-history': 'Incident History & Audit Log',
  analytics: 'Safety & Telemetry Analytics',
  'device-management': 'Hardware & Device Management',
  settings: 'System Settings',
};

interface TopBarProps {
  onOpenMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenMobileMenu }) => {
  const {
    activeSection,
    snapshot,
    simRunning,
    setBenchModalOpen,
    setSosModalOpen,
  } = useSafeRoute();

  const hwLabelRaw = snapshot?.hardwareConnectionLabel ?? 'WAITING_FOR_DATA';
  const alertState = snapshot?.alertState ?? 'NORMAL';
  const workflowStatus = snapshot?.workflowStatus ?? 'NORMAL';
  const demoModeActive = snapshot?.demoModeActive ?? false;
  const gpsAvailable = snapshot?.gpsAvailable ?? false;

  const hardwareLabel =
    hwLabelRaw === 'DEVICE_ONLINE'
      ? 'ARDUINO UNO CONNECTED'
      : hwLabelRaw === 'DEVICE_OFFLINE'
      ? 'ARDUINO UNO DISCONNECTED'
      : 'WAITING FOR DATA';

  const hardwareColor =
    hwLabelRaw === 'DEVICE_ONLINE'
      ? 'text-emerald-400'
      : hwLabelRaw === 'DEVICE_OFFLINE'
      ? 'text-red-400'
      : 'text-slate-400';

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

  const alertLabel = WORKFLOW_LABELS[workflowStatus] ?? alertState.replace(/_/g, ' ');

  const alertColor =
    alertState === 'EMERGENCY_ALERT_SENT'
      ? 'text-red-400'
      : alertState === 'POSSIBLE_ACCIDENT'
      ? 'text-orange-400'
      : alertState === 'WARNING'
      ? 'text-amber-400'
      : workflowStatus === 'WARNING_CANCELLED'
      ? 'text-sky-400'
      : 'text-emerald-400';

  return (
    <header className="h-16 bg-[#080D18]/95 border-b border-slate-800/80 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20 backdrop-blur-sm">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-400 font-mono truncate">
            <span>SafeRoute</span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-200 truncate">{SECTION_TITLES[activeSection]}</span>
          </div>
          <div className="hidden sm:flex items-center gap-2 text-[11px] mt-0.5 font-mono">
            <span className={`font-semibold ${hardwareColor}`}>{hardwareLabel}</span>
            {snapshot?.currentTelemetry?.source === 'arduino' && (
              <>
                <span className="text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded font-bold ${
                    snapshot.currentTelemetry.testMode
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                  }`}
                >
                  {snapshot.currentTelemetry.testMode ? 'TEST' : 'LIVE'}
                </span>
              </>
            )}
            {snapshot?.currentTelemetry?.mpu6050?.mpuReady === false && (
              <>
                <span className="text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/40 font-bold">
                  MPU6050 FAULT
                </span>
              </>
            )}
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className={gpsAvailable ? 'text-sky-400' : 'text-slate-500'}>
              {gpsAvailable ? 'GPS AVAILABLE' : 'No GPS fix'}
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className={alertColor}>State: {alertLabel}</span>
            {(demoModeActive || simRunning) && (
              <>
                <span className="text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-amber-400 font-semibold">DEMO MODE (SIMULATED)</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() => setBenchModalOpen(true)}
          className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            simRunning || demoModeActive
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
              : 'bg-[#0C1322] border-slate-700/80 text-slate-200 hover:bg-slate-800'
          }`}
        >
          <FlaskConical className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">
            {simRunning || demoModeActive ? 'Demo Mode Active' : 'Demo Mode'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSosModalOpen(true)}
          disabled={alertState === 'EMERGENCY_ALERT_SENT'}
          className="px-3.5 py-2 text-xs font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <PhoneCall className="w-3.5 h-3.5" />
          <span>SOS Alert</span>
        </button>
      </div>
    </header>
  );
};
