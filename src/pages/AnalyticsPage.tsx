import React from 'react';
import { BarChart3 } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';

export const AnalyticsPage: React.FC = () => {
  const { snapshot } = useSafeRoute();

  if (!snapshot) return null;

  const { incidents, stats, telemetryHistory, device } = snapshot;

  const totalCritical = stats.criticalAlertsSent;
  const totalCancelled = stats.cancelledFalseAlerts;
  const totalWarnings = stats.warningsLogged;
  const totalAll = Math.max(1, incidents.length);

  const avgPeakG =
    incidents.length > 0
      ? incidents.reduce((sum, i) => sum + i.peakGForce, 0) / incidents.length
      : 0;

  const maxObservedG =
    telemetryHistory.length > 0
      ? Math.max(...telemetryHistory.map((p) => p.totalG))
      : incidents.length > 0
      ? Math.max(...incidents.map((i) => i.peakGForce))
      : 0;

  const distributionBars = [
    {
      label: 'Dispatched Emergency Alerts',
      count: totalCritical,
      color: '#EF4444',
      pct: Math.round((totalCritical / totalAll) * 100),
    },
    {
      label: 'Cancelled False Alerts (Push Button / Operator)',
      count: totalCancelled,
      color: '#10B981',
      pct: Math.round((totalCancelled / totalAll) * 100),
    },
    {
      label: 'Non-Critical Vibration / Tilt Warnings',
      count: totalWarnings,
      color: '#F59E0B',
      pct: Math.round((totalWarnings / totalAll) * 100),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Quantitative Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">Total Logged Events</div>
          <div className="mt-2 text-2xl font-bold font-mono text-white">
            {stats.totalIncidents}
          </div>
          <div className="mt-1 text-xs text-slate-500">All warnings &amp; crash triggers</div>
        </div>

        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">False-Alert Cancellation Rate</div>
          <div className="mt-2 text-2xl font-bold font-mono text-emerald-400">
            {totalCritical + totalCancelled > 0
              ? `${Math.round((totalCancelled / (totalCritical + totalCancelled)) * 100)}%`
              : '0%'}
          </div>
          <div className="mt-1 text-xs text-slate-500">Aborted within countdown window</div>
        </div>

        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">Peak Observed G-Force</div>
          <div className="mt-2 text-2xl font-bold font-mono text-sky-400">
            {maxObservedG.toFixed(2)} g
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Incident avg: {avgPeakG.toFixed(2)} g
          </div>
        </div>

        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">Arduino UNO Hardware Packets</div>
          <div className="mt-2 text-2xl font-bold font-mono text-white">
            {device.packetCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">Verified physical hardware frames</div>
        </div>
      </div>

      {/* Breakdown Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-800/80">
            <BarChart3 className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-white">
              Event Outcome Distribution
            </h3>
          </div>

          {incidents.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No incident records available yet. Event analytics update live as packets trigger warnings or alerts.
            </div>
          ) : (
            <div className="space-y-5">
              {distributionBars.map((bar) => (
                <div key={bar.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">{bar.label}</span>
                    <span className="font-mono text-white font-semibold">
                      {bar.count} ({bar.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-[#070B15] rounded-full overflow-hidden border border-slate-800">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${bar.pct}%`,
                        backgroundColor: bar.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Peak G-Force Recent Event Bar Graph */}
        <div className="lg:col-span-5 bg-[#0C1322] border border-slate-800 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white pb-3 border-b border-slate-800/80">
              Recent Peak G-Force Events
            </h3>

            {incidents.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Awaiting recorded shock events
              </div>
            ) : (
              <div className="mt-5 flex items-end gap-3 h-44 px-2">
                {incidents
                  .slice(0, 8)
                  .reverse()
                  .map((inc) => {
                    const heightPct = Math.min(100, Math.max(12, (inc.peakGForce / 6) * 100));
                    const barColor =
                      inc.alertState === 'EMERGENCY_ALERT_SENT'
                        ? '#EF4444'
                        : inc.alertState === 'POSSIBLE_ACCIDENT'
                        ? '#F97316'
                        : '#F59E0B';
                    return (
                      <div
                        key={inc.id}
                        className="flex-1 flex flex-col items-center justify-end gap-1.5 h-full"
                      >
                        <span className="text-[10px] font-mono text-slate-400">
                          {inc.peakGForce.toFixed(1)}g
                        </span>
                        <div
                          className="w-full max-w-[32px] rounded-t-md transition-all"
                          style={{
                            height: `${heightPct}%`,
                            backgroundColor: barColor,
                          }}
                          title={`${inc.id}: ${inc.peakGForce.toFixed(2)}g`}
                        />
                        <span className="text-[9px] font-mono text-slate-500 truncate w-full text-center">
                          {inc.id.slice(-4)}
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
          <div className="mt-4 pt-3 border-t border-slate-800/80 text-[11px] text-slate-500 font-mono">
            Scale normalized to 6.0g peak crash envelope
          </div>
        </div>
      </div>
    </div>
  );
};
