import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Settings,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type { OperatorSummary, SystemSettings } from '../types/telemetry';

export const SettingsPage: React.FC = () => {
  const {
    snapshot,
    authStatus,
    operators,
    operatorsLoading,
    updateSettings,
    addOperator,
    updateOperatorAccount,
    removeOperatorAccount,
    setAuthModalOpen,
  } = useSafeRoute();

  const [form, setForm] = useState<SystemSettings | null>(null);
  const [vehicleLabel, setVehicleLabel] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add Operator Form State
  const [opName, setOpName] = useState('');
  const [opEmail, setOpEmail] = useState('');
  const [opPasscode, setOpPasscode] = useState('');
  const [opShowPasscode, setOpShowPasscode] = useState(false);
  const [opRole, setOpRole] = useState<'operator' | 'admin'>('operator');
  const [opError, setOpError] = useState<string | null>(null);
  const [opSaving, setOpSaving] = useState(false);

  // Passcode Reset & Delete Confirm State
  const [resetTarget, setResetTarget] = useState<OperatorSummary | null>(null);
  const [resetPasscode, setResetPasscode] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [pendingDeleteOp, setPendingDeleteOp] = useState<OperatorSummary | null>(null);

  useEffect(() => {
    if (snapshot && !form) {
      setForm(snapshot.settings);
      setVehicleLabel(snapshot.device.vehicleLabel);
      setVehiclePlate(snapshot.device.vehiclePlate);
    }
  }, [snapshot, form]);

  if (!snapshot || !form) return null;

  const isAdmin = authStatus?.role === 'admin';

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

  const handleAddOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    setOpError(null);

    const trimmedName = opName.trim();
    const trimmedEmail = opEmail.trim().toLowerCase();
    if (trimmedName.length < 2) {
      setOpError('Operator name must be at least 2 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setOpError('Please enter a valid email address.');
      return;
    }
    if (opPasscode.length < 4) {
      setOpError('Passcode must be at least 4 characters.');
      return;
    }

    setOpSaving(true);
    const err = await addOperator({
      name: trimmedName,
      email: trimmedEmail,
      passcode: opPasscode,
      role: opRole,
    });
    setOpSaving(false);

    if (err) {
      setOpError(err);
      return;
    }

    setOpName('');
    setOpEmail('');
    setOpPasscode('');
    setOpRole('operator');
  };

  const handleResetPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (resetPasscode.length < 4) {
      setResetError('New passcode must be at least 4 characters.');
      return;
    }
    const err = await updateOperatorAccount(resetTarget.id, { passcode: resetPasscode });
    if (err) {
      setResetError(err);
    } else {
      setResetTarget(null);
      setResetPasscode('');
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <form onSubmit={handleSave} className="space-y-6">
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
            <div className="flex items-center gap-2">
              <Settings className="w-4 h-4 text-sky-400" />
              <h2 className="text-base font-semibold text-white">Vehicle &amp; Hardware Identity</h2>
            </div>
            {!isAdmin && (
              <span className="text-[11px] font-mono text-amber-400">
                Administrator permission required to modify settings
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1.5">
                Vehicle / Prototype Label
              </label>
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

          <div className="pt-4 border-t border-slate-800/80 flex items-center justify-between gap-4">
            <div>
              {saved && <span className="text-xs text-emerald-400">{saved}</span>}
              {error && <span className="text-xs text-red-400">{error}</span>}
            </div>
            <button
              type="submit"
              disabled={!isAdmin}
              className="px-5 py-2.5 bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Save Settings</span>
            </button>
          </div>
        </div>
      </form>

      {/* Multi-Operator Access & Role-Based Permissions */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-sky-400" />
            <div>
              <h3 className="text-base font-semibold text-white">
                Authorized Operators &amp; Role-Based Access
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Manage multiple operator accounts with individual passcodes and permissions.
              </p>
            </div>
          </div>

          <div className="text-xs font-mono text-slate-300">
            Session:{' '}
            <span className="text-sky-400 font-semibold uppercase">
              {authStatus?.role ?? 'observer'}
            </span>
          </div>
        </div>

        <div className="p-3 rounded-lg bg-[#070B15] border border-slate-800 text-xs text-slate-400 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
          <div className="space-y-1">
            <div>
              <strong className="text-slate-200">Authentication Mode:</strong>{' '}
              {authStatus?.envPasscodeConfigured
                ? 'Environment Passcode Guarded (server-side verification)'
                : 'Local Development / Demo Auth (server-side scrypt hashes stored locally)'}
            </div>
            <div>
              <strong className="text-slate-200">Roles:</strong>{' '}
              <span className="text-sky-300">Admin</span> (full hardware settings, key rotation,
              operator management &amp; emergency dispatch) ·{' '}
              <span className="text-emerald-300">Operator</span> (emergency SOS, alert cancel,
              contacts, thresholds, demo mode) ·{' '}
              <span className="text-slate-300">Observer</span> (read-only telemetry).
            </div>
          </div>
        </div>

        {!isAdmin ? (
          <div className="p-4 rounded-lg bg-[#070B15] border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-300">
              {authStatus?.authenticated
                ? `Signed in as ${authStatus.operatorEmail} (${authStatus.role}). Administrator privileges are required to view or manage operator accounts.`
                : 'Sign in with an Administrator account to add or manage authorized operators.'}
            </div>
            {!authStatus?.authenticated && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg shrink-0"
              >
                Sign In as Admin
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Existing Operators List */}
            <div className="lg:col-span-7 space-y-3">
              <div className="text-xs font-mono uppercase tracking-wider text-slate-400">
                Registered Accounts ({operators.length})
              </div>

              {operatorsLoading ? (
                <div className="p-6 text-center text-xs text-slate-500 border border-slate-800 rounded-lg">
                  Loading authorized operators...
                </div>
              ) : operators.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
                  No local operator accounts registered yet. Add an operator on the right.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-[#070B15]">
                  {operators.map((op) => {
                    const isSelf =
                      authStatus?.operatorEmail?.toLowerCase() === op.email.toLowerCase();
                    return (
                      <div key={op.id} className="p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-sm font-semibold text-white">
                              <span className="truncate">{op.name}</span>
                              {isSelf && (
                                <span className="text-[10px] font-mono text-sky-400">(You)</span>
                              )}
                            </div>
                            <div className="text-xs font-mono text-slate-400 truncate">
                              {op.email}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Last sign-in:{' '}
                              {op.lastLoginAt
                                ? new Date(op.lastLoginAt).toLocaleString()
                                : 'Never'}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-[11px] font-mono font-semibold uppercase px-2 py-0.5 rounded border ${
                                op.role === 'admin'
                                  ? 'text-sky-300 border-sky-500/40 bg-sky-500/10'
                                  : 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10'
                              }`}
                            >
                              {op.role}
                            </span>
                            <span
                              className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                                op.active
                                  ? 'text-emerald-300 border-emerald-500/30'
                                  : 'text-red-300 border-red-500/30'
                              }`}
                            >
                              {op.active ? 'Active' : 'Disabled'}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() =>
                              updateOperatorAccount(op.id, {
                                role: op.role === 'admin' ? 'operator' : 'admin',
                              })
                            }
                            className="px-2.5 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded-md"
                          >
                            Switch to {op.role === 'admin' ? 'Operator' : 'Admin'}
                          </button>

                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() => updateOperatorAccount(op.id, { active: !op.active })}
                            className="px-2.5 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded-md"
                          >
                            {op.active ? 'Disable' : 'Enable'}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(op);
                              setResetPasscode('');
                              setResetError(null);
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-sky-300 rounded-md inline-flex items-center gap-1"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>Reset Passcode</span>
                          </button>

                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteOp(op)}
                              aria-label={`Remove ${op.name}`}
                              className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-950/40 rounded-md ml-auto"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {resetTarget && (
                <form
                  onSubmit={handleResetPasscode}
                  className="p-3.5 rounded-lg bg-[#070B15] border border-sky-500/40 space-y-2.5"
                >
                  <div className="text-xs font-semibold text-white">
                    Reset Passcode for {resetTarget.email}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      required
                      minLength={4}
                      value={resetPasscode}
                      onChange={(e) => setResetPasscode(e.target.value)}
                      placeholder="New passcode (min. 4 chars)"
                      className="flex-1 px-3 py-1.5 bg-[#060A13] border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg"
                    >
                      Update
                    </button>
                    <button
                      type="button"
                      onClick={() => setResetTarget(null)}
                      className="px-2.5 py-1.5 text-xs text-slate-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                  {resetError && <div className="text-xs text-red-400">{resetError}</div>}
                </form>
              )}
            </div>

            {/* Add Authorized Operator Form */}
            <form
              onSubmit={handleAddOperator}
              noValidate
              className="lg:col-span-5 p-4 rounded-xl bg-[#070B15] border border-slate-800 space-y-3.5 h-fit"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <UserPlus className="w-4 h-4 text-sky-400" />
                <span>Authorize New Operator</span>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={opName}
                  onChange={(e) => setOpName(e.target.value)}
                  placeholder="e.g. Rohan Mehta"
                  className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Operator Email</label>
                <input
                  type="email"
                  required
                  value={opEmail}
                  onChange={(e) => setOpEmail(e.target.value)}
                  placeholder="operator2@example.com"
                  className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Individual Passcode</label>
                <div className="relative">
                  <input
                    type={opShowPasscode ? 'text' : 'password'}
                    required
                    minLength={4}
                    value={opPasscode}
                    onChange={(e) => setOpPasscode(e.target.value)}
                    placeholder="Minimum 4 characters"
                    className="w-full pl-3 pr-9 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => setOpShowPasscode((prev) => !prev)}
                    aria-label={opShowPasscode ? 'Hide passcode' : 'Show passcode'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  >
                    {opShowPasscode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Access Role</label>
                <select
                  value={opRole}
                  onChange={(e) => setOpRole(e.target.value === 'admin' ? 'admin' : 'operator')}
                  className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-sky-400"
                >
                  <option value="operator">Operator — Emergency Dispatch &amp; Monitoring</option>
                  <option value="admin">Administrator — Full Hardware &amp; User Control</option>
                </select>
              </div>

              {opError && (
                <div className="p-2 rounded-lg bg-red-950/60 border border-red-800 text-xs text-red-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  <span>{opError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={opSaving}
                className="w-full py-2.5 px-4 bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-lg transition-colors flex items-center justify-center gap-1.5"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{opSaving ? 'Creating...' : 'Add Authorized Operator'}</span>
              </button>
            </form>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={pendingDeleteOp !== null}
        title="Revoke Operator Access?"
        description={
          pendingDeleteOp
            ? `Remove ${pendingDeleteOp.name} (${pendingDeleteOp.email}) from SafeRoute authorized operators? Any active sessions for this user will be immediately terminated.`
            : ''
        }
        confirmLabel="Remove Operator"
        danger
        onCancel={() => setPendingDeleteOp(null)}
        onConfirm={async () => {
          if (pendingDeleteOp) {
            const id = pendingDeleteOp.id;
            setPendingDeleteOp(null);
            await removeOperatorAccount(id);
          }
        }}
      />
    </div>
  );
};
