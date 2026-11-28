import React, { useState } from 'react';
import {
  BellRing,
  Check,
  Edit3,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  Star,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type { EmergencyContact } from '../types/telemetry';

export const EmergencyContactsPage: React.FC = () => {
  const { snapshot, createContact, updateContact, deleteContact } = useSafeRoute();

  const [pendingDelete, setPendingDelete] = useState<EmergencyContact | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [priority, setPriority] = useState<1 | 2 | 3>(2);
  const [error, setError] = useState<string | null>(null);

  if (!snapshot) return null;

  const { contacts, device, currentTelemetry, notificationProviders, notificationLogs } = snapshot;

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setRelationship('');
    setPhone('');
    setEmail('');
    setIsPrimary(false);
    setPriority(2);
    setError(null);
  };

  const startEditing = (c: EmergencyContact) => {
    setEditingId(c.id);
    setName(c.name);
    setRelationship(c.relationship);
    setPhone(c.phone);
    setEmail(c.email);
    setIsPrimary(c.isPrimary);
    setPriority(c.priority);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setError('Contact name must be at least 2 characters.');
      return;
    }
    if (!/^[+\d\s().-]{6,22}$/.test(trimmedPhone)) {
      setError('Enter a valid phone number (6–22 digits/symbols).');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Enter a valid email address or leave blank.');
      return;
    }

    if (editingId) {
      const err = await updateContact(editingId, {
        name,
        relationship: relationship || 'Emergency Contact',
        phone,
        email,
        isPrimary,
        priority: isPrimary ? 1 : priority,
      });
      if (err) setError(err);
      else resetForm();
      return;
    }

    const err = await createContact({
      name,
      relationship: relationship || 'Emergency Contact',
      phone,
      email,
      isPrimary,
      priority: isPrimary ? 1 : priority,
      notifySms: true,
      notifyCall: isPrimary || priority === 1,
      notifyWhatsapp: false,
      notifyEmail: Boolean(email),
      active: true,
      verified: true,
    });
    if (err) setError(err);
    else resetForm();
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Contacts Directory */}
        <div className="xl:col-span-8 bg-[#0C1322] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800/80">
            <div>
              <h2 className="text-base font-semibold text-white">
                Emergency Responder Directory
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Add, edit, or select primary emergency contacts for automated crash notifications.
              </p>
            </div>
            <span className="text-xs font-mono text-emerald-400">
              {contacts.filter((c) => c.isPrimary).length} Primary ·{' '}
              {contacts.filter((c) => c.active).length} Active
            </span>
          </div>

          {contacts.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No emergency contacts configured. Add a contact on the right.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {contacts.map((c) => (
                <div
                  key={c.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                      <span>{c.name}</span>
                      {c.isPrimary && (
                        <span className="text-xs font-mono text-amber-400 flex items-center gap-1">
                          <Star className="w-3 h-3 fill-amber-400" />
                          Primary
                        </span>
                      )}
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs font-normal text-slate-400">{c.relationship}</span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs font-mono text-sky-400">Tier {c.priority}</span>
                    </div>
                    <div className="text-xs font-mono text-slate-300">
                      {c.phone} {c.email ? `· ${c.email}` : ''}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-400">
                      <button
                        type="button"
                        onClick={() => updateContact(c.id, { notifySms: !c.notifySms })}
                        className={`flex items-center gap-1 ${
                          c.notifySms ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        <MessageSquare className="w-3 h-3" />
                        <span>SMS {c.notifySms ? 'On' : 'Off'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateContact(c.id, { notifyWhatsapp: !c.notifyWhatsapp })}
                        className={`flex items-center gap-1 ${
                          c.notifyWhatsapp ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        <MessageCircle className="w-3 h-3" />
                        <span>WhatsApp {c.notifyWhatsapp ? 'On' : 'Off'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateContact(c.id, { notifyCall: !c.notifyCall })}
                        className={`flex items-center gap-1 ${
                          c.notifyCall ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        <Phone className="w-3 h-3" />
                        <span>Voice {c.notifyCall ? 'On' : 'Off'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateContact(c.id, { notifyEmail: !c.notifyEmail })}
                        className={`flex items-center gap-1 ${
                          c.notifyEmail ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        <Mail className="w-3 h-3" />
                        <span>Email {c.notifyEmail ? 'On' : 'Off'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateContact(c.id, { isPrimary: !c.isPrimary })}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        c.isPrimary
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {c.isPrimary ? 'Primary' : 'Set Primary'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateContact(c.id, { active: !c.active })}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        c.active
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400'
                      }`}
                    >
                      {c.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditing(c)}
                      aria-label={`Edit ${c.name}`}
                      className="p-2 text-slate-400 hover:text-sky-300 hover:bg-slate-800 rounded-lg transition-colors"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(c)}
                      aria-label={`Remove ${c.name}`}
                      className="p-2 text-slate-400 hover:text-red-400 hover:bg-red-950/40 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Add / Edit Contact Form + Dispatch Preview */}
        <div className="xl:col-span-4 space-y-6">
          <form
            onSubmit={handleSubmit}
            className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                {editingId ? 'Edit Responder Contact' : 'Add Responder'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="City Trauma Dispatch"
                className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Role / Relationship</label>
              <input
                type="text"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                placeholder="Medical / Family / Security"
                className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Phone Number</label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 (555) 012-3456"
                className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Email (optional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="responder@example.com"
                className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Escalation Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value) as 1 | 2 | 3)}
                className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-400"
              >
                <option value={1}>Tier 1 — Immediate Primary</option>
                <option value={2}>Tier 2 — Secondary Backup</option>
                <option value={3}>Tier 3 — Guardian Notification</option>
              </select>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isPrimary}
                onChange={(e) => setIsPrimary(e.target.checked)}
                className="accent-amber-400"
              />
              <span>Designate as Primary Emergency Contact</span>
            </label>

            {error && <div className="text-xs text-red-400">{error}</div>}

            <button
              type="submit"
              className="w-full py-2.5 px-4 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs rounded-lg transition-colors flex items-center justify-center gap-1.5"
            >
              {editingId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{editingId ? 'Save Contact Changes' : 'Add Emergency Contact'}</span>
            </button>
          </form>

          <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <UserCheck className="w-4 h-4 text-sky-400" />
              <span>Emergency Alert Payload Preview</span>
            </div>
            <div className="p-3 bg-[#070B15] border border-slate-800 rounded-lg text-[11px] font-mono text-slate-300 leading-relaxed">
              [SAFEROUTE SOS] Vehicle: {device.vehicleLabel} ({device.vehiclePlate}) · Peak G:{' '}
              {currentTelemetry ? `${currentTelemetry.mpu6050.totalG.toFixed(2)}g` : 'N/A'} ·
              Location:{' '}
              {currentTelemetry?.gps.fix && currentTelemetry.gps.latitude !== null
                ? `${currentTelemetry.gps.latitude.toFixed(5)}, ${currentTelemetry.gps.longitude?.toFixed(5)}`
                : 'GPS unavailable'}
            </div>
          </div>
        </div>
      </div>

      {/* Emergency Notification Architecture & Honest Dispatch Log */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div className="flex items-start gap-2.5">
            <BellRing className="w-5 h-5 text-sky-400 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-white">
                Emergency Notification Gateway Architecture
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Pluggable dispatcher for SMS, Email, WhatsApp, and Voice Call. Unconnected gateways
                record simulated demonstration entries and never claim real messages were sent.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[
            { name: 'SMS Service', info: notificationProviders.sms },
            { name: 'Email Relay', info: notificationProviders.email },
            { name: 'WhatsApp API', info: notificationProviders.whatsapp },
            { name: 'Voice Call', info: notificationProviders.voiceCall },
          ].map((gw) => (
            <div key={gw.name} className="p-3.5 rounded-lg bg-[#070B15] border border-slate-800">
              <div className="text-xs font-semibold text-white">{gw.name}</div>
              <div
                className={`mt-1 text-xs font-mono ${
                  gw.info.connected ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {gw.info.provider}
              </div>
            </div>
          ))}
        </div>

        <div>
          <div className="text-xs font-semibold text-slate-300 mb-2">
            Notification Dispatch Audit Log ({notificationLogs.length})
          </div>
          {notificationLogs.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
              No notification attempts recorded yet. Confirm an emergency or trigger Manual SOS to inspect dispatch payloads.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-400 border-b border-slate-800/80 font-mono">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Time</th>
                    <th className="py-2 pr-4 font-medium">Incident</th>
                    <th className="py-2 pr-4 font-medium">Channel</th>
                    <th className="py-2 pr-4 font-medium">Recipient</th>
                    <th className="py-2 pr-4 font-medium">Delivery Status</th>
                    <th className="py-2 font-medium">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {notificationLogs.slice(0, 12).map((log) => (
                    <tr key={log.id} className="text-slate-300">
                      <td className="py-2.5 pr-4 font-mono whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="py-2.5 pr-4 font-mono whitespace-nowrap">{log.incidentId}</td>
                      <td className="py-2.5 pr-4 font-mono whitespace-nowrap">{log.channel}</td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        {log.recipientName} ({log.recipientTarget})
                      </td>
                      <td className="py-2.5 pr-4 font-mono whitespace-nowrap">
                        <span
                          className={
                            log.deliveryMode === 'LIVE_PROVIDER'
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }
                        >
                          {log.deliveryMode === 'LIVE_PROVIDER'
                            ? 'LIVE SENT'
                            : 'SIMULATED DEMO (NOT SENT)'}
                        </span>
                      </td>
                      <td className="py-2.5 text-slate-400">{log.providerNote}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Remove Emergency Contact?"
        description={
          pendingDelete
            ? `Remove ${pendingDelete.name} (${pendingDelete.phone}) from emergency alert notifications?`
            : ''
        }
        confirmLabel="Remove Contact"
        danger
        onCancel={() => setPendingDelete(null)}
        onConfirm={async () => {
          if (pendingDelete) {
            const id = pendingDelete.id;
            setPendingDelete(null);
            await deleteContact(id);
          }
        }}
      />
    </div>
  );
};
