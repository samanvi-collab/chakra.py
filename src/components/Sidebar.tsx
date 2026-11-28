import React from 'react';
import {
  Activity,
  BarChart3,
  Cpu,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  PhoneCall,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import type { NavSection } from '../types/telemetry';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'live-monitoring', label: 'Live Monitoring', icon: Activity },
  { id: 'accident-detection', label: 'Accident Detection', icon: ShieldAlert },
  { id: 'gps-tracking', label: 'GPS Tracking', icon: MapPin },
  { id: 'emergency-contacts', label: 'Emergency Contacts', icon: PhoneCall },
  { id: 'incident-history', label: 'Incident History', icon: History },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'device-management', label: 'Device Management', icon: Cpu },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const {
    activeSection,
    setActiveSection,
    snapshot,
    authStatus,
    logoutOperator,
    setAuthModalOpen,
    exitToLanding,
  } = useSafeRoute();

  const handleSelect = (id: NavSection) => {
    setActiveSection(id);
    onCloseMobile();
  };

  const hwLabelRaw = snapshot?.hardwareConnectionLabel ?? 'WAITING_FOR_DATA';
  const connLabel =
    hwLabelRaw === 'DEVICE_ONLINE'
      ? 'CONNECTED (USB BRIDGE)'
      : hwLabelRaw === 'DEVICE_OFFLINE'
      ? 'DISCONNECTED'
      : 'WAITING FOR DATA';

  const connTone =
    hwLabelRaw === 'DEVICE_ONLINE'
      ? 'text-emerald-400'
      : hwLabelRaw === 'DEVICE_OFFLINE'
      ? 'text-red-400'
      : 'text-slate-400';

  const content = (
    <div className="h-full flex flex-col bg-[#080D18] border-r border-slate-800/80 w-64">
      {/* Brand Header */}
      <div className="h-16 px-5 border-b border-slate-800/80 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={exitToLanding}
          className="text-left group focus:outline-none"
        >
          <span className="text-lg font-bold tracking-tight text-white font-display block">
            SafeRoute
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-md"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links (Exact 9 required sections) */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-400' : 'text-slate-500'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Hardware & Operator Footer */}
      <div className="p-4 border-t border-slate-800/80 space-y-3 shrink-0">
        <div className="bg-[#0C1322] border border-slate-800 rounded-lg p-3 space-y-1">
          <div className="text-[11px] text-slate-500 font-mono uppercase">
            Arduino UNO · USB Bridge
          </div>
          <div className="text-xs font-medium text-slate-200 truncate font-mono">
            {snapshot?.device.name ?? 'SafeRoute Arduino UNO'} ({snapshot?.device.id ?? 'SAFEROUTE_001'})
          </div>
          <div className={`text-xs font-mono font-semibold ${connTone}`}>{connLabel}</div>
          <div className="text-[11px] font-mono text-slate-500">
            {snapshot?.gpsAvailable ? 'GPS AVAILABLE' : 'GPS UNAVAILABLE'}
            {snapshot?.demoModeActive ? ' · DEMO ACTIVE' : ''}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-slate-200 truncate">
                {authStatus?.authenticated
                  ? authStatus.operatorName || 'Signed In'
                  : 'Observer Mode'}
              </span>
              {authStatus?.authenticated && (
                <span
                  className={`text-[10px] font-mono uppercase ${
                    authStatus.role === 'admin'
                      ? 'text-emerald-400'
                      : authStatus.role === 'operator'
                      ? 'text-sky-400'
                      : 'text-amber-400'
                  }`}
                >
                  {authStatus.role}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {authStatus?.authenticated
                ? authStatus.operatorEmail
                : 'Read-only preview'}
            </div>
          </div>

          {authStatus?.authenticated ? (
            <button
              type="button"
              onClick={logoutOperator}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="px-2.5 py-1.5 text-xs font-medium text-sky-400 hover:text-sky-300 bg-sky-500/10 rounded-md whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">{content}</aside>

      {/* Mobile / Tablet Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
