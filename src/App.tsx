/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { SafeRouteProvider, useSafeRoute } from './context/SafeRouteContext';
import { LandingPage } from './components/LandingPage';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { BenchSimulatorModal } from './components/BenchSimulatorModal';
import { OperatorAuthModal } from './components/OperatorAuthModal';
import { ManualSosModal } from './components/ManualSosModal';
import { ToastContainer } from './components/ToastContainer';
import { OverviewPage } from './pages/OverviewPage';
import { LiveMonitoringPage } from './pages/LiveMonitoringPage';
import { AccidentDetectionPage } from './pages/AccidentDetectionPage';
import { GpsTrackingPage } from './pages/GpsTrackingPage';
import { EmergencyContactsPage } from './pages/EmergencyContactsPage';
import { IncidentHistoryPage } from './pages/IncidentHistoryPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { DeviceManagementPage } from './pages/DeviceManagementPage';
import { SettingsPage } from './pages/SettingsPage';

const DashboardShell: React.FC = () => {
  const {
    isEntered,
    activeSection,
    snapshot,
    cancelActiveAlert,
    toasts,
    dismissToast,
  } = useSafeRoute();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!isEntered) {
    return (
      <>
        <LandingPage />
        <OperatorAuthModal />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'overview':
        return <OverviewPage />;
      case 'live-monitoring':
        return <LiveMonitoringPage />;
      case 'accident-detection':
        return <AccidentDetectionPage />;
      case 'gps-tracking':
        return <GpsTrackingPage />;
      case 'emergency-contacts':
        return <EmergencyContactsPage />;
      case 'incident-history':
        return <IncidentHistoryPage />;
      case 'analytics':
        return <AnalyticsPage />;
      case 'device-management':
        return <DeviceManagementPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <OverviewPage />;
    }
  };

  const activeCountdown =
    snapshot?.alertState === 'POSSIBLE_ACCIDENT' ? snapshot.activeCountdown : null;

  return (
    <div className="min-h-screen bg-[#060A13] text-slate-100 flex">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />

        {activeCountdown && (
          <div className="bg-orange-950/90 border-b border-orange-500/60 px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sticky top-16 z-20 backdrop-blur-sm">
            <div className="flex items-center gap-3">
              <ShieldAlert className="w-5 h-5 text-orange-400 shrink-0" />
              <div>
                <div className="text-xs sm:text-sm font-bold text-white">
                  POSSIBLE ACCIDENT DETECTED — Emergency Alert in{' '}
                  <span className="font-mono text-orange-300">
                    {activeCountdown.remainingSeconds}s
                  </span>
                </div>
                <div className="text-xs text-orange-200/80">{activeCountdown.reason}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => cancelActiveAlert('operator')}
              className="px-4 py-2 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              CANCEL FALSE ALERT ({activeCountdown.remainingSeconds}s)
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              {renderSection()}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <BenchSimulatorModal />
      <OperatorAuthModal />
      <ManualSosModal />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <SafeRouteProvider>
        <DashboardShell />
      </SafeRouteProvider>
    </MotionConfig>
  );
}
