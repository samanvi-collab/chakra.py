-- SafeRoute Production PostgreSQL Schema (Supabase)
-- Run this script once in your Supabase SQL Editor before deploying to production.

CREATE TABLE IF NOT EXISTS saferoute_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('user', 'operator', 'admin')),
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_saferoute_users_email ON saferoute_users (email);

-- If upgrading from an earlier SafeRoute schema where only 'esp32' was allowed, also run:
-- ALTER TABLE saferoute_telemetry DROP CONSTRAINT IF EXISTS saferoute_telemetry_source_check;
-- ALTER TABLE saferoute_telemetry ADD CONSTRAINT saferoute_telemetry_source_check CHECK (source IN ('arduino', 'esp32', 'bench-sim'));

CREATE TABLE IF NOT EXISTS saferoute_telemetry (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('arduino', 'esp32', 'bench-sim')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accel_x DOUBLE PRECISION NOT NULL,
  accel_y DOUBLE PRECISION NOT NULL,
  accel_z DOUBLE PRECISION NOT NULL,
  total_g DOUBLE PRECISION NOT NULL,
  gyro_x DOUBLE PRECISION NOT NULL,
  gyro_y DOUBLE PRECISION NOT NULL,
  gyro_z DOUBLE PRECISION NOT NULL,
  pitch DOUBLE PRECISION NOT NULL,
  roll DOUBLE PRECISION NOT NULL,
  yaw DOUBLE PRECISION NOT NULL DEFAULT 0,
  vibration BOOLEAN NOT NULL DEFAULT FALSE,
  vibration_intensity DOUBLE PRECISION NOT NULL DEFAULT 0,
  accident_detected BOOLEAN NOT NULL DEFAULT FALSE,
  sos BOOLEAN NOT NULL DEFAULT FALSE,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  gps_valid BOOLEAN NOT NULL DEFAULT FALSE,
  speed_kmh DOUBLE PRECISION NOT NULL DEFAULT 0,
  device_status TEXT NOT NULL DEFAULT 'ONLINE',
  event_type TEXT NOT NULL DEFAULT 'NORMAL',
  payload JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saferoute_telemetry_recorded_at ON saferoute_telemetry (recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_saferoute_telemetry_device_id ON saferoute_telemetry (device_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS saferoute_alerts (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  vehicle_label TEXT NOT NULL,
  data_source TEXT NOT NULL,
  alert_state TEXT NOT NULL,
  classification TEXT NOT NULL,
  trigger_reason TEXT NOT NULL,
  explanation TEXT NOT NULL,
  peak_g_force DOUBLE PRECISION NOT NULL DEFAULT 0,
  tilt_angle_deg DOUBLE PRECISION NOT NULL DEFAULT 0,
  vibration_intensity DOUBLE PRECISION NOT NULL DEFAULT 0,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  gps_source TEXT NOT NULL DEFAULT 'UNAVAILABLE',
  resolution TEXT NOT NULL,
  cancellation_status TEXT NOT NULL DEFAULT 'N/A',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  record JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saferoute_alerts_created_at ON saferoute_alerts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_saferoute_alerts_device_id ON saferoute_alerts (device_id);

CREATE TABLE IF NOT EXISTS saferoute_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
