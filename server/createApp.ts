import express, { Request, Response, NextFunction, Express, RequestHandler } from 'express';
import crypto from 'crypto';
import type {
  AccountRole,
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
  IncidentResolution,
  NotificationChannel,
  NotificationLogEntry,
  NotificationProvidersStatus,
  OperatorSummary,
  SensorPacket,
  SystemSettings,
  TelemetryHistoryPoint,
  WorkflowStatus,
} from '../src/types/telemetry.ts';
import {
  assertDatabaseWritable,
  checkDatabaseHealth,
  clearDemoRecordsInDb,
  DatabaseUnavailableError,
  deleteUserAccount,
  getStorageMode,
  insertTelemetryRecord,
  isDatabaseConfigured,
  isSupabaseConfigured,
  loadPersistedStateFromStore,
  queryAlertRecords,
  queryLatestTelemetryRecord,
  queryTelemetryHistoryRecords,
  savePersistedConfig,
  upsertAlertRecord,
  upsertUserAccount,
  type PersistedDatabase,
  type RevokedTokenEntry,
  type RuntimeSnapshotState,
  type StorageMode,
  type StoredRole,
  type TelemetryDbRecord,
  type UserAccount,
} from './db.ts';

export type { StoredRole, StorageMode, UserAccount, PersistedDatabase };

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

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const loginAttemptBuckets = new Map<string, { count: number; resetAt: number }>();

const PRODUCTION_ORIGINS = [
  'https://chakra-py-qsxj.vercel.app',
  'https://chakra-py-mhmd.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
];

function getAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>(PRODUCTION_ORIGINS);
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }
  const host = req.headers.host;
  if (host) {
    const proto = req.headers['x-forwarded-proto'] === 'http' ? 'http' : 'https';
    allowed.add(`${proto}://${host}`);
    allowed.add(`http://${host}`);
  }
  return allowed;
}

function getSessionSecret(): string {
  return process.env.SAFEROUTE_SESSION_SECRET?.trim() || FALLBACK_SESSION_SECRET;
}

function getAdminSecret(): string {
  return process.env.SAFEROUTE_ADMIN_SECRET?.trim() || '';
}

function getOperatorSecret(): string {
  return (
    process.env.SAFEROUTE_OPERATOR_SECRET?.trim() ||
    process.env.SAFEROUTE_ADMIN_PASSCODE?.trim() ||
    ''
  );
}

function parseEmailAllowlist(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => isValidEmail(e));
}

function getEnvAdminEmails(): string[] {
  return parseEmailAllowlist(process.env.SAFEROUTE_ADMIN_EMAILS);
}

function getEnvOperatorEmails(): string[] {
  return parseEmailAllowlist(process.env.SAFEROUTE_OPERATOR_EMAILS);
}

