import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  ActiveCountdown,
  AlertState,
  ClassificationAnalysis,
  DetectionThresholds,
  DeviceInfo,
  EmergencyContact,
  GpsBreadcrumb,
  IncidentRecord,
  NotificationLogEntry,
  SensorPacket,
  SystemSettings,
  TelemetryHistoryPoint,
} from '../src/types/telemetry.ts';

export type StoredRole = 'user' | 'operator' | 'admin';
export type StorageMode = 'SUPABASE_POSTGRES' | 'LOCAL_FILE' | 'UNCONFIGURED_VERCEL_DB';

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: StoredRole;
  salt: string;
  passwordHash: string;
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface RevokedTokenEntry {
  jti: string;
  exp: number;
}

export interface RuntimeSnapshotState {
  lastHardwareTelemetryMs: number | null;
  lastHardwareTelemetryAt: string | null;
  lastDemoTelemetryMs: number | null;
  lastTelemetryAt: string | null;
  alertState: AlertState;
  latestAnalysis: ClassificationAnalysis | null;
  activeCountdown: ActiveCountdown | null;
  hardwareTelemetry: SensorPacket | null;
  demoTelemetry: SensorPacket | null;
  currentTelemetry: SensorPacket | null;
  telemetryHistory: TelemetryHistoryPoint[];
  gpsTrail: GpsBreadcrumb[];
  lastNonCriticalLoggedMs: number;
}

export interface TelemetryDbRecord {
  id?: number;
  deviceId: string;
  source: 'arduino' | 'bench-sim';
  recordedAt: string;
  accelX: number;
  accelY: number;
  accelZ: number;
  totalG: number;
  gyroX: number;
  gyroY: number;
  gyroZ: number;
  pitch: number;
  roll: number;
  yaw: number;
  vibration: boolean;
  vibrationIntensity: number;
  accidentDetected: boolean;
  sos: boolean;
  latitude: number | null;
  longitude: number | null;
  gpsValid: boolean;
  speedKmh: number;
  deviceStatus: string;
  eventType: string;
  payload: SensorPacket;
}

export interface PersistedDatabase {
  users: UserAccount[];
  operators?: UserAccount[];
  operator?: {
    name: string;
    email: string;
    salt: string;
    passwordHash: string;
    createdAt: string;
  } | null;
  revokedTokens: RevokedTokenEntry[];
  deviceApiKey: string;
  device: DeviceInfo;
  contacts: EmergencyContact[];
  incidents: IncidentRecord[];
  notificationLogs: NotificationLogEntry[];
  thresholds: DetectionThresholds;
  settings: SystemSettings;
  runtime?: RuntimeSnapshotState;
  telemetryRecords?: TelemetryDbRecord[];
}

export class DatabaseUnavailableError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'DatabaseUnavailableError';
    this.statusCode = statusCode;
  }
}

export const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY
);

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'saferoute-db.json');

