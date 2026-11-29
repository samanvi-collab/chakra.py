export type NavSection =
  | 'overview'
  | 'live-monitoring'
  | 'accident-detection'
  | 'gps-tracking'
  | 'emergency-contacts'
  | 'incident-history'
  | 'analytics'
  | 'device-management'
  | 'settings';

export type AlertState =
  | 'NORMAL'
  | 'WARNING'
  | 'POSSIBLE_ACCIDENT'
  | 'EMERGENCY_ALERT_SENT';

export type EventClassification =
  | 'NORMAL_MOVEMENT'
  | 'ROAD_DISTURBANCE'
  | 'SUSPICIOUS_MOVEMENT'
  | 'POSSIBLE_ACCIDENT'
  | 'CONFIRMED_EMERGENCY_ALERT'
  | 'TEST_EVENT';

export type ConnectionStatus = 'DISCONNECTED' | 'SIMULATED' | 'CONNECTED';

export type HardwareConnectionLabel =
  | 'DEVICE_ONLINE'
  | 'DEVICE_OFFLINE'
  | 'WAITING_FOR_DATA';

export type WorkflowStatus =
  | 'NORMAL'
  | 'ROAD_DISTURBANCE'
  | 'SUSPICIOUS_MOVEMENT'
  | 'POSSIBLE_ACCIDENT'
  | 'WARNING_COUNTDOWN'
  | 'ACCIDENT_CONFIRMED'
  | 'WARNING_CANCELLED'
  | 'MANUAL_SOS';

export type DataSourceKind = 'ARDUINO_HARDWARE' | 'DEMO_SIMULATION' | 'NONE';

export type HardwareModuleStatus = 'ONLINE' | 'STANDBY' | 'OFFLINE' | 'FAULT';

export interface Mpu6050Reading {
  ax: number; // g
  ay: number; // g
  az: number; // g
  gx: number; // deg/s
  gy: number; // deg/s
  gz: number; // deg/s
  totalG: number; // resultant g
  pitch: number; // degrees (-90 to 90)
  roll: number; // degrees (-180 to 180)
  yaw: number; // degrees (0 to 360)
  tiltAngle: number; // degrees from Z axis
  mpuReady: boolean;
  temperatureC: number;
}

export interface Sw420Reading {
  triggered: boolean;
  vibrationLive: boolean;
  recentVibration: boolean;
  intensity: number; // 0 to 100
  pulseCount: number;
}

export interface Neo6mReading {
  fix: boolean;
  fixType: 'NO_FIX' | '2D_FIX' | '3D_FIX';
  latitude: number | null;
  longitude: number | null;
  speedKmh: number;
  altitudeM: number;
  courseDeg: number;
  satellites: number;
  hdop: number;
  nmeaSample: string;
}

export interface IoPeripheralState {
  buzzerActive: boolean;
  pushButtonPressed: boolean;
  buttonPressed: boolean;
  serialPort: string;
  baudRate: number;
  bridgeName: string;
  uptimeSeconds: number;
}

export interface SensorPacket {
  deviceId: string;
  timestamp: string;
  source: 'arduino' | 'bench-sim';
  deviceStatus: string;
  eventType: string;
  testMode: boolean;
  accidentWarning?: boolean;
  accidentConfirmed?: boolean;
  manualSOS?: boolean;
  warningSecondsLeft?: number;
  mpu6050: Mpu6050Reading;
  sw420: Sw420Reading;
  gps: Neo6mReading;
  io: IoPeripheralState;
}

export interface ClassificationSignalChecks {
  suddenAccelDecel: boolean;
  accelDetail: string;
  unusualOrientation: boolean;
  orientationDetail: string;
  impactVibration: boolean;
  vibrationDetail: string;
  windowCorrelated: boolean;
  windowDetail: string;
  movementChangeDetected: boolean;
  movementDetail: string;
  preIncidentSpeedKmh: number | null;
  postIncidentSpeedKmh: number | null;
}

