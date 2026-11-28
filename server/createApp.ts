import express, { Request, Response, NextFunction, Express } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import type {
  ActiveCountdown,
  AlertState,
  AppStateSnapshot,
  ClassificationAnalysis,
  ConnectionStatus,
  DataSourceKind,
  DetectionThresholds,
  DeviceInfo,
  EmergencyContact,
  EventClassification,
  GpsBreadcrumb,
  HardwareConnectionLabel,
  IncidentRecord,
  NotificationChannel,
  NotificationLogEntry,
  NotificationProvidersStatus,
  OperatorSummary,
  SensorPacket,
  SystemSettings,
  TelemetryHistoryPoint,
} from '../src/types/telemetry.ts';

export type StoredRole = 'operator' | 'user';
export type StorageMode = 'REDIS_PERSISTENT' | 'LOCAL_FILE' | 'EPHEMERAL_SERVERLESS';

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

interface LegacyOperatorCredential {
  name: string;
  email: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

interface RevokedTokenEntry {
  jti: string;
  exp: number;
}

interface RuntimeSnapshotState {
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

export interface PersistedDatabase {
  users: UserAccount[];
  operators?: UserAccount[];
  operator?: LegacyOperatorCredential | null;
  revokedTokens: RevokedTokenEntry[];
  deviceApiKey: string;
  device: DeviceInfo;
  contacts: EmergencyContact[];
  incidents: IncidentRecord[];
  notificationLogs: NotificationLogEntry[];
  thresholds: DetectionThresholds;
  settings: SystemSettings;
  runtime?: RuntimeSnapshotState;
}

export interface SessionPayload {
  uid: string;
  email: string;
  name: string;
  role: StoredRole;
  jti: string;
  iat: number;
  exp: number;
}

export type BroadcastEventType =
  | 'state:sync'
  | 'telemetry:update'
  | 'alert:changed'
  | 'countdown:tick';

const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY
);

const DATA_DIR = IS_SERVERLESS
  ? path.resolve('/tmp', 'saferoute-data')
  : path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'saferoute-db.json');
const REDIS_DB_KEY = 'saferoute:db:v2';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const loginAttemptBuckets = new Map<string, { count: number; resetAt: number }>();

function getSessionSecret(): string {
  return process.env.SAFEROUTE_SESSION_SECRET?.trim() || FALLBACK_SESSION_SECRET;
}

function getOperatorSecret(): string {
  return (
    process.env.SAFEROUTE_OPERATOR_SECRET?.trim() ||
    process.env.SAFEROUTE_ADMIN_PASSCODE?.trim() ||
    ''
  );
}

function getEnvOperatorEmails(): string[] {
  const combined = [
    process.env.SAFEROUTE_OPERATOR_EMAILS ?? '',
    process.env.SAFEROUTE_ADMIN_EMAILS ?? '',
  ]
    .filter(Boolean)
    .join(',');

  if (!combined.trim()) return [];
  return combined
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => isValidEmail(e));
}

function getRedisConfig(): { url: string; token: string } | null {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  ).trim();
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();

  if (!url || !token) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return { url: url.replace(/\/+$/, ''), token };
  } catch {
    return null;
  }
}

export function getStorageMode(): StorageMode {
  if (getRedisConfig()) return 'REDIS_PERSISTENT';
  return IS_SERVERLESS ? 'EPHEMERAL_SERVERLESS' : 'LOCAL_FILE';
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function maskKey(key: string): string {
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••••••${key.slice(-4)}`;
}

function getNotificationProvidersStatus(): NotificationProvidersStatus {
  return {
    sms: {
      connected: Boolean(process.env.SAFEROUTE_SMS_WEBHOOK_URL),
      provider: process.env.SAFEROUTE_SMS_WEBHOOK_URL
        ? 'Configured SMS Webhook'
        : 'Not Connected (Demo Mode)',
      mode: process.env.SAFEROUTE_SMS_WEBHOOK_URL ? 'LIVE' : 'SIMULATED_DEMO',
    },
    email: {
      connected: Boolean(process.env.SAFEROUTE_EMAIL_WEBHOOK_URL),
      provider: process.env.SAFEROUTE_EMAIL_WEBHOOK_URL
        ? 'Configured Email Relay'
        : 'Not Connected (Demo Mode)',
      mode: process.env.SAFEROUTE_EMAIL_WEBHOOK_URL ? 'LIVE' : 'SIMULATED_DEMO',
    },
    whatsapp: {
      connected: Boolean(process.env.SAFEROUTE_WHATSAPP_WEBHOOK_URL),
      provider: process.env.SAFEROUTE_WHATSAPP_WEBHOOK_URL
        ? 'Configured WhatsApp API'
        : 'Not Connected (Demo Mode)',
      mode: process.env.SAFEROUTE_WHATSAPP_WEBHOOK_URL ? 'LIVE' : 'SIMULATED_DEMO',
    },
    voiceCall: {
      connected: false,
      provider: 'Not Connected (Demo Mode)',
      mode: 'SIMULATED_DEMO',
    },
  };
}

function createInitialDb(): PersistedDatabase {
  const defaultKey =
    process.env.SAFEROUTE_DEVICE_KEY?.trim() ||
    `sr_dev_${crypto.randomBytes(12).toString('hex')}`;

  return {
    users: [],
    revokedTokens: [],
    deviceApiKey: defaultKey,
    device: {
      id: 'SAFEROUTE_001',
      name: 'SafeRoute Scale Prototype Unit 01',
      vehicleLabel: 'Demo Chassis MK-I',
      vehiclePlate: 'IOT-PROTO-01',
      firmwareVersion: '1.5.0-esp32',
      mcu: 'ESP32-WROOM-32D (Dual-Core 240MHz)',
      apiKeyMasked: maskKey(defaultKey),
      registeredAt: new Date().toISOString(),
      lastSeenAt: null,
      lastTransmissionStatus: 'WAITING FOR DATA',
      healthSummary: 'AWAITING_SIGNAL',
      packetCount: 0,
      demoPacketCount: 0,
      components: [
        {
          id: 'esp32',
          name: 'ESP32 Controller Board',
          partNumber: 'ESP32-WROOM-32D',
          interfaceBus: 'Wi-Fi 802.11 b/g/n · HTTP/WS',
          role: 'Main MCU & Sensor Fusion Hub',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
        {
          id: 'mpu6050',
          name: 'MPU6050 6-Axis IMU',
          partNumber: 'InvenSense MPU-6050',
          interfaceBus: 'I2C (0x68) · GPIO 21/22',
          role: '3-Axis Accelerometer & Gyroscope',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
        {
          id: 'sw420',
          name: 'SW-420 Vibration Sensor',
          partNumber: 'SW-420 NC Module',
          interfaceBus: 'Digital/Analog · GPIO 34',
          role: 'High-Sensitivity Shock & Impact Trigger',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
        {
          id: 'neo6m',
          name: 'NEO-6M GPS Module',
          partNumber: 'u-blox NEO-6M-0-001',
          interfaceBus: 'UART2 (9600 bps) · GPIO 16/17',
          role: 'Satellite Positioning & Velocity',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
        {
          id: 'buzzer',
          name: 'Active Piezo Buzzer',
          partNumber: '5V Active Buzzer',
          interfaceBus: 'Digital PWM · GPIO 25',
          role: 'Pre-Alert & Local Acoustic Warning',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
        {
          id: 'button',
          name: 'Tactile Emergency / Cancel Button',
          partNumber: 'Momentary Push Switch',
          interfaceBus: 'Interrupt Pull-Up · GPIO 26',
          role: 'False-Alert Cancel & Manual SOS',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
      ],
    },
    contacts: [
      {
        id: 'cnt-1',
        name: 'Campus Security & Rapid Response',
        relationship: 'Primary Dispatch Desk',
        phone: '+1 (555) 019-9110',
        email: 'dispatch@saferoute-ops.example',
        isPrimary: true,
        priority: 1,
        notifySms: true,
        notifyCall: true,
        notifyWhatsapp: false,
        notifyEmail: true,
        active: true,
        verified: true,
      },
      {
        id: 'cnt-2',
        name: 'Dr. Kavita Sharma',
        relationship: 'Project Supervisor / Safety Lead',
        phone: '+1 (555) 014-3820',
        email: 'supervisor@saferoute-ops.example',
        isPrimary: false,
        priority: 2,
        notifySms: true,
        notifyCall: false,
        notifyWhatsapp: true,
        notifyEmail: true,
        active: true,
        verified: true,
      },
      {
        id: 'cnt-3',
        name: 'Fleet Family Guardian',
        relationship: 'Next of Kin',
        phone: '+1 (555) 017-4491',
        email: 'guardian@saferoute-ops.example',
        isPrimary: false,
        priority: 3,
        notifySms: true,
        notifyCall: false,
        notifyWhatsapp: false,
        notifyEmail: false,
        active: false,
        verified: false,
      },
    ],
    incidents: [],
    notificationLogs: [],
    thresholds: {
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
    },
    settings: {
      unitSystem: 'metric',
      autoDispatchOnTimeout: true,
      buzzerEnabled: true,
      audibleDashboardAlerts: true,
      telemetryRetentionLimit: 120,
      heartbeatTimeoutSec: 15,
      geofenceRadiusM: 500,
    },
  };
}

function normalizeRoleValue(raw: unknown): StoredRole {
  if (raw === 'operator' || raw === 'admin') return 'operator';
  return 'user';
}

function normalizeDb(parsed: PersistedDatabase): PersistedDatabase {
  const base = createInitialDb();
  const thresholds: DetectionThresholds = {
    ...base.thresholds,
    ...(parsed.thresholds ?? {}),
    countdownSeconds: Math.min(
      20,
      Math.max(15, Math.round(parsed.thresholds?.countdownSeconds ?? 15))
    ),
  };

  const contacts: EmergencyContact[] = (parsed.contacts ?? base.contacts).map((c, idx) => ({
    ...c,
    isPrimary: c.isPrimary ?? (c.priority === 1 && idx === 0),
    notifyWhatsapp: c.notifyWhatsapp ?? false,
  }));

  const device: DeviceInfo = {
    ...base.device,
    ...(parsed.device ?? {}),
    id:
      parsed.device?.id === 'ESP32-SR-01'
        ? 'SAFEROUTE_001'
        : parsed.device?.id ?? base.device.id,
    lastTransmissionStatus: parsed.device?.lastTransmissionStatus ?? 'WAITING FOR DATA',
    healthSummary: parsed.device?.healthSummary ?? 'AWAITING_SIGNAL',
    demoPacketCount: parsed.device?.demoPacketCount ?? 0,
    components: (parsed.device?.components ?? base.device.components).map((comp) => ({
      ...comp,
      available: comp.available ?? false,
    })),
  };

  const incidents: IncidentRecord[] = (parsed.incidents ?? []).map((inc) => ({
    ...inc,
    dataSource:
      inc.dataSource ??
      (inc.gpsSource === 'LIVE_NEO6M' ? 'ESP32_HARDWARE' : 'DEMO_SIMULATION'),
    deviceInfoSnapshot: inc.deviceInfoSnapshot ?? {
      id: device.id,
      name: device.name,
      vehicleLabel: inc.vehicleLabel ?? device.vehicleLabel,
      vehiclePlate: device.vehiclePlate,
      firmwareVersion: device.firmwareVersion,
    },
    classification:
      inc.classification ??
      (inc.alertState === 'EMERGENCY_ALERT_SENT'
        ? 'CONFIRMED_EMERGENCY_ALERT'
        : inc.alertState === 'POSSIBLE_ACCIDENT'
        ? 'POSSIBLE_ACCIDENT'
        : 'SUSPICIOUS_MOVEMENT'),
    explanation: inc.explanation ?? inc.triggerReason,
    sensorReadings: {
      ax: inc.sensorReadings?.ax ?? 0,
      ay: inc.sensorReadings?.ay ?? 0,
      az: inc.sensorReadings?.az ?? 1,
      gx: inc.sensorReadings?.gx ?? 0,
      gy: inc.sensorReadings?.gy ?? 0,
      gz: inc.sensorReadings?.gz ?? 0,
      totalG: inc.sensorReadings?.totalG ?? inc.peakGForce,
      pitch: inc.sensorReadings?.pitch ?? inc.tiltAngleDeg,
      roll: inc.sensorReadings?.roll ?? 0,
      vibrationIntensity: inc.sensorReadings?.vibrationIntensity ?? inc.vibrationIntensity,
      vibrationTriggered:
        inc.sensorReadings?.vibrationTriggered ?? inc.vibrationIntensity >= 80,
      preSpeedKmh: inc.sensorReadings?.preSpeedKmh ?? null,
      postSpeedKmh: inc.sensorReadings?.postSpeedKmh ?? null,
    },
    gpsSource:
      (inc.gpsSource as string) === 'SIMULATED_BENCH'
        ? 'SIMULATED_DEMO'
        : inc.gpsSource ?? (inc.latitude !== null ? 'LIVE_NEO6M' : 'UNAVAILABLE'),
    cancellationStatus:
      inc.cancellationStatus ??
      (inc.resolution === 'CANCELLED_BY_BUTTON' || inc.resolution === 'CANCELLED_BY_OPERATOR'
        ? 'CANCELLED_WARNING'
        : inc.resolution === 'PENDING_COUNTDOWN'
        ? 'PENDING'
        : 'NOT_CANCELLED'),
  }));

  const rawAccounts = Array.isArray(parsed.users)
    ? parsed.users
    : Array.isArray(parsed.operators)
    ? parsed.operators
    : [];

  let users: UserAccount[] = rawAccounts
    .filter((u) => u && u.email)
    .map((u) => ({
      id: u.id || `usr-${crypto.randomBytes(4).toString('hex')}`,
      name: String(u.name || 'User').trim(),
      email: String(u.email || '').trim().toLowerCase(),
      role: normalizeRoleValue(u.role),
      salt: String(u.salt || ''),
      passwordHash: String(u.passwordHash || ''),
      active: u.active !== undefined ? Boolean(u.active) : true,
      createdAt: u.createdAt || new Date().toISOString(),
      lastLoginAt: u.lastLoginAt ?? null,
    }));

  if (users.length === 0 && parsed.operator && parsed.operator.email) {
    users = [
      {
        id: 'op-primary',
        name: String(parsed.operator.name || 'Lead Operator').trim(),
        email: String(parsed.operator.email).trim().toLowerCase(),
        role: 'operator',
        salt: parsed.operator.salt,
        passwordHash: parsed.operator.passwordHash,
        active: true,
        createdAt: parsed.operator.createdAt || new Date().toISOString(),
        lastLoginAt: null,
      },
    ];
  }

  const now = Date.now();
  const revokedTokens = Array.isArray(parsed.revokedTokens)
    ? parsed.revokedTokens.filter((entry) => entry && entry.jti && entry.exp > now)
    : [];

  const envDeviceKey = process.env.SAFEROUTE_DEVICE_KEY?.trim();
  const deviceApiKey = envDeviceKey || parsed.deviceApiKey || base.deviceApiKey;
  device.apiKeyMasked = maskKey(deviceApiKey);

  return {
    ...base,
    ...parsed,
    users,
    operators: undefined,
    operator: undefined,
    revokedTokens,
    deviceApiKey,
    device,
    thresholds,
    contacts,
    incidents,
    notificationLogs: parsed.notificationLogs ?? [],
  };
}

function loadLocalDb(): PersistedDatabase {
  try {
    ensureDataDir();
    if (!DB_PATH.startsWith(DATA_DIR + path.sep)) {
      return createInitialDb();
    }
    if (!fs.existsSync(DB_PATH)) {
      const initial = createInitialDb();
      saveLocalDb(initial);
      return initial;
    }
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    return normalizeDb(JSON.parse(raw) as PersistedDatabase);
  } catch {
    return createInitialDb();
  }
}

function saveLocalDb(data: PersistedDatabase): void {
  try {
    ensureDataDir();
    if (!DB_PATH.startsWith(DATA_DIR + path.sep)) return;
    const tmpPath = path.resolve(DATA_DIR, `saferoute-db.${process.pid}.tmp`);
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
  } catch (err) {
    console.warn('[SafeRoute] Unable to persist local DB file:', err);
  }
}

let db: PersistedDatabase = loadLocalDb();
let redisLastLoadedAt = 0;

// Authoritative runtime state
let connectionStatus: ConnectionStatus = 'DISCONNECTED';
let lastHardwareTelemetryMs: number | null = null;
let lastHardwareTelemetryAt: string | null = null;
let lastDemoTelemetryMs: number | null = null;
let lastTelemetryAt: string | null = null;
let alertState: AlertState = 'NORMAL';
let latestAnalysis: ClassificationAnalysis | null = null;
let activeCountdown: ActiveCountdown | null = null;

let hardwareTelemetry: SensorPacket | null = null;
let demoTelemetry: SensorPacket | null = null;
let currentTelemetry: SensorPacket | null = null;

let telemetryHistory: TelemetryHistoryPoint[] = [];
let recentWindowPackets: { tsMs: number; packet: SensorPacket }[] = [];
let gpsTrail: GpsBreadcrumb[] = [];
let lastNonCriticalLoggedMs = 0;

function applyRuntimeFromDb(runtime?: RuntimeSnapshotState): void {
  if (!runtime) return;
  lastHardwareTelemetryMs = runtime.lastHardwareTelemetryMs ?? null;
  lastHardwareTelemetryAt = runtime.lastHardwareTelemetryAt ?? null;
  lastDemoTelemetryMs = runtime.lastDemoTelemetryMs ?? null;
  lastTelemetryAt = runtime.lastTelemetryAt ?? null;
  alertState = runtime.alertState ?? 'NORMAL';
  latestAnalysis = runtime.latestAnalysis ?? null;
  activeCountdown = runtime.activeCountdown ?? null;
  hardwareTelemetry = runtime.hardwareTelemetry ?? null;
  demoTelemetry = runtime.demoTelemetry ?? null;
  currentTelemetry = runtime.currentTelemetry ?? null;
  telemetryHistory = Array.isArray(runtime.telemetryHistory) ? runtime.telemetryHistory : [];
  gpsTrail = Array.isArray(runtime.gpsTrail) ? runtime.gpsTrail : [];
  lastNonCriticalLoggedMs = runtime.lastNonCriticalLoggedMs ?? 0;
}

if (db.runtime) {
  applyRuntimeFromDb(db.runtime);
}

function captureRuntimeForDb(): RuntimeSnapshotState {
  return {
    lastHardwareTelemetryMs,
    lastHardwareTelemetryAt,
    lastDemoTelemetryMs,
    lastTelemetryAt,
    alertState,
    latestAnalysis,
    activeCountdown,
    hardwareTelemetry,
    demoTelemetry,
    currentTelemetry,
    telemetryHistory: telemetryHistory.slice(-60),
    gpsTrail: gpsTrail.slice(-80),
    lastNonCriticalLoggedMs,
  };
}

let pendingRedisWrite: Promise<void> = Promise.resolve();

async function persistToRedis(snapshotData: PersistedDatabase): Promise<void> {
  const redis = getRedisConfig();
  if (!redis) return;
  const body = JSON.stringify(['SET', REDIS_DB_KEY, JSON.stringify(snapshotData)]);
  const res = await fetch(redis.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${redis.token}`,
      'Content-Type': 'application/json',
    },
    body,
  });
  if (!res.ok) {
    throw new Error(`Redis persist failed (${res.status})`);
  }
}