export function getSupabaseConfig(): { url: string; serviceKey: string } | null {
  const url = (process.env.SUPABASE_URL || '').trim();
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();

  if (!url || !serviceKey) return null;

  try {
    const parsed = new URL(url);
    const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
      return null;
    }
    return { url: url.replace(/\/+$/, ''), serviceKey };
  } catch {
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

export function getStorageMode(): StorageMode {
  if (isSupabaseConfigured()) return 'SUPABASE_POSTGRES';
  return IS_SERVERLESS ? 'UNCONFIGURED_VERCEL_DB' : 'LOCAL_FILE';
}

export function isDatabaseConfigured(): boolean {
  return getStorageMode() !== 'UNCONFIGURED_VERCEL_DB';
}

export function assertDatabaseWritable(): void {
  if (getStorageMode() === 'UNCONFIGURED_VERCEL_DB') {
    throw new DatabaseUnavailableError(
      'Production database is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your Vercel environment variables and apply supabase/schema.sql.',
      503
    );
  }
}

async function supabaseRest<T>(
  pathWithQuery: string,
  init: RequestInit & { prefer?: string } = {}
): Promise<T> {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    throw new DatabaseUnavailableError(
      'Supabase database is not configured (missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY).',
      503
    );
  }

  const headers: Record<string, string> = {
    apikey: cfg.serviceKey,
    Authorization: `Bearer ${cfg.serviceKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (init.prefer) {
    headers.Prefer = init.prefer;
  }

  let res: Response;
  try {
    res = await fetch(`${cfg.url}/rest/v1/${pathWithQuery}`, {
      ...init,
      headers: {
        ...headers,
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  } catch (err) {
    throw new DatabaseUnavailableError(
      `Unable to reach Supabase PostgreSQL endpoint: ${err instanceof Error ? err.message : 'Network error'}`,
      503
    );
  }

  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 220);
    try {
      const parsed = JSON.parse(text) as { message?: string; hint?: string };
      if (parsed?.message) {
        detail = parsed.hint ? `${parsed.message} (${parsed.hint})` : parsed.message;
      }
    } catch {
      // Keep raw snippet
    }
    throw new DatabaseUnavailableError(
      `Supabase database operation failed (HTTP ${res.status}): ${detail}`,
      503
    );
  }

  if (!text.trim()) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export async function checkDatabaseHealth(): Promise<{
  connected: boolean;
  storageMode: StorageMode;
  error?: string;
}> {
  const mode = getStorageMode();
  if (mode === 'UNCONFIGURED_VERCEL_DB') {
    return {
      connected: false,
      storageMode: mode,
      error: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY environment variables are missing.',
    };
  }
  if (mode === 'LOCAL_FILE') {
    return { connected: true, storageMode: mode };
  }

  try {
    await supabaseRest<{ key: string }[]>('saferoute_config?select=key&limit=1', {
      method: 'GET',
    });
    return { connected: true, storageMode: mode };
  } catch (err) {
    return {
      connected: false,
      storageMode: mode,
      error: err instanceof Error ? err.message : 'Supabase connectivity check failed.',
    };
  }
}

function ensureLocalDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadLocalJsonDb(
  createDefaultFn: () => PersistedDatabase,
  normalizeFn: (raw: PersistedDatabase) => PersistedDatabase
): PersistedDatabase {
  if (IS_SERVERLESS) {
    return createDefaultFn();
  }
  try {
    ensureLocalDataDir();
    if (!DB_PATH.startsWith(DATA_DIR + path.sep)) {
      return createDefaultFn();
    }
    if (!fs.existsSync(DB_PATH)) {
      const initial = createDefaultFn();
      saveLocalJsonDb(initial);
      return initial;
    }
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    return normalizeFn(JSON.parse(raw) as PersistedDatabase);
  } catch {
    return createDefaultFn();
  }
}

export function saveLocalJsonDb(data: PersistedDatabase): void {
  if (IS_SERVERLESS) return;
  ensureLocalDataDir();
  if (!DB_PATH.startsWith(DATA_DIR + path.sep)) return;
  const tmpPath = path.resolve(DATA_DIR, `saferoute-db.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

interface SupabaseUserRow {
  id: string;
  name: string;
  email: string;
  role: StoredRole;
  salt: string;
  password_hash: string;
  active: boolean;
  created_at: string;
  last_login_at: string | null;
}

interface SupabaseTelemetryRow {
  id: number;
  device_id: string;
  source: 'arduino' | 'esp32' | 'bench-sim';
  recorded_at: string;
  accel_x: number;
  accel_y: number;
  accel_z: number;
  total_g: number;
  gyro_x: number;
  gyro_y: number;
  gyro_z: number;
  pitch: number;
  roll: number;
  yaw: number;
  vibration: boolean;
  vibration_intensity: number;
  accident_detected: boolean;
  sos: boolean;
  latitude: number | null;
  longitude: number | null;
  gps_valid: boolean;
  speed_kmh: number;
  device_status: string;
  event_type: string;
  payload: SensorPacket;
}

interface SupabaseAlertRow {
  id: string;
  record: IncidentRecord;
}

interface SupabaseConfigRow {
  key: string;
  value: PersistedDatabase;
}

function normalizeDbSource(raw: string): 'arduino' | 'bench-sim' {
  return raw === 'bench-sim' ? 'bench-sim' : 'arduino';
}

function mapTelemetryRow(row: SupabaseTelemetryRow): TelemetryDbRecord {
  return {
    id: row.id,
    deviceId: row.device_id,
    source: normalizeDbSource(row.source),
    recordedAt: row.recorded_at,
    accelX: row.accel_x,
    accelY: row.accel_y,
    accelZ: row.accel_z,
    totalG: row.total_g,
    gyroX: row.gyro_x,
    gyroY: row.gyro_y,
    gyroZ: row.gyro_z,
    pitch: row.pitch,
    roll: row.roll,
    yaw: row.yaw,
    vibration: row.vibration,
    vibrationIntensity: row.vibration_intensity,
    accidentDetected: row.accident_detected,
    sos: row.sos,
    latitude: row.latitude,
    longitude: row.longitude,
    gpsValid: row.gps_valid,
    speedKmh: row.speed_kmh,
    deviceStatus: row.device_status,
    eventType: row.event_type,
    payload: row.payload,
  };
}

export async function loadPersistedStateFromStore(
  createDefaultFn: () => PersistedDatabase,
  normalizeFn: (raw: PersistedDatabase) => PersistedDatabase
): Promise<{
  db: PersistedDatabase;
  telemetryRows: TelemetryDbRecord[];
  alertRows: IncidentRecord[];
}> {
  if (!isSupabaseConfigured()) {
    const localDb = loadLocalJsonDb(createDefaultFn, normalizeFn);
    return {
      db: localDb,
      telemetryRows: localDb.telemetryRecords ?? [],
      alertRows: localDb.incidents ?? [],
    };
  }

  const [configRows, userRows, telemetryRawRows, alertRawRows] = await Promise.all([
    supabaseRest<SupabaseConfigRow[]>('saferoute_config?key=eq.state&select=key,value&limit=1', {
      method: 'GET',
    }),
    supabaseRest<SupabaseUserRow[]>(
      'saferoute_users?select=id,name,email,role,salt,password_hash,active,created_at,last_login_at&order=created_at.asc',
      { method: 'GET' }
    ),
    supabaseRest<SupabaseTelemetryRow[]>(
      'saferoute_telemetry?select=*&order=recorded_at.desc&limit=150',
      { method: 'GET' }
    ),
    supabaseRest<SupabaseAlertRow[]>(
      'saferoute_alerts?select=id,record&order=created_at.desc&limit=200',
      { method: 'GET' }
    ),
  ]);

  const baseConfig =
    configRows && configRows.length > 0 && configRows[0]?.value
      ? configRows[0].value
      : createDefaultFn();

  const users: UserAccount[] = (userRows ?? []).map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    salt: u.salt,
    passwordHash: u.password_hash,
    active: u.active,
    createdAt: u.created_at,
    lastLoginAt: u.last_login_at,
  }));

  const alertRows: IncidentRecord[] = (alertRawRows ?? [])
    .map((r) => r.record)
    .filter((r): r is IncidentRecord => Boolean(r && r.id));

  const merged = normalizeFn({
    ...baseConfig,
    users,
    incidents: alertRows.length > 0 ? alertRows : baseConfig.incidents ?? [],
  });

  const telemetryRows = (telemetryRawRows ?? []).map(mapTelemetryRow);

  if (!configRows || configRows.length === 0) {
    await savePersistedConfig(merged);
  }

  return { db: merged, telemetryRows, alertRows: merged.incidents };
}

