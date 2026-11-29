import React, { useState } from 'react';
import { Activity, Check, Copy, Cpu, KeyRound, Radio, RefreshCw, Usb } from 'lucide-react';
import { useSafeRoute } from '../context/SafeRouteContext';
import { ConfirmDialog } from '../components/ConfirmDialog';

const PRODUCTION_TELEMETRY_URL = 'https://chakra-py-qsxj.vercel.app/api/telemetry';

const CANONICAL_PAYLOAD_EXAMPLE = `{
  "accelX": -0.140,
  "accelY": -0.019,
  "accelZ": -0.986,
  "accelerationMagnitude": 0.996,
  "tiltAngle": 31.45,
  "vibration": false,
  "recentVibration": false,
  "mpuReady": true,
  "accidentWarning": false,
  "accidentConfirmed": false,
  "manualSOS": false,
  "testMode": false,
  "buttonPressed": false,
  "gpsValid": false,
  "latitude": 0.000000,
  "longitude": 0.000000,
  "satellites": 0,
  "warningSecondsLeft": 0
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
      ? 'CONNECTED'
      : hardwareConnectionLabel === 'DEVICE_OFFLINE'
      ? 'DISCONNECTED'
      : 'WAITING FOR DATA';

  const connColorClass =
    hardwareConnectionLabel === 'DEVICE_ONLINE'
      ? 'text-emerald-400'
      : hardwareConnectionLabel === 'DEVICE_OFFLINE'
      ? 'text-red-400'
      : 'text-slate-400';

  const onlineSensors = device.components.filter((c) => c.available).length;
  const sensorStatusSummary =
    hardwareConnectionLabel === 'DEVICE_ONLINE'
      ? `${onlineSensors}/${device.components.length} Modules Active`
      : 'No Live Sensor Data';

  const arduinoSnippet = `// SafeRoute Arduino UNO R3 USB Serial Telemetry Sketch (57600 baud)
// Hardware: Arduino UNO R3 + MPU6050 (A4/A5) + SW-420 (D2) + NEO-6M (D4/D3) + Buzzer (D8) + Button (D7)
// Note: Arduino UNO has no built-in Wi-Fi and stores NO API secrets.
// Connect via USB cable to your laptop running: python bridge/saferoute_bridge.py --baud 57600

#include <Wire.h>
#include <SoftwareSerial.h>
#include <TinyGPSPlus.h>

const int SW420_PIN = 2;
const int GPS_RX_PIN = 4; // Connect to NEO-6M TX
const int GPS_TX_PIN = 3; // Connect to NEO-6M RX
const int BUTTON_PIN = 7; // INPUT_PULLUP (LOW when pressed)
const int BUZZER_PIN = 8; // Active buzzer output

SoftwareSerial gpsSerial(GPS_RX_PIN, GPS_TX_PIN);
TinyGPSPlus gps;

const int MPU_ADDR = 0x68;
unsigned long lastSendMs = 0;

void setup() {
  Serial.begin(57600);
  gpsSerial.begin(9600);
  Wire.begin();

  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x6B);
  Wire.write(0);
  Wire.endTransmission(true);

  pinMode(SW420_PIN, INPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
}