function maskKey(key: string): string {
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••••••${key.slice(-4)}`;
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

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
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
      name: 'SafeRoute Arduino UNO',
      controller: 'Arduino UNO R3',
      connectionType: 'USB Serial',
      communicationBridge: 'Python',
      vehicleLabel: 'Demo Chassis MK-I',
      vehiclePlate: 'IOT-PROTO-01',
      firmwareVersion: '2.1.0-arduino-uno',
      mcu: 'Arduino UNO R3 (ATmega328P · 16MHz)',
      apiKeyMasked: maskKey(defaultKey),
      registeredAt: new Date().toISOString(),
      lastSeenAt: null,
      lastTransmissionStatus: 'WAITING FOR DATA',
      healthSummary: 'AWAITING_SIGNAL',
      packetCount: 0,
      demoPacketCount: 0,
      components: [
        {
          id: 'arduino',
          name: 'Arduino UNO R3 Controller',
          partNumber: 'Arduino UNO R3 (ATmega328P)',
          interfaceBus: 'USB Serial (57600 bps) → Python Bridge',
          role: 'Main MCU & Sensor Acquisition Node',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
        {
          id: 'mpu6050',
          name: 'MPU6050 6-Axis IMU',
          partNumber: 'InvenSense MPU-6050',
          interfaceBus: 'I2C (0x68) · Pins A4/A5',
          role: '3-Axis Accelerometer & Gyroscope',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
        {
          id: 'sw420',
          name: 'SW-420 Vibration Sensor',
          partNumber: 'SW-420 NC Module',
          interfaceBus: 'Digital Input · Pin D2',
          role: 'High-Sensitivity Shock & Impact Trigger',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
        {
          id: 'neo6m',
          name: 'NEO-6M GPS Module',
          partNumber: 'u-blox NEO-6M-0-001',
          interfaceBus: 'UART SoftwareSerial (9600 bps) · Pins D4/D3',
          role: 'Satellite Positioning & Velocity',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
        {
          id: 'buzzer',
          name: 'Active Piezo Buzzer',
          partNumber: '5V Active Buzzer',
          interfaceBus: 'Digital PWM · Pin D8',
          role: 'Pre-Alert & Local Acoustic Warning',
          status: 'OFFLINE',
          available: false,
          lastCheckedAt: null,
        },
        {
          id: 'button',
          name: 'Tactile Emergency / Cancel Button',
          partNumber: 'Momentary Push Switch',
          interfaceBus: 'Digital Pull-Up · Pin D7',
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
    telemetryRecords: [],
  };
}

function normalizeRoleValue(raw: unknown): StoredRole {
  if (raw === 'admin') return 'admin';
  if (raw === 'operator') return 'operator';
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

  const rawName = String(parsed.device?.name ?? '');
  const rawMcu = String(parsed.device?.mcu ?? '');
  const rawFw = String(parsed.device?.firmwareVersion ?? '');
  const isLegacyEsp32Device =
    rawName.toLowerCase().includes('esp32') ||
    rawName.includes('Scale Prototype') ||
    rawMcu.toLowerCase().includes('esp32') ||
    rawFw.toLowerCase().includes('esp32');

  const device: DeviceInfo = {
    ...base.device,
    ...(parsed.device ?? {}),
    id:
      parsed.device?.id === 'ESP32-SR-01'
        ? 'SAFEROUTE_001'
        : parsed.device?.id ?? base.device.id,
    name: isLegacyEsp32Device || !parsed.device?.name ? base.device.name : parsed.device.name,
    controller: base.device.controller,
    connectionType: base.device.connectionType,
    communicationBridge: base.device.communicationBridge,
    firmwareVersion:
      isLegacyEsp32Device || !parsed.device?.firmwareVersion
        ? base.device.firmwareVersion
        : parsed.device.firmwareVersion,
    mcu: isLegacyEsp32Device || !parsed.device?.mcu ? base.device.mcu : parsed.device.mcu,
    lastTransmissionStatus: parsed.device?.lastTransmissionStatus ?? 'WAITING FOR DATA',
    healthSummary: parsed.device?.healthSummary ?? 'AWAITING_SIGNAL',
    demoPacketCount: parsed.device?.demoPacketCount ?? 0,
    components: (parsed.device?.components ?? base.device.components).map((comp) => {
      if (comp.id === 'esp32' || comp.id === 'arduino') {
        const baseCtrl = base.device.components[0];
        return {
          ...baseCtrl,
          status: comp.status ?? 'OFFLINE',
          available: comp.available ?? false,
          lastCheckedAt: comp.lastCheckedAt ?? null,
        };
      }
      const baseMatch = base.device.components.find((b) => b.id === comp.id);
      return {
        ...comp,
        interfaceBus: baseMatch ? baseMatch.interfaceBus : comp.interfaceBus,
        available: comp.available ?? false,
      };
    }),
  };

  const incidents: IncidentRecord[] = (parsed.incidents ?? []).map((inc) => ({
    ...inc,
    dataSource:
      (inc.dataSource as string) === 'ESP32_HARDWARE'
        ? 'ARDUINO_HARDWARE'
        : inc.dataSource ??
          (inc.gpsSource === 'LIVE_NEO6M' ? 'ARDUINO_HARDWARE' : 'DEMO_SIMULATION'),
    testMode: Boolean(inc.testMode ?? false),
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
        id: 'adm-primary',
        name: String(parsed.operator.name || 'Primary Admin').trim(),
        email: String(parsed.operator.email).trim().toLowerCase(),
        role: 'admin',
        salt: parsed.operator.salt,
        passwordHash: parsed.operator.passwordHash,
        active: true,
        createdAt: parsed.operator.createdAt || new Date().toISOString(),
        lastLoginAt: null,
      },
    ];
  }

  const now = Date.now();
  const revokedTokens: RevokedTokenEntry[] = Array.isArray(parsed.revokedTokens)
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
    telemetryRecords: Array.isArray(parsed.telemetryRecords) ? parsed.telemetryRecords : [],
  };
}

let db: PersistedDatabase = createInitialDb();
let lastLoadedAt = 0;
let lastDatabaseError: string | null = null;
let initialLoadDone = false;

// Authoritative runtime state
let connectionStatus: ConnectionStatus = 'DISCONNECTED';
let lastHardwareTelemetryMs: number | null = null;
let lastHardwareTelemetryAt: string | null = null;
let lastDemoTelemetryMs: number | null = null;
let lastTelemetryAt: string | null = null;
let lastCancelledAt: string | null = null;
let lastCancelledMs: number | null = null;
let lastConfirmedWasManualSos = false;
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
let prevTestEventActive = false;

function normalizePacketIo(packet: SensorPacket | null): SensorPacket | null {
  if (!packet) return null;
  const legacyIo = packet.io as unknown as Record<string, unknown>;
  const legacyMpu = packet.mpu6050 as unknown as Record<string, unknown>;
  const legacySw = packet.sw420 as unknown as Record<string, unknown>;
  const pitchVal = Number(legacyMpu?.pitch ?? 0);
  const rollVal = Number(legacyMpu?.roll ?? 0);
  return {
    ...packet,
    source: (packet.source as string) === 'esp32' ? 'arduino' : packet.source,
    testMode: Boolean((packet as unknown as Record<string, unknown>)?.testMode ?? false),
    mpu6050: {
      ...packet.mpu6050,
      tiltAngle: Number.isFinite(Number(legacyMpu?.tiltAngle))
        ? Number(legacyMpu.tiltAngle)
        : Math.max(Math.abs(pitchVal), Math.abs(rollVal)),
      mpuReady: legacyMpu?.mpuReady !== undefined ? Boolean(legacyMpu.mpuReady) : true,
    },
    sw420: {
      ...packet.sw420,
      vibrationLive:
        legacySw?.vibrationLive !== undefined
          ? Boolean(legacySw.vibrationLive)
          : Boolean(legacySw?.triggered),
      recentVibration:
        legacySw?.recentVibration !== undefined
          ? Boolean(legacySw.recentVibration)
          : Boolean(legacySw?.triggered),
    },
    io: {
      buzzerActive: Boolean(legacyIo?.buzzerActive),
      pushButtonPressed: Boolean(legacyIo?.pushButtonPressed),
      buttonPressed:
        legacyIo?.buttonPressed !== undefined
          ? Boolean(legacyIo.buttonPressed)
          : Boolean(legacyIo?.pushButtonPressed),
      serialPort:
        typeof legacyIo?.serialPort === 'string' && legacyIo.serialPort
          ? legacyIo.serialPort
          : packet.source === 'bench-sim'
          ? 'SIMULATED'
          : 'USB Serial',
      baudRate: Number.isFinite(Number(legacyIo?.baudRate)) ? Number(legacyIo.baudRate) : 57600,
      bridgeName:
        typeof legacyIo?.bridgeName === 'string' && legacyIo.bridgeName
          ? legacyIo.bridgeName
          : packet.source === 'bench-sim'
          ? 'Browser Demo Simulator'
          : 'Laptop Python Bridge',
      uptimeSeconds: Number.isFinite(Number(legacyIo?.uptimeSeconds))
        ? Number(legacyIo.uptimeSeconds)
        : 0,
    },
  };
}

function applyRuntimeFromDb(runtime?: RuntimeSnapshotState, telemetryRows?: TelemetryDbRecord[]): void {
  if (runtime) {
    lastHardwareTelemetryMs = runtime.lastHardwareTelemetryMs ?? null;
    lastHardwareTelemetryAt = runtime.lastHardwareTelemetryAt ?? null;
    lastDemoTelemetryMs = runtime.lastDemoTelemetryMs ?? null;
    lastTelemetryAt = runtime.lastTelemetryAt ?? null;
    alertState = runtime.alertState ?? 'NORMAL';
    latestAnalysis = runtime.latestAnalysis ?? null;
    activeCountdown = runtime.activeCountdown ?? null;
    hardwareTelemetry = normalizePacketIo(runtime.hardwareTelemetry ?? null);
    demoTelemetry = normalizePacketIo(runtime.demoTelemetry ?? null);
    currentTelemetry = normalizePacketIo(runtime.currentTelemetry ?? null);
    telemetryHistory = Array.isArray(runtime.telemetryHistory)
      ? runtime.telemetryHistory.map((pt) => ({
          ...pt,
          source: (pt.source as string) === 'esp32' ? 'arduino' : pt.source,
        }))
      : [];
    gpsTrail = Array.isArray(runtime.gpsTrail)
      ? runtime.gpsTrail.map((pt) => ({
          ...pt,
          source: (pt.source as string) === 'esp32' ? 'arduino' : pt.source,
        }))
      : [];
    lastNonCriticalLoggedMs = runtime.lastNonCriticalLoggedMs ?? 0;
  }

  if (telemetryRows && telemetryRows.length > 0 && telemetryHistory.length === 0) {
    telemetryHistory = [...telemetryRows]
      .reverse()
      .slice(-db.settings.telemetryRetentionLimit)
      .map((row) => ({
        timestamp: row.recordedAt,
        source: (row.source as string) === 'esp32' ? 'arduino' : row.source,
        totalG: row.totalG,
        ax: row.accelX,
        ay: row.accelY,
        az: row.accelZ,
        gx: row.gyroX,
        gy: row.gyroY,
        gz: row.gyroZ,
        pitch: row.pitch,
        roll: row.roll,
        vibration: row.vibrationIntensity,
        speedKmh: row.speedKmh,
      }));
  }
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

export async function ensureStoreLoaded(forceRefresh = false): Promise<void> {
  if (!isDatabaseConfigured()) {
    lastDatabaseError =
      'Production database not configured. Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel environment variables.';
    return;
  }

  if (
    !forceRefresh &&
    initialLoadDone &&
    (!isSupabaseConfigured() || (lastLoadedAt > 0 && Date.now() - lastLoadedAt < 750))
  ) {
    return;
  }

  try {
    const loaded = await loadPersistedStateFromStore(createInitialDb, normalizeDb);
    db = loaded.db;
    applyRuntimeFromDb(db.runtime, loaded.telemetryRows);
    lastLoadedAt = Date.now();
    lastDatabaseError = null;
    initialLoadDone = true;
  } catch (err) {
    lastDatabaseError =
      err instanceof Error ? err.message : 'Unable to connect to persistent database.';
    if (forceRefresh) {
      console.warn('[SafeRoute DB Load]', lastDatabaseError);
    }
  }
}

async function persistStateChanges(affectedIncident?: IncidentRecord | null): Promise<void> {
  db.runtime = captureRuntimeForDb();
  if (affectedIncident) {
    await upsertAlertRecord(affectedIncident);
  }
  await savePersistedConfig(db);
  lastDatabaseError = null;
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

  if (!payload.uid.startsWith('env-')) {
    const account = db.users.find((u) => u.id === payload.uid);
    if (account) {
      if (!account.active) return null;
      payload.role = account.role;
      payload.name = account.name;
      payload.email = account.email;
    } else if (db.users.length > 0) {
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

function requireOperatorOrAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = getBearerSession(req);
  if (!session) {
    res.status(401).json({ error: 'Operator or Admin authentication required. Please sign in.' });
    return;
  }
  if (session.role !== 'operator' && session.role !== 'admin') {
    res.status(403).json({
      error:
        'Operator or Admin permissions required. Your current account has standard User (view-only) access.',
    });
    return;
  }
  next();
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const session = getBearerSession(req);
  if (!session) {
    res.status(401).json({ error: 'Administrator authentication required. Please sign in.' });
    return;
  }
  if (session.role !== 'admin') {
    res.status(403).json({
      error:
        'Administrator (ADMIN) permissions required for hardware settings, key rotation, and user role management.',
    });
    return;
  }
  next();
}

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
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
      (i) => !i.testMode && (i.alertState === 'EMERGENCY_ALERT_SENT' || i.resolution === 'DISPATCHED')
    ).length,
    cancelledFalseAlerts: incidents.filter(
      (i) =>
        !i.testMode &&
        (i.resolution === 'CANCELLED_BY_BUTTON' ||
          i.resolution === 'CANCELLED_BY_OPERATOR' ||
          i.cancellationStatus === 'CANCELLED_WARNING')
    ).length,
    warningsLogged: incidents.filter(
      (i) =>
        i.classification === 'ROAD_DISTURBANCE' ||
        i.classification === 'SUSPICIOUS_MOVEMENT' ||
        i.classification === 'TEST_EVENT' ||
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
  if (packet.source !== 'arduino') {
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
    if (comp.id === 'mpu6050') {
      const mpuReady = override ?? packet.mpu6050.mpuReady ?? true;
      return {
        ...comp,
        status: mpuReady ? 'ONLINE' : 'FAULT',
        available: mpuReady,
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
  db.device.lastTransmissionStatus =
    packet.mpu6050.mpuReady === false
      ? 'MPU6050 FAULT · USB SERIAL'
      : `USB SERIAL · PYTHON BRIDGE (${packet.eventType})`;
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
    incident.dataSource === 'ARDUINO_HARDWARE' ? 'ARDUINO UNO HARDWARE' : 'DEMO SIMULATION';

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
  forceSource?: DataSourceKind,
  isManualSos = false
): IncidentRecord {
  alertState = 'EMERGENCY_ALERT_SENT';
  activeCountdown = null;
  lastConfirmedWasManualSos = isManualSos || incidentId.startsWith('SOS-');
  lastCancelledMs = null;

  const activeContacts = [...db.contacts]
    .filter((c) => c.active)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.priority - b.priority);
  const recipientNames = activeContacts.map(
    (c) => `${c.name}${c.isPrimary ? ' [Primary]' : ''} (${c.phone})`
  );
  const now = new Date().toISOString();

  const hardwareConnected = computeHardwareConnectionLabel() === 'DEVICE_ONLINE';
  const resolvedSource: DataSourceKind =
    forceSource ?? (hardwareConnected ? 'ARDUINO_HARDWARE' : 'DEMO_SIMULATION');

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
      testMode: false,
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
          ? cur.source === 'arduino'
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

  return incident;
}

export function reconcileTimersFromClock(): {
  countdownTicked: boolean;
  alertChanged: boolean;
  stateChanged: boolean;
} {
  let countdownTicked = false;
  let alertChanged = false;
  let stateChanged = false;
  let changedIncident: IncidentRecord | null = null;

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
        changedIncident = triggerEmergencyDispatch(
          activeCountdown.incidentId,
          `Countdown expired without cancellation (${activeCountdown.reason}).`,
          activeCountdown.explanation
        );
      } else {
        const inc = db.incidents.find((i) => i.id === activeCountdown?.incidentId);
        if (inc) {
          inc.resolution = 'ACKNOWLEDGED';
          inc.resolvedAt = new Date().toISOString();
          changedIncident = inc;
        }
        alertState = 'NORMAL';
        activeCountdown = null;
      }
      if (isDatabaseConfigured()) {
        void persistStateChanges(changedIncident).catch((err) => {
          console.warn('[SafeRoute Timer Persist]', err);
        });
      }
      alertChanged = true;
    }
  }

  return { countdownTicked, alertChanged, stateChanged };
}

function computeWorkflowStatus(): WorkflowStatus {
  if (alertState === 'EMERGENCY_ALERT_SENT') {
    return lastConfirmedWasManualSos ? 'MANUAL_SOS' : 'ACCIDENT_CONFIRMED';
  }
  if (alertState === 'POSSIBLE_ACCIDENT') {
    return activeCountdown ? 'WARNING_COUNTDOWN' : 'POSSIBLE_ACCIDENT';
  }
  if (alertState === 'WARNING') {
    return latestAnalysis?.classification === 'ROAD_DISTURBANCE'
      ? 'ROAD_DISTURBANCE'
      : 'SUSPICIOUS_MOVEMENT';
  }
  if (lastCancelledMs !== null && Date.now() - lastCancelledMs <= 45_000) {
    return 'WARNING_CANCELLED';
  }
  return 'NORMAL';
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
    ? 'ARDUINO_HARDWARE'
    : demoModeActive
    ? 'DEMO_SIMULATION'
    : 'NONE';

  const gpsAvailable = Boolean(
    currentTelemetry &&
      currentTelemetry.gps.fix &&
      currentTelemetry.gps.latitude !== null &&
      currentTelemetry.gps.longitude !== null
  );

  const storageMode = getStorageMode();
  const databaseConnected = isDatabaseConfigured() && !lastDatabaseError;

  return {
    serverTime: new Date().toISOString(),
    databaseConnected,
    storageMode,
    databaseError: lastDatabaseError,
    connectionStatus,
    hardwareConnectionLabel,
    hardwareConnected,
    demoModeActive,
    simulationActive: demoModeActive,
    activeDataSource,
    lastTelemetryAt,
    lastHardwareTelemetryAt,
    lastCancelledAt,
    alertState,
    workflowStatus: computeWorkflowStatus(),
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

function buildMultiSensorAnalysis(packet: SensorPacket): ClassificationAnalysis {
  const t = db.thresholds;
  const nowMs = Date.now();

  recentWindowPackets.push({ tsMs: nowMs, packet });
  const windowCutoff = nowMs - t.correlationWindowSec * 1000;
  recentWindowPackets = recentWindowPackets.filter((item) => item.tsMs >= windowCutoff);

  const prevPoint =
    telemetryHistory.length > 0 ? telemetryHistory[telemetryHistory.length - 1] : null;
  const deltaG = prevPoint ? Math.abs(packet.mpu6050.totalG - prevPoint.totalG) : 0;

  const tiltMag = Math.max(
    Math.abs(packet.mpu6050.pitch),
    Math.abs(packet.mpu6050.roll),
    Math.abs(packet.mpu6050.tiltAngle ?? 0)
  );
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
    : `Stable attitude (Tilt ${tiltMag.toFixed(1)}°, Pitch ${packet.mpu6050.pitch.toFixed(1)}°, Roll ${packet.mpu6050.roll.toFixed(1)}°)`;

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
      Math.max(
        Math.abs(p.packet.mpu6050.pitch),
        Math.abs(p.packet.mpu6050.roll),
        Math.abs(p.packet.mpu6050.tiltAngle ?? 0)
      ) >= t.rolloverTiltDeg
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
  const preIncidentSpeedKmh = priorSpeeds.length > 0 ? Math.max(...priorSpeeds) : null;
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

  const testTriggerActive =
    packet.testMode &&
    Boolean(
      packet.accidentWarning ||
        packet.accidentConfirmed ||
        packet.manualSOS ||
        packet.eventType === 'TEST_EVENT'
    );

  // Trust Arduino's hardware multi-sensor decision when testMode is false; never downgrade to ROAD_DISTURBANCE
  const explicitHardwareCrashEvent =
    !packet.testMode &&
    (packet.eventType === 'POSSIBLE_ACCIDENT' || packet.eventType === 'ACCIDENT');

  const accidentCriteriaMet = packet.testMode
    ? false
    : explicitHardwareCrashEvent
    ? true
    : t.requireMultiSensorConfirm
    ? windowCorrelated && !onlyVibrationActive
    : (highAccelSpike || extremeOrientation) && !onlyVibrationActive;

  if (testTriggerActive) {
    classification = 'TEST_EVENT';
    label = 'TEST EVENT';
    explanation = packet.manualSOS
      ? 'Arduino UNO transmitted a Test SOS signal (testMode=true). Recorded for verification only — real emergency dispatch and notifications are disabled.'
      : 'Arduino UNO transmitted a Test Warning signal (testMode=true). Recorded for verification only — real emergency countdown and notifications are disabled.';
  } else if (accidentCriteriaMet) {
    classification = 'POSSIBLE_ACCIDENT';
    label = 'Possible accident';
    const reasons: string[] = [];
    if (windowHasHighG) reasons.push('severe impact G-force');
    if (windowHasRollover) reasons.push('critical rollover tilt');
    if (windowHasImpactVib) reasons.push('SW-420 shock trigger');
    if (movementChangeDetected) reasons.push('post-impact vehicle arrest');
    if (reasons.length === 0) reasons.push('hardware multi-sensor crash event signal');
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

function evaluateFusionEngine(packet: SensorPacket): IncidentRecord | null {
  const { mpu6050, sw420, gps } = packet;
  const tiltMag = Math.max(
    Math.abs(mpu6050.pitch),
    Math.abs(mpu6050.roll),
    Math.abs(mpu6050.tiltAngle ?? 0)
  );
  const t = db.thresholds;
  const packetSource: DataSourceKind =
    packet.source === 'arduino' ? 'ARDUINO_HARDWARE' : 'DEMO_SIMULATION';

  // Fail-safe testMode handling: never start a real emergency or dispatch notifications
  if (packet.testMode) {
    const testActive = Boolean(
      packet.accidentWarning ||
        packet.accidentConfirmed ||
        packet.manualSOS ||
        packet.eventType === 'TEST_EVENT'
    );
    const analysis = buildMultiSensorAnalysis(packet);
    latestAnalysis = analysis;

    if (testActive) {
      const shouldRecordTestIncident = !prevTestEventActive;
      prevTestEventActive = true;
      if (shouldRecordTestIncident) {
        const testIncident: IncidentRecord = {
          id: `TST-${Date.now().toString(36).toUpperCase()}`,
          timestamp: packet.timestamp,
          deviceId: packet.deviceId,
          vehicleLabel: db.device.vehicleLabel,
          dataSource: packetSource,
          testMode: true,
          deviceInfoSnapshot: {
            id: packet.deviceId,
            name: db.device.name,
            vehicleLabel: db.device.vehicleLabel,
            vehiclePlate: db.device.vehiclePlate,
            firmwareVersion: db.device.firmwareVersion,
          },
          alertState: 'WARNING',
          classification: 'TEST_EVENT',
          triggerReason: packet.manualSOS
            ? `TEST EVENT: Manual SOS (${mpu6050.totalG.toFixed(2)}g, no dispatch)`
            : `TEST EVENT: Accident Warning (${mpu6050.totalG.toFixed(2)}g, tilt ${tiltMag.toFixed(1)}°, no dispatch)`,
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
              ? packet.source === 'arduino'
                ? 'LIVE_NEO6M'
                : 'SIMULATED_DEMO'
              : 'UNAVAILABLE',
          resolution: 'WARNING_CLEARED',
          cancellationStatus: 'N/A',
          dispatchedContacts: [],
          resolvedAt: packet.timestamp,
          notes: 'TEST EVENT (testMode=true) — emergency dispatch suppressed.',
        };
        db.incidents.unshift(testIncident);
        if (db.incidents.length > 200) {
          db.incidents = db.incidents.slice(0, 200);
        }
        return testIncident;
      }
      return null;
    }

    prevTestEventActive = false;
    return null;
  }

  prevTestEventActive = false;

  if (
    (packet.io.pushButtonPressed || packet.eventType === 'FALSE_ALERT_CANCELLED') &&
    alertState === 'POSSIBLE_ACCIDENT' &&
    activeCountdown
  ) {
    const inc = db.incidents.find((i) => i.id === activeCountdown?.incidentId);
    const nowIso = new Date().toISOString();
    if (inc) {
      inc.resolution = 'CANCELLED_BY_BUTTON';
      inc.cancellationStatus = 'CANCELLED_WARNING';
      inc.resolvedAt = nowIso;
      inc.notes = 'False alert cancelled via Arduino UNO physical push button.';
    }
    alertState = 'NORMAL';
    activeCountdown = null;
    lastCancelledAt = nowIso;
    lastCancelledMs = Date.now();
    lastConfirmedWasManualSos = false;
    packet.io.buzzerActive = false;
    return inc ?? null;
  }

  if (packet.eventType === 'MANUAL_SOS') {
    const sosId = `SOS-${Date.now().toString(36).toUpperCase()}`;
    return triggerEmergencyDispatch(
      sosId,
      'Manual SOS transmitted from vehicle Arduino UNO node.',
      'Physical Arduino UNO hardware unit requested immediate emergency assistance.',
      packetSource,
      true
    );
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
    return null;
  }

  const analysis = buildMultiSensorAnalysis(packet);
  latestAnalysis = analysis;

  if (analysis.classification === 'POSSIBLE_ACCIDENT') {
    const incidentId = `INC-${Date.now().toString(36).toUpperCase()}`;
    const countdownSec = Math.min(20, Math.max(15, Math.round(t.countdownSeconds)));

    alertState = 'POSSIBLE_ACCIDENT';
    lastCancelledMs = null;
    lastConfirmedWasManualSos = false;
    activeCountdown = {
      incidentId,
      startedAt: packet.timestamp,
      remainingSeconds: countdownSec,
      totalSeconds: countdownSec,
      reason: `Multi-sensor impact detected (${mpu6050.totalG.toFixed(2)}g, tilt ${tiltMag.toFixed(1)}°, vib ${Math.round(sw420.intensity)}%)`,
      explanation: analysis.explanation,
    };
    packet.io.buzzerActive = db.settings.buzzerEnabled;

    const newIncident: IncidentRecord = {
      id: incidentId,
      timestamp: packet.timestamp,
      deviceId: packet.deviceId,
      vehicleLabel: db.device.vehicleLabel,
      dataSource: packetSource,
      testMode: false,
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
          ? packet.source === 'arduino'
            ? 'LIVE_NEO6M'
            : 'SIMULATED_DEMO'
          : 'UNAVAILABLE',
      resolution: 'PENDING_COUNTDOWN',
      cancellationStatus: 'PENDING',
      dispatchedContacts: [],
      resolvedAt: null,
      notes: 'Awaiting 15-20s driver push-button or dashboard cancellation window.',
    };
    db.incidents.unshift(newIncident);
    return newIncident;
  }

  if (
    analysis.classification === 'SUSPICIOUS_MOVEMENT' ||
    analysis.classification === 'ROAD_DISTURBANCE'
  ) {
    alertState = 'WARNING';
    const nowMs = Date.now();
    if (nowMs - lastNonCriticalLoggedMs > 7000) {
      lastNonCriticalLoggedMs = nowMs;
      const warningIncident: IncidentRecord = {
        id: `${analysis.classification === 'ROAD_DISTURBANCE' ? 'DST' : 'SUS'}-${Date.now().toString(36).toUpperCase()}`,
        timestamp: packet.timestamp,
        deviceId: packet.deviceId,
        vehicleLabel: db.device.vehicleLabel,
        dataSource: packetSource,
        testMode: false,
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
            ? packet.source === 'arduino'
              ? 'LIVE_NEO6M'
              : 'SIMULATED_DEMO'
            : 'UNAVAILABLE',
        resolution: 'WARNING_CLEARED',
        cancellationStatus: 'N/A',
        dispatchedContacts: [],
        resolvedAt: packet.timestamp,
        notes: 'False-alert reduction prevented emergency escalation.',
      };
      db.incidents.unshift(warningIncident);
      if (db.incidents.length > 200) {
        db.incidents = db.incidents.slice(0, 200);
      }
      return warningIncident;
    }
    return null;
  }

  alertState = 'NORMAL';
  return null;
}

function validateNumericFields(
  body: Record<string, unknown>,
  keys: string[]
): string | null {
  for (const key of keys) {
    const val = body[key];
    if (val === undefined || val === null || val === '') continue;
    if (typeof val === 'boolean' || !Number.isFinite(Number(val))) {
      return `Field "${key}" must be a valid finite number.`;
    }
  }
  return null;
}

function resolveIncomingTimestamp(rawTs: unknown): string {
  if (typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs > 1_000_000_000) {
    const ms = rawTs > 1e12 ? rawTs : rawTs * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (typeof rawTs === 'string' && rawTs.trim()) {
    const num = Number(rawTs);
    if (Number.isFinite(num) && num > 1_000_000_000) {
      const ms = num > 1e12 ? num : num * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    const parsed = Date.parse(rawTs);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date().toISOString();
}

function normalizeIncomingTelemetry(
  body: Record<string, unknown>,
  isSimulation: boolean
): { packet: SensorPacket; accidentDetected: boolean; sos: boolean } {
  const mpuObj = (body.mpu6050 as Record<string, unknown> | undefined) ?? {};
  const swObj = (body.sw420 as Record<string, unknown> | undefined) ?? {};
  const gpsObj = (body.gps as Record<string, unknown> | undefined) ?? {};
  const ioObj = (body.io as Record<string, unknown> | undefined) ?? {};

  const rawAx = clampNumber(
    body.accelX ?? body.accelerationX ?? body.ax ?? mpuObj.ax,
    -160,
    160,
    0
  );
  const rawAy = clampNumber(
    body.accelY ?? body.accelerationY ?? body.ay ?? mpuObj.ay,
    -160,
    160,
    0
  );
  const rawAz = clampNumber(
    body.accelZ ?? body.accelerationZ ?? body.az ?? mpuObj.az,
    -160,
    160,
    1
  );

  // Arduino values are natively in g; never divide by 9.80665 unless explicitly tagged m/s2
  const explicitUnit = String(body.accelUnit ?? '').toLowerCase();
  const convertFromMps2 = explicitUnit === 'm/s2' || explicitUnit === 'mps2';

  const ax = clampNumber(convertFromMps2 ? rawAx / 9.80665 : rawAx, -16, 16, 0);
  const ay = clampNumber(convertFromMps2 ? rawAy / 9.80665 : rawAy, -16, 16, 0);
  const az = clampNumber(convertFromMps2 ? rawAz / 9.80665 : rawAz, -16, 16, 1);

  const gx = clampNumber(body.gyroX ?? body.gyroscopeX ?? body.gx ?? mpuObj.gx, -2000, 2000, 0);
  const gy = clampNumber(body.gyroY ?? body.gyroscopeY ?? body.gy ?? mpuObj.gy, -2000, 2000, 0);
  const gz = clampNumber(body.gyroZ ?? body.gyroscopeZ ?? body.gz ?? mpuObj.gz, -2000, 2000, 0);

  const computedTotalG = Number(Math.sqrt(ax * ax + ay * ay + az * az).toFixed(3));
  const rawMag = body.accelerationMagnitude;
  const totalG =
    !convertFromMps2 &&
    rawMag !== undefined &&
    rawMag !== null &&
    typeof rawMag !== 'boolean' &&
    Number.isFinite(Number(rawMag)) &&
    Number(rawMag) >= 0
      ? Number(clampNumber(rawMag, 0, 32, computedTotalG).toFixed(3))
      : computedTotalG;

  // Use |az| in orientation derivation so inverted Z-axis mounting (-1g) does not wrap to ±180°
  const absAz = Math.abs(az) > 0.001 ? Math.abs(az) : 0.001;
  const derivedPitch = (Math.atan2(-ax, Math.sqrt(ay * ay + absAz * absAz)) * 180) / Math.PI;
  const derivedRoll = (Math.atan2(ay, absAz) * 180) / Math.PI;

  const pitch = clampNumber(body.pitch ?? mpuObj.pitch, -90, 90, Number(derivedPitch.toFixed(1)));
  const roll = clampNumber(body.roll ?? mpuObj.roll, -180, 180, Number(derivedRoll.toFixed(1)));
  const yaw = clampNumber(body.yaw ?? mpuObj.yaw, 0, 360, 0);
  const tiltAngle = Number(
    clampNumber(
      body.tiltAngle ?? mpuObj.tiltAngle,
      0,
      180,
      Math.max(Math.abs(pitch), Math.abs(roll))
    ).toFixed(2)
  );
  const mpuReady =
    body.mpuReady !== undefined
      ? Boolean(body.mpuReady)
      : mpuObj.mpuReady !== undefined
      ? Boolean(mpuObj.mpuReady)
      : true;
  const temperatureC = clampNumber(body.temperatureC ?? mpuObj.temperatureC, -40, 105, 31.4);

  const vibrationLive = Boolean(
    body.vibration ?? body.vibrationDetected ?? body.vibrationTriggered ?? swObj.triggered ?? false
  );
  const recentVibration = Boolean(body.recentVibration ?? swObj.recentVibration ?? false);
  const vibTriggered = vibrationLive || recentVibration;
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
    rawLat !== undefined &&
    rawLng !== undefined &&
    Number.isFinite(Number(rawLat)) &&
    Number.isFinite(Number(rawLng));
  const gpsFlag = body.gpsValid ?? body.gpsAvailable ?? body.gpsFix ?? gpsObj.fix;
  const gpsFix = Boolean((gpsFlag !== undefined ? gpsFlag : hasCoords) && hasCoords);

  const lat = gpsFix ? clampNumber(rawLat, -90, 90, 0) : null;
  const lng = gpsFix ? clampNumber(rawLng, -180, 180, 0) : null;
  const satellites = clampNumber(body.satellites ?? gpsObj.satellites, 0, 32, gpsFix ? 8 : 0);
  const speedKmh = clampNumber(body.speedKmh ?? body.speed ?? gpsObj.speedKmh, 0, 300, 0);
  const altitudeM = clampNumber(body.altitudeM ?? gpsObj.altitudeM, -500, 15000, 42);
  const courseDeg = clampNumber(body.courseDeg ?? gpsObj.courseDeg, 0, 360, 0);
  const hdop = clampNumber(body.hdop ?? gpsObj.hdop, 0.4, 99.9, gpsFix ? 1.1 : 99.9);

  const recordedIso = resolveIncomingTimestamp(body.timestamp);
  const deviceStatus = String(body.deviceStatus ?? (isSimulation ? 'SIMULATED' : 'ONLINE')).slice(0, 32);

  // Fail safe: default missing testMode to true for hardware telemetry packets
  const testMode =
    body.testMode !== undefined ? Boolean(body.testMode) : isSimulation ? false : true;

  const accidentWarning = Boolean(body.accidentWarning ?? false);
  const accidentConfirmed = Boolean(body.accidentConfirmed ?? false);
  const manualSOS = Boolean(body.manualSOS ?? false);
  const warningSecondsLeft =
    body.warningSecondsLeft !== undefined && Number.isFinite(Number(body.warningSecondsLeft))
      ? Math.max(0, Math.round(Number(body.warningSecondsLeft)))
      : undefined;

  const sos =
    !testMode &&
    (Boolean(body.sos) ||
      manualSOS ||
      body.buttonAction === 'sos' ||
      String(body.eventType ?? '').toUpperCase() === 'MANUAL_SOS');
  const cancelWarning =
    !testMode &&
    (Boolean(body.warningCancelled ?? body.cancelWarning) ||
      body.buttonAction === 'cancel' ||
      String(body.eventType ?? '').toUpperCase() === 'FALSE_ALERT_CANCELLED');
  const accidentDetected =
    !testMode &&
    (Boolean(body.accidentDetected) ||
      accidentWarning ||
      accidentConfirmed ||
      String(body.eventType ?? '').toUpperCase() === 'POSSIBLE_ACCIDENT' ||
      String(body.eventType ?? '').toUpperCase() === 'ACCIDENT');

  const eventType = testMode
    ? accidentWarning || accidentConfirmed || manualSOS || String(body.eventType ?? '').toUpperCase() === 'TEST_EVENT'
      ? 'TEST_EVENT'
      : 'NORMAL'
    : sos
    ? 'MANUAL_SOS'
    : cancelWarning
    ? 'FALSE_ALERT_CANCELLED'
    : accidentDetected
    ? 'POSSIBLE_ACCIDENT'
    : String(body.eventType ?? 'NORMAL').slice(0, 40);

  const buttonPressed = Boolean(body.buttonPressed ?? ioObj.buttonPressed ?? false);

  const packet: SensorPacket = {
    deviceId: String(body.deviceId || db.device.id).slice(0, 32),
    timestamp: recordedIso,
    source: isSimulation ? 'bench-sim' : 'arduino',
    deviceStatus,
    eventType,
    testMode,
    accidentWarning,
    accidentConfirmed,
    manualSOS,
    warningSecondsLeft,
    mpu6050: {
      ax: Number(ax.toFixed(3)),
      ay: Number(ay.toFixed(3)),
      az: Number(az.toFixed(3)),
      gx: Number(gx.toFixed(2)),
      gy: Number(gy.toFixed(2)),
      gz: Number(gz.toFixed(2)),
      totalG,
      pitch,
      roll,
      yaw,
      tiltAngle,
      mpuReady,
      temperatureC,
    },
    sw420: {
      triggered: vibTriggered,
      vibrationLive,
      recentVibration,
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
          ? `$GPGGA,${recordedIso.slice(11, 19).replace(/:/g, '')}.00,${Math.abs(lat).toFixed(4)},${lat >= 0 ? 'N' : 'S'},${Math.abs(lng).toFixed(4)},${lng >= 0 ? 'E' : 'W'},1,${String(Math.round(satellites)).padStart(2, '0')},${hdop.toFixed(1)},${altitudeM.toFixed(1)},M,,*6A`
          : '$GPGGA,,,,,,0,00,99.99,,,,,,*48',
    },
    io: {
      buzzerActive: Boolean(body.buzzerActive ?? ioObj.buzzerActive ?? false),
      pushButtonPressed: Boolean(
        cancelWarning || body.pushButtonPressed || ioObj.pushButtonPressed || false
      ),
      buttonPressed,
      serialPort: String(
        body.serialPort ?? ioObj.serialPort ?? (isSimulation ? 'SIMULATED' : 'USB Serial')
      ).slice(0, 64),
      baudRate: clampNumber(body.baudRate ?? ioObj.baudRate, 1200, 921600, 57600),
      bridgeName: String(
        body.bridge ?? ioObj.bridgeName ?? (isSimulation ? 'Browser Demo Simulator' : 'Laptop Python Bridge')
      ).slice(0, 64),
      uptimeSeconds: clampNumber(body.uptimeSeconds ?? ioObj.uptimeSeconds, 0, 1e9, 0),
    },
  };

  return { packet, accidentDetected, sos };
}

function applyTelemetryPacketInMemory(
  packet: SensorPacket,
  availabilityOverrides?: Partial<Record<string, boolean>>
): { prevAlert: AlertState; affectedIncident: IncidentRecord | null } {
  const prevAlert = alertState;
  const nowMs = Date.now();
  lastTelemetryAt = packet.timestamp;

  if (packet.source === 'arduino') {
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

  const affectedIncident = evaluateFusionEngine(packet);

  if (packet.source === 'arduino') {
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

  return { prevAlert, affectedIncident };
}

async function ingestAndPersistTelemetry(
  packet: SensorPacket,
  accidentDetected: boolean,
  sos: boolean,
  broadcastFn: (type: BroadcastEventType) => void,
  availabilityOverrides?: Partial<Record<string, boolean>>
): Promise<TelemetryDbRecord> {
  assertDatabaseWritable();
  const { prevAlert, affectedIncident } = applyTelemetryPacketInMemory(
    packet,
    availabilityOverrides
  );
  const storedRecord = await insertTelemetryRecord(
    packet,
    accidentDetected ||
      alertState === 'POSSIBLE_ACCIDENT' ||
      alertState === 'EMERGENCY_ALERT_SENT',
    sos,
    db
  );
  await persistStateChanges(affectedIncident);
  broadcastFn(prevAlert !== alertState ? 'alert:changed' : 'telemetry:update');
  return storedRecord;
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
    if ((msg?.type === 'arduino:telemetry' || msg?.type === 'esp32:telemetry') && msg.data) {
      if (!msg.deviceKey || !timingSafeEqualsString(msg.deviceKey, db.deviceApiKey)) {
        return { ok: false, error: 'Invalid deviceKey' };
      }
      const { packet, accidentDetected, sos } = normalizeIncomingTelemetry(msg.data, false);
      const { prevAlert, affectedIncident } = applyTelemetryPacketInMemory(packet);
      void insertTelemetryRecord(packet, accidentDetected, sos, db)
        .then(() => persistStateChanges(affectedIncident))
        .catch((err) => console.warn('[SafeRoute WS Telemetry Persist]', err));
      broadcastFn(prevAlert !== alertState ? 'alert:changed' : 'telemetry:update');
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

  // Strict origin-checked CORS for API routes
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const allowed = getAllowedOrigins(req);
      if (allowed.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-device-key, Accept'
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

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

  // Hydrate persistent store on API requests
  app.use(
    '/api',
    asyncHandler(async (_req, _res, next) => {
      await ensureStoreLoaded();
      next();
    })
  );

  // Health & DB connectivity verification endpoint
  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const health = await checkDatabaseHealth();
      if (!health.connected && health.error) {
        lastDatabaseError = health.error;
      } else if (health.connected) {
        lastDatabaseError = null;
      }
      res.json({
        ok: health.connected,
        databaseConnected: health.connected,
        storageMode: health.storageMode,
        databaseError: health.error ?? null,
        hardwareConnectionLabel: computeHardwareConnectionLabel(),
        alertState,
      });
    })
  );

  // Auth status (3-tier RBAC: user / operator / admin)
  app.get('/api/auth/status', (req, res) => {
    const operatorSecret = getOperatorSecret();
    const adminSecret = getAdminSecret();
    const session = getBearerSession(req);
    const activeUsersCount = db.users.filter((u) => u.active).length;
    const activeOperatorsCount = db.users.filter(
      (u) => u.active && u.role === 'operator'
    ).length;
    const activeAdminsCount = db.users.filter((u) => u.active && u.role === 'admin').length;

    res.json({
      authenticated: Boolean(session),
      needsSetup: !adminSecret && activeAdminsCount === 0,
      envPasscodeConfigured: Boolean(operatorSecret || adminSecret),
      envOperatorSecretConfigured: Boolean(operatorSecret),
      envAdminSecretConfigured: Boolean(adminSecret),
      authMode: operatorSecret || adminSecret ? 'ENV_OPERATOR_GUARDED' : 'SELF_REGISTRATION',
      storageMode: getStorageMode(),
      databaseConnected: isDatabaseConfigured() && !lastDatabaseError,
      operatorEmail: session?.email ?? null,
      operatorName: session?.name ?? null,
      role: session ? session.role : 'observer',
      registeredUserCount: activeUsersCount,
      registeredOperatorCount: activeOperatorsCount,
      registeredAdminCount: activeAdminsCount,
    });
  });

  // Public registration: defaults strictly to USER unless verified by server allowlist or server secret
  app.post(
    '/api/auth/register',
    asyncHandler(async (req, res) => {
      assertDatabaseWritable();
      const name = String(req.body?.name ?? '').trim();
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? req.body?.passcode ?? '');
      const authCode = String(req.body?.operatorCode ?? req.body?.authCode ?? '').trim();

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
      const adminSecret = getAdminSecret();
      const envAdmins = getEnvAdminEmails();
      const envOperators = getEnvOperatorEmails();
      let assignedRole: StoredRole = 'user';

      if (envAdmins.includes(email)) {
        assignedRole = 'admin';
      } else if (envOperators.includes(email)) {
        assignedRole = 'operator';
      } else if (authCode.length > 0) {
        if (adminSecret && timingSafeEqualsString(authCode, adminSecret)) {
          assignedRole = 'admin';
        } else if (operatorSecret && timingSafeEqualsString(authCode, operatorSecret)) {
          assignedRole = 'operator';
        } else {
          res.status(403).json({
            error:
              'Invalid Operator/Admin authorization code. Leave the code blank to register as a standard User.',
          });
          return;
        }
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

      await upsertUserAccount(account);
      db.users.push(account);
      await persistStateChanges();

      const token = signSessionToken(account.id, account.email, account.name, account.role);
      res.status(201).json({
        token,
        operatorEmail: account.email,
        operatorName: account.name,
        role: account.role,
        authMode: operatorSecret || adminSecret ? 'ENV_OPERATOR_GUARDED' : 'SELF_REGISTRATION',
      });
    })
  );

  // Initial primary ADMIN setup (only before any active ADMIN exists)
  app.post(
    '/api/auth/setup',
    asyncHandler(async (req, res) => {
      assertDatabaseWritable();
      const adminSecret = getAdminSecret();
      const hasAdmin = db.users.some((u) => u.active && u.role === 'admin');
      if (adminSecret || hasAdmin) {
        res.status(409).json({
          error:
            'Primary Administrator access is already initialized. Register as a User or sign in with an existing account.',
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
        id: `adm-${crypto.randomBytes(4).toString('hex')}`,
        name,
        email,
        role: 'admin',
        salt,
        passwordHash,
        active: true,
        createdAt: nowIso,
        lastLoginAt: nowIso,
      };
      await upsertUserAccount(account);
      db.users.push(account);
      await persistStateChanges();

      const token = signSessionToken(account.id, account.email, account.name, account.role);
      res.status(201).json({
        token,
        operatorEmail: account.email,
        operatorName: account.name,
        role: account.role,
        authMode: 'SELF_REGISTRATION',
      });
    })
  );

  // Sign in for USER, OPERATOR, and ADMIN accounts
  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
      const operatorSecret = getOperatorSecret();
      const adminSecret = getAdminSecret();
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
            error: 'This account has been deactivated. Contact a SafeRoute Administrator.',
          });
          return;
        }

        const validPassword = verifyPassword(password, account.salt, account.passwordHash);
        let validEnvOverride = false;
        if (!validPassword && adminSecret && account.role === 'admin') {
          validEnvOverride = timingSafeEqualsString(password, adminSecret);
        } else if (!validPassword && operatorSecret && account.role === 'operator') {
          validEnvOverride = timingSafeEqualsString(password, operatorSecret);
        }

        if (!validPassword && !validEnvOverride) {
          recordFailedAttempt();
          res.status(401).json({ error: 'Invalid email or password.' });
          return;
        }

        loginAttemptBuckets.delete(rateKey);
        account.lastLoginAt = new Date().toISOString();
        if (isDatabaseConfigured()) {
          await upsertUserAccount(account);
          await persistStateChanges();
        }

        const token = signSessionToken(account.id, account.email, account.name, account.role);
        res.json({
          token,
          operatorEmail: account.email,
          operatorName: account.name,
          role: account.role,
          authMode: operatorSecret || adminSecret ? 'ENV_OPERATOR_GUARDED' : 'SELF_REGISTRATION',
        });
        return;
      }

      // Optional stateless env-allowlisted Admin or Operator login
      const envAdmins = getEnvAdminEmails();
      if (
        adminSecret &&
        (envAdmins.includes(email) || (envAdmins.length === 0 && db.users.length === 0)) &&
        timingSafeEqualsString(password, adminSecret)
      ) {
        loginAttemptBuckets.delete(rateKey);
        const token = signSessionToken(`env-${email}`, email, 'System Administrator', 'admin');
        res.json({
          token,
          operatorEmail: email,
          operatorName: 'System Administrator',
          role: 'admin',
          authMode: 'ENV_OPERATOR_GUARDED',
        });
        return;
      }

      const envOperators = getEnvOperatorEmails();
      if (
        operatorSecret &&
        envOperators.includes(email) &&
        timingSafeEqualsString(password, operatorSecret)
      ) {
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

      recordFailedAttempt();
      res.status(401).json({ error: 'Invalid email or password.' });
    })
  );

  // Server-secret guarded role upgrade (ordinary users cannot self-promote without valid server secret)
  app.post(
    '/api/auth/authorize-operator',
    requireAuthenticatedUser,
    asyncHandler(async (req, res) => {
      assertDatabaseWritable();
      const session = getBearerSession(req);
      if (!session) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const operatorSecret = getOperatorSecret();
      const adminSecret = getAdminSecret();
      const code = String(req.body?.operatorCode ?? '').trim();

      if (!operatorSecret && !adminSecret) {
        res.status(403).json({
          error:
            'Server authorization codes are not configured. Ask an Administrator to update your role in Settings.',
        });
        return;
      }

      let targetRole: StoredRole | null = null;
      if (adminSecret && code && timingSafeEqualsString(code, adminSecret)) {
        targetRole = 'admin';
      } else if (operatorSecret && code && timingSafeEqualsString(code, operatorSecret)) {
        targetRole = 'operator';
      }

      if (!targetRole) {
        res.status(403).json({ error: 'Invalid authorization code.' });
        return;
      }

      const account = db.users.find((u) => u.id === session.uid || u.email === session.email);
      if (account) {
        account.role = targetRole;
        await upsertUserAccount(account);
        await persistStateChanges();
      }

      const token = signSessionToken(session.uid, session.email, session.name, targetRole);
      res.json({
        token,
        operatorEmail: session.email,
        operatorName: session.name,
        role: targetRole,
        authMode: 'ENV_OPERATOR_GUARDED',
      });
    })
  );

  app.post(
    '/api/auth/logout',
    asyncHandler(async (req, res) => {
      const session = getBearerSession(req);
      if (session && isDatabaseConfigured()) {
        db.revokedTokens.push({ jti: session.jti, exp: session.exp });
        if (db.revokedTokens.length > 500) {
          const now = Date.now();
          db.revokedTokens = db.revokedTokens.filter((entry) => entry.exp > now).slice(-500);
        }
        await persistStateChanges();
      }
      res.json({ ok: true });
    })
  );

  // User, Operator & Admin Management Routes (ADMIN role ONLY)
  const listUsersHandler = (_req: Request, res: Response) => {
    res.json({
      operators: db.users.map(toUserSummary),
      users: db.users.map(toUserSummary),
    });
  };
  app.get('/api/operators', requireAdminAuth, listUsersHandler);
  app.get('/api/users', requireAdminAuth, listUsersHandler);

  const createUserHandler = asyncHandler(async (req, res) => {
    assertDatabaseWritable();
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? req.body?.passcode ?? '');
    const role: AccountRole =
      req.body?.role === 'admin'
        ? 'admin'
        : req.body?.role === 'operator'
        ? 'operator'
        : 'user';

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
    await upsertUserAccount(created);
    db.users.push(created);
    await persistStateChanges();
    res.status(201).json({ operator: toUserSummary(created), user: toUserSummary(created) });
  });
  app.post('/api/operators', requireAdminAuth, createUserHandler);
  app.post('/api/users', requireAdminAuth, createUserHandler);

  const updateUserHandler = asyncHandler(async (req, res) => {
    assertDatabaseWritable();
    const session = getBearerSession(req);
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const nextRole: StoredRole =
      req.body?.role !== undefined ? normalizeRoleValue(req.body.role) : target.role;
    const nextActive =
      req.body?.active !== undefined ? Boolean(req.body.active) : target.active;

    if (session && session.uid === target.id && (!nextActive || nextRole !== 'admin')) {
      res.status(400).json({
        error: 'You cannot deactivate or demote your own currently signed-in Administrator account.',
      });
      return;
    }

    const activeAdminsRemaining = db.users.filter(
      (u) => u.id !== target.id && u.active && u.role === 'admin'
    ).length;
    if (
      target.role === 'admin' &&
      target.active &&
      (!nextActive || nextRole !== 'admin') &&
      activeAdminsRemaining === 0
    ) {
      res.status(400).json({
        error: 'At least one active Administrator (ADMIN) account must remain configured.',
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
    await upsertUserAccount(target);
    await persistStateChanges();

    res.json({ operator: toUserSummary(target), user: toUserSummary(target) });
  });
  app.patch('/api/operators/:id', requireAdminAuth, updateUserHandler);
  app.patch('/api/users/:id', requireAdminAuth, updateUserHandler);

  const deleteUserHandler = asyncHandler(async (req, res) => {
    assertDatabaseWritable();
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
    if (target.role === 'admin' && target.active) {
      const otherAdmins = db.users.filter(
        (u) => u.id !== target.id && u.active && u.role === 'admin'
      ).length;
      if (otherAdmins === 0) {
        res.status(400).json({ error: 'Cannot delete the last active Administrator account.' });
        return;
      }
    }

    await deleteUserAccount(target.id);
    db.users = db.users.filter((u) => u.id !== target.id);
    await persistStateChanges();
    res.json({ ok: true });
  });
  app.delete('/api/operators/:id', requireAdminAuth, deleteUserHandler);
  app.delete('/api/users/:id', requireAdminAuth, deleteUserHandler);

  // Public read-only dashboard snapshot (for USER and Observer views)
  app.get('/api/state', (_req, res) => {
    res.json(getSnapshot());
  });

  // Production Telemetry Endpoints (Phase 2)
  const handleTelemetryIngestion = asyncHandler(async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ error: 'Telemetry payload must be a JSON object.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const isSimulation = Boolean(body.isSimulation);

    if (isSimulation) {
      const session = getBearerSession(req);
      if (!session) {
        res.status(401).json({ error: 'Sign in as an Operator or Admin to run Demonstration Mode.' });
        return;
      }
      if (session.role !== 'operator' && session.role !== 'admin') {
        res.status(403).json({
          error: 'Operator or Admin permissions required to run Demonstration Mode simulations.',
        });
        return;
      }
    } else if (!validateDeviceKey(req, body)) {
      res.status(401).json({ error: 'Invalid or missing Arduino Bridge device key (x-device-key).' });
      return;
    }

    const numericError = validateNumericFields(body, [
      'accelX',
      'accelY',
      'accelZ',
      'accelerationX',
      'accelerationY',
      'accelerationZ',
      'accelerationMagnitude',
      'tiltAngle',
      'ax',
      'ay',
      'az',
      'gyroX',
      'gyroY',
      'gyroZ',
      'gyroscopeX',
      'gyroscopeY',
      'gyroscopeZ',
      'gx',
      'gy',
      'gz',
      'latitude',
      'longitude',
      'lat',
      'lng',
      'satellites',
      'speedKmh',
      'warningSecondsLeft',
    ]);
    if (numericError) {
      res.status(400).json({ error: numericError });
      return;
    }

    assertDatabaseWritable();
    reconcileTimersFromClock();

    const { packet, accidentDetected, sos } = normalizeIncomingTelemetry(body, isSimulation);
    const storedRecord = await ingestAndPersistTelemetry(packet, accidentDetected, sos, broadcast);

    res.status(201).json({
      ok: true,
      stored: true,
      storageMode: getStorageMode(),
      recordId: storedRecord.id ?? null,
      recordedAt: packet.timestamp,
      deviceId: packet.deviceId,
      testMode: packet.testMode,
      mpuReady: packet.mpu6050.mpuReady,
      hardwareConnectionLabel: computeHardwareConnectionLabel(),
      alertState,
      workflowStatus: computeWorkflowStatus(),
      lastCancelledAt,
      classification: latestAnalysis?.classification ?? 'NORMAL_MOVEMENT',
      buzzerCommand:
        alertState === 'POSSIBLE_ACCIDENT' || alertState === 'EMERGENCY_ALERT_SENT'
          ? db.settings.buzzerEnabled
          : false,
      activeCountdown,
    });
  });

  app.post('/api/telemetry', handleTelemetryIngestion);
  app.post('/api/hardware/telemetry', handleTelemetryIngestion);

  app.get(
    '/api/telemetry/latest',
    asyncHandler(async (_req, res) => {
      const latestRecord = await queryLatestTelemetryRecord(db);
      const snap = getSnapshot();
      res.json({
        ok: true,
        databaseConnected: snap.databaseConnected,
        storageMode: snap.storageMode,
        hardwareConnectionLabel: snap.hardwareConnectionLabel,
        activeDataSource: snap.activeDataSource,
        workflowStatus: snap.workflowStatus,
        latest: latestRecord,
        hardwareLatest: snap.hardwareTelemetry,
        demoLatest: snap.demoTelemetry,
      });
    })
  );

  app.get(
    '/api/telemetry/history',
    asyncHandler(async (req, res) => {
      const rawLimit = Number(req.query.limit ?? 100);
      const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.round(rawLimit))) : 100;
      const sourceParam =
        req.query.source === 'arduino' || req.query.source === 'esp32' || req.query.source === 'hardware'
          ? 'arduino'
          : req.query.source === 'bench-sim'
          ? 'bench-sim'
          : undefined;
      const records = await queryTelemetryHistoryRecords(limit, sourceParam, db);
      res.json({
        ok: true,
        databaseConnected: isDatabaseConfigured() && !lastDatabaseError,
        storageMode: getStorageMode(),
        count: records.length,
        records,
      });
    })
  );

  // Production Alerts Endpoints (Phase 2)
  app.get(
    '/api/alerts',
    asyncHandler(async (req, res) => {
      const rawLimit = Number(req.query.limit ?? 100);
      const limit = Number.isFinite(rawLimit) ? Math.min(300, Math.max(1, Math.round(rawLimit))) : 100;
      const alerts = await queryAlertRecords(limit, db);
      res.json({
        ok: true,
        databaseConnected: isDatabaseConfigured() && !lastDatabaseError,
        storageMode: getStorageMode(),
        count: alerts.length,
        alerts,
      });
    })
  );

  app.post(
    '/api/alerts',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const hasDeviceKey = validateDeviceKey(req, body);
      if (!hasDeviceKey) {
        const session = getBearerSession(req);
        if (!session) {
          res.status(401).json({
            error: 'Authentication required (Operator/Admin token or valid x-device-key).',
          });
          return;
        }
        if (session.role !== 'operator' && session.role !== 'admin') {
          res.status(403).json({
            error: 'Operator or Admin permissions required to create emergency alerts.',
          });
          return;
        }
      }

      assertDatabaseWritable();

      const triggerReason = String(body.triggerReason ?? body.reason ?? '').trim();
      if (!triggerReason) {
        res.status(400).json({ error: 'Field "triggerReason" is required.' });
        return;
      }

      const nowIso = resolveIncomingTimestamp(body.timestamp);
      const isHardware = hasDeviceKey && !body.isSimulation;
      const dataSource: DataSourceKind = isHardware ? 'ARDUINO_HARDWARE' : 'DEMO_SIMULATION';

      const rawState = String(body.alertState ?? 'POSSIBLE_ACCIDENT').toUpperCase();
      const resolvedAlertState: AlertState =
        rawState === 'EMERGENCY_ALERT_SENT' ||
        rawState === 'POSSIBLE_ACCIDENT' ||
        rawState === 'WARNING' ||
        rawState === 'NORMAL'
          ? (rawState as AlertState)
          : 'POSSIBLE_ACCIDENT';

      const resolvedClassification: EventClassification =
        resolvedAlertState === 'EMERGENCY_ALERT_SENT'
          ? 'CONFIRMED_EMERGENCY_ALERT'
          : resolvedAlertState === 'WARNING'
          ? 'SUSPICIOUS_MOVEMENT'
          : 'POSSIBLE_ACCIDENT';

      const lat = body.latitude ?? null;
      const lng = body.longitude ?? null;
      const hasCoords =
        lat !== null && lng !== null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
      const gpsValid = Boolean((body.gpsValid ?? body.gpsAvailable ?? hasCoords) && hasCoords);

      const resolution: IncidentResolution =
        resolvedAlertState === 'EMERGENCY_ALERT_SENT'
          ? 'DISPATCHED'
          : resolvedAlertState === 'WARNING'
          ? 'WARNING_CLEARED'
          : 'PENDING_COUNTDOWN';

      const alertRecord: IncidentRecord = {
        id: `ALT-${Date.now().toString(36).toUpperCase()}`,
        timestamp: nowIso,
        deviceId: String(body.deviceId || db.device.id).slice(0, 32),
        vehicleLabel: db.device.vehicleLabel,
        dataSource,
        testMode: Boolean(body.testMode ?? false),
        deviceInfoSnapshot: {
          id: String(body.deviceId || db.device.id).slice(0, 32),
          name: db.device.name,
          vehicleLabel: db.device.vehicleLabel,
          vehiclePlate: db.device.vehiclePlate,
          firmwareVersion: db.device.firmwareVersion,
        },
        alertState: resolvedAlertState,
        classification: resolvedClassification,
        triggerReason: triggerReason.slice(0, 240),
        explanation: String(body.explanation || triggerReason).slice(0, 500),
        peakGForce: clampNumber(body.peakGForce, 0, 32, 0),
        tiltAngleDeg: clampNumber(body.tiltAngleDeg, 0, 180, 0),
        vibrationIntensity: clampNumber(body.vibrationIntensity, 0, 100, 0),
        sensorReadings: {
          ax: clampNumber(body.accelX ?? body.ax, -16, 16, 0),
          ay: clampNumber(body.accelY ?? body.ay, -16, 16, 0),
          az: clampNumber(body.accelZ ?? body.az, -16, 16, 1),
          gx: clampNumber(body.gyroX ?? body.gx, -2000, 2000, 0),
          gy: clampNumber(body.gyroY ?? body.gy, -2000, 2000, 0),
          gz: clampNumber(body.gyroZ ?? body.gz, -2000, 2000, 0),
          totalG: clampNumber(body.peakGForce, 0, 32, 0),
          pitch: clampNumber(body.pitch, -90, 90, 0),
          roll: clampNumber(body.roll, -180, 180, 0),
          vibrationIntensity: clampNumber(body.vibrationIntensity, 0, 100, 0),
          vibrationTriggered: Boolean(body.vibration ?? body.vibrationDetected ?? false),
          preSpeedKmh: null,
          postSpeedKmh: gpsValid ? clampNumber(body.speedKmh, 0, 300, 0) : null,
        },
        latitude: gpsValid ? clampNumber(lat, -90, 90, 0) : null,
        longitude: gpsValid ? clampNumber(lng, -180, 180, 0) : null,
        gpsSource: gpsValid ? (isHardware ? 'LIVE_NEO6M' : 'SIMULATED_DEMO') : 'UNAVAILABLE',
        resolution,
        cancellationStatus:
          resolution === 'PENDING_COUNTDOWN'
            ? 'PENDING'
            : resolution === 'DISPATCHED'
            ? 'NOT_CANCELLED'
            : 'N/A',
        dispatchedContacts: [],
        resolvedAt: resolvedAlertState === 'WARNING' ? nowIso : null,
        notes: String(body.notes ?? 'Alert recorded via /api/alerts').slice(0, 300),
      };

      if (resolvedAlertState === 'EMERGENCY_ALERT_SENT') {
        dispatchEmergencyNotifications(alertRecord);
        alertState = 'EMERGENCY_ALERT_SENT';
        activeCountdown = null;
      }

      db.incidents.unshift(alertRecord);
      if (db.incidents.length > 200) {
        db.incidents = db.incidents.slice(0, 200);
      }

      await persistStateChanges(alertRecord);
      broadcast('alert:changed');
      res.status(201).json({
        ok: true,
        stored: true,
        storageMode: getStorageMode(),
        alert: alertRecord,
      });
    })
  );

  app.post(
    '/api/hardware/event',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!validateDeviceKey(req, body)) {
        res.status(401).json({ error: 'Invalid or missing Arduino Bridge device key.' });
        return;
      }
      assertDatabaseWritable();
      reconcileTimersFromClock();
      const { packet, accidentDetected, sos } = normalizeIncomingTelemetry(
        { ...body, eventType: body.eventType ?? 'POSSIBLE_ACCIDENT' },
        false
      );
      await ingestAndPersistTelemetry(packet, accidentDetected, sos, broadcast);
      res.json({ ok: true, stored: true, alertState, workflowStatus: computeWorkflowStatus(), activeCountdown });
    })
  );

  app.post(
    '/api/hardware/gps',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!validateDeviceKey(req, body)) {
        res.status(401).json({ error: 'Invalid or missing Arduino Bridge device key.' });
        return;
      }
      assertDatabaseWritable();
      const basePacket =
        hardwareTelemetry ?? normalizeIncomingTelemetry(body, false).packet;
      const lat = body.latitude ?? body.lat ?? null;
      const lng = body.longitude ?? body.lng ?? null;
      const hasCoords =
        lat !== null &&
        lng !== null &&
        Number.isFinite(Number(lat)) &&
        Number.isFinite(Number(lng));
      const gpsAvailable = Boolean((body.gpsValid ?? body.gpsAvailable ?? hasCoords) && hasCoords);

      const updatedPacket: SensorPacket = {
        ...basePacket,
        deviceId: String(body.deviceId || basePacket.deviceId),
        timestamp: resolveIncomingTimestamp(body.timestamp),
        source: 'arduino',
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
      await ingestAndPersistTelemetry(updatedPacket, false, false, broadcast);
      res.json({ ok: true, stored: true, gpsAvailable, gps: updatedPacket.gps });
    })
  );

  app.post(
    '/api/hardware/sos',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!validateDeviceKey(req, body)) {
        res.status(401).json({ error: 'Invalid or missing Arduino Bridge device key.' });
        return;
      }
      assertDatabaseWritable();
      const sosId = `SOS-${Date.now().toString(36).toUpperCase()}`;
      const inc = triggerEmergencyDispatch(
        sosId,
        String(body.reason || 'Manual SOS request received from Arduino UNO push button.'),
        'Physical Arduino UNO hardware unit requested immediate emergency assistance via Python Bridge.',
        'ARDUINO_HARDWARE',
        true
      );
      await persistStateChanges(inc);
      broadcast('alert:changed');
      res.json({ ok: true, stored: true, alertState, workflowStatus: computeWorkflowStatus(), incidentId: sosId });
    })
  );

  app.post(
    '/api/hardware/status',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!validateDeviceKey(req, body)) {
        res.status(401).json({ error: 'Invalid or missing Arduino Bridge device key.' });
        return;
      }
      assertDatabaseWritable();
      const nowIso = new Date().toISOString();
      const deviceStatus = String(body.deviceStatus ?? 'ONLINE').toUpperCase();

      if (deviceStatus === 'OFFLINE') {
        lastHardwareTelemetryMs = null;
        setHardwareComponentsOffline();
        await persistStateChanges();
        broadcast('state:sync');
        res.json({ ok: true, hardwareConnectionLabel: 'DEVICE_OFFLINE' });
        return;
      }

      const overrides: Partial<Record<string, boolean>> = {
        arduino: true,
        mpu6050: body.mpu6050Available !== undefined ? Boolean(body.mpu6050Available) : true,
        sw420: body.sw420Available !== undefined ? Boolean(body.sw420Available) : true,
        neo6m:
          body.neo6mAvailable !== undefined
            ? Boolean(body.neo6mAvailable)
            : Boolean(body.gpsValid ?? body.gpsAvailable),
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
              serialPort: String(body.serialPort ?? hardwareTelemetry.io.serialPort ?? 'USB Serial').slice(0, 64),
              baudRate: clampNumber(body.baudRate, 1200, 921600, hardwareTelemetry.io.baudRate),
              bridgeName: String(body.bridge ?? hardwareTelemetry.io.bridgeName ?? 'Laptop Python Bridge').slice(0, 64),
              uptimeSeconds: clampNumber(
                body.uptimeSeconds,
                0,
                1e9,
                hardwareTelemetry.io.uptimeSeconds
              ),
            },
          }
        : normalizeIncomingTelemetry({ ...body, deviceStatus }, false).packet;

      lastHardwareTelemetryMs = Date.now();
      lastHardwareTelemetryAt = nowIso;
      lastTelemetryAt = nowIso;
      hardwareTelemetry = packet;
      db.device.lastSeenAt = nowIso;
      updateComponentsFromPacket(packet, overrides);
      await persistStateChanges();
      broadcast('state:sync');

      res.json({
        ok: true,
        hardwareConnectionLabel: computeHardwareConnectionLabel(),
        device: db.device,
      });
    })
  );

  app.post(
    '/api/device/button',
    asyncHandler(async (req, res) => {
      const providedKey = String(req.headers['x-device-key'] ?? req.body?.deviceKey ?? '').trim();
      const isSimulation = Boolean(req.body?.isSimulation);
      if (isSimulation) {
        const session = getBearerSession(req);
        if (!session) {
          res.status(401).json({ error: 'Operator or Admin authentication required.' });
          return;
        }
        if (session.role !== 'operator' && session.role !== 'admin') {
          res.status(403).json({ error: 'Operator or Admin permissions required.' });
          return;
        }
      } else if (!providedKey || !timingSafeEqualsString(providedKey, db.deviceApiKey)) {
        res.status(401).json({ error: 'Invalid Arduino Bridge device key' });
        return;
      }

      assertDatabaseWritable();
      reconcileTimersFromClock();
      const action = req.body?.action === 'sos' ? 'sos' : 'cancel';

      if (action === 'cancel' && alertState === 'POSSIBLE_ACCIDENT' && activeCountdown) {
        const inc = db.incidents.find((i) => i.id === activeCountdown?.incidentId);
        const nowIso = new Date().toISOString();
        if (inc) {
          inc.resolution = 'CANCELLED_BY_BUTTON';
          inc.cancellationStatus = 'CANCELLED_WARNING';
          inc.resolvedAt = nowIso;
          inc.notes = 'False alert cancelled via Arduino UNO physical push button.';
        }
        alertState = 'NORMAL';
        activeCountdown = null;
        lastCancelledAt = nowIso;
        lastCancelledMs = Date.now();
        lastConfirmedWasManualSos = false;
        if (currentTelemetry) {
          currentTelemetry.io.buzzerActive = false;
        }
        await persistStateChanges(inc ?? null);
        broadcast('alert:changed');
        res.json({ ok: true, alertState, workflowStatus: computeWorkflowStatus() });
        return;
      }

      if (action === 'sos') {
        const incId = `SOS-${Date.now().toString(36).toUpperCase()}`;
        const inc = triggerEmergencyDispatch(
          incId,
          'Manual SOS triggered via Arduino UNO push button.',
          'Driver pressed the vehicle SOS push button.',
          isSimulation ? 'DEMO_SIMULATION' : 'ARDUINO_HARDWARE',
          true
        );
        await persistStateChanges(inc);
        broadcast('alert:changed');
        res.json({ ok: true, alertState, workflowStatus: computeWorkflowStatus(), incidentId: incId });
        return;
      }

      res.json({ ok: true, alertState, workflowStatus: computeWorkflowStatus() });
    })
  );

  // Operator & Admin Emergency Controls
  app.post(
    '/api/simulation/stop',
    requireOperatorOrAdmin,
    asyncHandler(async (_req, res) => {
      assertDatabaseWritable();
      lastDemoTelemetryMs = null;
      demoTelemetry = null;
      recentWindowPackets = [];
      if (computeHardwareConnectionLabel() !== 'DEVICE_ONLINE') {
        latestAnalysis = null;
        if (alertState === 'WARNING') {
          alertState = 'NORMAL';
        }
      }
      await persistStateChanges();
      broadcast('state:sync');
      res.json({ ok: true, connectionStatus: getSnapshot().connectionStatus });
    })
  );

  app.post(
    '/api/simulation/clear',
    requireOperatorOrAdmin,
    asyncHandler(async (_req, res) => {
      assertDatabaseWritable();
      lastDemoTelemetryMs = null;
      demoTelemetry = null;
      telemetryHistory = telemetryHistory.filter((pt) => pt.source === 'arduino');
      gpsTrail = gpsTrail.filter((pt) => pt.source === 'arduino');
      db.incidents = db.incidents.filter((inc) => inc.dataSource === 'ARDUINO_HARDWARE');
      const validIds = new Set(db.incidents.map((i) => i.id));
      db.notificationLogs = db.notificationLogs.filter((n) => validIds.has(n.incidentId));
      if (alertState !== 'NORMAL' && computeHardwareConnectionLabel() !== 'DEVICE_ONLINE') {
        alertState = 'NORMAL';
        activeCountdown = null;
        latestAnalysis = null;
      }
      await clearDemoRecordsInDb(db);
      await persistStateChanges();
      broadcast('state:sync');
      res.json(getSnapshot());
    })
  );

  // POST /api/sos accepts Operator/Admin Bearer auth OR valid Arduino Bridge x-device-key
  app.post(
    '/api/sos',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const hasDeviceKey = validateDeviceKey(req, body);
      if (!hasDeviceKey) {
        const session = getBearerSession(req);
        if (!session) {
          res.status(401).json({
            error: 'Authentication required (Operator/Admin token or valid x-device-key).',
          });
          return;
        }
        if (session.role !== 'operator' && session.role !== 'admin') {
          res.status(403).json({
            error: 'Operator or Admin permissions required to trigger manual SOS.',
          });
          return;
        }
      }

      assertDatabaseWritable();
      const reason =
        String(body.reason ?? '').trim() ||
        (hasDeviceKey
          ? 'Emergency SOS triggered by Arduino UNO hardware unit.'
          : 'Manual Emergency SOS requested by dashboard operator.');
      const isDemo = Boolean(body.isSimulation);
      const incId = `SOS-${Date.now().toString(36).toUpperCase()}`;
      const inc = triggerEmergencyDispatch(
        incId,
        reason,
        hasDeviceKey
          ? 'Physical Arduino UNO hardware unit requested immediate emergency assistance via Python Bridge.'
          : 'Emergency assistance requested manually via dashboard SOS button.',
        isDemo ? 'DEMO_SIMULATION' : hasDeviceKey ? 'ARDUINO_HARDWARE' : undefined,
        true
      );
      await persistStateChanges(inc);
      broadcast('alert:changed');
      res.status(201).json({ ...getSnapshot(), incidentId: incId, stored: true });
    })
  );

  app.post(
    '/api/alert/cancel',
    requireOperatorOrAdmin,
    asyncHandler(async (req, res) => {
      assertDatabaseWritable();
      const source = req.body?.source === 'button' ? 'CANCELLED_BY_BUTTON' : 'CANCELLED_BY_OPERATOR';
      const now = new Date().toISOString();
      let updatedIncident: IncidentRecord | null = null;
      const wasCountdown = alertState === 'POSSIBLE_ACCIDENT';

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
          updatedIncident = inc;
        }
      } else if (alertState === 'EMERGENCY_ALERT_SENT') {
        const latestOpen = db.incidents.find(
          (i) => i.resolution === 'DISPATCHED' || i.resolution === 'ACTIVE_ALERT'
        );
        if (latestOpen) {
          latestOpen.resolution = 'ACKNOWLEDGED';
          latestOpen.resolvedAt = now;
          latestOpen.notes = `${latestOpen.notes} · Alert cleared & acknowledged by operator.`;
          updatedIncident = latestOpen;
        }
      }

      alertState = 'NORMAL';
      activeCountdown = null;
      lastConfirmedWasManualSos = false;
      if (wasCountdown) {
        lastCancelledAt = now;
        lastCancelledMs = Date.now();
      }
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
      await persistStateChanges(updatedIncident);
      broadcast('alert:changed');
      res.json(getSnapshot());
    })
  );

  app.post(
    '/api/contacts',
    requireOperatorOrAdmin,
    asyncHandler(async (req, res) => {
      assertDatabaseWritable();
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
      await persistStateChanges();
      broadcast('state:sync');
      res.status(201).json(contact);
    })
  );

  app.put(
    '/api/contacts/:id',
    requireOperatorOrAdmin,
    asyncHandler(async (req, res) => {
      assertDatabaseWritable();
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
      await persistStateChanges();
      broadcast('state:sync');
      res.json(db.contacts[idx]);
    })
  );

  app.delete(
    '/api/contacts/:id',
    requireOperatorOrAdmin,
    asyncHandler(async (req, res) => {
      assertDatabaseWritable();
      const before = db.contacts.length;
      db.contacts = db.contacts.filter((c) => c.id !== req.params.id);
      if (db.contacts.length === before) {
        res.status(404).json({ error: 'Contact not found' });
        return;
      }
      await persistStateChanges();
      broadcast('state:sync');
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/incidents/:id/acknowledge',
    requireOperatorOrAdmin,
    asyncHandler(async (req, res) => {
      assertDatabaseWritable();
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
      await persistStateChanges(inc);
      broadcast('state:sync');
      res.json(inc);
    })
  );

  app.put(
    '/api/thresholds',
    requireOperatorOrAdmin,
    asyncHandler(async (req, res) => {
      assertDatabaseWritable();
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
      await persistStateChanges();
      broadcast('state:sync');
      res.json(db.thresholds);
    })
  );

  // ADMIN-ONLY Hardware & System Configuration Routes
  app.put(
    '/api/settings',
    requireAdminAuth,
    asyncHandler(async (req, res) => {
      assertDatabaseWritable();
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
      await persistStateChanges();
      broadcast('state:sync');
      res.json({ settings: db.settings, device: db.device });
    })
  );

  app.post(
    '/api/devices/rotate-key',
    requireAdminAuth,
    asyncHandler(async (_req, res) => {
      assertDatabaseWritable();
      if (process.env.SAFEROUTE_DEVICE_KEY?.trim()) {
        res.status(409).json({
          error: 'Device key is managed via SAFEROUTE_DEVICE_KEY environment variable.',
        });
        return;
      }
      const newKey = `sr_dev_${crypto.randomBytes(14).toString('hex')}`;
      db.deviceApiKey = newKey;
      db.device.apiKeyMasked = maskKey(newKey);
      await persistStateChanges();
      broadcast('state:sync');
      res.json({ apiKey: newKey, apiKeyMasked: db.device.apiKeyMasked });
    })
  );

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
    if (err instanceof DatabaseUnavailableError) {
      res.status(err.statusCode).json({ error: err.message });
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