export async function savePersistedConfig(data: PersistedDatabase): Promise<void> {
  assertDatabaseWritable();
  if (!isSupabaseConfigured()) {
    saveLocalJsonDb(data);
    return;
  }

  const configPayload: PersistedDatabase = {
    ...data,
    // Stored in normalized tables in Supabase; keep compact state payload
    users: [],
    incidents: data.incidents.slice(0, 50),
    telemetryRecords: undefined,
  };

  await supabaseRest<unknown>('saferoute_config?on_conflict=key', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: JSON.stringify({
      key: 'state',
      value: configPayload,
      updated_at: new Date().toISOString(),
    }),
  });
}

export async function upsertUserAccount(user: UserAccount): Promise<void> {
  assertDatabaseWritable();
  if (!isSupabaseConfigured()) return;

  await supabaseRest<unknown>('saferoute_users?on_conflict=id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: JSON.stringify({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      salt: user.salt,
      password_hash: user.passwordHash,
      active: user.active,
      created_at: user.createdAt,
      last_login_at: user.lastLoginAt,
    }),
  });
}

export async function deleteUserAccount(userId: string): Promise<void> {
  assertDatabaseWritable();
  if (!isSupabaseConfigured()) return;

  await supabaseRest<unknown>(`saferoute_users?id=eq.${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    prefer: 'return=minimal',
  });
}

export async function insertTelemetryRecord(
  packet: SensorPacket,
  accidentDetected: boolean,
  sos: boolean,
  localDb?: PersistedDatabase
): Promise<TelemetryDbRecord> {
  assertDatabaseWritable();

  const record: TelemetryDbRecord = {
    deviceId: packet.deviceId,
    source: packet.source,
    recordedAt: packet.timestamp,
    accelX: packet.mpu6050.ax,
    accelY: packet.mpu6050.ay,
    accelZ: packet.mpu6050.az,
    totalG: packet.mpu6050.totalG,
    gyroX: packet.mpu6050.gx,
    gyroY: packet.mpu6050.gy,
    gyroZ: packet.mpu6050.gz,
    pitch: packet.mpu6050.pitch,
    roll: packet.mpu6050.roll,
    yaw: packet.mpu6050.yaw,
    vibration: packet.sw420.triggered,
    vibrationIntensity: packet.sw420.intensity,
    accidentDetected,
    sos,
    latitude: packet.gps.fix ? packet.gps.latitude : null,
    longitude: packet.gps.fix ? packet.gps.longitude : null,
    gpsValid: packet.gps.fix,
    speedKmh: packet.gps.speedKmh,
    deviceStatus: packet.deviceStatus,
    eventType: packet.eventType,
    payload: packet,
  };

  if (!isSupabaseConfigured()) {
    if (localDb) {
      localDb.telemetryRecords = [record, ...(localDb.telemetryRecords ?? [])].slice(0, 500);
      saveLocalJsonDb(localDb);
    }
    return record;
  }

  const inserted = await supabaseRest<SupabaseTelemetryRow[]>('saferoute_telemetry', {
    method: 'POST',
    prefer: 'return=representation',
    body: JSON.stringify({
      device_id: record.deviceId,
      source: record.source,
      recorded_at: record.recordedAt,
      accel_x: record.accelX,
      accel_y: record.accelY,
      accel_z: record.accelZ,
      total_g: record.totalG,
      gyro_x: record.gyroX,
      gyro_y: record.gyroY,
      gyro_z: record.gyroZ,
      pitch: record.pitch,
      roll: record.roll,
      yaw: record.yaw,
      vibration: record.vibration,
      vibration_intensity: record.vibrationIntensity,
      accident_detected: record.accidentDetected,
      sos: record.sos,
      latitude: record.latitude,
      longitude: record.longitude,
      gps_valid: record.gpsValid,
      speed_kmh: record.speedKmh,
      device_status: record.deviceStatus,
      event_type: record.eventType,
      payload: record.payload,
    }),
  });

  if (inserted && inserted.length > 0) {
    return mapTelemetryRow(inserted[0]);
  }
  return record;
}

export async function queryLatestTelemetryRecord(
  localDb?: PersistedDatabase
): Promise<TelemetryDbRecord | null> {
  if (!isSupabaseConfigured()) {
    if (IS_SERVERLESS) return null;
    const records = localDb?.telemetryRecords ?? [];
    return records.length > 0 ? records[0] : null;
  }

  const rows = await supabaseRest<SupabaseTelemetryRow[]>(
    'saferoute_telemetry?select=*&order=recorded_at.desc&limit=1',
    { method: 'GET' }
  );
  return rows && rows.length > 0 ? mapTelemetryRow(rows[0]) : null;
}

export async function queryTelemetryHistoryRecords(
  limit: number,
  source?: 'arduino' | 'bench-sim',
  localDb?: PersistedDatabase
): Promise<TelemetryDbRecord[]> {
  const safeLimit = Math.min(500, Math.max(1, Math.round(limit)));

  if (!isSupabaseConfigured()) {
    if (IS_SERVERLESS) return [];
    const records = localDb?.telemetryRecords ?? [];
    const filtered = source
      ? records.filter((r) => normalizeDbSource(r.source) === source)
      : records;
    return filtered.slice(0, safeLimit);
  }

  const filterClause = source
    ? source === 'arduino'
      ? '&source=in.(arduino,esp32)'
      : `&source=eq.${encodeURIComponent(source)}`
    : '';
  const rows = await supabaseRest<SupabaseTelemetryRow[]>(
    `saferoute_telemetry?select=*${filterClause}&order=recorded_at.desc&limit=${safeLimit}`,
    { method: 'GET' }
  );
  return (rows ?? []).map(mapTelemetryRow);
}

export async function upsertAlertRecord(incident: IncidentRecord): Promise<void> {
  assertDatabaseWritable();
  if (!isSupabaseConfigured()) return;

  await supabaseRest<unknown>('saferoute_alerts?on_conflict=id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: JSON.stringify({
      id: incident.id,
      device_id: incident.deviceId,
      vehicle_label: incident.vehicleLabel,
      data_source: incident.dataSource,
      alert_state: incident.alertState,
      classification: incident.classification,
      trigger_reason: incident.triggerReason,
      explanation: incident.explanation,
      peak_g_force: incident.peakGForce,
      tilt_angle_deg: incident.tiltAngleDeg,
      vibration_intensity: incident.vibrationIntensity,
      latitude: incident.latitude,
      longitude: incident.longitude,
      gps_source: incident.gpsSource,
      resolution: incident.resolution,
      cancellation_status: incident.cancellationStatus,
      created_at: incident.timestamp,
      resolved_at: incident.resolvedAt,
      record: incident,
    }),
  });
}

export async function queryAlertRecords(
  limit: number,
  localDb?: PersistedDatabase
): Promise<IncidentRecord[]> {
  const safeLimit = Math.min(300, Math.max(1, Math.round(limit)));

  if (!isSupabaseConfigured()) {
    if (IS_SERVERLESS) return [];
    return (localDb?.incidents ?? []).slice(0, safeLimit);
  }

  const rows = await supabaseRest<SupabaseAlertRow[]>(
    `saferoute_alerts?select=id,record&order=created_at.desc&limit=${safeLimit}`,
    { method: 'GET' }
  );
  return (rows ?? [])
    .map((r) => r.record)
    .filter((r): r is IncidentRecord => Boolean(r && r.id));
}

export async function clearDemoRecordsInDb(localDb?: PersistedDatabase): Promise<void> {
  assertDatabaseWritable();
  if (!isSupabaseConfigured()) {
    if (localDb) {
      localDb.telemetryRecords = (localDb.telemetryRecords ?? []).filter(
        (r) => normalizeDbSource(r.source) === 'arduino'
      );
      saveLocalJsonDb(localDb);
    }
    return;
  }

  await Promise.all([
    supabaseRest<unknown>('saferoute_telemetry?source=eq.bench-sim', {
      method: 'DELETE',
      prefer: 'return=minimal',
    }),
    supabaseRest<unknown>('saferoute_alerts?data_source=eq.DEMO_SIMULATION', {
      method: 'DELETE',
      prefer: 'return=minimal',
    }),
  ]);
}
