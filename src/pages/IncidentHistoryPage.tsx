import React, { useMemo, useState } from 'react';
import { CheckCircle, Download, Eye, History, Search, X } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import type { AlertState, IncidentRecord } from '../types/telemetry';

export const IncidentHistoryPage: React.FC = () => {
  const { snapshot, acknowledgeIncident, setBenchModalOpen } = useSafeRoute();
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'ALL' | AlertState>('ALL');
  const [cancelFilter, setCancelFilter] = useState<'ALL' | 'CANCELLED_WARNING' | 'DISPATCHED'>('ALL');
  const [selectedIncident, setSelectedIncident] = useState<IncidentRecord | null>(null);

  const incidents = snapshot?.incidents ?? [];
  const notificationLogs = snapshot?.notificationLogs ?? [];

  const filtered = useMemo(() => {
    return incidents.filter((inc) => {
      const matchesState = stateFilter === 'ALL' || inc.alertState === stateFilter;
      const matchesCancel =
        cancelFilter === 'ALL' ||
        (cancelFilter === 'CANCELLED_WARNING' && inc.cancellationStatus === 'CANCELLED_WARNING') ||
        (cancelFilter === 'DISPATCHED' && inc.resolution === 'DISPATCHED');
      const q = query.trim().toLowerCase();
      const matchesQuery =
        !q ||
        inc.id.toLowerCase().includes(q) ||
        inc.triggerReason.toLowerCase().includes(q) ||
        inc.classification.toLowerCase().includes(q) ||
        inc.resolution.toLowerCase().includes(q);
      return matchesState && matchesCancel && matchesQuery;
    });
  }, [incidents, query, stateFilter, cancelFilter]);

  const handleExportCsv = () => {
    const header = [
      'ID',
      'Timestamp',
      'DataSource',
      'TestMode',
      'AlertState',
      'Classification',
      'TriggerReason',
      'PeakGForce',
      'TiltDeg',
      'VibrationPct',
      'Latitude',
      'Longitude',
      'GpsSource',
      'CancellationStatus',
      'Resolution',
      'DeviceID',
    ];
    const rows = filtered.map((i) => [
      i.id,
      i.timestamp,
      i.dataSource,
      i.testMode ? 'TEST' : 'LIVE',
      i.alertState,
      i.classification,
      `"${i.triggerReason.replace(/"/g, '""')}"`,
      i.peakGForce,
      i.tiltAngleDeg,
      i.vibrationIntensity,
      i.latitude ?? '',
      i.longitude ?? '',
      i.gpsSource,
      i.cancellationStatus,
      i.resolution,
      i.deviceId,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `saferoute-incidents-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!snapshot) return null;

  return (
    <div className="space-y-6">
      {/* Filter & Export Controls */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'EMERGENCY_ALERT_SENT', 'POSSIBLE_ACCIDENT', 'WARNING'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStateFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    stateFilter === st
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'bg-[#070B15] text-slate-300 border border-slate-800 hover:bg-slate-800'
                  }`}
                >
                  {st === 'ALL' ? 'All Alert States' : st.replace(/_/g, ' ')}
                </button>
              )
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={cancelFilter}
              onChange={(e) =>
                setCancelFilter(e.target.value as 'ALL' | 'CANCELLED_WARNING' | 'DISPATCHED')
              }
              className="px-3 py-2 bg-[#070B15] border border-slate-700/80 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-sky-400"
            >
              <option value="ALL">All Resolutions</option>
              <option value="CANCELLED_WARNING">Cancelled Warnings Only</option>
              <option value="DISPATCHED">Confirmed Dispatched Only</option>
            </select>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ID, class, or reason..."
                className="pl-9 pr-3 py-2 bg-[#070B15] border border-slate-700/80 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
              />
            </div>

            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={handleExportCsv}
              className="px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Incident Table */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <History className="w-8 h-8 text-slate-600 mx-auto" />
            <div className="text-sm font-semibold text-white">No matching incidents found</div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Confirmed emergencies, cancelled countdown warnings, and road disturbances appear
              here with complete sensor, GPS, and device snapshots.
            </p>
            <button
              type="button"
              onClick={() => setBenchModalOpen(true)}
              className="px-4 py-2 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg"
            >
              Test Event in Bench Simulator
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#080D18] text-slate-400 border-b border-slate-800 font-mono">
                <tr>
                  <th className="py-3 px-4 font-medium">Incident ID</th>
                  <th className="py-3 px-4 font-medium">Source</th>
                  <th className="py-3 px-4 font-medium">Date &amp; Time</th>
                  <th className="py-3 px-4 font-medium">Classification</th>
                  <th className="py-3 px-4 font-medium">GPS Coordinates</th>
                  <th className="py-3 px-4 font-medium text-right">Peak G</th>
                  <th className="py-3 px-4 font-medium">Cancellation</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filtered.map((inc) => (
                  <tr key={inc.id} className="hover:bg-slate-800/25">
                    <td className="py-3 px-4 font-mono text-slate-200 whitespace-nowrap">
                      {inc.id}
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span
                          className={
                            inc.dataSource === 'ARDUINO_HARDWARE'
                              ? 'text-emerald-400 font-semibold'
                              : 'text-amber-400 font-semibold'
                          }
                        >
                          {inc.dataSource === 'ARDUINO_HARDWARE'
                            ? 'ARDUINO HARDWARE'
                            : 'DEMO SIMULATION'}
                        </span>
                        {inc.testMode ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            TEST
                          </span>
                        ) : (
                          inc.dataSource === 'ARDUINO_HARDWARE' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                              LIVE
                            </span>
                          )
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400 whitespace-nowrap">
                      {new Date(inc.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap">
                      <span
                        className={
                          inc.classification === 'TEST_EVENT'
                            ? 'text-amber-300 font-semibold'
                            : inc.alertState === 'EMERGENCY_ALERT_SENT'
                            ? 'text-red-400 font-semibold'
                            : inc.alertState === 'POSSIBLE_ACCIDENT'
                            ? 'text-orange-400 font-semibold'
                            : 'text-amber-400 font-semibold'
                        }
                      >
                        {inc.classification.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                      {inc.latitude !== null && inc.longitude !== null
                        ? `${inc.latitude.toFixed(4)}, ${inc.longitude.toFixed(4)}`
                        : 'Unavailable'}
                    </td>
                    <td className="py-3 px-4 font-mono text-right text-slate-200 whitespace-nowrap">
                      {inc.peakGForce.toFixed(2)} g
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                      {inc.cancellationStatus.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                      {inc.resolution.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => setSelectedIncident(inc)}
                        className="px-2.5 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Details</span>
                      </button>
                      {(inc.resolution === 'DISPATCHED' || inc.resolution === 'ACTIVE_ALERT') && (
                        <button
                          type="button"
                          onClick={() => acknowledgeIncident(inc.id)}
                          className="px-2.5 py-1 text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-md hover:bg-emerald-500/25 inline-flex items-center gap-1"
                        >
                          <CheckCircle className="w-3 h-3" />
                          <span>Ack</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Full Incident Record Detail Modal */}
      {selectedIncident && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#0C1322] border border-slate-700 rounded-xl shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between sticky top-0 bg-[#0C1322]">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold text-white font-mono">
                    Incident {selectedIncident.id}
                  </h3>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                      selectedIncident.testMode
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                    }`}
                  >
                    {selectedIncident.testMode ? 'TEST' : 'LIVE'}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  {new Date(selectedIncident.timestamp).toLocaleString()} ·{' '}
                  {selectedIncident.classification.replace(/_/g, ' ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedIncident(null)}
                aria-label="Close incident details"
                className="p-1.5 text-slate-400 hover:text-white rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div className="p-4 rounded-lg bg-[#070B15] border border-slate-800 space-y-1.5">
                <div className="text-slate-400 font-mono">DETECTION REASON &amp; EXPLANATION</div>
                <div className="text-sm font-semibold text-white">
                  {selectedIncident.triggerReason}
                </div>
                <p className="text-slate-300 leading-relaxed">{selectedIncident.explanation}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-lg bg-[#070B15] border border-slate-800 space-y-2 font-mono">
                  <div className="text-slate-400">SENSOR READINGS</div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Total G:</span>
                    <span className="text-white">
                      {selectedIncident.sensorReadings.totalG.toFixed(2)} g
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Pitch / Roll:</span>
                    <span className="text-white">
                      {selectedIncident.sensorReadings.pitch.toFixed(1)}° /{' '}
                      {selectedIncident.sensorReadings.roll.toFixed(1)}°
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Gyro (X/Y/Z):</span>
                    <span className="text-white">
                      {selectedIncident.sensorReadings.gx.toFixed(1)} /{' '}
                      {selectedIncident.sensorReadings.gy.toFixed(1)} /{' '}
                      {selectedIncident.sensorReadings.gz.toFixed(1)} °/s
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">SW-420 Shock:</span>
                    <span className="text-white">
                      {Math.round(selectedIncident.sensorReadings.vibrationIntensity)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Pre → Post Speed:</span>
                    <span className="text-white">
                      {selectedIncident.sensorReadings.preSpeedKmh !== null
                        ? `${selectedIncident.sensorReadings.preSpeedKmh.toFixed(1)}`
                        : '--'}{' '}
                      →{' '}
                      {selectedIncident.sensorReadings.postSpeedKmh !== null
                        ? `${selectedIncident.sensorReadings.postSpeedKmh.toFixed(1)} km/h`
                        : '--'}
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-lg bg-[#070B15] border border-slate-800 space-y-2 font-mono">
                  <div className="text-slate-400">DEVICE &amp; LOCATION</div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Data Source:</span>
                    <span
                      className={
                        selectedIncident.dataSource === 'ARDUINO_HARDWARE'
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }
                    >
                      {selectedIncident.dataSource.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Unit ID:</span>
                    <span className="text-white">{selectedIncident.deviceInfoSnapshot.id}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Vehicle:</span>
                    <span className="text-white">
                      {selectedIncident.deviceInfoSnapshot.vehicleLabel}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Coordinates:</span>
                    <span className="text-white">
                      {selectedIncident.latitude !== null && selectedIncident.longitude !== null
                        ? `${selectedIncident.latitude.toFixed(5)}, ${selectedIncident.longitude.toFixed(5)}`
                        : 'Unavailable'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Cancellation:</span>
                    <span className="text-white">
                      {selectedIncident.cancellationStatus.replace(/_/g, ' ')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-lg bg-[#070B15] border border-slate-800 space-y-2">
                <div className="text-slate-400 font-mono">ASSOCIATED NOTIFICATION LOGS</div>
                {notificationLogs.filter((n) => n.incidentId === selectedIncident.id).length ===
                0 ? (
                  <p className="text-slate-500">
                    No emergency notifications generated for this event.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {notificationLogs
                      .filter((n) => n.incidentId === selectedIncident.id)
                      .map((n) => (
                        <div
                          key={n.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono border-b border-slate-800/60 pb-1.5"
                        >
                          <span className="text-slate-200">
                            {n.channel} → {n.recipientName}
                          </span>
                          <span className="text-amber-400">
                            {n.deliveryMode === 'LIVE_PROVIDER'
                              ? 'LIVE SENT'
                              : 'SIMULATED DEMO (NOT SENT)'}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
