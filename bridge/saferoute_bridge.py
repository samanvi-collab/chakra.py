#!/usr/bin/env python3
"""
SafeRoute Laptop Python Bridge
==============================
Reads single-line JSON telemetry from an Arduino UNO R3 over USB Serial (default 57600 baud)
and forwards sensor telemetry, accident events, button cancellations, and manual SOS events
to the SafeRoute backend over HTTPS.

Architecture:
  Arduino UNO R3 -> USB Serial (57600 baud) -> Laptop Python Bridge -> HTTPS -> SafeRoute Backend
"""

from __future__ import annotations

import argparse
from collections import deque
import datetime
import json
import math
import os
import signal
import sys
import time
from typing import Any, Deque, Dict, Optional, Tuple

import requests
import serial
import serial.tools.list_ports

DEFAULT_API_URL = os.getenv("SAFEROUTE_API_URL", "https://chakra-py-qsxj.vercel.app").rstrip("/")
DEFAULT_DEVICE_KEY = os.getenv("SAFEROUTE_DEVICE_KEY", "")
DEFAULT_BAUD_RATE = int(os.getenv("SAFEROUTE_BAUD_RATE", "57600"))
DEFAULT_SERIAL_PORT = os.getenv("SAFEROUTE_SERIAL_PORT", "")
DEFAULT_DEVICE_ID = os.getenv("SAFEROUTE_DEVICE_ID", "SAFEROUTE_001")

ACCEL_PEAK_WINDOW_SEC = 4.0


