import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Info,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import type { DetectionThresholds, EventClassification } from '../types/telemetry';

const CLASSIFICATION_TIERS: {
  id: EventClassification;
  title: string;
  desc: string;
}[] = [
  {
    id: 'NORMAL_MOVEMENT',
    title: 'Normal movement',
    desc: 'All inertial, vibration, tilt, and velocity signals stay within baseline limits.',
  },
  {
    id: 'ROAD_DISTURBANCE',
    title: 'Road disturbance',
    desc: 'Potholes, speed breakers, or routine braking filtered out so they never trigger an accident.',
  },
  {
    id: 'SUSPICIOUS_MOVEMENT',
    title: 'Suspicious movement',
    desc: 'Elevated tilt or deceleration warning logged without escalating to SOS countdown.',
  },
  {
    id: 'POSSIBLE_ACCIDENT',
    title: 'Possible accident',
    desc: 'Multi-sensor correlation inside the time window starts the 15–20s cancellation countdown.',
  },
  {
    id: 'CONFIRMED_EMERGENCY_ALERT',
    title: 'Confirmed emergency alert',
    desc: 'Un-cancelled countdown or manual SOS dispatches emergency records and notifications.',
  },
];

export const AccidentDetectionPage: React.FC = () => {
  const { snapshot, updateThresholds, setBenchModalOpen } = useSafeRoute();
  const [form, setForm] = useState<DetectionThresholds | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (snapshot?.thresholds && !form) {
      setForm(snapshot.thresholds);
    }
  }, [snapshot?.thresholds, form]);

  if (!snapshot || !form) return null;

  const analysis = snapshot.latestAnalysis;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    setErrorMsg(null);
    const err = await updateThresholds(form);
    if (err) {
      setErrorMsg(err);
    } else {
      setSavedMsg('Multi-sensor fusion thresholds saved to backend.');
    }
  };

  const handleResetDefaults = () => {
    setForm({
      warningGForce: 1.85,
      accidentGForce: 2.85,
      suddenDeltaGThreshold: 1.15,
      warningTiltDeg: 28,
      rolloverTiltDeg: 48,
      gyroRateThresholdDegS: 95,
      vibrationWarningThreshold: 55,
      vibrationImpactThreshold: 80,
      correlationWindowSec: 5,
      postImpactStopSpeedKmh: 8,
      requireMultiSensorConfirm: true,
      countdownSeconds: 15,
    });
  };

  return (
    <div className="space-y-6">
      {/* Live 5-Signal Rule-Based Classification & Explanation */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-sky-400" />
              <h2 className="text-base font-semibold text-white">
                Intelligent Multi-Sensor Classification &amp; Explanation
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              SafeRoute never declares an accident from vibration alone. Five independent rules
              are evaluated across a short temporal window before escalating.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setBenchModalOpen(true)}
            className="px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg whitespace-nowrap shrink-0"
          >
            Test Scenarios in Bench Simulator
          </button>
        </div>

        {/* 5-Tier Event Classification Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {CLASSIFICATION_TIERS.map((tier) => {
            const active = analysis?.classification === tier.id;
            return (
              <div
                key={tier.id}
                className={`p-3.5 rounded-lg border transition-colors ${
                  active
                    ? 'bg-sky-500/15 border-sky-400/70'
                    : 'bg-[#070B15] border-slate-800/80 opacity-80'
                }`}
              >
                <div className="text-xs font-semibold text-white">{tier.title}</div>
                <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">{tier.desc}</p>
              </div>
            );
          })}
        </div>

        {/* Current Event Explanation Box */}
        <div className="p-4 rounded-xl bg-[#070B15] border border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-mono text-sky-400">
              ACTIVE CLASSIFICATION:{' '}
              <span className="text-white font-semibold">
                {analysis ? analysis.label : 'Awaiting Telemetry'}
              </span>
            </div>
            {analysis && (
              <div className="text-[11px] font-mono text-slate-500">
                Evaluated {new Date(analysis.evaluatedAt).toLocaleTimeString()}
              </div>
            )}
          </div>

          <p className="text-sm text-slate-200 leading-relaxed">
            {analysis
              ? analysis.explanation
              : 'No live Arduino UNO or Bench Simulator packets received yet. Connect hardware via the Laptop Python Bridge or run a scenario to inspect real-time multi-sensor classification reasoning.'}
          </p>

          {/* 5 Signal Checks Breakdown */}
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 pt-2">
            {[
              {
                label: '1. Accel / Decel',
                active: analysis?.signals.suddenAccelDecel ?? false,
                detail: analysis?.signals.accelDetail ?? 'No packet',
              },
              {
                label: '2. Orientation',
                active: analysis?.signals.unusualOrientation ?? false,
                detail: analysis?.signals.orientationDetail ?? 'No packet',
              },
              {
                label: '3. SW-420 Shock',
                active: analysis?.signals.impactVibration ?? false,
                detail: analysis?.signals.vibrationDetail ?? 'No packet',
              },
              {
                label: '4. Time Window',
                active: analysis?.signals.windowCorrelated ?? false,
                detail: analysis?.signals.windowDetail ?? 'No packet',
              },
              {
                label: '5. Pre/Post Speed',
                active: analysis?.signals.movementChangeDetected ?? false,
                detail: analysis?.signals.movementDetail ?? 'No packet',
              },
            ].map((sig) => (
              <div
                key={sig.label}
                className="p-3 rounded-lg bg-[#0C1322] border border-slate-800/90 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-1 text-xs font-semibold text-white">
                  <span>{sig.label}</span>
                  {sig.active ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">{sig.detail}</p>
              </div>
            ))}
          </div>

          <div className="pt-2 flex items-start gap-2 text-[11px] text-slate-400">
            <Info className="w-3.5 h-3.5 text-slate-500 mt-0.5 shrink-0" />
            <span>
              Rule-based multi-sensor analysis reduces false alerts from potholes, speed
              breakers, and sudden braking, but does not guarantee 100% accident detection across
              every real-world collision scenario.
            </span>
          </div>
        </div>
      </div>

      {/* Configurable Rule Thresholds */}
      <form
        onSubmit={handleSave}
        className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Configurable Multi-Sensor Thresholds &amp; Cancellation Timer
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Tune inertial, vibration, temporal correlation, movement drop, and 15–20s
              cancellation countdown parameters.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 rounded-lg flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Recommended</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <div className="flex justify-between text-xs mb-2">
              <label className="text-slate-300 font-medium">Warning G-Force Threshold</label>
              <span className="font-mono text-amber-400">{form.warningGForce.toFixed(2)} g</span>
            </div>
            <input
              type="range"
              min={1.2}
              max={4.0}
              step={0.05}
              value={form.warningGForce}
              onChange={(e) => setForm({ ...form, warningGForce: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-2">
              <label className="text-slate-300 font-medium">Accident Impact G-Force</label>
              <span className="font-mono text-red-400">{form.accidentGForce.toFixed(2)} g</span>
            </div>
            <input
              type="range"
              min={1.8}
              max={8.0}
              step={0.05}
              value={form.accidentGForce}
              onChange={(e) => setForm({ ...form, accidentGForce: Number(e.target.value) })}
              className="w-full accent-red-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-2">
              <label className="text-slate-300 font-medium">Sudden Delta-G Change (ΔG)</label>
              <span className="font-mono text-sky-400">
                {form.suddenDeltaGThreshold.toFixed(2)} g
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={4.0}
              step={0.05}
              value={form.suddenDeltaGThreshold}
              onChange={(e) =>
                setForm({ ...form, suddenDeltaGThreshold: Number(e.target.value) })
              }
              className="w-full accent-sky-400"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-2">
              <label className="text-slate-300 font-medium">Rollover Tilt Angle Limit</label>
              <span className="font-mono text-red-400">{form.rolloverTiltDeg}°</span>
            </div>
            <input
              type="range"
              min={30}
              max={85}
              step={1}
              value={form.rolloverTiltDeg}
              onChange={(e) => setForm({ ...form, rolloverTiltDeg: Number(e.target.value) })}
              className="w-full accent-red-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-2">
              <label className="text-slate-300 font-medium">SW-420 Shock Impact Threshold</label>
              <span className="font-mono text-orange-400">{form.vibrationImpactThreshold}%</span>
            </div>
            <input
              type="range"
              min={40}
              max={100}
              step={1}
              value={form.vibrationImpactThreshold}
              onChange={(e) =>
                setForm({ ...form, vibrationImpactThreshold: Number(e.target.value) })
              }
              className="w-full accent-orange-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-2">
              <label className="text-slate-300 font-medium">
                Sensor Correlation Time Window
              </label>
              <span className="font-mono text-sky-400">{form.correlationWindowSec} sec</span>
            </div>
            <input
              type="range"
              min={2}
              max={12}
              step={1}
              value={form.correlationWindowSec}
              onChange={(e) =>
                setForm({ ...form, correlationWindowSec: Number(e.target.value) })
              }
              className="w-full accent-sky-400"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-2">
              <label className="text-slate-300 font-medium">
                Post-Impact Stationary Speed Threshold
              </label>
              <span className="font-mono text-slate-200">
                ≤ {form.postImpactStopSpeedKmh} km/h
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={25}
              step={1}
              value={form.postImpactStopSpeedKmh}
              onChange={(e) =>
                setForm({ ...form, postImpactStopSpeedKmh: Number(e.target.value) })
              }
              className="w-full accent-sky-400"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-2">
              <label className="text-slate-300 font-medium">
                Cancellation Countdown Timer (15–20s)
              </label>
              <span className="font-mono text-emerald-400">{form.countdownSeconds} seconds</span>
            </div>
            <input
              type="range"
              min={15}
              max={20}
              step={1}
              value={form.countdownSeconds}
              onChange={(e) =>
                setForm({ ...form, countdownSeconds: Number(e.target.value) })
              }
              className="w-full accent-emerald-400"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.requireMultiSensorConfirm}
              onChange={(e) =>
                setForm({ ...form, requireMultiSensorConfirm: e.target.checked })
              }
              className="w-4 h-4 rounded accent-sky-500"
            />
            <span className="text-xs text-slate-300">
              Enforce multi-sensor correlation (never declare accident from vibration alone)
            </span>
          </label>

          <button
            type="submit"
            className="px-5 py-2.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Check className="w-4 h-4" />
            <span>Save Thresholds</span>
          </button>
        </div>

        {savedMsg && <div className="text-xs text-emerald-400">{savedMsg}</div>}
        {errorMsg && <div className="text-xs text-red-400">{errorMsg}</div>}
      </form>
    </div>
  );
};