export interface ClassificationAnalysis {
  classification: EventClassification;
  label: string;
  explanation: string;
  confidenceNote: string;
  signals: ClassificationSignalChecks;
  evaluatedAt: string;
}

export interface TelemetryHistoryPoint {
  timestamp: string;
  source: 'arduino' | 'bench-sim';
  totalG: number;
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
  pitch: number;
  roll: number;
  vibration: number;
  speedKmh: number;
}

export interface GpsBreadcrumb {
  latitude: number;
  longitude: number;
  speedKmh: number;
  timestamp: string;
  alertState: AlertState;
  source: 'arduino' | 'bench-sim';
}

export interface HardwareComponentHealth {
  id: string;
  name: string;
  partNumber: string;
  interfaceBus: string;
  role: string;
  status: HardwareModuleStatus;
  available: boolean;
  lastCheckedAt: string | null;
}

export interface DeviceInfo {
  id: string;
  name: string;
  controller: string;
  connectionType: string;
  communicationBridge: string;
  vehicleLabel: string;
  vehiclePlate: string;
  firmwareVersion: string;
  mcu: string;
  apiKeyMasked: string;
  registeredAt: string;
  lastSeenAt: string | null;
  lastTransmissionStatus: string;
  healthSummary: 'HEALTHY' | 'DEGRADED' | 'AWAITING_SIGNAL' | 'OFFLINE';
  packetCount: number;
  demoPacketCount: number;
  components: HardwareComponentHealth[];
}

export interface EmergencyContact {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  email: string;
  isPrimary: boolean;
  priority: 1 | 2 | 3;
  notifySms: boolean;
  notifyCall: boolean;
  notifyWhatsapp: boolean;
  notifyEmail: boolean;
  active: boolean;
  verified: boolean;
}

export type IncidentResolution =
  | 'ACTIVE_ALERT'
  | 'PENDING_COUNTDOWN'
  | 'DISPATCHED'
  | 'CANCELLED_BY_BUTTON'
  | 'CANCELLED_BY_OPERATOR'
  | 'ACKNOWLEDGED'
  | 'WARNING_CLEARED';

export interface IncidentRecord {
  id: string;
  timestamp: string;
  deviceId: string;
  vehicleLabel: string;
  dataSource: DataSourceKind;
  testMode: boolean;
  deviceInfoSnapshot: {
    id: string;
    name: string;
    vehicleLabel: string;
    vehiclePlate: string;
    firmwareVersion: string;
  };
  alertState: AlertState;
  classification: EventClassification;
  triggerReason: string;
  explanation: string;
  peakGForce: number;
  tiltAngleDeg: number;
  vibrationIntensity: number;
  sensorReadings: {
    ax: number;
    ay: number;
    az: number;
    gx: number;
    gy: number;
    gz: number;
    totalG: number;
    pitch: number;
    roll: number;
    vibrationIntensity: number;
    vibrationTriggered: boolean;
    preSpeedKmh: number | null;
    postSpeedKmh: number | null;
  };
  latitude: number | null;
  longitude: number | null;
  gpsSource: 'LIVE_NEO6M' | 'SIMULATED_DEMO' | 'UNAVAILABLE';
  resolution: IncidentResolution;
  cancellationStatus: 'NOT_CANCELLED' | 'CANCELLED_WARNING' | 'PENDING' | 'N/A';
  dispatchedContacts: string[];
  resolvedAt: string | null;
  notes: string;
}

export type NotificationChannel = 'SMS' | 'EMAIL' | 'WHATSAPP' | 'VOICE_CALL';

export interface NotificationLogEntry {
  id: string;
  incidentId: string;
  timestamp: string;
  channel: NotificationChannel;
  recipientName: string;
  recipientTarget: string;
  deliveryMode: 'SIMULATED_DEMO' | 'LIVE_PROVIDER';
  status: 'SIMULATED_NOT_SENT' | 'SENT' | 'FAILED';
  message: string;
  providerNote: string;
}