export async function ensureStoreLoaded(forceRefresh = false): Promise<void> {
  const redis = getRedisConfig();
  if (!redis) {
    if (IS_SERVERLESS && fs.existsSync(DB_PATH)) {
      db = loadLocalDb();
      if (db.runtime) applyRuntimeFromDb(db.runtime);
    }
    return;
  }

  // In serverless, hydrate from Redis on each cold start or after brief window so instances stay consistent
  if (!forceRefresh && redisLastLoadedAt > 0 && Date.now() - redisLastLoadedAt < 750) {
    return;
  }

  try {
    const res = await fetch(redis.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redis.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['GET', REDIS_DB_KEY]),
    });
    if (res.ok) {
      const json = (await res.json()) as { result?: string | null };
      if (typeof json.result === 'string' && json.result.trim()) {
        db = normalizeDb(JSON.parse(json.result) as PersistedDatabase);
        if (db.runtime) {
          applyRuntimeFromDb(db.runtime);
        }
      } else {
        db.runtime = captureRuntimeForDb();
        await persistToRedis(db);
      }
      redisLastLoadedAt = Date.now();
    }
  } catch (err) {
    console.warn('[SafeRoute] Redis read failed, using in-memory/local state:', err);
  }
}

function saveDb(data: PersistedDatabase): void {
  data.runtime = captureRuntimeForDb();
  saveLocalDb(data);
  const redis = getRedisConfig();
  if (redis) {
    pendingRedisWrite = pendingRedisWrite
      .then(() => persistToRedis(data))
      .catch((err) => {
        console.warn('[SafeRoute] Redis write error:', err);
      });
  }
}

async function saveDbAsync(data: PersistedDatabase): Promise<void> {
  saveDb(data);
  await pendingRedisWrite;
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!salt || !expectedHash) return false;
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function timingSafeEqualsString(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr);
  const b = Buffer.from(bStr);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function toUserSummary(user: UserAccount): OperatorSummary {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    active: user.active,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

function signSessionToken(
  userId: string,
  email: string,
  name: string,
  role: StoredRole
): string {
  const now = Date.now();
  const payload: SessionPayload = {
    uid: userId,
    email,
    name,
    role,
    jti: crypto.randomBytes(12).toString('hex'),
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');

  if (!timingSafeEqualsString(sigB64, expectedSig)) {
    return null;
  }

  let payload: SessionPayload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionPayload;
  } catch {
    return null;
  }

  if (!payload || !payload.uid || !payload.email || !payload.exp || payload.exp <= Date.now()) {
    return null;
  }

  if (db.revokedTokens.some((entry) => entry.jti === payload.jti)) {
    return null;
  }

  // Re-verify persisted user account when stored in db.users
  if (!payload.uid.startsWith('env-')) {
    const account = db.users.find((u) => u.id === payload.uid);
    if (account) {
      if (!account.active) {
        return null;
      }
      payload.role = account.role;
      payload.name = account.name;
      payload.email = account.email;
    } else if (db.users.length > 0) {
      // Account was explicitly deleted
      return null;
    }
  }

  return payload;
}

function getBearerSession(req: Request): SessionPayload | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  return verifySessionToken(token);
}

