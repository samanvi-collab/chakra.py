import React, { useState } from 'react';
import { AlertTriangle, Lock, X } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';

export const OperatorAuthModal: React.FC = () => {
  const {
    authModalOpen,
    setAuthModalOpen,
    authStatus,
    setupOperator,
    loginOperator,
  } = useSafeRoute();

  const [name, setName] = useState('Ankith Kumar');
  const [email, setEmail] = useState('ankith90kumar@gmail.com');
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!authModalOpen) return null;
  const needsSetup = authStatus?.needsSetup ?? false;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const err = needsSetup
      ? await setupOperator(name, email, passcode)
      : await loginOperator(email, passcode);
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div className="w-full max-w-md bg-[#0C1322] border border-slate-700/80 rounded-xl overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-sky-400" />
            <h2 className="text-base font-semibold text-white">
              {needsSetup ? 'Initialize Operator Access' : 'Operator Sign In Required'}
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

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-xs text-slate-400">
            {needsSetup
              ? 'Set your operator passcode once to unlock SOS dispatch, contact changes, thresholds, and bench testing.'
              : 'Authenticate as operator to perform emergency actions or modify hardware settings.'}
          </p>

          {needsSetup && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Operator Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Operator Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Passcode
            </label>
            <input
              type="password"
              required
              minLength={4}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Minimum 4 characters"
              className="w-full px-3 py-2 bg-[#060A13] border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-800 text-xs text-red-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 px-4 bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm rounded-lg transition-colors"
          >
            {busy ? 'Verifying...' : needsSetup ? 'Create Operator Session' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
};
