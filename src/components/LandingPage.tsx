import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Navigation,
  Radio,
  ShieldCheck,
  Waves,
} from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';

export const LandingPage: React.FC = () => {
  const {
    authStatus,
    snapshot,
    registerAccount,
    setupOperator,
    loginOperator,
    enterObserverMode,
  } = useSafeRoute();

  const needsSetup = authStatus?.needsSetup ?? false;
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [operatorCode, setOperatorCode] = useState('');
  const [showOperatorCode, setShowOperatorCode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isSetupAction = needsSetup && authTab === 'login';
  const showNameField = authTab === 'register' || isSetupAction;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (showNameField && name.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (authTab === 'login' && !isSetupAction && password.length < 4) {
      setError('Password must be at least 4 characters.');
      return;
    }
    if ((authTab === 'register' || isSetupAction) && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    let err: string | null = null;
    if (isSetupAction) {
      err = await setupOperator(name.trim(), email.trim(), password);
    } else if (authTab === 'register') {
      err = await registerAccount(
        name.trim(),
        email.trim(),
        password,
        showOperatorCode ? operatorCode.trim() : undefined
      );
    } else {
      err = await loginOperator(email.trim(), password);
    }
    setSubmitting(false);
    if (err) {
      setError(err);
    } else {
      setSuccessMsg('Signed in successfully. Opening SafeRoute Console...');
    }
  };

  return (
    <div className="min-h-screen bg-[#060A13] text-slate-100 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-800/80 bg-[#060A13]/90 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 font-display"
          >
            SafeRoute
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-400">
            <a
              href="#architecture"
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#hardware"
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Hardware Stack
            </a>
            <a
              href="#pipeline"
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Detection Pipeline
            </a>
            <a
              href="#dispatch"
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Emergency Dispatch
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={enterObserverMode}
              className="px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              Open Console
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-6 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-between gap-8">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                <span>Arduino UNO R3 + USB Serial</span>
                <span aria-hidden="true">·</span>
                <span>Laptop Python Bridge</span>
                <span aria-hidden="true">·</span>
                <span>MPU6050 + SW-420 + NEO-6M</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.12] [text-wrap:balance]">
                Intelligent vehicle crash detection and automated emergency dispatch.
              </h1>

              <p className="text-base text-slate-300 leading-relaxed max-w-2xl">
                SafeRoute unifies real-time inertial motion sensing, high-frequency vibration
                impact analysis, and satellite GPS coordinates from an onboard Arduino UNO R3
                via USB Serial and a Laptop Python Bridge into a mission-critical command
                dashboard with driver false-alert cancellation.
              </p>
            </div>

            {/* Hardware Truth Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-6 border-t border-slate-800/80">
              <div>
                <div className="text-xs text-slate-400">Hardware Link</div>
                <div className="mt-1 text-sm font-semibold font-mono text-slate-200">
                  {snapshot?.connectionStatus === 'CONNECTED'
                    ? 'Arduino UNO Connected'
                    : snapshot?.connectionStatus === 'SIMULATED'
                    ? 'Bench Simulation'
                    : 'Awaiting Arduino UNO'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Primary Controller</div>
                <div className="mt-1 text-sm font-semibold font-mono text-slate-200">
                  Arduino UNO R3
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Sensor Fusion</div>
                <div className="mt-1 text-sm font-semibold font-mono text-slate-200">
                  6-Axis IMU + Shock
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Alert Protocol</div>
                <div className="mt-1 text-sm font-semibold font-mono text-slate-200">
                  {snapshot?.thresholds.countdownSeconds ?? 15}s Cancel Window
                </div>
              </div>
            </div>
          </div>

          {/* Account Access / Sign-In & Registration Card */}
          <div className="lg:col-span-5 flex flex-col">
            <div className="flex-1 bg-[#0C1322] border border-slate-800 rounded-xl p-6 sm:p-7 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
                  <div>
                    <h2 className="text-lg font-semibold text-white">
                      {isSetupAction
                        ? 'Initialize Primary Administrator'
                        : authTab === 'register'
                        ? 'Create SafeRoute Account'
                        : 'SafeRoute Console Sign In'}
                    </h2>
                    <p className="text-xs text-slate-400 mt-1">
                      {isSetupAction
                        ? 'Create the first ADMIN account to manage system settings, hardware keys, and user roles.'
                        : authTab === 'register'
                        ? 'Register with any valid email for User viewing access, or authorize with a server code.'
                        : 'Sign in with your registered User, Operator, or Admin credentials.'}
                    </p>
                  </div>
                  <Lock className="w-5 h-5 text-sky-400 shrink-0" />
                </div>

                {/* Sign In / Register Switcher */}
                <div className="mt-4 grid grid-cols-2 gap-1.5 p-1 bg-[#070B15] border border-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('login');
                      setError(null);
                      setSuccessMsg(null);
                    }}
                    className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                      authTab === 'login'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {needsSetup ? 'Initialize Admin' : 'Sign In'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('register');
                      setError(null);
                      setSuccessMsg(null);
                    }}
                    className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                      authTab === 'register'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Register
                  </button>
                </div>

                <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3.5">
                  {showNameField && (
                    <div>
                      <label
                        htmlFor="op-name"
                        className="block text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Full Name
                      </label>
                      <input
                        id="op-name"
                        type="text"
                        required
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-[#060A13] border border-slate-700/80 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                        placeholder="e.g. Priya Nair"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="op-email"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="op-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[#060A13] border border-slate-700/80 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                      placeholder="name@example.com"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="op-passcode"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      {showNameField ? 'Password (min. 6 chars)' : 'Password'}
                    </label>
                    <div className="relative">
                      <input
                        id="op-passcode"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={showNameField ? 6 : 4}
                        autoComplete={showNameField ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full pl-3.5 pr-10 py-2.5 bg-[#060A13] border border-slate-700/80 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                        placeholder="••••••••"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {authTab === 'register' && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => setShowOperatorCode((prev) => !prev)}
                        className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                      >
                        {showOperatorCode
                          ? 'Hide Operator Authorization Code'
                          : 'Have an Operator Authorization Code? (Optional)'}
                      </button>
                      {showOperatorCode && (
                        <input
                          type="password"
                          value={operatorCode}
                          onChange={(e) => setOperatorCode(e.target.value)}
                          placeholder="Leave blank for standard User access"
                          className="w-full px-3.5 py-2 bg-[#060A13] border border-slate-700/80 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                        />
                      )}
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-950/60 border border-red-800/70 text-xs text-red-200 flex items-center gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  {successMsg && (
                    <div
                      role="status"
                      className="p-3 rounded-lg bg-emerald-950/60 border border-emerald-700/70 text-xs text-emerald-200 flex items-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>{successMsg}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {submitting
                        ? 'Please wait...'
                        : isSetupAction
                        ? 'Claim Operator Console'
                        : authTab === 'register'
                        ? 'Create Account'
                        : 'Sign In to SafeRoute'}
                    </span>
                    {!submitting && <ArrowRight className="w-4 h-4" />}
                  </button>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {authTab === 'register'
                      ? 'New registrations start with User (view-only) permissions unless an Operator Authorization Code is verified.'
                      : 'Passwords are salted and hashed server-side via scrypt.'}
                  </p>
                </form>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-800/80 flex items-center justify-between gap-4">
                <span className="text-xs text-slate-400">
                  Inspect live telemetry without credentials
                </span>
                <button
                  type="button"
                  onClick={enterObserverMode}
                  className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap shrink-0"
                >
                  Enter Observer View
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Hardware Stack Section */}
        <section id="hardware" className="border-t border-slate-800/80 bg-[#080D18]">
          <div className="max-w-7xl mx-auto px-6 py-14">
            <div className="max-w-2xl mb-10">
              <h2 className="text-2xl font-bold text-white">
                Physical Onboard Hardware Architecture
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Engineered around an Arduino UNO R3 mounted on the vehicle chassis and linked over
                USB Serial to a Laptop Python Bridge, combining redundant inertial and shock sensors
                to prevent false dispatches.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">
                    Arduino UNO R3 + Python Bridge
                  </span>
                  <Cpu className="w-4 h-4 text-sky-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  ATmega328P controller sampling I2C, SoftwareSerial, and GPIO interrupts at 9600
                  baud over USB Serial, forwarded securely via HTTPS by the Laptop Python Bridge.
                </p>
              </div>

              <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">MPU6050 6-Axis IMU</span>
                  <Activity className="w-4 h-4 text-emerald-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Measures 3-axis acceleration (G-force peaks) and 3-axis angular velocity to
                  detect severe deceleration, collisions, and vehicle rollover angles.
                </p>
              </div>

              <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">SW-420 Shock Sensor</span>
                  <Waves className="w-4 h-4 text-amber-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Non-directional mechanical vibration trigger corroborating chassis impact
                  spikes so sudden braking alone does not cause false alarms.
                </p>
              </div>

              <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">NEO-6M GPS Module</span>
                  <Navigation className="w-4 h-4 text-sky-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Streams live latitude, longitude, speed, altitude, and satellite HDOP lock
                  metrics so emergency teams receive exact crash coordinates.
                </p>
              </div>

              <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">Active Warning Buzzer</span>
                  <Radio className="w-4 h-4 text-amber-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Alerts the driver immediately during a Possible Accident state so conscious
                  occupants can cancel minor bumps within the countdown window.
                </p>
              </div>

              <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">Tactile Override Button</span>
                  <ShieldCheck className="w-4 h-4 text-red-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Dual-purpose physical switch mounted on the vehicle unit: short press cancels
                  a pending false alert, while long press triggers immediate manual SOS.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Detection Pipeline Section */}
        <section id="pipeline" className="border-t border-slate-800/80">
          <div className="max-w-7xl mx-auto px-6 py-14">
            <div id="architecture" className="max-w-2xl mb-8">
              <h2 className="text-2xl font-bold text-white">
                Four-Stage Intelligent Detection Pipeline
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Every telemetry packet passes through deterministic multi-sensor fusion before
                an emergency alert is ever escalated.
              </p>
            </div>

            <div id="dispatch" className="grid grid-cols-1 md:grid-cols-4 gap-5">
              {[
                {
                  step: '01. Normal Monitoring',
                  tone: 'text-emerald-400 border-emerald-500/30',
                  desc: 'Continuous baseline telemetry within safe G-force (<1.85g) and chassis tilt (<28°) envelopes.',
                },
                {
                  step: '02. Anomaly Warning',
                  tone: 'text-amber-400 border-amber-500/30',
                  desc: 'Elevated shock vibration or steep cornering tilt logged as a non-critical warning event.',
                },
                {
                  step: '03. Possible Accident',
                  tone: 'text-orange-400 border-orange-500/30',
                  desc: 'Corroborated high-G impact + vibration or rollover starts a 10s buzzer & button cancel window.',
                },
                {
                  step: '04. Emergency Alert Sent',
                  tone: 'text-red-400 border-red-500/30',
                  desc: 'Unacknowledged countdown or manual SOS locks coordinates and notifies all active responders.',
                },
              ].map((stage) => (
                <div
                  key={stage.step}
                  className={`bg-[#0C1322] border rounded-xl p-5 ${stage.tone}`}
                >
                  <div className="text-sm font-semibold">{stage.step}</div>
                  <p className="mt-2 text-xs text-slate-400 leading-relaxed">{stage.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800/80 py-6 px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span>
            SafeRoute · Smart Accident Detection &amp; Emergency Alert System Using IoT and
            Intelligent Multi-Sensor Analysis
          </span>
          <button
            type="button"
            onClick={enterObserverMode}
            className="text-slate-400 hover:text-slate-200 transition-colors"
          >
            Launch Command Dashboard
          </button>
        </div>
      </footer>
    </div>
  );
};
