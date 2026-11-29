# SafeRoute Laptop Python Bridge (Arduino UNO R3 → USB Serial → HTTPS)

Arduino UNO R3 does not have built-in Wi-Fi, so this Python bridge runs on the connected laptop to read JSON packets from the Arduino UNO over USB Serial (`57600` baud) and forward them securely to the SafeRoute backend over HTTPS.

## 1. Install Dependencies

Install the two Python packages directly on your laptop (no `requirements.txt` file is kept in the repository so cloud hosting platforms like Vercel do not misdetect the project as a Python web app):

```bash
pip install pyserial requests
```

## 2. Configure Credentials

Set your SafeRoute device key (copied from **Device Management** in the SafeRoute dashboard or matching `SAFEROUTE_DEVICE_KEY` on Vercel):

```bash
# macOS / Linux
export SAFEROUTE_DEVICE_KEY="your_device_key_here"

# Windows PowerShell
$env:SAFEROUTE_DEVICE_KEY="your_device_key_here"
```

## 3. Run the Bridge

```bash
# Auto-detect Arduino UNO USB serial port at 57600 baud
python bridge/saferoute_bridge.py

# Or specify serial port explicitly:
# Windows PowerShell:
python bridge/saferoute_bridge.py --port COM3 --baud 57600
# Linux:
python bridge/saferoute_bridge.py --port /dev/ttyACM0 --baud 57600
# macOS:
python bridge/saferoute_bridge.py --port /dev/cu.usbmodem1101 --baud 57600
```

## Optional CLI Flags

- `--url` (default: `https://chakra-py-qsxj.vercel.app`)
- `--port` (auto-detects if omitted; env `SAFEROUTE_SERIAL_PORT`)
- `--baud` (default: `57600`; env `SAFEROUTE_BAUD_RATE`)
- `--device-key` (env `SAFEROUTE_DEVICE_KEY`)
- `--device-id` (default: `SAFEROUTE_001`)
