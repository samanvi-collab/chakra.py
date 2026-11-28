import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Lock,
  UserPlus,
  X,
} from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';

type AuthTabMode = 'login' | 'register' | 'setup';

export const OperatorAuthModal: React.FC = () => {
  const {
    authModalOpen,
    setAuthModalOpen,
    authStatus,
    refreshAuthStatus,
    registerAccount,
    setupOperator,
    loginOperator,
  } = useSafeRoute();

  const needsSetup = authStatus?.needsSetup ?? false;
  const [mode, setMode] = useState<AuthTabMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [operatorCode, setOperatorCode] = useState('');
  const [showOperatorCode, setShowOperatorCode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (authModalOpen) {
      setError(null);
      setSuccessMsg(null);
      setPassword('');
      setOperatorCode('');
      setShowOperatorCode(false);
      setMode(authStatus?.needsSetup ? 'setup' : 'login');
      refreshAuthStatus();
    }
  }, [authModalOpen, authStatus?.needsSetup, refreshAuthStatus]);

  if (!authModalOpen) return null;

  const isEnvGuarded = authStatus?.envOperatorSecretConfigured ?? false;

  const validateInputs = (): string | null => {
    const trimmedEmail = email.trim();
    if ((mode === 'register' || mode === 'setup') && name.trim().length < 2) {
      return 'Full name must be at least 2 characters.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return 'Please enter a valid email address.';
    }
    if (mode === 'login' && password.length < 4) {
      return 'Password must be at least 4 characters.';
    }
    if ((mode === 'register' || mode === 'setup') && password.length < 6) {
      return 'Password must be at least 6 characters.';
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
    let err: string | null = null;
    if (mode === 'setup') {
      err = await setupOperator(name.trim(), email.trim(), password);
    } else if (mode === 'register') {
      err = await registerAccount(
        name.trim(),
        email.trim(),
        password,
        showOperatorCode ? operatorCode.trim() : undefined
      );
    } else {
      err = await loginOperator(email.trim(), password);
    }
    setBusy(false);

    if (err) {
      setError(err);
      return;
    }

    setSuccessMsg(
      mode === 'setup'
        ? 'Primary Administrator account initialized and signed in.'
        : mode === 'register'
        ? 'Account created and signed in.'
        : 'Authentication verified. Session is now active.'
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
            {mode === 'register' ? (
              <UserPlus className="w-4 h-4 text-sky-400" />
            ) : (
              <Lock className="w-4 h-4 text-sky-400" />
            )}
            <h2 className="text-base font-semibold text-white">
              {mode === 'setup'
                ? 'Initialize Primary Administrator'
                : mode === 'register'
                ? 'Create SafeRoute Account'
                : 'Sign In to SafeRoute'}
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

        {/* Mode Switcher Tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#070B15] border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode(needsSetup ? 'setup' : 'login');
                setError(null);
              }}
              className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                mode === 'login' || mode === 'setup'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {needsSetup ? 'Initialize Admin' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                mode === 'register'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Register Account
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 pt-4 space-y-4">
          <p className="text-xs text-slate-400 leading-relaxed">
            {mode === 'setup'
              ? 'No Administrator exists yet. Create the primary ADMIN account to manage system settings, hardware keys, and user roles.'
              : mode === 'register'
              ? 'Register with any valid email address. New accounts receive standard User (view-only) permissions unless authorized with a server code.'
              : 'Sign in with your registered email and password.'}
          </p>

          <div className="p-2.5 rounded-lg bg-[#070B15] border border-slate-800 text-[11px] text-slate-400 flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-sky-400 mt-0.5 shrink-0" />
            <span>
              {isEnvGuarded
                ? 'Server authorization guard is active. Passwords are salted and hashed via scrypt.'
                : 'Passwords are salted and hashed server-side via scrypt. Ordinary registrations start with User access.'}
            </span>
          </div>

          {(mode === 'register' || mode === 'setup') && (
            <div>
              <label
                htmlFor="modal-op-name"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Full Name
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
              Email Address
            </label>
            <input
              id="modal-op-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label
              htmlFor="modal-op-passcode"
              className="block text-xs font-medium text-slate-300 mb-1"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="modal-op-passcode"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={mode === 'login' ? 4 : 6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'login' ? 'Enter password' : 'Minimum 6 characters'}
                className="w-full pl-3 pr-10 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowOperatorCode((prev) => !prev)}
                className="text-[11px] font-medium text-sky-400 hover:text-sky-300 inline-flex items-center gap-1"
              >
                <KeyRound className="w-3 h-3" />
                <span>
                  {showOperatorCode
                    ? 'Hide Operator Authorization Code'
                    : 'Have an Operator Authorization Code? (Optional)'}
                </span>
              </button>
              {showOperatorCode && (
                <input
                  type="password"
                  value={operatorCode}
                  onChange={(e) => setOperatorCode(e.target.value)}
                  placeholder="Leave blank for standard User access"
                  className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
              )}
            </div>
          )}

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
                ? 'Please wait...'
                : mode === 'setup'
                ? 'Initialize Operator Console'
                : mode === 'register'
                ? 'Create Account'
                : 'Sign In'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