function requireAuthenticatedUser(req: Request, res: Response, next: NextFunction): void {
  const session = getBearerSession(req);
  if (!session) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

function requireOperatorAuth(req: Request, res: Response, next: NextFunction): void {
  const session = getBearerSession(req);
  if (!session) {
    res.status(401).json({ error: 'Operator authentication required. Please sign in.' });
    return;
  }
  if (session.role !== 'operator') {
    res.status(403).json({
      error:
        'Operator permissions required. Your current account has standard User (view-only) access.',
    });
    return;
  }
  next();
}

function computeHardwareConnectionLabel(): HardwareConnectionLabel {
  if (
    lastHardwareTelemetryMs !== null &&
    Date.now() - lastHardwareTelemetryMs <= db.settings.heartbeatTimeoutSec * 1000 &&
    hardwareTelemetry?.deviceStatus !== 'OFFLINE'
  ) {
    return 'DEVICE_ONLINE';
  }
  if (db.device.lastSeenAt === null && lastHardwareTelemetryMs === null) {
    return 'WAITING_FOR_DATA';
  }
  return 'DEVICE_OFFLINE';
}

function computeStats() {
  const incidents = db.incidents;
  const activeContacts = db.contacts.filter((c) => c.active);
  const primaryContacts = activeContacts.filter((c) => c.isPrimary);
  const verifiedContacts = activeContacts.filter((c) => c.verified);
  return {
    totalIncidents: incidents.length,
    criticalAlertsSent: incidents.filter(
      (i) => i.alertState === 'EMERGENCY_ALERT_SENT' || i.resolution === 'DISPATCHED'
    ).length,
    cancelledFalseAlerts: incidents.filter(
      (i) =>
        i.resolution === 'CANCELLED_BY_BUTTON' ||
        i.resolution === 'CANCELLED_BY_OPERATOR' ||
        i.cancellationStatus === 'CANCELLED_WARNING'
    ).length,
    warningsLogged: incidents.filter(
      (i) =>
        i.classification === 'ROAD_DISTURBANCE' ||
        i.classification === 'SUSPICIOUS_MOVEMENT' ||
        i.alertState === 'WARNING'
    ).length,
    activeContactsCount: activeContacts.length,
    primaryContactsCount: primaryContacts.length,
    verifiedContactsCount: verifiedContacts.length,
  };
}

function setHardwareComponentsOffline(): void {
  db.device.components = db.device.components.map((c) => ({
    ...c,
    status: 'OFFLINE',
    available: false,
  }));
  db.device.healthSummary = db.device.lastSeenAt ? 'OFFLINE' : 'AWAITING_SIGNAL';
  db.device.lastTransmissionStatus = db.device.lastSeenAt
    ? 'HEARTBEAT TIMED OUT (OFFLINE)'
    : 'WAITING FOR DATA';
}

function updateComponentsFromPacket(
  packet: SensorPacket,
  availabilityOverrides?: Partial<Record<string, boolean>>
): void {
  const now = packet.timestamp;
  if (packet.source !== 'esp32') {
    return;
  }

  db.device.components = db.device.components.map((comp) => {
    const override = availabilityOverrides?.[comp.id];
    if (comp.id === 'neo6m') {
      const hasGps = override ?? packet.gps.fix;
      return {
        ...comp,
        status: hasGps ? 'ONLINE' : 'STANDBY',
        available: hasGps,
        lastCheckedAt: now,
      };
    }
    const available = override ?? true;
    return {
      ...comp,
      status: available ? 'ONLINE' : 'OFFLINE',
      available,
      lastCheckedAt: now,
    };
  });

  const anyDegraded = db.device.components.some((c) => !c.available && c.id !== 'neo6m');
  db.device.healthSummary = anyDegraded ? 'DEGRADED' : 'HEALTHY';
  db.device.lastTransmissionStatus = `LIVE STREAM (${packet.eventType})`;
}

// Reconcile countdown expiry & heartbeat timeout dynamically from timestamps (crucial for serverless!)
export function reconcileTimersFromClock(): {
  countdownTicked: boolean;
  alertChanged: boolean;
  stateChanged: boolean;
} {
  let countdownTicked = false;
  let alertChanged = false;
  let stateChanged = false;

  if (
    lastHardwareTelemetryMs !== null &&
    Date.now() - lastHardwareTelemetryMs > db.settings.heartbeatTimeoutSec * 1000
  ) {
    if (db.device.healthSummary === 'HEALTHY' || db.device.healthSummary === 'DEGRADED') {
      setHardwareComponentsOffline();
      stateChanged = true;
    }
  }

  if (alertState === 'POSSIBLE_ACCIDENT' && activeCountdown) {
    const startedMs = Date.parse(activeCountdown.startedAt);
    const elapsedSec = Number.isFinite(startedMs)
      ? Math.max(0, Math.floor((Date.now() - startedMs) / 1000))
      : activeCountdown.totalSeconds - activeCountdown.remainingSeconds + 1;
    const computedRemaining = Math.max(0, activeCountdown.totalSeconds - elapsedSec);

    if (computedRemaining > 0) {
      if (computedRemaining !== activeCountdown.remainingSeconds) {
        activeCountdown = {
          ...activeCountdown,
          remainingSeconds: computedRemaining,
        };
        countdownTicked = true;
      }
    } else {
      if (db.settings.autoDispatchOnTimeout) {
        triggerEmergencyDispatch(
          activeCountdown.incidentId,
          `Countdown expired without cancellation (${activeCountdown.reason}).`,
          activeCountdown.explanation
        );
      } else {
        const inc = db.incidents.find((i) => i.id === activeCountdown?.incidentId);
        if (inc) {
          inc.resolution = 'ACKNOWLEDGED';
          inc.resolvedAt = new Date().toISOString();
        }
        alertState = 'NORMAL';
        activeCountdown = null;
        saveDb(db);
      }
      alertChanged = true;
    }
  }

  return { countdownTicked, alertChanged, stateChanged };
}

export function getSnapshot(): AppStateSnapshot {
  reconcileTimersFromClock();

  const hardwareConnectionLabel = computeHardwareConnectionLabel();
  const hardwareConnected = hardwareConnectionLabel === 'DEVICE_ONLINE';
  const demoModeActive =
    !hardwareConnected &&
    lastDemoTelemetryMs !== null &&
    Date.now() - lastDemoTelemetryMs <= db.settings.heartbeatTimeoutSec * 2 * 1000;

  if (hardwareConnected) {
    connectionStatus = 'CONNECTED';
    currentTelemetry = hardwareTelemetry;
  } else if (demoModeActive) {
    connectionStatus = 'SIMULATED';
    currentTelemetry = demoTelemetry;
  } else {
    connectionStatus = 'DISCONNECTED';
    currentTelemetry = null;
  }

  const activeDataSource: DataSourceKind = hardwareConnected
    ? 'ESP32_HARDWARE'
    : demoModeActive
    ? 'DEMO_SIMULATION'
    : 'NONE';

  const gpsAvailable = Boolean(
    currentTelemetry &&
      currentTelemetry.gps.fix &&
      currentTelemetry.gps.latitude !== null &&
      currentTelemetry.gps.longitude !== null
  );

  return {
    serverTime: new Date().toISOString(),
    connectionStatus,
    hardwareConnectionLabel,
    hardwareConnected,
    demoModeActive,
    simulationActive: demoModeActive,
    activeDataSource,
    lastTelemetryAt,
    lastHardwareTelemetryAt,
    alertState,
    latestAnalysis,
    activeCountdown,
    gpsAvailable,
    currentTelemetry,
    hardwareTelemetry,
    demoTelemetry,
    telemetryHistory,
    gpsTrail,
    device: db.device,
    contacts: db.contacts,
    incidents: db.incidents,
    notificationLogs: db.notificationLogs,
    notificationProviders: getNotificationProvidersStatus(),
    thresholds: db.thresholds,
    settings: db.settings,
    stats: computeStats(),
  };
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function dispatchEmergencyNotifications(incident: IncidentRecord): void {
  const activeContacts = [...db.contacts]
    .filter((c) => c.active)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.priority - b.priority);

  const providers = getNotificationProvidersStatus();
  const coordText =
    incident.latitude !== null && incident.longitude !== null
      ? `${incident.latitude.toFixed(5)}, ${incident.longitude.toFixed(5)} (${incident.gpsSource === 'LIVE_NEO6M' ? 'Live GPS' : 'Demo Coordinates'})`
      : 'GPS unavailable';

  const sourceTag =
    incident.dataSource === 'ESP32_HARDWARE' ? 'ESP32 HARDWARE' : 'DEMO SIMULATION';

  const messageBody = `[SafeRoute Emergency · ${sourceTag}] ${incident.deviceInfoSnapshot.vehicleLabel} (${incident.deviceInfoSnapshot.id}) · ${incident.triggerReason} · Peak ${incident.peakGForce.toFixed(2)}g · Location: ${coordText}`;

  const now = new Date().toISOString();

  for (const contact of activeContacts) {
    const channels: {
      enabled: boolean;
      channel: NotificationChannel;
      target: string;
      connected: boolean;
    }[] = [
      { enabled: contact.notifySms, channel: 'SMS', target: contact.phone, connected: providers.sms.connected },
      { enabled: contact.notifyWhatsapp, channel: 'WHATSAPP', target: contact.phone, connected: providers.whatsapp.connected },
      { enabled: contact.notifyEmail && Boolean(contact.email), channel: 'EMAIL', target: contact.email, connected: providers.email.connected },
      { enabled: contact.notifyCall, channel: 'VOICE_CALL', target: contact.phone, connected: providers.voiceCall.connected },
    ];

    for (const ch of channels) {
      if (!ch.enabled) continue;
      db.notificationLogs.unshift({
        id: `NTF-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        incidentId: incident.id,
        timestamp: now,
        channel: ch.channel,
        recipientName: `${contact.name}${contact.isPrimary ? ' (Primary)' : ''}`,
        recipientTarget: ch.target,
        deliveryMode: ch.connected ? 'LIVE_PROVIDER' : 'SIMULATED_DEMO',
        status: ch.connected ? 'SENT' : 'SIMULATED_NOT_SENT',
        message: messageBody,
        providerNote: ch.connected
          ? 'Dispatched via configured external gateway.'
          : `Simulated demonstration log only — no live ${ch.channel} gateway is connected.`,
      });
    }
  }

  if (db.notificationLogs.length > 250) {
    db.notificationLogs = db.notificationLogs.slice(0, 250);
  }
}

function triggerEmergencyDispatch(
  incidentId: string,
  reason: string,
  explanation?: string,
  forceSource?: DataSourceKind
): void {
  alertState = 'EMERGENCY_ALERT_SENT';
  activeCountdown = null;

  const activeContacts = [...db.contacts]
    .filter((c) => c.active)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.priority - b.priority);
  const recipientNames = activeContacts.map(
    (c) => `${c.name}${c.isPrimary ? ' [Primary]' : ''} (${c.phone})`
  );
  const now = new Date().toISOString();

  const hardwareConnected = computeHardwareConnectionLabel() === 'DEVICE_ONLINE';
  const resolvedSource: DataSourceKind =
    forceSource ?? (hardwareConnected ? 'ESP32_HARDWARE' : 'DEMO_SIMULATION');

  let incident = db.incidents.find((inc) => inc.id === incidentId);
  if (incident) {
    incident.alertState = 'EMERGENCY_ALERT_SENT';
    incident.classification = 'CONFIRMED_EMERGENCY_ALERT';
    incident.resolution = 'DISPATCHED';
    incident.cancellationStatus = 'NOT_CANCELLED';
    incident.dispatchedContacts = recipientNames;
    incident.notes = reason;
    if (explanation) incident.explanation = explanation;
  } else {
    const cur = currentTelemetry;
    incident = {
      id: incidentId,
      timestamp: now,
      deviceId: cur?.deviceId ?? db.device.id,
      vehicleLabel: db.device.vehicleLabel,
      dataSource: resolvedSource,
      deviceInfoSnapshot: {
        id: cur?.deviceId ?? db.device.id,
        name: db.device.name,
        vehicleLabel: db.device.vehicleLabel,
        vehiclePlate: db.device.vehiclePlate,
        firmwareVersion: db.device.firmwareVersion,
      },
      alertState: 'EMERGENCY_ALERT_SENT',
      classification: 'CONFIRMED_EMERGENCY_ALERT',
      triggerReason: reason,
      explanation: explanation || reason,
      peakGForce: cur?.mpu6050.totalG ?? 0,
      tiltAngleDeg: Math.max(
        Math.abs(cur?.mpu6050.pitch ?? 0),
        Math.abs(cur?.mpu6050.roll ?? 0)
      ),
      vibrationIntensity: cur?.sw420.intensity ?? 0,
      sensorReadings: {
        ax: cur?.mpu6050.ax ?? 0,
        ay: cur?.mpu6050.ay ?? 0,
        az: cur?.mpu6050.az ?? 1,
        gx: cur?.mpu6050.gx ?? 0,
        gy: cur?.mpu6050.gy ?? 0,
        gz: cur?.mpu6050.gz ?? 0,
        totalG: cur?.mpu6050.totalG ?? 0,
        pitch: cur?.mpu6050.pitch ?? 0,
        roll: cur?.mpu6050.roll ?? 0,
        vibrationIntensity: cur?.sw420.intensity ?? 0,
        vibrationTriggered: cur?.sw420.triggered ?? false,
        preSpeedKmh: latestAnalysis?.signals.preIncidentSpeedKmh ?? null,
        postSpeedKmh: cur?.gps.fix ? cur.gps.speedKmh : null,
      },
      latitude: cur?.gps.fix ? cur.gps.latitude : null,
      longitude: cur?.gps.fix ? cur.gps.longitude : null,
      gpsSource:
        cur?.gps.fix && cur.gps.latitude !== null
          ? cur.source === 'esp32'
            ? 'LIVE_NEO6M'
            : 'SIMULATED_DEMO'
          : 'UNAVAILABLE',
      resolution: 'DISPATCHED',
      cancellationStatus: 'NOT_CANCELLED',
      dispatchedContacts: recipientNames,
      resolvedAt: null,
      notes: reason,
    };
    db.incidents.unshift(incident);
  }

  latestAnalysis = {
    classification: 'CONFIRMED_EMERGENCY_ALERT',
    label: 'Confirmed emergency alert',
    explanation:
      explanation ||
      'Emergency alert confirmed because the cancellation countdown expired without cancellation or manual SOS was triggered.',
    confidenceNote:
      'Multi-sensor heuristic analysis reduces false alarms; it assists response and does not guarantee 100% crash detection.',
    signals: latestAnalysis?.signals ?? {
      suddenAccelDecel: false,
      accelDetail: 'Manual SOS or latched alert state',
      unusualOrientation: false,
      orientationDetail: 'Latched emergency state',
      impactVibration: false,
      vibrationDetail: 'Latched emergency state',
      windowCorrelated: false,
      windowDetail: 'Emergency confirmed',
      movementChangeDetected: false,
      movementDetail: 'Latched emergency state',
      preIncidentSpeedKmh: null,
      postIncidentSpeedKmh: currentTelemetry?.gps.fix ? currentTelemetry.gps.speedKmh : null,
    },
    evaluatedAt: now,
  };

  dispatchEmergencyNotifications(incident);

  if (currentTelemetry) {
    currentTelemetry = {
      ...currentTelemetry,
      io: {
        ...currentTelemetry.io,
        buzzerActive: db.settings.buzzerEnabled,
      },
    };
  }

  saveDb(db);
}

function buildMultiSensorAnalysis(packet: SensorPacket): ClassificationAnalysis {
  const t = db.thresholds;
  const nowMs = Date.now();

  recentWindowPackets.push({ tsMs: nowMs, packet });
  const windowCutoff = nowMs - t.correlationWindowSec * 1000;
  recentWindowPackets = recentWindowPackets.filter((item) => item.tsMs >= windowCutoff);

  const prevPoint =
    telemetryHistory.length > 0 ? telemetryHistory[telemetryHistory.length - 1] : null;
  const deltaG = prevPoint ? Math.abs(packet.mpu6050.totalG - prevPoint.totalG) : 0;

  const tiltMag = Math.max(Math.abs(packet.mpu6050.pitch), Math.abs(packet.mpu6050.roll));
  const gyroMag = Math.max(
    Math.abs(packet.mpu6050.gx),
    Math.abs(packet.mpu6050.gy),
    Math.abs(packet.mpu6050.gz)
  );

  const highAccelSpike = packet.mpu6050.totalG >= t.accidentGForce;
  const moderateAccelSpike =
    packet.mpu6050.totalG >= t.warningGForce || deltaG >= t.suddenDeltaGThreshold;
  const suddenAccelDecel = highAccelSpike || moderateAccelSpike;
  const accelDetail = highAccelSpike
    ? `Severe G-force spike (${packet.mpu6050.totalG.toFixed(2)}g ≥ ${t.accidentGForce.toFixed(2)}g, ΔG ${deltaG.toFixed(2)}g)`
    : moderateAccelSpike
    ? `Moderate deceleration/bump (${packet.mpu6050.totalG.toFixed(2)}g, ΔG ${deltaG.toFixed(2)}g)`
    : `Nominal acceleration (${packet.mpu6050.totalG.toFixed(2)}g, ΔG ${deltaG.toFixed(2)}g)`;

  const extremeOrientation = tiltMag >= t.rolloverTiltDeg;
  const moderateOrientation =
    tiltMag >= t.warningTiltDeg || gyroMag >= t.gyroRateThresholdDegS;
  const unusualOrientation = extremeOrientation || moderateOrientation;
  const orientationDetail = extremeOrientation
    ? `Severe vehicle rollover angle (${tiltMag.toFixed(1)}° ≥ ${t.rolloverTiltDeg}°, gyro ${gyroMag.toFixed(0)}°/s)`
    : moderateOrientation
    ? `Elevated tilt/rotation (${tiltMag.toFixed(1)}°, gyro ${gyroMag.toFixed(0)}°/s)`
    : `Stable attitude (Pitch ${packet.mpu6050.pitch.toFixed(1)}°, Roll ${packet.mpu6050.roll.toFixed(1)}°)`;

  const severeVibration =
    packet.sw420.triggered || packet.sw420.intensity >= t.vibrationImpactThreshold;
  const moderateVibration = packet.sw420.intensity >= t.vibrationWarningThreshold;
  const impactVibration = severeVibration || moderateVibration;
  const vibrationDetail = severeVibration
    ? `High-energy SW-420 shock (${Math.round(packet.sw420.intensity)}%${packet.sw420.triggered ? ', digital trigger HIGH' : ''})`
    : moderateVibration
    ? `Moderate road vibration (${Math.round(packet.sw420.intensity)}%)`
    : `Low baseline vibration (${Math.round(packet.sw420.intensity)}%)`;

  const windowHasHighG = recentWindowPackets.some(
    (p) => p.packet.mpu6050.totalG >= t.accidentGForce
  );
  const windowHasModerateG = recentWindowPackets.some(
    (p) => p.packet.mpu6050.totalG >= t.warningGForce
  );
  const windowHasImpactVib = recentWindowPackets.some(
    (p) => p.packet.sw420.triggered || p.packet.sw420.intensity >= t.vibrationImpactThreshold
  );
  const windowHasRollover = recentWindowPackets.some(
    (p) =>
      Math.max(Math.abs(p.packet.mpu6050.pitch), Math.abs(p.packet.mpu6050.roll)) >=
      t.rolloverTiltDeg
  );

  const distinctDomainsInWindow = [
    windowHasHighG || windowHasModerateG,
    windowHasRollover || moderateOrientation,
    windowHasImpactVib || moderateVibration,
  ].filter(Boolean).length;

  const windowCorrelated =
    (windowHasHighG && (windowHasImpactVib || windowHasRollover)) ||
    (windowHasRollover && (windowHasModerateG || windowHasImpactVib));

  const windowDetail = windowCorrelated
    ? `${distinctDomainsInWindow}/3 sensor domains corroborated within ${t.correlationWindowSec}s window`
    : `Single or uncorroborated signal (${distinctDomainsInWindow}/3 domains active in ${t.correlationWindowSec}s window)`;

  const priorSpeeds = telemetryHistory
    .slice(-8)
    .map((pt) => pt.speedKmh)
    .filter((s) => Number.isFinite(s) && s > 0);
  const preIncidentSpeedKmh =
    priorSpeeds.length > 0 ? Math.max(...priorSpeeds) : null;
  const postIncidentSpeedKmh = packet.gps.fix ? packet.gps.speedKmh : null;

  const sharpSpeedDrop =
    preIncidentSpeedKmh !== null &&
    postIncidentSpeedKmh !== null &&
    preIncidentSpeedKmh >= 12 &&
    (postIncidentSpeedKmh <= t.postImpactStopSpeedKmh ||
      preIncidentSpeedKmh - postIncidentSpeedKmh >= 15);

  const stationaryWithImpact =
    postIncidentSpeedKmh !== null &&
    postIncidentSpeedKmh <= t.postImpactStopSpeedKmh &&
    (windowHasHighG || windowHasRollover);

  const movementChangeDetected = sharpSpeedDrop || stationaryWithImpact;
  const movementDetail = !packet.gps.fix
    ? 'NEO-6M GPS fix unavailable — relying on inertial deceleration'
    : sharpSpeedDrop
    ? `Speed dropped sharply from ${preIncidentSpeedKmh?.toFixed(1)} km/h to ${postIncidentSpeedKmh?.toFixed(1)} km/h`
    : stationaryWithImpact
    ? `Vehicle stopped (${postIncidentSpeedKmh?.toFixed(1)} km/h) concurrent with severe inertial event`
    : `Vehicle moving steadily (${postIncidentSpeedKmh?.toFixed(1)} km/h) — no sudden stop detected`;

  let classification: EventClassification = 'NORMAL_MOVEMENT';
  let label = 'Normal movement';
  let explanation =
    'Acceleration, chassis orientation, SW-420 vibration, and movement velocity all remain within nominal driving bounds.';

  const onlyVibrationActive =
    impactVibration && !suddenAccelDecel && !unusualOrientation && !movementChangeDetected;

  const explicitHardwareCrashEvent =
    packet.eventType === 'POSSIBLE_ACCIDENT' || packet.eventType === 'ACCIDENT';

  const accidentCriteriaMet = explicitHardwareCrashEvent
    ? !onlyVibrationActive
    : t.requireMultiSensorConfirm
    ? windowCorrelated && !onlyVibrationActive
    : (highAccelSpike || extremeOrientation) && !onlyVibrationActive;

  if (accidentCriteriaMet) {
    classification = 'POSSIBLE_ACCIDENT';
    label = 'Possible accident';
    const reasons: string[] = [];
    if (windowHasHighG) reasons.push('severe impact G-force');
    if (windowHasRollover) reasons.push('critical rollover tilt');
    if (windowHasImpactVib) reasons.push('SW-420 shock trigger');
    if (movementChangeDetected) reasons.push('post-impact vehicle arrest');
    if (reasons.length === 0) reasons.push('hardware crash event signal');
    explanation = `Classified as Possible Accident because ${reasons.join(', ')} occurred together inside the ${t.correlationWindowSec}s correlation window. Starting cancellation countdown so conscious drivers can abort false alerts.`;
  } else if (onlyVibrationActive) {
    classification = 'ROAD_DISTURBANCE';
    label = 'Road disturbance';
    explanation =
      'SW-420 vibration spike detected without corresponding MPU6050 G-force impact, rollover tilt, or sudden vehicle stop. Treated as a pothole or rough road disturbance rather than an accident.';
  } else if (
    (moderateAccelSpike || moderateVibration) &&
    !extremeOrientation &&
    !windowCorrelated &&
    !sharpSpeedDrop
  ) {
    classification = 'ROAD_DISTURBANCE';
    label = 'Road disturbance';
    explanation =
      'Transient bump or harsh braking detected, while chassis orientation remained controlled and multi-sensor crash criteria were not met — consistent with a speed breaker or pothole.';
  } else if (moderateOrientation || (suddenAccelDecel && !windowCorrelated) || movementChangeDetected) {
    classification = 'SUSPICIOUS_MOVEMENT';
    label = 'Suspicious movement';
    explanation =
      'Unusual chassis tilt or sharp deceleration/movement anomaly observed, without full multi-sensor crash confirmation. Flagged as a Warning for monitoring.';
  }

  return {
    classification,
    label,
    explanation,
    confidenceNote:
      'Rule-based multi-sensor analysis minimizes false alerts from potholes and braking, and cannot guarantee 100% accuracy across all collision geometries.',
    signals: {
      suddenAccelDecel,
      accelDetail,
      unusualOrientation,
      orientationDetail,
      impactVibration,
      vibrationDetail,
      windowCorrelated,
      windowDetail,
      movementChangeDetected,
      movementDetail,
      preIncidentSpeedKmh,
      postIncidentSpeedKmh,
    },
    evaluatedAt: packet.timestamp,
  };
}

function evaluateFusionEngine(packet: SensorPacket): void {
  const { mpu6050, sw420, gps } = packet;
  const tiltMag = Math.max(Math.abs(mpu6050.pitch), Math.abs(mpu6050.roll));
  const t = db.thresholds;
  const packetSource: DataSourceKind =
    packet.source === 'esp32' ? 'ESP32_HARDWARE' : 'DEMO_SIMULATION';

  if (
    (packet.io.pushButtonPressed || packet.eventType === 'FALSE_ALERT_CANCELLED') &&
    alertState === 'POSSIBLE_ACCIDENT' &&
    activeCountdown
  ) {
    const inc = db.incidents.find((i) => i.id === activeCountdown?.incidentId);
    if (inc) {
      inc.resolution = 'CANCELLED_BY_BUTTON';
      inc.cancellationStatus = 'CANCELLED_WARNING';
      inc.resolvedAt = new Date().toISOString();
      inc.notes = 'False alert cancelled via ESP32 physical push button.';
    }
    alertState = 'NORMAL';
    activeCountdown = null;
    packet.io.buzzerActive = false;
    saveDb(db);
    return;
  }

  if (packet.eventType === 'MANUAL_SOS') {
    const sosId = `SOS-${Date.now().toString(36).toUpperCase()}`;
    triggerEmergencyDispatch(
      sosId,
      'Manual SOS transmitted from vehicle ESP32 node.',
      'Physical ESP32 hardware unit requested immediate emergency assistance.',
      packetSource
    );
    return;
  }

  if (alertState === 'POSSIBLE_ACCIDENT' || alertState === 'EMERGENCY_ALERT_SENT') {
    packet.io.buzzerActive = db.settings.buzzerEnabled;
    if (alertState === 'EMERGENCY_ALERT_SENT' && latestAnalysis) {
      latestAnalysis = {
        ...latestAnalysis,
        classification: 'CONFIRMED_EMERGENCY_ALERT',
        label: 'Confirmed emergency alert',
        evaluatedAt: packet.timestamp,
      };
    }
    return;
  }

  const analysis = buildMultiSensorAnalysis(packet);
  latestAnalysis = analysis;

  if (analysis.classification === 'POSSIBLE_ACCIDENT') {
    const incidentId = `INC-${Date.now().toString(36).toUpperCase()}`;
    const countdownSec = Math.min(20, Math.max(15, Math.round(t.countdownSeconds)));

    alertState = 'POSSIBLE_ACCIDENT';
    activeCountdown = {
      incidentId,
      startedAt: packet.timestamp,
      remainingSeconds: countdownSec,
      totalSeconds: countdownSec,
      reason: `Multi-sensor impact detected (${mpu6050.totalG.toFixed(2)}g, tilt ${tiltMag.toFixed(1)}°, vib ${Math.round(sw420.intensity)}%)`,
      explanation: analysis.explanation,
    };
    packet.io.buzzerActive = db.settings.buzzerEnabled;

    db.incidents.unshift({
      id: incidentId,
      timestamp: packet.timestamp,
      deviceId: packet.deviceId,
      vehicleLabel: db.device.vehicleLabel,
      dataSource: packetSource,
      deviceInfoSnapshot: {
        id: packet.deviceId,
        name: db.device.name,
        vehicleLabel: db.device.vehicleLabel,
        vehiclePlate: db.device.vehiclePlate,
        firmwareVersion: db.device.firmwareVersion,
      },
      alertState: 'POSSIBLE_ACCIDENT',
      classification: 'POSSIBLE_ACCIDENT',
      triggerReason: activeCountdown.reason,
      explanation: analysis.explanation,
      peakGForce: Number(mpu6050.totalG.toFixed(2)),
      tiltAngleDeg: Number(tiltMag.toFixed(1)),
      vibrationIntensity: Math.round(sw420.intensity),
      sensorReadings: {
        ax: mpu6050.ax,
        ay: mpu6050.ay,
        az: mpu6050.az,
        gx: mpu6050.gx,
        gy: mpu6050.gy,
        gz: mpu6050.gz,
        totalG: mpu6050.totalG,
        pitch: mpu6050.pitch,
        roll: mpu6050.roll,
        vibrationIntensity: sw420.intensity,
        vibrationTriggered: sw420.triggered,
        preSpeedKmh: analysis.signals.preIncidentSpeedKmh,
        postSpeedKmh: analysis.signals.postIncidentSpeedKmh,
      },
      latitude: gps.fix ? gps.latitude : null,
      longitude: gps.fix ? gps.longitude : null,
      gpsSource:
        gps.fix && gps.latitude !== null
          ? packet.source === 'esp32'
            ? 'LIVE_NEO6M'
            : 'SIMULATED_DEMO'
          : 'UNAVAILABLE',
      resolution: 'PENDING_COUNTDOWN',
      cancellationStatus: 'PENDING',
      dispatchedContacts: [],
      resolvedAt: null,
      notes: 'Awaiting 15-20s driver push-button or dashboard cancellation window.',
    });
    saveDb(db);
    return;
  }

  if (
    analysis.classification === 'SUSPICIOUS_MOVEMENT' ||
    analysis.classification === 'ROAD_DISTURBANCE'
  ) {
    alertState = 'WARNING';
    const nowMs = Date.now();
    if (nowMs - lastNonCriticalLoggedMs > 7000) {
      lastNonCriticalLoggedMs = nowMs;
      db.incidents.unshift({
        id: `${analysis.classification === 'ROAD_DISTURBANCE' ? 'DST' : 'SUS'}-${Date.now().toString(36).toUpperCase()}`,
        timestamp: packet.timestamp,
        deviceId: packet.deviceId,
        vehicleLabel: db.device.vehicleLabel,
        dataSource: packetSource,
        deviceInfoSnapshot: {
          id: packet.deviceId,
          name: db.device.name,
          vehicleLabel: db.device.vehicleLabel,
          vehiclePlate: db.device.vehiclePlate,
          firmwareVersion: db.device.firmwareVersion,
        },
        alertState: 'WARNING',
        classification: analysis.classification,
        triggerReason:
          analysis.classification === 'ROAD_DISTURBANCE'
            ? `Road disturbance filtered (${mpu6050.totalG.toFixed(2)}g, vib ${Math.round(sw420.intensity)}%)`
            : `Suspicious movement (${tiltMag.toFixed(1)}° tilt, ${mpu6050.totalG.toFixed(2)}g)`,
        explanation: analysis.explanation,
        peakGForce: Number(mpu6050.totalG.toFixed(2)),
        tiltAngleDeg: Number(tiltMag.toFixed(1)),
        vibrationIntensity: Math.round(sw420.intensity),
        sensorReadings: {
          ax: mpu6050.ax,
          ay: mpu6050.ay,
          az: mpu6050.az,
          gx: mpu6050.gx,
          gy: mpu6050.gy,
          gz: mpu6050.gz,
          totalG: mpu6050.totalG,
          pitch: mpu6050.pitch,
          roll: mpu6050.roll,
          vibrationIntensity: sw420.intensity,
          vibrationTriggered: sw420.triggered,
          preSpeedKmh: analysis.signals.preIncidentSpeedKmh,
          postSpeedKmh: analysis.signals.postIncidentSpeedKmh,
        },
        latitude: gps.fix ? gps.latitude : null,
        longitude: gps.fix ? gps.longitude : null,
        gpsSource:
          gps.fix && gps.latitude !== null
            ? packet.source === 'esp32'
              ? 'LIVE_NEO6M'
              : 'SIMULATED_DEMO'
            : 'UNAVAILABLE',
        resolution: 'WARNING_CLEARED',
        cancellationStatus: 'N/A',
        dispatchedContacts: [],
        resolvedAt: packet.timestamp,
        notes: 'False-alert reduction prevented emergency escalation.',
      });
      if (db.incidents.length > 200) {
        db.incidents = db.incidents.slice(0, 200);
      }
      saveDb(db);
    }
    return;
  }

  alertState = 'NORMAL';
}

function normalizeIncomingTelemetry(body: Record<string, unknown>, isSimulation: boolean): SensorPacket {
  const mpuObj = (body.mpu6050 as Record<string, unknown> | undefined) ?? {};
  const swObj = (body.sw420 as Record<string, unknown> | undefined) ?? {};
  const gpsObj = (body.gps as Record<string, unknown> | undefined) ?? {};
  const ioObj = (body.io as Record<string, unknown> | undefined) ?? {};

  const ax = clampNumber(body.accelerationX ?? body.ax ?? mpuObj.ax, -16, 16, 0);
  const ay = clampNumber(body.accelerationY ?? body.ay ?? mpuObj.ay, -16, 16, 0);
  const az = clampNumber(body.accelerationZ ?? body.az ?? mpuObj.az, -16, 16, 1);

  const gx = clampNumber(body.gyroscopeX ?? body.gx ?? mpuObj.gx, -2000, 2000, 0);
  const gy = clampNumber(body.gyroscopeY ?? body.gy ?? mpuObj.gy, -2000, 2000, 0);
  const gz = clampNumber(body.gyroscopeZ ?? body.gz ?? mpuObj.gz, -2000, 2000, 0);
  const totalG = Number(Math.sqrt(ax * ax + ay * ay + az * az).toFixed(3));

  const derivedPitch =
    (Math.atan2(-ax, Math.sqrt(ay * ay + az * az) || 0.001) * 180) / Math.PI;
  const derivedRoll = (Math.atan2(ay, az || 0.001) * 180) / Math.PI;

  const pitch = clampNumber(body.pitch ?? mpuObj.pitch, -90, 90, Number(derivedPitch.toFixed(1)));
  const roll = clampNumber(body.roll ?? mpuObj.roll, -180, 180, Number(derivedRoll.toFixed(1)));
  const yaw = clampNumber(body.yaw ?? mpuObj.yaw, 0, 360, 0);
  const temperatureC = clampNumber(body.temperatureC ?? mpuObj.temperatureC, -40, 105, 31.4);

  const vibTriggered = Boolean(
    body.vibrationDetected ?? body.vibrationTriggered ?? swObj.triggered ?? false
  );
  const vibIntensity = clampNumber(
    body.vibrationIntensity ?? swObj.intensity,
    0,
    100,
    vibTriggered ? 88 : 8
  );
  const vibPulses = clampNumber(body.pulseCount ?? swObj.pulseCount, 0, 10000, vibTriggered ? 18 : 0);

  const rawLat = body.latitude ?? body.lat ?? gpsObj.latitude ?? null;
  const rawLng = body.longitude ?? body.lng ?? gpsObj.longitude ?? null;
  const hasCoords =
    rawLat !== null &&
    rawLng !== null &&
    Number.isFinite(Number(rawLat)) &&
    Number.isFinite(Number(rawLng));
  const gpsFlag = body.gpsAvailable ?? body.gpsFix ?? gpsObj.fix;
  const gpsFix = Boolean((gpsFlag !== undefined ? gpsFlag : hasCoords) && hasCoords);

  const lat = gpsFix ? clampNumber(rawLat, -90, 90, 0) : null;
  const lng = gpsFix ? clampNumber(rawLng, -180, 180, 0) : null;
  const satellites = clampNumber(body.satellites ?? gpsObj.satellites, 0, 32, gpsFix ? 8 : 0);
  const speedKmh = clampNumber(body.speedKmh ?? gpsObj.speedKmh, 0, 300, 0);
  const altitudeM = clampNumber(body.altitudeM ?? gpsObj.altitudeM, -500, 15000, 42);
  const courseDeg = clampNumber(body.courseDeg ?? gpsObj.courseDeg, 0, 360, 0);
  const hdop = clampNumber(body.hdop ?? gpsObj.hdop, 0.4, 99.9, gpsFix ? 1.1 : 99.9);

  const nowIso = new Date().toISOString();
  const deviceStatus = String(body.deviceStatus ?? (isSimulation ? 'SIMULATED' : 'ONLINE')).slice(0, 32);
  const eventType = String(body.eventType ?? 'NORMAL').slice(0, 40);

  return {
    deviceId: String(body.deviceId || db.device.id).slice(0, 32),
    timestamp: nowIso,
    source: isSimulation ? 'bench-sim' : 'esp32',
    deviceStatus,
    eventType,
    mpu6050: {
      ax,
      ay,
      az,
      gx,
      gy,
      gz,
      totalG,
      pitch,
      roll,
      yaw,
      temperatureC,
    },
    sw420: {
      triggered: vibTriggered,
      intensity: vibIntensity,
      pulseCount: vibPulses,
    },
    gps: {
      fix: gpsFix,
      fixType: gpsFix ? (satellites >= 4 ? '3D_FIX' : '2D_FIX') : 'NO_FIX',
      latitude: lat,
      longitude: lng,
      speedKmh,
      altitudeM,
      courseDeg,
      satellites,
      hdop,
      nmeaSample:
        gpsFix && lat !== null && lng !== null
          ? `$GPGGA,${nowIso.slice(11, 19).replace(/:/g, '')}.00,${Math.abs(lat).toFixed(4)},${lat >= 0 ? 'N' : 'S'},${Math.abs(lng).toFixed(4)},${lng >= 0 ? 'E' : 'W'},1,${String(Math.round(satellites)).padStart(2, '0')},${hdop.toFixed(1)},${altitudeM.toFixed(1)},M,,*6A`
          : '$GPGGA,,,,,,0,00,99.99,,,,,,*48',
    },
    io: {
      buzzerActive: Boolean(body.buzzerActive ?? ioObj.buzzerActive ?? false),
      pushButtonPressed: Boolean(body.pushButtonPressed ?? ioObj.pushButtonPressed ?? false),
      batteryVoltage: clampNumber(body.batteryVoltage ?? ioObj.batteryVoltage, 0, 24, 4.08),
      wifiRssiDbm: clampNumber(body.wifiRssiDbm ?? ioObj.wifiRssiDbm, -120, 0, -54),
      uptimeSeconds: clampNumber(body.uptimeSeconds ?? ioObj.uptimeSeconds, 0, 1e9, 0),
    },
  };
}

function processTelemetryPacket(
  packet: SensorPacket,
  broadcastFn: (type: BroadcastEventType) => void,
  availabilityOverrides?: Partial<Record<string, boolean>>
): void {
  const prevAlert = alertState;
  const nowMs = Date.now();
  lastTelemetryAt = packet.timestamp;

  if (packet.source === 'esp32') {
    lastHardwareTelemetryMs = nowMs;
    lastHardwareTelemetryAt = packet.timestamp;
    hardwareTelemetry = packet;
    db.device.id = packet.deviceId;
    db.device.lastSeenAt = packet.timestamp;
    db.device.packetCount += 1;
    updateComponentsFromPacket(packet, availabilityOverrides);
  } else {
    lastDemoTelemetryMs = nowMs;
    demoTelemetry = packet;
    db.device.demoPacketCount += 1;
  }

  evaluateFusionEngine(packet);

  if (packet.source === 'esp32') {
    hardwareTelemetry = packet;
  } else {
    demoTelemetry = packet;
  }
  currentTelemetry = packet;

  telemetryHistory.push({
    timestamp: packet.timestamp,
    source: packet.source,
    totalG: packet.mpu6050.totalG,
    ax: packet.mpu6050.ax,
    ay: packet.mpu6050.ay,
    az: packet.mpu6050.az,
    gx: packet.mpu6050.gx,
    gy: packet.mpu6050.gy,
    gz: packet.mpu6050.gz,
    pitch: packet.mpu6050.pitch,
    roll: packet.mpu6050.roll,
    vibration: packet.sw420.intensity,
    speedKmh: packet.gps.speedKmh,
  });
  if (telemetryHistory.length > db.settings.telemetryRetentionLimit) {
    telemetryHistory = telemetryHistory.slice(-db.settings.telemetryRetentionLimit);
  }

  if (packet.gps.fix && packet.gps.latitude !== null && packet.gps.longitude !== null) {
    gpsTrail.push({
      latitude: packet.gps.latitude,
      longitude: packet.gps.longitude,
      speedKmh: packet.gps.speedKmh,
      timestamp: packet.timestamp,
      alertState,
      source: packet.source,
    });
    if (gpsTrail.length > 200) {
      gpsTrail = gpsTrail.slice(-200);
    }
  }

  if (IS_SERVERLESS || getRedisConfig()) {
    saveDb(db);
  }

  broadcastFn(prevAlert !== alertState ? 'alert:changed' : 'telemetry:update');
}

function validateDeviceKey(req: Request, body: Record<string, unknown>): boolean {
  const providedKey = String(req.headers['x-device-key'] ?? body.deviceKey ?? '').trim();
  return Boolean(providedKey && timingSafeEqualsString(providedKey, db.deviceApiKey));
}

export function processWebSocketTelemetry(
  rawData: string,
  broadcastFn: (type: BroadcastEventType) => void
): { ok: boolean; error?: string; alertState?: AlertState; buzzerCommand?: boolean } {
  try {
    const msg = JSON.parse(rawData) as {
      type?: string;
      deviceKey?: string;
      data?: Record<string, unknown>;
    };
    if (msg?.type === 'esp32:telemetry' && msg.data) {
      if (!msg.deviceKey || !timingSafeEqualsString(msg.deviceKey, db.deviceApiKey)) {
        return { ok: false, error: 'Invalid deviceKey' };
      }
      const packet = normalizeIncomingTelemetry(msg.data, false);
      processTelemetryPacket(packet, broadcastFn);
      return {
        ok: true,
        alertState,
        buzzerCommand:
          alertState === 'POSSIBLE_ACCIDENT' || alertState === 'EMERGENCY_ALERT_SENT'
            ? db.settings.buzzerEnabled
            : false,
      };
    }
  } catch {
    return { ok: false };
  }
  return { ok: false };
}

export function createSafeRouteApp(options?: {
  onBroadcast?: (type: BroadcastEventType) => void;
  attachFallbacks?: boolean;
}): Express {
  const app = express();
  const broadcast = options?.onBroadcast ?? (() => undefined);

  // Handle pre-parsed body on Vercel @vercel/node without letting express.json() re-read a drained stream
  app.use((req, _res, next) => {
    const r = req as Request & { _body?: boolean; body?: unknown };
    if (typeof r.body === 'string') {
      try {
        r.body = r.body.trim() ? JSON.parse(r.body) : {};
        r._body = true;
      } catch (err) {
        const syntaxErr = err instanceof SyntaxError ? err : new SyntaxError('Malformed JSON');
        Object.assign(syntaxErr, { body: r.body });
        next(syntaxErr);
        return;
      }
    } else if (Buffer.isBuffer(r.body)) {
      const text = r.body.toString('utf8');
      try {
        r.body = text.trim() ? JSON.parse(text) : {};
        r._body = true;
      } catch (err) {
        const syntaxErr = err instanceof SyntaxError ? err : new SyntaxError('Malformed JSON');
        Object.assign(syntaxErr, { body: text });
        next(syntaxErr);
        return;
      }
    } else if (r.body !== undefined && typeof r.body === 'object' && !r._body) {
      r._body = true;
    }
    next();
  });

  app.use(express.json({ limit: '256kb' }));

  // Ensure store is hydrated from Redis/KV when configured
  app.use('/api', async (_req, _res, next) => {
    try {
      await ensureStoreLoaded();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storageMode: getStorageMode(),
      hardwareConnectionLabel: computeHardwareConnectionLabel(),
      alertState,
    });
  });

  // Auth status
  app.get('/api/auth/status', (req, res) => {
    const operatorSecret = getOperatorSecret();
    const session = getBearerSession(req);
    const activeUsersCount = db.users.filter((u) => u.active).length;
    const activeOperatorsCount = db.users.filter((u) => u.active && u.role === 'operator').length;

    res.json({
      authenticated: Boolean(session),
      needsSetup: !operatorSecret && activeOperatorsCount === 0,
      envPasscodeConfigured: Boolean(operatorSecret),
      envOperatorSecretConfigured: Boolean(operatorSecret),
      authMode: operatorSecret ? 'ENV_OPERATOR_GUARDED' : 'SELF_REGISTRATION',
      storageMode: getStorageMode(),
      operatorEmail: session?.email ?? null,
      operatorName: session?.name ?? null,
      role: session ? session.role : 'observer',
      registeredUserCount: activeUsersCount,
      registeredOperatorCount: activeOperatorsCount,
    });
  });

  // Public user registration (defaults to non-privileged USER role; optional server-verified operator code)
  app.post('/api/auth/register', async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? req.body?.passcode ?? '');
    const operatorCode = String(req.body?.operatorCode ?? '').trim();

    if (name.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({
        error: 'An account with this email address is already registered. Please sign in.',
      });
      return;
    }

    const operatorSecret = getOperatorSecret();
    const envOperators = getEnvOperatorEmails();
    let assignedRole: StoredRole = 'user';

    if (envOperators.includes(email)) {
      assignedRole = 'operator';
    } else if (operatorCode.length > 0) {
      if (!operatorSecret || !timingSafeEqualsString(operatorCode, operatorSecret)) {
        res.status(403).json({
          error:
            'Invalid operator authorization code. Leave the code blank to register as a standard User.',
        });
        return;
      }
      assignedRole = 'operator';
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(password, salt);
    const nowIso = new Date().toISOString();

    const account: UserAccount = {
      id: `usr-${crypto.randomBytes(4).toString('hex')}`,
      name,
      email,
      role: assignedRole,
      salt,
      passwordHash,
      active: true,
      createdAt: nowIso,
      lastLoginAt: nowIso,
    };

    db.users.push(account);
    await saveDbAsync(db);

    const token = signSessionToken(account.id, account.email, account.name, account.role);
    res.status(201).json({
      token,
      operatorEmail: account.email,
      operatorName: account.name,
      role: account.role,
      authMode: operatorSecret ? 'ENV_OPERATOR_GUARDED' : 'SELF_REGISTRATION',
    });
  });

  // First-run primary operator initialization (only available before any operator exists)
  app.post('/api/auth/setup', async (req, res) => {
    const operatorSecret = getOperatorSecret();
    const hasOperator = db.users.some((u) => u.active && u.role === 'operator');
    if (operatorSecret || hasOperator) {
      res.status(409).json({
        error:
          'Primary operator access is already initialized. Register as a User or sign in with an existing account.',
      });
      return;
    }

    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? req.body?.passcode ?? '');

    if (name.length < 2 || !isValidEmail(email) || password.length < 6) {
      res.status(400).json({
        error: 'Provide a valid name (2+ chars), valid email address, and password (6+ chars).',
      });
      return;
    }

    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({
        error: 'An account with this email already exists. Please sign in.',
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(password, salt);
    const nowIso = new Date().toISOString();

    const account: UserAccount = {
      id: `op-${crypto.randomBytes(4).toString('hex')}`,
      name,
      email,
      role: 'operator',
      salt,
      passwordHash,
      active: true,
      createdAt: nowIso,
      lastLoginAt: nowIso,
    };
    db.users.push(account);
    await saveDbAsync(db);

    const token = signSessionToken(account.id, account.email, account.name, account.role);
    res.status(201).json({
      token,
      operatorEmail: account.email,
      operatorName: account.name,
      role: account.role,
      authMode: 'SELF_REGISTRATION',
    });
  });

  // Sign in for registered Users and Operators
  app.post('/api/auth/login', async (req, res) => {
    const operatorSecret = getOperatorSecret();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? req.body?.passcode ?? '');

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!password || password.length < 4) {
      res.status(400).json({ error: 'Please enter your password (minimum 4 characters).' });
      return;
    }

    const rateKey = `${req.ip || 'local'}:${email}`;
    const now = Date.now();
    const bucket = loginAttemptBuckets.get(rateKey);
    if (bucket && bucket.resetAt > now && bucket.count >= 12) {
      res.status(429).json({
        error: 'Too many failed sign-in attempts. Please wait a few minutes and try again.',
      });
      return;
    }

    const recordFailedAttempt = () => {
      const current = loginAttemptBuckets.get(rateKey);
      if (!current || current.resetAt <= now) {
        loginAttemptBuckets.set(rateKey, { count: 1, resetAt: now + 5 * 60 * 1000 });
      } else {
        current.count += 1;
      }
    };

    const account = db.users.find((u) => u.email.toLowerCase() === email);
    if (account) {
      if (!account.active) {
        res.status(403).json({
          error: 'This account has been deactivated. Contact an authorized operator.',
        });
        return;
      }

      const validPassword = verifyPassword(password, account.salt, account.passwordHash);
      let validEnvOverride = false;
      if (!validPassword && operatorSecret && account.role === 'operator') {
        validEnvOverride = timingSafeEqualsString(password, operatorSecret);
      }

      if (!validPassword && !validEnvOverride) {
        recordFailedAttempt();
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      loginAttemptBuckets.delete(rateKey);
      account.lastLoginAt = new Date().toISOString();
      await saveDbAsync(db);

      const token = signSessionToken(account.id, account.email, account.name, account.role);
      res.json({
        token,
        operatorEmail: account.email,
        operatorName: account.name,
        role: account.role,
        authMode: operatorSecret ? 'ENV_OPERATOR_GUARDED' : 'SELF_REGISTRATION',
      });
      return;
    }

    // Optional stateless env-allowlisted operator sign-in
    if (operatorSecret) {
      const envOperators = getEnvOperatorEmails();
      const emailAuthorized =
        envOperators.length > 0 ? envOperators.includes(email) : db.users.length === 0;

      if (emailAuthorized && timingSafeEqualsString(password, operatorSecret)) {
        loginAttemptBuckets.delete(rateKey);
        const token = signSessionToken(`env-${email}`, email, 'Authorized Operator', 'operator');
        res.json({
          token,
          operatorEmail: email,
          operatorName: 'Authorized Operator',
          role: 'operator',
          authMode: 'ENV_OPERATOR_GUARDED',
        });
        return;
      }
    }

    recordFailedAttempt();
    res.status(401).json({ error: 'Invalid email or password.' });
  });

  // Allow an authenticated USER to elevate to OPERATOR using the server-configured SAFEROUTE_OPERATOR_SECRET
  app.post('/api/auth/authorize-operator', requireAuthenticatedUser, async (req, res) => {
    const session = getBearerSession(req);
    if (!session) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const operatorSecret = getOperatorSecret();
    const operatorCode = String(req.body?.operatorCode ?? '').trim();
    if (!operatorSecret) {
      res.status(403).json({
        error:
          'Server operator authorization code is not configured. Ask an existing Operator to authorize your email in Settings.',
      });
      return;
    }
    if (!operatorCode || !timingSafeEqualsString(operatorCode, operatorSecret)) {
      res.status(403).json({ error: 'Invalid operator authorization code.' });
      return;
    }

    const account = db.users.find((u) => u.id === session.uid || u.email === session.email);
    if (account) {
      account.role = 'operator';
      await saveDbAsync(db);
    }

    const token = signSessionToken(session.uid, session.email, session.name, 'operator');
    res.json({
      token,
      operatorEmail: session.email,
      operatorName: session.name,
      role: 'operator',
      authMode: 'ENV_OPERATOR_GUARDED',
    });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const session = getBearerSession(req);
    if (session) {
      db.revokedTokens.push({ jti: session.jti, exp: session.exp });
      if (db.revokedTokens.length > 500) {
        const now = Date.now();
        db.revokedTokens = db.revokedTokens.filter((entry) => entry.exp > now).slice(-500);
      }
      await saveDbAsync(db);
    }
    res.json({ ok: true });
  });

  // User & Operator Access Management Routes (OPERATOR role only)
  app.get('/api/operators', requireOperatorAuth, (_req, res) => {
    res.json({
      operators: db.users.map(toUserSummary),
    });
  });

  app.post('/api/operators', requireOperatorAuth, async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? req.body?.passcode ?? '');
    const role: StoredRole = req.body?.role === 'operator' ? 'operator' : 'user';

    if (name.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Provide a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email address already exists.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(password, salt);
    const created: UserAccount = {
      id: `usr-${crypto.randomBytes(4).toString('hex')}`,
      name,
      email,
      role,
      salt,
      passwordHash,
      active: true,
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
    };
    db.users.push(created);
    await saveDbAsync(db);
    res.status(201).json({ operator: toUserSummary(created) });
  });

  app.patch('/api/operators/:id', requireOperatorAuth, async (req, res) => {
    const session = getBearerSession(req);
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const nextRole: StoredRole =
      req.body?.role !== undefined
        ? req.body.role === 'operator'
          ? 'operator'
          : 'user'
        : target.role;
    const nextActive =
      req.body?.active !== undefined ? Boolean(req.body.active) : target.active;

    if (session && session.uid === target.id && (!nextActive || nextRole !== 'operator')) {
      res.status(400).json({
        error: 'You cannot deactivate or demote your own currently signed-in operator account.',
      });
      return;
    }

    const activeOperatorsRemaining = db.users.filter(
      (u) => u.id !== target.id && u.active && u.role === 'operator'
    ).length;
    if (
      target.role === 'operator' &&
      target.active &&
      (!nextActive || nextRole !== 'operator') &&
      activeOperatorsRemaining === 0
    ) {
      res.status(400).json({
        error: 'At least one active Operator account must remain configured.',
      });
      return;
    }

    if (req.body?.name !== undefined) {
      const nextName = String(req.body.name).trim();
      if (nextName.length < 2) {
        res.status(400).json({ error: 'Name must be at least 2 characters.' });
        return;
      }
      target.name = nextName;
    }

    const nextPassword = req.body?.password ?? req.body?.passcode;
    if (nextPassword !== undefined && String(nextPassword).length > 0) {
      const passwordStr = String(nextPassword);
      if (passwordStr.length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters.' });
        return;
      }
      const salt = crypto.randomBytes(16).toString('hex');
      target.salt = salt;
      target.passwordHash = hashPassword(passwordStr, salt);
    }

    target.role = nextRole;
    target.active = nextActive;
    await saveDbAsync(db);

    res.json({ operator: toUserSummary(target) });
  });

  app.delete('/api/operators/:id', requireOperatorAuth, async (req, res) => {
    const session = getBearerSession(req);
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (session && session.uid === target.id) {
      res.status(400).json({ error: 'You cannot remove your own currently signed-in account.' });
      return;
    }
    if (target.role === 'operator' && target.active) {
      const otherOperators = db.users.filter(
        (u) => u.id !== target.id && u.active && u.role === 'operator'
      ).length;
      if (otherOperators === 0) {
        res.status(400).json({ error: 'Cannot delete the last active Operator account.' });
        return;
      }
    }

    db.users = db.users.filter((u) => u.id !== target.id);
    await saveDbAsync(db);
    res.json({ ok: true });
  });

  // Public read-only dashboard snapshot (for USER and Observer views)
  app.get('/api/state', (_req, res) => {
    res.json(getSnapshot());
  });

  // Live sensor telemetry ingestion (ESP32 hardware via x-device-key OR Operator Demo simulation)
  const handleTelemetryIngestion = (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const isSimulation = Boolean(body.isSimulation);

    if (isSimulation) {
      const session = getBearerSession(req);
      if (!session) {
        res.status(401).json({ error: 'Sign in as an Operator to run Demonstration Mode.' });
        return;
      }
      if (session.role !== 'operator') {
        res.status(403).json({
          error: 'Operator permissions required to run Demonstration Mode simulations.',
        });
        return;
      }
    } else if (!validateDeviceKey(req, body)) {
      res.status(401).json({ error: 'Invalid or missing ESP32 device key (x-device-key).' });
      return;
    }

    const packet = normalizeIncomingTelemetry(body, isSimulation);
    processTelemetryPacket(packet, broadcast);

    res.json({
      ok: true,
      hardwareConnectionLabel: computeHardwareConnectionLabel(),
      alertState,
      classification: latestAnalysis?.classification ?? 'NORMAL_MOVEMENT',
      buzzerCommand:
        alertState === 'POSSIBLE_ACCIDENT' || alertState === 'EMERGENCY_ALERT_SENT'
          ? db.settings.buzzerEnabled
          : false,
      activeCountdown,
    });
  };

  app.post('/api/telemetry', handleTelemetryIngestion);
  app.post('/api/hardware/telemetry', handleTelemetryIngestion);

  app.post('/api/hardware/event', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!validateDeviceKey(req, body)) {
      res.status(401).json({ error: 'Invalid or missing ESP32 device key.' });
      return;
    }
    const packet = normalizeIncomingTelemetry(
      { ...body, eventType: body.eventType ?? 'POSSIBLE_ACCIDENT' },
      false
    );
    processTelemetryPacket(packet, broadcast);
    res.json({ ok: true, alertState, activeCountdown });
  });

  app.post('/api/hardware/gps', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!validateDeviceKey(req, body)) {
      res.status(401).json({ error: 'Invalid or missing ESP32 device key.' });
      return;
    }
    const basePacket = hardwareTelemetry ?? normalizeIncomingTelemetry(body, false);
    const lat = body.latitude ?? body.lat ?? null;
    const lng = body.longitude ?? body.lng ?? null;
    const hasCoords =
      lat !== null && lng !== null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
    const gpsAvailable = Boolean((body.gpsAvailable ?? hasCoords) && hasCoords);

    const updatedPacket: SensorPacket = {
      ...basePacket,
      deviceId: String(body.deviceId || basePacket.deviceId),
      timestamp: new Date().toISOString(),
      source: 'esp32',
      gps: {
        ...basePacket.gps,
        fix: gpsAvailable,
        fixType: gpsAvailable ? '3D_FIX' : 'NO_FIX',
        latitude: gpsAvailable ? clampNumber(lat, -90, 90, 0) : null,
        longitude: gpsAvailable ? clampNumber(lng, -180, 180, 0) : null,
        speedKmh: clampNumber(body.speedKmh, 0, 300, basePacket.gps.speedKmh),
        satellites: clampNumber(body.satellites, 0, 32, gpsAvailable ? 8 : 0),
      },
    };
    processTelemetryPacket(updatedPacket, broadcast);
    res.json({ ok: true, gpsAvailable, gps: updatedPacket.gps });
  });

  app.post('/api/hardware/sos', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!validateDeviceKey(req, body)) {
      res.status(401).json({ error: 'Invalid or missing ESP32 device key.' });
      return;
    }
    const sosId = `SOS-${Date.now().toString(36).toUpperCase()}`;
    triggerEmergencyDispatch(
      sosId,
      String(body.reason || 'Manual SOS request received from ESP32 push button.'),
      'Physical ESP32 hardware unit requested immediate emergency assistance.',
      'ESP32_HARDWARE'
    );
    broadcast('alert:changed');
    res.json({ ok: true, alertState, incidentId: sosId });
  });

  app.post('/api/hardware/status', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!validateDeviceKey(req, body)) {
      res.status(401).json({ error: 'Invalid or missing ESP32 device key.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const deviceStatus = String(body.deviceStatus ?? 'ONLINE').toUpperCase();

    if (deviceStatus === 'OFFLINE') {
      lastHardwareTelemetryMs = null;
      setHardwareComponentsOffline();
      saveDb(db);
      broadcast('state:sync');
      res.json({ ok: true, hardwareConnectionLabel: 'DEVICE_OFFLINE' });
      return;
    }

    const overrides: Partial<Record<string, boolean>> = {
      esp32: true,
      mpu6050: body.mpu6050Available !== undefined ? Boolean(body.mpu6050Available) : true,
      sw420: body.sw420Available !== undefined ? Boolean(body.sw420Available) : true,
      neo6m:
        body.neo6mAvailable !== undefined
          ? Boolean(body.neo6mAvailable)
          : Boolean(body.gpsAvailable),
      buzzer: body.buzzerAvailable !== undefined ? Boolean(body.buzzerAvailable) : true,
      button: body.buttonAvailable !== undefined ? Boolean(body.buttonAvailable) : true,
    };

    const packet = hardwareTelemetry
      ? {
          ...hardwareTelemetry,
          timestamp: nowIso,
          deviceStatus,
          io: {
            ...hardwareTelemetry.io,
            batteryVoltage: clampNumber(
              body.batteryVoltage,
              0,
              24,
              hardwareTelemetry.io.batteryVoltage
            ),
            wifiRssiDbm: clampNumber(body.wifiRssiDbm, -120, 0, hardwareTelemetry.io.wifiRssiDbm),
            uptimeSeconds: clampNumber(
              body.uptimeSeconds,
              0,
              1e9,
              hardwareTelemetry.io.uptimeSeconds
            ),
          },
        }
      : normalizeIncomingTelemetry({ ...body, deviceStatus }, false);

    lastHardwareTelemetryMs = Date.now();
    lastHardwareTelemetryAt = nowIso;
    lastTelemetryAt = nowIso;
    hardwareTelemetry = packet;
    db.device.lastSeenAt = nowIso;
    updateComponentsFromPacket(packet, overrides);
    saveDb(db);
    broadcast('state:sync');

    res.json({
      ok: true,
      hardwareConnectionLabel: computeHardwareConnectionLabel(),
      device: db.device,
    });
  });

  app.post('/api/device/button', (req, res) => {
    const providedKey = String(req.headers['x-device-key'] ?? req.body?.deviceKey ?? '').trim();
    const isSimulation = Boolean(req.body?.isSimulation);
    if (isSimulation) {
      const session = getBearerSession(req);
      if (!session) {
        res.status(401).json({ error: 'Operator authentication required.' });
        return;
      }
      if (session.role !== 'operator') {
        res.status(403).json({ error: 'Operator permissions required.' });
        return;
      }
    } else if (!providedKey || !timingSafeEqualsString(providedKey, db.deviceApiKey)) {
      res.status(401).json({ error: 'Invalid ESP32 device key' });
      return;
    }

    const action = req.body?.action === 'sos' ? 'sos' : 'cancel';

    if (action === 'cancel' && alertState === 'POSSIBLE_ACCIDENT' && activeCountdown) {
      const inc = db.incidents.find((i) => i.id === activeCountdown?.incidentId);
      if (inc) {
        inc.resolution = 'CANCELLED_BY_BUTTON';
        inc.cancellationStatus = 'CANCELLED_WARNING';
        inc.resolvedAt = new Date().toISOString();
        inc.notes = 'False alert cancelled via push button.';
      }
      alertState = 'NORMAL';
      activeCountdown = null;
      if (currentTelemetry) {
        currentTelemetry.io.buzzerActive = false;
      }
      saveDb(db);
      broadcast('alert:changed');
      res.json({ ok: true, alertState });
      return;
    }

    if (action === 'sos') {
      const incId = `SOS-${Date.now().toString(36).toUpperCase()}`;
      triggerEmergencyDispatch(
        incId,
        'Manual SOS triggered via push button.',
        'Driver pressed the vehicle SOS push button.',
        isSimulation ? 'DEMO_SIMULATION' : 'ESP32_HARDWARE'
      );
      broadcast('alert:changed');
      res.json({ ok: true, alertState });
      return;
    }

    res.json({ ok: true, alertState });
  });

  // Privileged Operator Emergency & Hardware Controls
  app.post('/api/simulation/stop', requireOperatorAuth, async (_req, res) => {
    lastDemoTelemetryMs = null;
    demoTelemetry = null;
    recentWindowPackets = [];
    if (computeHardwareConnectionLabel() !== 'DEVICE_ONLINE') {
      latestAnalysis = null;
      if (alertState === 'WARNING') {
        alertState = 'NORMAL';
      }
    }
    await saveDbAsync(db);
    broadcast('state:sync');
    res.json({ ok: true, connectionStatus: getSnapshot().connectionStatus });
  });

  app.post('/api/simulation/clear', requireOperatorAuth, async (_req, res) => {
    lastDemoTelemetryMs = null;
    demoTelemetry = null;
    telemetryHistory = telemetryHistory.filter((pt) => pt.source === 'esp32');
    gpsTrail = gpsTrail.filter((pt) => pt.source === 'esp32');
    db.incidents = db.incidents.filter((inc) => inc.dataSource === 'ESP32_HARDWARE');
    const validIds = new Set(db.incidents.map((i) => i.id));
    db.notificationLogs = db.notificationLogs.filter((n) => validIds.has(n.incidentId));
    if (alertState !== 'NORMAL' && computeHardwareConnectionLabel() !== 'DEVICE_ONLINE') {
      alertState = 'NORMAL';
      activeCountdown = null;
      latestAnalysis = null;
    }
    await saveDbAsync(db);
    broadcast('state:sync');
    res.json(getSnapshot());
  });

  app.post('/api/sos', requireOperatorAuth, async (req, res) => {
    const reason =
      String(req.body?.reason ?? '').trim() ||
      'Manual Emergency SOS requested by dashboard operator.';
    const isDemo = Boolean(req.body?.isSimulation);
    const incId = `SOS-${Date.now().toString(36).toUpperCase()}`;
    triggerEmergencyDispatch(
      incId,
      reason,
      'Emergency assistance requested manually via dashboard SOS button.',
      isDemo ? 'DEMO_SIMULATION' : undefined
    );
    await pendingRedisWrite;
    broadcast('alert:changed');
    res.json(getSnapshot());
  });

  app.post('/api/alert/cancel', requireOperatorAuth, async (req, res) => {
    const source = req.body?.source === 'button' ? 'CANCELLED_BY_BUTTON' : 'CANCELLED_BY_OPERATOR';
    const now = new Date().toISOString();

    if (activeCountdown) {
      const inc = db.incidents.find((i) => i.id === activeCountdown?.incidentId);
      if (inc) {
        inc.resolution = source;
        inc.cancellationStatus = 'CANCELLED_WARNING';
        inc.resolvedAt = now;
        inc.notes =
          source === 'CANCELLED_BY_BUTTON'
            ? 'False alert cancelled via physical push button before countdown expiry.'
            : 'False alert cancelled by operator before dispatch countdown ended.';
      }
    } else if (alertState === 'EMERGENCY_ALERT_SENT') {
      const latestOpen = db.incidents.find(
        (i) => i.resolution === 'DISPATCHED' || i.resolution === 'ACTIVE_ALERT'
      );
      if (latestOpen) {
        latestOpen.resolution = 'ACKNOWLEDGED';
        latestOpen.resolvedAt = now;
        latestOpen.notes = `${latestOpen.notes} · Alert cleared & acknowledged by operator.`;
      }
    }

    alertState = 'NORMAL';
    activeCountdown = null;
    if (latestAnalysis && latestAnalysis.classification === 'POSSIBLE_ACCIDENT') {
      latestAnalysis = {
        ...latestAnalysis,
        classification: 'NORMAL_MOVEMENT',
        label: 'Normal movement',
        explanation: 'Previous Possible Accident warning was cancelled by driver/operator.',
        evaluatedAt: now,
      };
    }
    if (currentTelemetry) {
      currentTelemetry = {
        ...currentTelemetry,
        io: { ...currentTelemetry.io, buzzerActive: false },
      };
    }
    await saveDbAsync(db);
    broadcast('alert:changed');
    res.json(getSnapshot());
  });

  app.post('/api/contacts', requireOperatorAuth, async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const phone = String(req.body?.phone ?? '').trim();
    if (!name || !phone) {
      res.status(400).json({ error: 'Name and phone number are required.' });
      return;
    }
    const isPrimary = Boolean(req.body?.isPrimary ?? false);
    const contact: EmergencyContact = {
      id: `cnt-${Date.now().toString(36)}`,
      name,
      relationship: String(req.body?.relationship ?? 'Emergency Contact').trim(),
      phone,
      email: String(req.body?.email ?? '').trim(),
      isPrimary,
      priority: isPrimary
        ? 1
        : ([1, 2, 3].includes(Number(req.body?.priority)) ? Number(req.body?.priority) : 2) as 1 | 2 | 3,
      notifySms: Boolean(req.body?.notifySms ?? true),
      notifyCall: Boolean(req.body?.notifyCall ?? false),
      notifyWhatsapp: Boolean(req.body?.notifyWhatsapp ?? false),
      notifyEmail: Boolean(req.body?.notifyEmail ?? true),
      active: Boolean(req.body?.active ?? true),
      verified: Boolean(req.body?.verified ?? true),
    };
    db.contacts.push(contact);
    await saveDbAsync(db);
    broadcast('state:sync');
    res.status(201).json(contact);
  });

  app.put('/api/contacts/:id', requireOperatorAuth, async (req, res) => {
    const idx = db.contacts.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Contact not found' });
      return;
    }
    const current = db.contacts[idx];
    const nextPrimary =
      req.body?.isPrimary !== undefined ? Boolean(req.body.isPrimary) : current.isPrimary;

    db.contacts[idx] = {
      ...current,
      name: req.body?.name !== undefined ? String(req.body.name).trim() : current.name,
      relationship:
        req.body?.relationship !== undefined
          ? String(req.body.relationship).trim()
          : current.relationship,
      phone: req.body?.phone !== undefined ? String(req.body.phone).trim() : current.phone,
      email: req.body?.email !== undefined ? String(req.body.email).trim() : current.email,
      isPrimary: nextPrimary,
      priority: [1, 2, 3].includes(Number(req.body?.priority))
        ? (Number(req.body.priority) as 1 | 2 | 3)
        : nextPrimary
        ? 1
        : current.priority,
      notifySms: req.body?.notifySms !== undefined ? Boolean(req.body.notifySms) : current.notifySms,
      notifyCall:
        req.body?.notifyCall !== undefined ? Boolean(req.body.notifyCall) : current.notifyCall,
      notifyWhatsapp:
        req.body?.notifyWhatsapp !== undefined
          ? Boolean(req.body.notifyWhatsapp)
          : current.notifyWhatsapp,
      notifyEmail:
        req.body?.notifyEmail !== undefined ? Boolean(req.body.notifyEmail) : current.notifyEmail,
      active: req.body?.active !== undefined ? Boolean(req.body.active) : current.active,
      verified: req.body?.verified !== undefined ? Boolean(req.body.verified) : current.verified,
    };
    await saveDbAsync(db);
    broadcast('state:sync');
    res.json(db.contacts[idx]);
  });

  app.delete('/api/contacts/:id', requireOperatorAuth, async (req, res) => {
    const before = db.contacts.length;
    db.contacts = db.contacts.filter((c) => c.id !== req.params.id);
    if (db.contacts.length === before) {
      res.status(404).json({ error: 'Contact not found' });
      return;
    }
    await saveDbAsync(db);
    broadcast('state:sync');
    res.json({ ok: true });
  });

  app.post('/api/incidents/:id/acknowledge', requireOperatorAuth, async (req, res) => {
    const inc = db.incidents.find((i) => i.id === req.params.id);
    if (!inc) {
      res.status(404).json({ error: 'Incident not found' });
      return;
    }
    inc.resolution = 'ACKNOWLEDGED';
    inc.resolvedAt = new Date().toISOString();
    if (req.body?.notes) {
      inc.notes = String(req.body.notes).slice(0, 300);
    }
    await saveDbAsync(db);
    broadcast('state:sync');
    res.json(inc);
  });

  app.put('/api/thresholds', requireOperatorAuth, async (req, res) => {
    const b = req.body ?? {};
    db.thresholds = {
      warningGForce: clampNumber(b.warningGForce, 1.1, 6, db.thresholds.warningGForce),
      accidentGForce: clampNumber(b.accidentGForce, 1.5, 16, db.thresholds.accidentGForce),
      suddenDeltaGThreshold: clampNumber(
        b.suddenDeltaGThreshold,
        0.4,
        6,
        db.thresholds.suddenDeltaGThreshold
      ),
      warningTiltDeg: clampNumber(b.warningTiltDeg, 10, 75, db.thresholds.warningTiltDeg),
      rolloverTiltDeg: clampNumber(b.rolloverTiltDeg, 25, 89, db.thresholds.rolloverTiltDeg),
      gyroRateThresholdDegS: clampNumber(
        b.gyroRateThresholdDegS,
        20,
        500,
        db.thresholds.gyroRateThresholdDegS
      ),
      vibrationWarningThreshold: clampNumber(
        b.vibrationWarningThreshold,
        10,
        95,
        db.thresholds.vibrationWarningThreshold
      ),
      vibrationImpactThreshold: clampNumber(
        b.vibrationImpactThreshold,
        30,
        100,
        db.thresholds.vibrationImpactThreshold
      ),
      correlationWindowSec: Math.round(
        clampNumber(b.correlationWindowSec, 2, 12, db.thresholds.correlationWindowSec)
      ),
      postImpactStopSpeedKmh: clampNumber(
        b.postImpactStopSpeedKmh,
        0,
        30,
        db.thresholds.postImpactStopSpeedKmh
      ),
      requireMultiSensorConfirm:
        b.requireMultiSensorConfirm !== undefined
          ? Boolean(b.requireMultiSensorConfirm)
          : db.thresholds.requireMultiSensorConfirm,
      countdownSeconds: Math.round(
        clampNumber(b.countdownSeconds, 15, 20, db.thresholds.countdownSeconds)
      ),
    };
    await saveDbAsync(db);
    broadcast('state:sync');
    res.json(db.thresholds);
  });

  app.put('/api/settings', requireOperatorAuth, async (req, res) => {
    const b = req.body ?? {};
    db.settings = {
      unitSystem: b.unitSystem === 'imperial' ? 'imperial' : 'metric',
      autoDispatchOnTimeout:
        b.autoDispatchOnTimeout !== undefined
          ? Boolean(b.autoDispatchOnTimeout)
          : db.settings.autoDispatchOnTimeout,
      buzzerEnabled:
        b.buzzerEnabled !== undefined ? Boolean(b.buzzerEnabled) : db.settings.buzzerEnabled,
      audibleDashboardAlerts:
        b.audibleDashboardAlerts !== undefined
          ? Boolean(b.audibleDashboardAlerts)
          : db.settings.audibleDashboardAlerts,
      telemetryRetentionLimit: Math.round(
        clampNumber(b.telemetryRetentionLimit, 30, 500, db.settings.telemetryRetentionLimit)
      ),
      heartbeatTimeoutSec: Math.round(
        clampNumber(b.heartbeatTimeoutSec, 5, 60, db.settings.heartbeatTimeoutSec)
      ),
      geofenceRadiusM: Math.round(
        clampNumber(b.geofenceRadiusM, 50, 5000, db.settings.geofenceRadiusM)
      ),
    };
    if (b.vehicleLabel) {
      db.device.vehicleLabel = String(b.vehicleLabel).trim().slice(0, 60);
    }
    if (b.vehiclePlate) {
      db.device.vehiclePlate = String(b.vehiclePlate).trim().slice(0, 24);
    }
    await saveDbAsync(db);
    broadcast('state:sync');
    res.json({ settings: db.settings, device: db.device });
  });

  app.post('/api/devices/rotate-key', requireOperatorAuth, async (_req, res) => {
    if (process.env.SAFEROUTE_DEVICE_KEY?.trim()) {
      res.status(409).json({
        error: 'Device key is managed via SAFEROUTE_DEVICE_KEY environment variable.',
      });
      return;
    }
    const newKey = `sr_dev_${crypto.randomBytes(14).toString('hex')}`;
    db.deviceApiKey = newKey;
    db.device.apiKeyMasked = maskKey(newKey);
    await saveDbAsync(db);
    broadcast('state:sync');
    res.json({ apiKey: newKey, apiKeyMasked: db.device.apiKeyMasked });
  });

  if (options?.attachFallbacks !== false) {
    attachApiFallbacks(app);
  }

  return app;
}

export function attachApiFallbacks(app: Express): void {
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `API route not found: ${req.method} ${req.originalUrl}`,
    });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request payload.' });
      return;
    }
    if (req.path.startsWith('/api')) {
      console.error('[SafeRoute API Error]', err);
      res.status(500).json({ error: 'Internal server error while processing API request.' });
      return;
    }
    next(err);
  });
}