def utc_now_iso() -> str:
    return (
        datetime.datetime.now(datetime.timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def log(level: str, message: str) -> None:
    ts = datetime.datetime.now().strftime("%H:%M:%S")
    print(f"[{ts}] [{level}] {message}", flush=True)


def auto_detect_arduino_port() -> Optional[str]:
    ports = list(serial.tools.list_ports.comports())
    if not ports:
        return None
    for port in ports:
        desc = f"{port.description} {port.manufacturer or ''} {port.hwid or ''}".lower()
        if any(k in desc for k in ("arduino", "uno", "ch340", "usb serial", "ttyacm", "ttyusb", "usbmodem")):
            return port.device
    return ports[0].device


def _safe_float(value: Any, default: float = 0.0) -> float:
    if isinstance(value, bool) or value is None:
        return default
    try:
        num = float(value)
    except (TypeError, ValueError):
        return default
    return num if math.isfinite(num) else default


class SafeRouteBridge:
    def __init__(
        self,
        port: Optional[str],
        baud: int,
        api_url: str,
        device_key: str,
        device_id: str,
        timeout_sec: float = 10.0,
    ) -> None:
        self.configured_port = port.strip() if port else ""
        self.active_port: Optional[str] = None
        self.baud = baud
        self.api_url = api_url.rstrip("/")
        self.device_key = device_key.strip()
        self.device_id = device_id.strip() or "SAFEROUTE_001"
        self.timeout_sec = timeout_sec

        self.session = requests.Session()
        self.session.headers.update(
            {
                "Content-Type": "application/json",
                "Accept": "application/json",
                "x-device-key": self.device_key,
                "User-Agent": "SafeRoute-Python-Bridge/2.2",
            }
        )

        self.running = True
        self.prev_accident_active = False
        self.prev_accident_warning = False
        self.prev_sos_active = False
        self.prev_cancel_flag = False
        # Sliding 4-second window: (monotonic_ts, magnitude_g, accelX, accelY, accelZ, tiltAngle)
        self.accel_window: Deque[Tuple[float, float, float, float, float, Optional[float]]] = deque()
        self.serial_conn: Optional[serial.Serial] = None

    def stop(self) -> None:
        self.running = False
        if self.serial_conn and self.serial_conn.is_open:
            try:
                self.serial_conn.close()
            except Exception:
                pass

    def _post_json(self, path: str, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        url = f"{self.api_url}{path}"
        try:
            resp = self.session.post(url, json=payload, timeout=self.timeout_sec, verify=True)
        except requests.exceptions.SSLError as exc:
            log("ERROR", f"TLS/HTTPS verification failed for {url}: {exc}")
            return None
        except requests.exceptions.Timeout:
            log("ERROR", f"HTTPS request timed out ({self.timeout_sec}s): POST {path}")
            return None
        except requests.exceptions.RequestException as exc:
            log("ERROR", f"Network error reaching {url}: {exc}")
            return None

        try:
            data = resp.json() if resp.text.strip() else {}
        except ValueError:
            data = {"raw": resp.text[:200]}

        if resp.status_code in (200, 201):
            return data

        if resp.status_code == 401:
            log(
                "AUTH_ERROR",
                f"Backend rejected x-device-key (HTTP 401) on {path}. "
                f"Verify SAFEROUTE_DEVICE_KEY matches your SafeRoute server/dashboard.",
            )
        elif resp.status_code == 503:
            err_msg = data.get("error", "Database unavailable")
            log("DB_ERROR", f"Backend database unavailable (HTTP 503): {err_msg}")
        else:
            log("HTTP_ERROR", f"POST {path} failed (HTTP {resp.status_code}): {data}")
        return None

    def notify_offline(self) -> None:
        if not self.device_key:
            return
        self._post_json(
            "/api/hardware/status",
            {
                "deviceId": self.device_id,
                "deviceStatus": "OFFLINE",
                "connectionType": "USB_SERIAL",
                "bridge": "PYTHON_BRIDGE",
                "serialPort": self.active_port or self.configured_port or "USB Serial",
                "baudRate": self.baud,
                "timestamp": utc_now_iso(),
            },
        )

    def _normalize_arduino_payload(self, raw: Dict[str, Any]) -> Dict[str, Any]:
        ts = raw.get("timestamp")
        if not isinstance(ts, str) or not ts.strip():
            ts = utc_now_iso()

        # Fail safe: treat missing testMode as true
        test_mode = True if "testMode" not in raw else bool(raw.get("testMode"))

        payload: Dict[str, Any] = dict(raw)
        payload["deviceId"] = str(raw.get("deviceId") or self.device_id)
        payload["timestamp"] = ts
        payload["connectionType"] = "USB_SERIAL"
        payload["bridge"] = "PYTHON_BRIDGE"
        payload["serialPort"] = self.active_port or self.configured_port or "USB Serial"
        payload["baudRate"] = self.baud
        payload["deviceStatus"] = str(raw.get("deviceStatus") or "ONLINE")
        payload["accelUnit"] = "g"
        payload["testMode"] = test_mode
        return payload

    def _record_and_get_peak_accel(
        self, now: float, raw: Dict[str, Any]
    ) -> Tuple[float, float, float, float, Optional[float]]:
        ax = _safe_float(raw.get("accelX", raw.get("accelerationX", raw.get("ax"))), 0.0)
        ay = _safe_float(raw.get("accelY", raw.get("accelerationY", raw.get("ay"))), 0.0)
        az = _safe_float(raw.get("accelZ", raw.get("accelerationZ", raw.get("az"))), 1.0)
        computed_mag = math.sqrt(ax * ax + ay * ay + az * az)
        mag = _safe_float(raw.get("accelerationMagnitude"), computed_mag)
        if mag <= 0.0 and computed_mag > 0.0:
            mag = computed_mag

        tilt_raw = raw.get("tiltAngle")
        tilt_val: Optional[float] = None
        if tilt_raw is not None and not isinstance(tilt_raw, bool):
            try:
                t = float(tilt_raw)
                if math.isfinite(t):
                    tilt_val = t
            except (TypeError, ValueError):
                tilt_val = None

        self.accel_window.append((now, mag, ax, ay, az, tilt_val))
        cutoff = now - ACCEL_PEAK_WINDOW_SEC
        while self.accel_window and self.accel_window[0][0] < cutoff:
            self.accel_window.popleft()

        peak = max(self.accel_window, key=lambda item: item[1])
        return peak[1], peak[2], peak[3], peak[4], peak[5]

    def process_arduino_line(self, line: str) -> None:
        line = line.strip()
        if not line:
            return
        if not line.startswith("{"):
            log("ARDUINO", line)
            return

        try:
            raw = json.loads(line)
        except json.JSONDecodeError as exc:
            log("WARN", f"Malformed JSON from Arduino UNO ({exc}): {line[:120]}")
            return

        if not isinstance(raw, dict):
            log("WARN", f"Expected JSON object from Arduino UNO, got {type(raw).__name__}")
            return

        payload = self._normalize_arduino_payload(raw)
        now = time.monotonic()
        peak_mag, peak_ax, peak_ay, peak_az, peak_tilt = self._record_and_get_peak_accel(now, raw)

        test_mode = bool(payload["testMode"])
        accident_warning = bool(raw.get("accidentWarning", False))
        accident_confirmed = bool(raw.get("accidentConfirmed", False))
        manual_sos = bool(raw.get("manualSOS", False))

        legacy_accident = bool(
            raw.get("accidentDetected")
            or str(raw.get("eventType", "")).upper() in ("POSSIBLE_ACCIDENT", "ACCIDENT")
        )
        legacy_sos = bool(
            raw.get("sos")
            or str(raw.get("eventType", "")).upper() == "MANUAL_SOS"
        )

        accident_active = accident_warning or accident_confirmed or legacy_accident
        sos_active = manual_sos or legacy_sos
        cancelled_from_warning = self.prev_accident_warning and (
            not accident_warning and not accident_confirmed and not manual_sos
        )
        legacy_cancel = bool(
            raw.get("warningCancelled")
            or raw.get("cancelWarning")
            or str(raw.get("eventType", "")).upper() == "FALSE_ALERT_CANCELLED"
        )
        cancel_active = cancelled_from_warning or legacy_cancel

        if not isinstance(payload.get("eventType"), str) or not str(payload.get("eventType")).strip():
            payload["eventType"] = "NORMAL"

        # Rising-edge event detection only; testMode never triggers real emergencies
        if not test_mode:
            if accident_active and not self.prev_accident_active:
                payload["accelX"] = round(peak_ax, 3)
                payload["accelY"] = round(peak_ay, 3)
                payload["accelZ"] = round(peak_az, 3)
                payload["accelerationMagnitude"] = round(peak_mag, 3)
                if peak_tilt is not None:
                    payload["tiltAngle"] = round(peak_tilt, 2)
                payload["eventType"] = "POSSIBLE_ACCIDENT"
                payload["accidentDetected"] = True
                log(
                    "ALERT",
                    f"Possible accident rising edge from Arduino UNO (peak {peak_mag:.2f}g) — forwarding to SafeRoute...",
                )
            else:
                payload["accidentDetected"] = False
                if str(payload.get("eventType", "")).upper() in ("POSSIBLE_ACCIDENT", "ACCIDENT"):
                    payload["eventType"] = "NORMAL"

            if sos_active and not self.prev_sos_active:
                payload["eventType"] = "MANUAL_SOS"
                payload["sos"] = True
                log("SOS", "Manual SOS rising edge from Arduino UNO — forwarding immediate dispatch...")
            else:
                payload["sos"] = False
                if str(payload.get("eventType", "")).upper() == "MANUAL_SOS":
                    payload["eventType"] = "NORMAL"

            if cancel_active and not self.prev_cancel_flag:
                payload["eventType"] = "FALSE_ALERT_CANCELLED"
                payload["pushButtonPressed"] = True
                payload["warningCancelled"] = True
                log("CANCEL", "Warning cancelled on Arduino UNO — forwarding cancellation to SafeRoute...")
            else:
                payload["warningCancelled"] = False
                payload["pushButtonPressed"] = False
                if str(payload.get("eventType", "")).upper() == "FALSE_ALERT_CANCELLED":
                    payload["eventType"] = "NORMAL"
        else:
            payload["accidentDetected"] = False
            payload["sos"] = False
            payload["warningCancelled"] = False
            payload["pushButtonPressed"] = False
            payload["eventType"] = "TEST_EVENT" if (accident_active or sos_active) else "NORMAL"
            if (accident_active and not self.prev_accident_active) or (
                sos_active and not self.prev_sos_active
            ):
                log("TEST", "Test-mode event from Arduino UNO forwarded (testMode=true, no emergency dispatch).")

        self.prev_accident_active = accident_active
        self.prev_accident_warning = accident_warning
        self.prev_sos_active = sos_active
        self.prev_cancel_flag = cancel_active

        # Forward telemetry packet to POST /api/telemetry
        result = self._post_json("/api/telemetry", payload)
        if result:
            alert_state = result.get("alertState", "NORMAL")
            workflow = result.get("workflowStatus", alert_state)
            classification = result.get("classification", "NORMAL_MOVEMENT")
            mode_tag = "TEST" if test_mode else "LIVE"
            gps_text = (
                f"{payload.get('latitude')}, {payload.get('longitude')}"
                if payload.get("gpsValid")
                else "NO_GPS"
            )
            log(
                "TX_OK",
                f"[{mode_tag}] Stored #{result.get('recordId', '-')} | state={workflow} | "
                f"class={classification} | gps={gps_text}",
            )

    def run(self) -> int:
        if not self.device_key:
            log(
                "ERROR",
                "Missing device key. Set SAFEROUTE_DEVICE_KEY or pass --device-key <key> "
                "(find it on the SafeRoute Device Management page).",
            )
            return 2

        log("INFO", f"SafeRoute Python Bridge starting -> Backend: {self.api_url}/api/telemetry")
        log("INFO", f"Serial configuration: baud={self.baud}, port={self.configured_port or 'AUTO-DETECT'}")

        was_connected = False

        while self.running:
            target_port = self.configured_port or auto_detect_arduino_port()
            if not target_port:
                if was_connected:
                    was_connected = False
                    self.notify_offline()
                log("WAIT", "No USB serial port found. Plug in Arduino UNO R3 via USB...")
                time.sleep(3.0)
                continue

            try:
                self.active_port = target_port
                log("SERIAL", f"Connecting to Arduino UNO on {target_port} @ {self.baud} baud...")
                with serial.Serial(target_port, self.baud, timeout=1.5) as ser:
                    self.serial_conn = ser
                    was_connected = True
                    # Arduino UNO resets on USB serial open; allow bootloader ~2s
                    time.sleep(2.0)
                    ser.reset_input_buffer()
                    log("SERIAL", f"Connected to Arduino UNO on {target_port}. Streaming telemetry...")

                    while self.running:
                        raw_bytes = ser.readline()
                        if not raw_bytes:
                            continue
                        try:
                            text_line = raw_bytes.decode("utf-8", errors="replace")
                        except Exception:
                            continue
                        self.process_arduino_line(text_line)

            except serial.SerialException as exc:
                self.serial_conn = None
                if was_connected:
                    log("DISCONNECTED", f"USB Serial connection lost ({exc}). Notifying SafeRoute...")
                    self.notify_offline()
                    was_connected = False
                else:
                    log("ERROR", f"Unable to open {target_port}: {exc}")
                time.sleep(2.5)
            except OSError as exc:
                self.serial_conn = None
                if was_connected:
                    log("DISCONNECTED", f"OS Serial error ({exc}). Reconnecting...")
                    self.notify_offline()
                    was_connected = False
                time.sleep(2.5)
            except KeyboardInterrupt:
                break

        if was_connected:
            self.notify_offline()
        log("INFO", "SafeRoute Python Bridge stopped.")
        return 0


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="SafeRoute Arduino UNO USB-Serial to HTTPS Python Bridge"
    )
    parser.add_argument(
        "--port",
        default=DEFAULT_SERIAL_PORT,
        help="USB serial port (e.g. COM3 on Windows, /dev/ttyACM0 on Linux, /dev/cu.usbmodem* on macOS). Auto-detects if omitted.",
    )
    parser.add_argument(
        "--baud",
        type=int,
        default=DEFAULT_BAUD_RATE,
        help="Serial baud rate matching Arduino Serial.begin() (default: 57600)",
    )
    parser.add_argument(
        "--url",
        default=DEFAULT_API_URL,
        help=f"SafeRoute backend base URL (default: {DEFAULT_API_URL})",
    )
    parser.add_argument(
        "--device-key",
        default=DEFAULT_DEVICE_KEY,
        help="SafeRoute device API key sent in x-device-key header (or set SAFEROUTE_DEVICE_KEY env var)",
    )
    parser.add_argument(
        "--device-id",
        default=DEFAULT_DEVICE_ID,
        help="Fallback deviceId if omitted by Arduino sketch (default: SAFEROUTE_001)",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    bridge = SafeRouteBridge(
        port=args.port,
        baud=args.baud,
        api_url=args.url,
        device_key=args.device_key,
        device_id=args.device_id,
    )

    def handle_sig(_signum: int, _frame: Any) -> None:
        bridge.stop()

    signal.signal(signal.SIGINT, handle_sig)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, handle_sig)

    return bridge.run()


if __name__ == "__main__":
    sys.exit(main())
