import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  X,
} from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';

export const OperatorAuthModal: React.FC = () => {
  const {
    authModalOpen,
    setAuthModalOpen,
    authStatus,
    refreshAuthStatus,
    setupOperator,
    loginOperator,
  } = useSafeRoute();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (authModalOpen) {
      setError(null);
      setSuccessMsg(null);
      setPasscode('');
      refreshAuthStatus();
    }
  }, [authModalOpen, refreshAuthStatus]);

  if (!authModalOpen) return null;

  const needsSetup = authStatus?.needsSetup ?? false;
  const isEnvGuarded = authStatus?.envPasscodeConfigured ?? false;

  const validateInputs = (): string | null => {
    const trimmedEmail = email.trim();
    if (needsSetup && name.trim().length < 2) {
      return 'Operator name must be at least 2 characters.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return 'Please enter a valid authorized operator email address.';
    }
    if (passcode.length < 4) {
      return 'Passcode must be at least 4 characters.';
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const validationError = validateInputs();
    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);
    const err = needsSetup
      ? await setupOperator(name.trim(), email.trim(), passcode)
      : await loginOperator(email.trim(), passcode);
    setBusy(false);

    if (err) {
      setError(err);
      return;
    }

    setSuccessMsg(
      needsSetup
        ? 'Administrator account initialized and signed in.'
        : 'Authentication verified. Operator session is now active.'
    );
    window.setTimeout(() => {
      setSuccessMsg(null);
      setAuthModalOpen(false);
    }, 650);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div className="w-full max-w-md bg-[#0C1322] border border-slate-700/80 rounded-xl overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-sky-400" />
            <h2 className="text-base font-semibold text-white">
              {needsSetup ? 'Initialize Primary Administrator' : 'Operator Sign In'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            aria-label="Close sign in dialog"
            className="p-1 text-slate-400 hover:text-white rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-4">
          <p className="text-xs text-slate-400 leading-relaxed">
            {needsSetup
              ? 'Create the primary Administrator account to unlock emergency dispatch, operator access control, and hardware settings.'
              : 'Sign in with an authorized operator email and passcode to unlock emergency actions and restricted settings.'}
          </p>

          <div className="p-2.5 rounded-lg bg-[#070B15] border border-slate-800 text-[11px] text-slate-400 flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-sky-400 mt-0.5 shrink-0" />
            <span>
              {isEnvGuarded
                ? 'Environment passcode guard is active. Registered operator accounts and allowlisted admins are verified server-side.'
                : 'Local Dev/Demo Auth Mode: Operator passcodes are salted and hashed server-side via scrypt. Configure external SSO or environment secrets before production deployment.'}
            </span>
          </div>

          {needsSetup && (
            <div>
              <label
                htmlFor="modal-op-name"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Administrator Full Name
              </label>
              <input
                id="modal-op-name"
                type="text"
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Priya Nair"
                className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="modal-op-email"
              className="block text-xs font-medium text-slate-300 mb-1"
            >
              Authorized Operator Email
            </label>
            <input
              id="modal-op-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operator@example.com"
              className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label
              htmlFor="modal-op-passcode"
              className="block text-xs font-medium text-slate-300 mb-1"
            >
              Access Passcode
            </label>
            <div className="relative">
              <input
                id="modal-op-passcode"
                type={showPasscode ? 'text' : 'password'}
                required
                minLength={4}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Minimum 4 characters"
                className="w-full pl-3 pr-10 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
              />
              <button
                type="button"
                onClick={() => setShowPasscode((prev) => !prev)}
                aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200"
              >
                {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-red-950/60 border border-red-800 text-xs text-red-200 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="p-2.5 rounded-lg bg-emerald-950/60 border border-emerald-700/70 text-xs text-emerald-200 flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 px-4 bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {busy
                ? 'Authenticating...'
                : needsSetup
                ? 'Initialize Administrator Session'
                : 'Sign In'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
