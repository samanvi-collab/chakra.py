import React, { useState } from 'react';
import { Activity, Check, Copy, Cpu, KeyRound, Radio, RefreshCw } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import { ConfirmDialog } from '../components/ConfirmDialog';

const PRODUCTION_TELEMETRY_URL = 'https://chakra-py-qsxj.vercel.app/api/telemetry';

const CANONICAL_PAYLOAD_EXAMPLE = `{
  "deviceId": "SAFEROUTE_001",
  "accelX": 0.12,
  "accelY": 0.25,
  "accelZ": 9.81,
  "gyroX": 0.01,
  "gyroY": 0.02,
  "gyroZ": 0.03,
  "vibration": false,
  "accidentDetected": false,
  "latitude": 12.9716,
  "longitude": 77.5946,
  "gpsValid": true,
  "sos": false,
  "timestamp": "2026-11-28T06:30:00.000Z"
}`;

export const DeviceManagementPage: React.FC = () => {
  const { snapshot, authStatus, rotateDeviceKey } = useSafeRoute();
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [copiedSketch, setCopiedSketch] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);

  if (!snapshot) return null;

  const isAdmin = authStatus?.role === 'admin';

  const { device, hardwareConnectionLabel, gpsAvailable, hardwareTelemetry } = snapshot;
  const telemetryEndpoint = PRODUCTION_TELEMETRY_URL;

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

  const arduinoSnippet = `// SafeRoute ESP32 HTTPS Firmware Client (MPU6050 + SW-420 + NEO-6M + Buzzer + Button)
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

const char* serverURL = "https://chakra-py-qsxj.vercel.app/api/telemetry";
const char* DEVICE_KEY = "${revealedKey ?? '<YOUR_SAFEROUTE_DEVICE_KEY>'}";

// ISRG Root X1 CA Certificate (Let's Encrypt / Vercel HTTPS TLS Verification)
const char* ROOT_CA_CERT = R"EOF(
-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw
TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh
cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4
WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu
ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY
MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc
h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF
+0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX
6UA5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq
+sWT8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR
3qyHB5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j
3x+UCB5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b
0SHzUvKBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH
0ahmbWnOlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xD
k3SzynTnjh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaH
WBfEbwrbwqHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ1
3hef4Y53CIrU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQE
AwIBBjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY
9umbbjANBgkqhkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu
+ILlaS/V9lZLubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+
GnY+EgPbk6ZGQ3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X
/qkSsisRcOj/KKNFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCv
jHIInNzktHCgKQ5ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdN
bOhdjsnvzqvHu7UrTkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+N
xe5AW0wdeRlN8NwdCjNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R
1NbdWhscdCb+ZAJzVcoyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1
lvh+wjChP4kqKOJ2qxq4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi
0GE44Za4rF2LN9d11TPAmRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq
37Z0j4r7g1SgEEzwxA57demyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21
/+jh5Xos1AnX5iItreGCc=
-----END CERTIFICATE-----
)EOF";

void sendTelemetry(float ax, float ay, float az,
                   float gx, float gy, float gz,
                   bool vibration, bool accidentDetected,
                   double lat, double lng, bool gpsValid, bool sos) {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setCACert(ROOT_CA_CERT);

  HTTPClient http;
  if (!http.begin(client, serverURL)) return;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_KEY);

  String payload = "{";
  payload += "\\"deviceId\\":\\"${device.id}\\",";
  payload += "\\"accelX\\":" + String(ax, 3) + ",";
  payload += "\\"accelY\\":" + String(ay, 3) + ",";
  payload += "\\"accelZ\\":" + String(az, 3) + ",";
  payload += "\\"gyroX\\":" + String(gx, 2) + ",";
  payload += "\\"gyroY\\":" + String(gy, 2) + ",";
  payload += "\\"gyroZ\\":" + String(gz, 2) + ",";
  payload += "\\"vibration\\":" + String(vibration ? "true" : "false") + ",";
  payload += "\\"accidentDetected\\":" + String(accidentDetected ? "true" : "false") + ",";
  payload += "\\"latitude\\":" + String(lat, 6) + ",";
  payload += "\\"longitude\\":" + String(lng, 6) + ",";
  payload += "\\"gpsValid\\":" + String(gpsValid ? "true" : "false") + ",";
  payload += "\\"sos\\":" + String(sos ? "true" : "false");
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
              <h3 className="text-sm font-semibold text-white">ESP32 Production Endpoints &amp; Key</h3>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-slate-400">Production Telemetry URL (HTTPS POST JSON)</div>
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
                <span>Production API Routes</span>
              </div>
              <div>POST /api/telemetry · Live ESP32 telemetry</div>
              <div>GET /api/telemetry/latest · Latest stored packet</div>
              <div>GET /api/telemetry/history · Historical telemetry</div>
              <div>POST /api/alerts &amp; GET /api/alerts · Alerts log</div>
              <div>POST /api/sos · Emergency SOS trigger</div>
              <div>POST /api/device/button · Physical button cancel/SOS</div>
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
              disabled={!isAdmin}
              onClick={() => setConfirmRotateOpen(true)}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Rotate &amp; Reveal Device Key</span>
            </button>
            {!isAdmin && (
              <p className="text-[11px] text-amber-400">
                Administrator (ADMIN) sign-in is required to rotate the ESP32 device key.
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
