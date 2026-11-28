import React, { useState } from 'react';
import { Activity, Check, Copy, Cpu, KeyRound, Radio, RefreshCw } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import { ConfirmDialog } from '../components/ConfirmDialog';

const CANONICAL_PAYLOAD_EXAMPLE = `{
  "deviceId": "SAFEROUTE_001",
  "accelerationX": 0.04,
  "accelerationY": -0.02,
  "accelerationZ": 0.98,
  "gyroscopeX": 1.2,
  "gyroscopeY": -0.6,
  "gyroscopeZ": 0.4,
  "vibrationDetected": false,
  "latitude": 12.9716,
  "longitude": 77.5946,
  "gpsAvailable": true,
  "deviceStatus": "ONLINE",
  "eventType": "NORMAL"
}`;

export const DeviceManagementPage: React.FC = () => {
  const { snapshot, authStatus, rotateDeviceKey } = useSafeRoute();
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [copiedSketch, setCopiedSketch] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);

  if (!snapshot) return null;

  const isOperator = authStatus?.role === 'operator';

  const { device, hardwareConnectionLabel, gpsAvailable, hardwareTelemetry } = snapshot;
  const telemetryEndpoint = `${window.location.origin}/api/hardware/telemetry`;

  const connLabelText =
    hardwareConnectionLabel === 'DEVICE_ONLINE'
      ? 'DEVICE ONLINE'
      : hardwareConnectionLabel === 'DEVICE_OFFLINE'
      ? 'DEVICE OFFLINE'
      : 'WAITING FOR DATA';

  const connColorClass =
    hardwareConnectionLabel === 'DEVICE_ONLINE'
      ? 'text-emerald-400'
      : hardwareConnectionLabel === 'DEVICE_OFFLINE'
      ? 'text-red-400'
      : 'text-slate-400';

  const arduinoSnippet = `// SafeRoute ESP32 Hardware Client (MPU6050 + SW-420 + NEO-6M + Buzzer + Button)
#include <WiFi.h>
#include <HTTPClient.h>

const char* SERVER_URL = "${telemetryEndpoint}";
const char* DEVICE_KEY = "${revealedKey ?? '<YOUR_DEVICE_API_KEY>'}";

void sendTelemetry(float ax, float ay, float az,
                   float gx, float gy, float gz,
                   bool vibrationDetected, double lat, double lng,
                   bool gpsAvailable, const char* eventType) {
  if (WiFi.status() != WL_CONNECTED) return;
  HTTPClient http;
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_KEY);

  String payload = "{";
  payload += "\\"deviceId\\":\\"${device.id}\\",";
  payload += "\\"accelerationX\\":" + String(ax, 3) + ",";
  payload += "\\"accelerationY\\":" + String(ay, 3) + ",";
  payload += "\\"accelerationZ\\":" + String(az, 3) + ",";
  payload += "\\"gyroscopeX\\":" + String(gx, 2) + ",";
  payload += "\\"gyroscopeY\\":" + String(gy, 2) + ",";
  payload += "\\"gyroscopeZ\\":" + String(gz, 2) + ",";
  payload += "\\"vibrationDetected\\":" + String(vibrationDetected ? "true" : "false") + ",";
  payload += "\\"latitude\\":" + String(lat, 6) + ",";
  payload += "\\"longitude\\":" + String(lng, 6) + ",";
  payload += "\\"gpsAvailable\\":" + String(gpsAvailable ? "true" : "false") + ",";
  payload += "\\"deviceStatus\\":\\"ONLINE\\",";
  payload += "\\"eventType\\":\\"" + String(eventType) + "\\"";
  payload += "}";

  int httpCode = http.POST(payload);
  http.end();
}`;

  const handleRotate = async () => {
    setKeyError(null);
    const res = await rotateDeviceKey();
    if (res.error) {
      setKeyError(res.error);
    } else if (res.apiKey) {
      setRevealedKey(res.apiKey);
    }
  };

  return (
    <div className="space-y-6">
      {/* Device Overview KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-400">Device ID</div>
          <div className="text-base font-bold font-mono text-white">{device.id}</div>
          <div className="text-[11px] font-mono text-slate-500">
            {device.mcu} · {device.firmwareVersion}
          </div>
        </div>

        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-400">Connection Status</div>
          <div className={`text-base font-bold font-mono ${connColorClass}`}>{connLabelText}</div>
          <div className="text-[11px] font-mono text-slate-500">
            {gpsAvailable ? 'GPS AVAILABLE' : 'GPS UNAVAILABLE'}
          </div>
        </div>

        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-400">Last Communication Time</div>
          <div className="text-sm font-bold font-mono text-white">
            {device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Never received'}
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Health: {device.healthSummary.replace(/_/g, ' ')}
          </div>
        </div>

        <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-400">Data Transmission Status</div>
          <div className="text-sm font-bold font-mono text-sky-300 truncate">
            {device.packetCount} ESP32 pkts · {device.demoPacketCount} Demo pkts
          </div>
          <div className="text-[11px] text-slate-500 truncate">{device.lastTransmissionStatus}</div>
        </div>
      </div>

      {/* Hardware Modules Availability & Health Table */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-800/80">
          <div className="flex items-start gap-3">
            <Cpu className="w-5 h-5 text-sky-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-white">{device.name}</h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5">
                Vehicle: {device.vehicleLabel} ({device.vehiclePlate}) ·{' '}
                {hardwareTelemetry
                  ? `RSSI ${hardwareTelemetry.io.wifiRssiDbm} dBm · Batt ${hardwareTelemetry.io.batteryVoltage.toFixed(2)}V · Uptime ${hardwareTelemetry.io.uptimeSeconds}s`
                  : 'Hardware metrics populate after first real ESP32 packet'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono">
            <Activity className="w-4 h-4 text-sky-400" />
            <span>Health:</span>
            <span
              className={
                device.healthSummary === 'HEALTHY'
                  ? 'text-emerald-400 font-semibold'
                  : device.healthSummary === 'DEGRADED'
                  ? 'text-amber-400 font-semibold'
                  : 'text-slate-400 font-semibold'
              }
            >
              {device.healthSummary.replace(/_/g, ' ')}
            </span>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-400 border-b border-slate-800/80 font-mono">
              <tr>
                <th className="py-2.5 pr-4 font-medium">Module</th>
                <th className="py-2.5 pr-4 font-medium">Part Number</th>
                <th className="py-2.5 pr-4 font-medium">Interface / Pins</th>
                <th className="py-2.5 pr-4 font-medium">Sensor Availability</th>
                <th className="py-2.5 pr-4 font-medium">Role</th>
                <th className="py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {device.components.map((comp) => (
                <tr key={comp.id} className="text-slate-300">
                  <td className="py-3 pr-4 font-medium text-white whitespace-nowrap">
                    {comp.name}
                  </td>
                  <td className="py-3 pr-4 font-mono text-slate-400 whitespace-nowrap">
                    {comp.partNumber}
                  </td>
                  <td className="py-3 pr-4 font-mono text-slate-400 whitespace-nowrap">
                    {comp.interfaceBus}
                  </td>
                  <td className="py-3 pr-4 font-mono whitespace-nowrap">
                    <span className={comp.available ? 'text-emerald-400' : 'text-slate-500'}>
                      {comp.available ? 'AVAILABLE' : 'UNAVAILABLE'}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-slate-400">{comp.role}</td>
                  <td className="py-3 font-mono whitespace-nowrap">
                    <span
                      className={
                        comp.status === 'ONLINE'
                          ? 'text-emerald-400 font-semibold'
                          : comp.status === 'STANDBY'
                          ? 'text-amber-400 font-semibold'
                          : 'text-slate-500'
                      }
                    >
                      {comp.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ESP32 Backend Connectivity, Endpoints & JSON Schema */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-white">ESP32 Hardware Endpoints &amp; Key</h3>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-slate-400">Primary Telemetry Endpoint (POST JSON)</div>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 bg-[#070B15] border border-slate-800 rounded-lg text-xs font-mono text-sky-300 truncate">
                  {telemetryEndpoint}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(telemetryEndpoint);
                    setCopiedUrl(true);
                    setTimeout(() => setCopiedUrl(false), 1800);
                  }}
                  className="p-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-slate-200 shrink-0"
                  aria-label="Copy endpoint URL"
                >
                  {copiedUrl ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="p-3 bg-[#070B15] border border-slate-800 rounded-lg space-y-1 text-[11px] font-mono text-slate-400">
              <div className="text-slate-300 font-semibold flex items-center gap-1.5 mb-1">
                <Radio className="w-3.5 h-3.5 text-sky-400" />
                <span>Supported Hardware Routes</span>
              </div>
              <div>POST /api/hardware/telemetry · Live sensor telemetry</div>
              <div>POST /api/hardware/event · Accident / impact event</div>
              <div>POST /api/hardware/gps · GPS coordinate update</div>
              <div>POST /api/hardware/sos · Physical button SOS</div>
              <div>POST /api/hardware/status · Heartbeat / offline notice</div>
              <div>WS /ws · JSON frame type &quot;esp32:telemetry&quot;</div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-slate-400">Device Auth Header (x-device-key)</div>
              <div className="px-3 py-2 bg-[#070B15] border border-slate-800 rounded-lg text-xs font-mono text-slate-200 break-all">
                {revealedKey ?? device.apiKeyMasked}
              </div>
              {revealedKey && (
                <p className="text-[11px] text-amber-400">
                  Copy this key into your ESP32 firmware now. It will be masked after reload.
                </p>
              )}
              {keyError && <p className="text-[11px] text-red-400">{keyError}</p>}
            </div>

            <button
              type="button"
              disabled={!isOperator}
              onClick={() => setConfirmRotateOpen(true)}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Rotate &amp; Reveal Device Key</span>
            </button>
            {!isOperator && (
              <p className="text-[11px] text-amber-400">
                Operator sign-in is required to rotate the ESP32 device key.
              </p>
            )}
          </div>

          <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-white">Canonical ESP32 JSON Schema (Example)</h3>
            <p className="text-xs text-slate-400">
              Example JSON format expected from the ESP32 controller (illustrative schema, not live readings).
            </p>
            <pre className="p-3.5 bg-[#060A13] border border-slate-800 rounded-lg text-[11px] font-mono text-sky-200 overflow-x-auto leading-relaxed">
              {CANONICAL_PAYLOAD_EXAMPLE}
            </pre>
          </div>
        </div>

        {/* Ready-to-Flash ESP32 Code Snippet */}
        <div className="lg:col-span-7 bg-[#0C1322] border border-slate-800 rounded-xl p-6 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-white">
                ESP32 Firmware Telemetry Integration
              </h3>
              <p className="text-xs text-slate-400">
                Flash this HTTPClient function onto your ESP32 to stream MPU6050, SW-420, and NEO-6M data.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(arduinoSnippet);
                setCopiedSketch(true);
                setTimeout(() => setCopiedSketch(false), 1800);
              }}
              className="px-3 py-1.5 text-xs font-medium bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg flex items-center gap-1.5 shrink-0"
            >
              {copiedSketch ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedSketch ? 'Copied' : 'Copy Sketch'}</span>
            </button>
          </div>

          <pre className="p-4 bg-[#060A13] border border-slate-800 rounded-lg text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed flex-1">
            {arduinoSnippet}
          </pre>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRotateOpen}
        title="Rotate ESP32 Device API Key?"
        description="Rotating the device key will immediately invalidate the previous x-device-key. Your physical ESP32 firmware must be updated with the new key."
        confirmLabel="Rotate Device Key"
        danger
        onCancel={() => setConfirmRotateOpen(false)}
        onConfirm={async () => {
          setConfirmRotateOpen(false);
          await handleRotate();
        }}
      />
    </div>
  );
};