export interface NotificationProvidersStatus {
  sms: { connected: boolean; provider: string; mode: 'SIMULATED_DEMO' | 'LIVE' };
  email: { connected: boolean; provider: string; mode: 'SIMULATED_DEMO' | 'LIVE' };
  whatsapp: { connected: boolean; provider: string; mode: 'SIMULATED_DEMO' | 'LIVE' };
  voiceCall: { connected: boolean; provider: string; mode: 'SIMULATED_DEMO' | 'LIVE' };
}

export interface DetectionThresholds {
  warningGForce: number;
  accidentGForce: number;
  suddenDeltaGThreshold: number;
  warningTiltDeg: number;
  rolloverTiltDeg: number;
  gyroRateThresholdDegS: number;
  vibrationWarningThreshold: number;
  vibrationImpactThreshold: number;
  correlationWindowSec: number;
  postImpactStopSpeedKmh: number;
  requireMultiSensorConfirm: boolean;
  countdownSeconds: number;
}

export interface SystemSettings {
  unitSystem: 'metric' | 'imperial';
  autoDispatchOnTimeout: boolean;
  buzzerEnabled: boolean;
  audibleDashboardAlerts: boolean;
  telemetryRetentionLimit: number;
  heartbeatTimeoutSec: number;
  geofenceRadiusM: number;
}

export interface ActiveCountdown {
  incidentId: string;
  startedAt: string;
  remainingSeconds: number;
  totalSeconds: number;
  reason: string;
  explanation: string;
}

export type AccountRole = 'admin' | 'operator' | 'user';
export type OperatorRole = AccountRole | 'observer';
export type StorageMode = 'SUPABASE_POSTGRES' | 'LOCAL_FILE' | 'UNCONFIGURED_VERCEL_DB';

export interface OperatorSummary {
  id: string;
  name: string;
  email: string;
  role: AccountRole;
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AuthStatus {
  authenticated: boolean;
  needsSetup: boolean;
  envPasscodeConfigured: boolean;
  envOperatorSecretConfigured: boolean;
  envAdminSecretConfigured: boolean;
  authMode: 'SELF_REGISTRATION' | 'ENV_OPERATOR_GUARDED';
  storageMode: StorageMode;
  databaseConnected: boolean;
  operatorEmail: string | null;
  operatorName: string | null;
  role: OperatorRole;
  registeredUserCount: number;
  registeredOperatorCount: number;
  registeredAdminCount: number;
}

export interface AppStateSnapshot {
  serverTime: string;
  databaseConnected: boolean;
  storageMode: StorageMode;
  databaseError?: string | null;
  connectionStatus: ConnectionStatus;
  hardwareConnectionLabel: HardwareConnectionLabel;
  hardwareConnected: boolean;
  demoModeActive: boolean;
  simulationActive: boolean;
  activeDataSource: DataSourceKind;
  lastTelemetryAt: string | null;
  lastHardwareTelemetryAt: string | null;
  lastCancelledAt: string | null;
  alertState: AlertState;
  workflowStatus: WorkflowStatus;
  latestAnalysis: ClassificationAnalysis | null;
  activeCountdown: ActiveCountdown | null;
  gpsAvailable: boolean;
  currentTelemetry: SensorPacket | null;
  hardwareTelemetry: SensorPacket | null;
  demoTelemetry: SensorPacket | null;
  telemetryHistory: TelemetryHistoryPoint[];
  gpsTrail: GpsBreadcrumb[];
  device: DeviceInfo;
  contacts: EmergencyContact[];
  incidents: IncidentRecord[];
  notificationLogs: NotificationLogEntry[];
  notificationProviders: NotificationProvidersStatus;
  thresholds: DetectionThresholds;
  settings: SystemSettings;
  stats: {
    totalIncidents: number;
    criticalAlertsSent: number;
    cancelledFalseAlerts: number;
    warningsLogged: number;
    activeContactsCount: number;
    primaryContactsCount: number;
    verifiedContactsCount: number;
  };
}

export interface WsServerMessage {
  type: 'state:sync' | 'telemetry:update' | 'alert:changed' | 'countdown:tick';
  payload: AppStateSnapshot;
}
