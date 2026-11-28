#!/usr/bin/env python3
"""
SafeRoute Laptop Python Bridge
==============================
Reads single-line JSON telemetry from an Arduino UNO R3 over USB Serial (default 9600 baud)
and forwards sensor telemetry, accident events, button cancellations, and manual SOS events
to the SafeRoute backend over HTTPS.

Architecture:
  Arduino UNO R3 -> USB Serial (9600 baud) -> Laptop Python Bridge -> Wi-Fi HTTPS -> SafeRoute Backend
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import signal
import sys
import time
from typing import Any, Dict, Optional

import requests
import serial
import serial.tools.list_ports

DEFAULT_API_URL = os.getenv("SAFEROUTE_API_URL", "https://chakra-py-qsxj.vercel.app").rstrip("/")
DEFAULT_DEVICE_KEY = os.getenv("SAFEROUTE_DEVICE_KEY", "")
DEFAULT_BAUD_RATE = int(os.getenv("SAFEROUTE_BAUD_RATE", "9600"))
DEFAULT_SERIAL_PORT = os.getenv("SAFEROUTE_SERIAL_PORT", "")
DEFAULT_DEVICE_ID = os.getenv("SAFEROUTE_DEVICE_ID", "SAFEROUTE_001")

# Deduplication cooldowns (seconds)
ACCIDENT_DEDUP_WINDOW_SEC = 18.0
SOS_DEDUP_WINDOW_SEC = 18.0
CANCEL_DEDUP_WINDOW_SEC = 5.0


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
                "User-Agent": "SafeRoute-Python-Bridge/2.1",
            }
        )

        self.running = True
        self.last_accident_forwarded_at = 0.0
        self.last_sos_forwarded_at = 0.0
        self.last_cancel_forwarded_at = 0.0
        self.prev_accident_flag = False
        self.prev_sos_flag = False
        self.prev_cancel_flag = False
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

    def _write_serial_command(self, cmd: str) -> None:
        if self.serial_conn and self.serial_conn.is_open:
            try:
                self.serial_conn.write((cmd.strip() + "\n").encode("utf-8"))
            except Exception:
                pass

    def _normalize_arduino_payload(self, raw: Dict[str, Any]) -> Dict[str, Any]:
        ts = raw.get("timestamp")
        if not isinstance(ts, str) or not ts.strip():
            ts = utc_now_iso()

        payload: Dict[str, Any] = dict(raw)
        payload["deviceId"] = str(raw.get("deviceId") or self.device_id)
        payload["timestamp"] = ts
        payload["connectionType"] = "USB_SERIAL"
        payload["bridge"] = "PYTHON_BRIDGE"
        payload["serialPort"] = self.active_port or self.configured_port or "USB Serial"
        payload["baudRate"] = self.baud
        payload["deviceStatus"] = str(raw.get("deviceStatus") or "ONLINE")
        return payload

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

        accident_flag = bool(
            payload.get("accidentDetected")
            or str(payload.get("eventType", "")).upper() in ("POSSIBLE_ACCIDENT", "ACCIDENT")
        )
        sos_flag = bool(
            payload.get("sos")
            or str(payload.get("eventType", "")).upper() == "MANUAL_SOS"
        )
        cancel_flag = bool(
            payload.get("warningCancelled")
            or payload.get("cancelWarning")
            or payload.get("pushButtonPressed")
            or str(payload.get("eventType", "")).upper() == "FALSE_ALERT_CANCELLED"
        )

        # Deduplicate repeated accident flags across consecutive serial frames
        if accident_flag:
            if self.prev_accident_flag or (now - self.last_accident_forwarded_at) < ACCIDENT_DEDUP_WINDOW_SEC:
                payload["accidentDetected"] = False
                if payload.get("eventType") in ("POSSIBLE_ACCIDENT", "ACCIDENT"):
                    payload["eventType"] = "NORMAL"
            else:
                self.last_accident_forwarded_at = now
                log("ALERT", "New possible accident signal from Arduino UNO — forwarding to SafeRoute...")
        self.prev_accident_flag = accident_flag

        # Deduplicate repeated manual SOS flags across consecutive serial frames
        if sos_flag:
            if self.prev_sos_flag or (now - self.last_sos_forwarded_at) < SOS_DEDUP_WINDOW_SEC:
                payload["sos"] = False
                if payload.get("eventType") == "MANUAL_SOS":
                    payload["eventType"] = "NORMAL"
            else:
                self.last_sos_forwarded_at = now
                log("SOS", "Manual SOS signal from Arduino UNO — forwarding immediate dispatch...")
        self.prev_sos_flag = sos_flag

        # Handle physical push-button warning cancellation without duplicates
        if cancel_flag:
            if not self.prev_cancel_flag and (now - self.last_cancel_forwarded_at) >= CANCEL_DEDUP_WINDOW_SEC:
                self.last_cancel_forwarded_at = now
                cancel_res = self._post_json(
                    "/api/device/button",
                    {
                        "deviceId": payload["deviceId"],
                        "action": "cancel",
                        "timestamp": payload["timestamp"],
                    },
                )
                if cancel_res:
                    log("CANCEL", f"Button cancellation acknowledged -> alertState={cancel_res.get('alertState')}")
        self.prev_cancel_flag = cancel_flag

        # Forward telemetry packet to POST /api/telemetry
        result = self._post_json("/api/telemetry", payload)
        if result:
            alert_state = result.get("alertState", "NORMAL")
            workflow = result.get("workflowStatus", alert_state)
            classification = result.get("classification", "NORMAL_MOVEMENT")
            buzzer_cmd = bool(result.get("buzzerCommand", False))
            gps_text = (
                f"{payload.get('latitude')}, {payload.get('longitude')}"
                if payload.get("gpsValid")
                else "NO_GPS"
            )
            log(
                "TX_OK",
                f"Stored #{result.get('recordId', '-')} | state={workflow} | "
                f"class={classification} | gps={gps_text} | buzzer={'ON' if buzzer_cmd else 'OFF'}",
            )
            self._write_serial_command("BUZZER_ON" if buzzer_cmd else "BUZZER_OFF")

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
        help="Serial baud rate matching Arduino Serial.begin() (default: 9600)",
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
