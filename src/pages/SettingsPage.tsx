import React, { useEffect, useState } from 'react';
import { Check, Settings } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import type { SystemSettings } from '../types/telemetry';

export const SettingsPage: React.FC = () => {
  const { snapshot, updateSettings } = useSafeRoute();
  const [form, setForm] = useState<SystemSettings | null>(null);
  const [vehicleLabel, setVehicleLabel] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (snapshot && !form) {
      setForm(snapshot.settings);
      setVehicleLabel(snapshot.device.vehicleLabel);
      setVehiclePlate(snapshot.device.vehiclePlate);
    }
  }, [snapshot, form]);

  if (!snapshot || !form) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(null);
    setError(null);
    const err = await updateSettings({
      ...form,
      vehicleLabel,
      vehiclePlate,
    });
    if (err) {
      setError(err);
    } else {
      setSaved('System settings saved.');
    }
  };

  return (
    <form onSubmit={handleSave} className="max-w-3xl space-y-6">
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2 pb-4 border-b border-slate-800/80">
          <Settings className="w-4 h-4 text-sky-400" />
          <h2 className="text-base font-semibold text-white">Vehicle &amp; Hardware Identity</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Vehicle / Prototype Label</label>
            <input
              type="text"
              required
              value={vehicleLabel}
              onChange={(e) => setVehicleLabel(e.target.value)}
              className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Unit / Plate Identifier</label>
            <input
              type="text"
              required
              value={vehiclePlate}
              onChange={(e) => setVehiclePlate(e.target.value)}
              className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white font-mono focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>
      </div>

      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-5">
        <h3 className="text-sm font-semibold text-white pb-3 border-b border-slate-800/80">
          Alert Escalation &amp; Telemetry Parameters
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">
              Heartbeat Offline Timeout (seconds)
            </label>
            <input
              type="number"
              min={5}
              max={60}
              value={form.heartbeatTimeoutSec}
              onChange={(e) =>
                setForm({ ...form, heartbeatTimeoutSec: Number(e.target.value) })
              }
              className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">
              Geofence Perimeter Radius (meters)
            </label>
            <input
              type="number"
              min={50}
              max={5000}
              step={50}
              value={form.geofenceRadiusM}
              onChange={(e) =>
                setForm({ ...form, geofenceRadiusM: Number(e.target.value) })
              }
              className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        <div className="space-y-3 pt-2">
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.autoDispatchOnTimeout}
              onChange={(e) =>
                setForm({ ...form, autoDispatchOnTimeout: e.target.checked })
              }
              className="w-4 h-4 accent-sky-500"
            />
            <span className="text-xs text-slate-300">
              Automatically dispatch Emergency SOS when Possible Accident countdown expires
            </span>
          </label>

          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.buzzerEnabled}
              onChange={(e) => setForm({ ...form, buzzerEnabled: e.target.checked })}
              className="w-4 h-4 accent-sky-500"
            />
            <span className="text-xs text-slate-300">
              Activate onboard ESP32 piezo buzzer during Possible Accident countdown
            </span>
          </label>
        </div>

        <div className="pt-4 border-t border-slate-800/80 flex items-center justify-between">
          <div>
            {saved && <span className="text-xs text-emerald-400">{saved}</span>}
            {error && <span className="text-xs text-red-400">{error}</span>}
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>Save Settings</span>
          </button>
        </div>
      </div>
    </form>
  );
};