void loop() {
  while (gpsSerial.available() > 0) {
    gps.encode(gpsSerial.read());
  }

  // Listen for optional buzzer control from Python Bridge
  if (Serial.available() > 0) {
    String cmd = Serial.readStringUntil('\\n');
    cmd.trim();
    if (cmd == "BUZZER_ON") digitalWrite(BUZZER_PIN, HIGH);
    if (cmd == "BUZZER_OFF") digitalWrite(BUZZER_PIN, LOW);
  }

  if (millis() - lastSendMs >= 500) {
    lastSendMs = millis();

    Wire.beginTransmission(MPU_ADDR);
    Wire.write(0x3B);
    Wire.endTransmission(false);
    Wire.requestFrom(MPU_ADDR, 14, true);

    int16_t rawAx = (Wire.read() << 8) | Wire.read();
    int16_t rawAy = (Wire.read() << 8) | Wire.read();
    int16_t rawAz = (Wire.read() << 8) | Wire.read();
    Wire.read(); Wire.read(); // skip temp
    int16_t rawGx = (Wire.read() << 8) | Wire.read();
    int16_t rawGy = (Wire.read() << 8) | Wire.read();
    int16_t rawGz = (Wire.read() << 8) | Wire.read();

    float ax = (rawAx / 16384.0) * 9.81;
    float ay = (rawAy / 16384.0) * 9.81;
    float az = (rawAz / 16384.0) * 9.81;
    float gx = rawGx / 131.0;
    float gy = rawGy / 131.0;
    float gz = rawGz / 131.0;

    bool vibration = digitalRead(SW420_PIN) == HIGH;
    bool btnPressed = digitalRead(BUTTON_PIN) == LOW;
    bool gpsValid = gps.location.isValid();
    double lat = gpsValid ? gps.location.lat() : 0.0;
    double lng = gpsValid ? gps.location.lng() : 0.0;

    Serial.print("{\\"deviceId\\":\\"${device.id}\\",");
    Serial.print("\\"accelX\\":"); Serial.print(ax, 2); Serial.print(",");
    Serial.print("\\"accelY\\":"); Serial.print(ay, 2); Serial.print(",");
    Serial.print("\\"accelZ\\":"); Serial.print(az, 2); Serial.print(",");
    Serial.print("\\"gyroX\\":"); Serial.print(gx, 2); Serial.print(",");
    Serial.print("\\"gyroY\\":"); Serial.print(gy, 2); Serial.print(",");
    Serial.print("\\"gyroZ\\":"); Serial.print(gz, 2); Serial.print(",");
    Serial.print("\\"vibration\\":"); Serial.print(vibration ? "true" : "false"); Serial.print(",");
    Serial.print("\\"accidentDetected\\":false,");
    Serial.print("\\"warningCancelled\\":"); Serial.print(btnPressed ? "true" : "false"); Serial.print(",");
    Serial.print("\\"latitude\\":"); Serial.print(lat, 6); Serial.print(",");
    Serial.print("\\"longitude\\":"); Serial.print(lng, 6); Serial.print(",");
    Serial.print("\\"gpsValid\\":"); Serial.print(gpsValid ? "true" : "false"); Serial.print(",");
    Serial.print("\\"sos\\":false}");
    Serial.println();
  }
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
      {/* Arduino UNO Hardware Architecture & Connection Specs */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <Usb className="w-5 h-5 text-sky-400 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-white">
                {device.name || 'SafeRoute Arduino UNO'}
              </h2>
              <p className="text-xs text-slate-400 font-mono">
                Arduino UNO R3 → USB Serial (57600 baud) → Laptop Python Bridge → HTTPS → SafeRoute
              </p>
            </div>
          </div>
          <span className={`text-xs font-mono font-bold ${connColorClass}`}>
            STATUS: {connLabelText}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#070B15] border border-slate-800 rounded-lg p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400">Device Name</div>
            <div className="text-sm font-bold font-mono text-white">
              {device.name || 'SafeRoute Arduino UNO'}
            </div>
            <div className="text-[11px] font-mono text-slate-500">ID: {device.id}</div>
          </div>

          <div className="bg-[#070B15] border border-slate-800 rounded-lg p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400">Controller</div>
            <div className="text-sm font-bold font-mono text-white">
              {device.controller || 'Arduino UNO R3'}
            </div>
            <div className="text-[11px] font-mono text-slate-500">{device.mcu}</div>
          </div>

          <div className="bg-[#070B15] border border-slate-800 rounded-lg p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400">Connection Type</div>
            <div className="text-sm font-bold font-mono text-sky-300">
              {device.connectionType || 'USB Serial'}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              {hardwareTelemetry
                ? `${hardwareTelemetry.io.serialPort} @ ${hardwareTelemetry.io.baudRate} baud`
                : 'USB Cable (57600 baud)'}
            </div>
          </div>

          <div className="bg-[#070B15] border border-slate-800 rounded-lg p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400">Communication Bridge</div>
            <div className="text-sm font-bold font-mono text-emerald-300">
              {device.communicationBridge || 'Python'}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              {hardwareTelemetry ? hardwareTelemetry.io.bridgeName : 'Laptop Python Bridge'}
            </div>
          </div>

          <div className="bg-[#070B15] border border-slate-800 rounded-lg p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400">Connection Status</div>
            <div className={`text-sm font-bold font-mono ${connColorClass}`}>{connLabelText}</div>
            <div className="text-[11px] font-mono text-slate-500">
              Health: {device.healthSummary.replace(/_/g, ' ')}
            </div>
          </div>

          <div className="bg-[#070B15] border border-slate-800 rounded-lg p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400">Last Data Received</div>
            <div className="text-sm font-bold font-mono text-white truncate">
              {device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Never received'}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              {device.packetCount} Hardware · {device.demoPacketCount} Demo pkts
            </div>
          </div>

          <div className="bg-[#070B15] border border-slate-800 rounded-lg p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400">GPS Status</div>
            <div
              className={`text-sm font-bold font-mono ${
                gpsAvailable ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              {gpsAvailable ? 'GPS AVAILABLE' : 'GPS UNAVAILABLE'}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              NEO-6M (Pins D4/D3 · 9600 bps)
            </div>
          </div>

          <div className="bg-[#070B15] border border-slate-800 rounded-lg p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400">Sensor Status</div>
            <div className="text-sm font-bold font-mono text-white">{sensorStatusSummary}</div>
            <div className="text-[11px] font-mono text-slate-500 truncate">
              {device.lastTransmissionStatus}
            </div>
          </div>
        </div>
      </div>

      {/* Hardware Modules Availability & Health Table */}
      <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-800/80">
          <div className="flex items-start gap-3">
            <Cpu className="w-5 h-5 text-sky-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-white">
                Arduino UNO R3 Hardware Modules &amp; Pin Mapping
              </h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5">
                Vehicle: {device.vehicleLabel} ({device.vehiclePlate}) ·{' '}
                {hardwareTelemetry
                  ? `Bridge: ${hardwareTelemetry.io.bridgeName} · Port ${hardwareTelemetry.io.serialPort} @ ${hardwareTelemetry.io.baudRate} baud`
                  : 'Hardware link details populate once the Python Bridge transmits from Arduino UNO'}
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
                <th className="py-2.5 pr-4 font-medium">Arduino UNO Pins / Bus</th>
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

      {/* Python Bridge Connectivity, Endpoints & Arduino JSON Schema */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-white">
                Python Bridge Endpoints &amp; Device Key
              </h3>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-slate-400">
                Production Telemetry URL (Called by Laptop Python Bridge)
              </div>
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
                  {copiedUrl ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="p-3 bg-[#070B15] border border-slate-800 rounded-lg space-y-1 text-[11px] font-mono text-slate-400">
              <div className="text-slate-300 font-semibold flex items-center gap-1.5 mb-1">
                <Radio className="w-3.5 h-3.5 text-sky-400" />
                <span>Production API Routes</span>
              </div>
              <div>POST /api/telemetry · Arduino UNO telemetry via Python Bridge</div>
              <div>GET /api/telemetry/latest · Latest stored packet</div>
              <div>GET /api/telemetry/history · Historical telemetry</div>
              <div>POST /api/alerts &amp; GET /api/alerts · Alerts log</div>
              <div>POST /api/sos · Emergency SOS trigger</div>
              <div>POST /api/device/button · Physical push button cancel/SOS</div>
              <div>POST /api/hardware/status · Bridge USB disconnect reporting</div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-slate-400">
                Bridge Auth Header (x-device-key · stored on Laptop, NOT in Arduino)
              </div>
              <div className="px-3 py-2 bg-[#070B15] border border-slate-800 rounded-lg text-xs font-mono text-slate-200 break-all">
                {revealedKey ?? device.apiKeyMasked}
              </div>
              {revealedKey && (
                <p className="text-[11px] text-amber-400">
                  Export this as SAFEROUTE_DEVICE_KEY in your laptop Python Bridge environment. It
                  will be masked after reload.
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
                Administrator (ADMIN) sign-in is required to rotate the device key.
              </p>
            )}
          </div>

          <div className="bg-[#0C1322] border border-slate-800 rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-white">
              Arduino UNO Serial JSON Schema (Example)
            </h3>
            <p className="text-xs text-slate-400">
              Single-line JSON printed by Arduino UNO over USB Serial (57600 baud) and forwarded to
              SafeRoute by the Laptop Python Bridge.
            </p>
            <pre className="p-3.5 bg-[#060A13] border border-slate-800 rounded-lg text-[11px] font-mono text-sky-200 overflow-x-auto leading-relaxed">
              {CANONICAL_PAYLOAD_EXAMPLE}
            </pre>
          </div>
        </div>

        {/* Ready-to-Upload Arduino UNO Sketch */}
        <div className="lg:col-span-7 bg-[#0C1322] border border-slate-800 rounded-xl p-6 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Arduino UNO R3 USB Serial Sketch + Laptop Python Bridge
              </h3>
              <p className="text-xs text-slate-400">
                Upload this sketch to Arduino UNO R3, then run{' '}
                <code className="text-sky-300">python bridge/saferoute_bridge.py</code> on your
                laptop connected over USB.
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
        title="Rotate Arduino UNO / Python Bridge Device Key?"
        description="Rotating the device key will immediately invalidate the previous x-device-key. Update SAFEROUTE_DEVICE_KEY in your Laptop Python Bridge before reconnecting."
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
