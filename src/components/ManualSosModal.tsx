import React, { useState } from 'react';
import { AlertOctagon, PhoneCall, X } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';

export const ManualSosModal: React.FC = () => {
  const { sosModalOpen, setSosModalOpen, triggerManualSos, snapshot } = useSafeRoute();
  const [reason, setReason] = useState('Driver or operator requested manual Emergency SOS.');
  const [sending, setSending] = useState(false);

  if (!sosModalOpen || !snapshot) return null;

  const activeContacts = snapshot.contacts.filter((c) => c.active);
  const providers = snapshot.notificationProviders;
  const anyLiveProvider =
    providers.sms.connected || providers.email.connected || providers.whatsapp.connected;

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    await triggerManualSos(reason.trim() || 'Manual Emergency SOS');
    setSending(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div className="w-full max-w-lg bg-[#0C1322] border border-red-500/50 rounded-xl overflow-hidden shadow-2xl">
        <div className="px-6 py-4 bg-red-950/40 border-b border-red-800/60 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <AlertOctagon className="w-5 h-5 text-red-400" />
            <div>
              <h2 className="text-base font-semibold text-white">Manual Emergency SOS</h2>
              <p className="text-xs text-red-200/80">
                Request immediate emergency assistance even without automatic crash detection.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSosModalOpen(false)}
            aria-label="Close SOS dialog"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleDispatch} className="p-6 space-y-4">
          <div className="p-3.5 rounded-lg bg-[#070B15] border border-slate-800 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-400">Vehicle / Unit:</span>
              <span className="font-mono text-white">
                {snapshot.device.vehicleLabel} ({snapshot.device.vehiclePlate})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Location Data:</span>
              <span className="font-mono text-slate-200">
                {snapshot.gpsAvailable &&
                snapshot.currentTelemetry &&
                snapshot.currentTelemetry.gps.latitude !== null &&
                snapshot.currentTelemetry.gps.longitude !== null
                  ? `${snapshot.currentTelemetry.gps.latitude.toFixed(5)}, ${snapshot.currentTelemetry.gps.longitude.toFixed(5)}`
                  : 'No live GPS fix'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Active Responders:</span>
              <span className="font-mono text-emerald-400">{activeContacts.length} contact(s)</span>
            </div>
          </div>

          {!anyLiveProvider && (
            <div className="p-3 rounded-lg bg-amber-950/30 border border-amber-700/50 text-xs text-amber-200">
              No external SMS, Email, or WhatsApp gateway is connected. Dispatching SOS will
              confirm the emergency incident and record clearly labeled{' '}
              <span className="font-semibold">Simulated Demonstration Notifications</span>{' '}
              without falsely claiming a live SMS or call was placed.
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Emergency Reason / Operator Note
            </label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-red-400"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setSosModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending}
              className="px-5 py-2.5 text-xs font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-lg flex items-center gap-1.5"
            >
              <PhoneCall className="w-4 h-4" />
              <span>{sending ? 'Dispatching...' : 'Confirm & Trigger Emergency SOS'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
