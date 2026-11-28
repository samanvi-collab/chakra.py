import type {
  AppStateSnapshot,
  AuthStatus,
  DetectionThresholds,
  EmergencyContact,
  SystemSettings,
} from '../types/telemetry';

export const API_ENDPOINTS = {
  authStatus: '/api/auth/status',
  authSetup: '/api/auth/setup',
  authLogin: '/api/auth/login',
  authLogout: '/api/auth/logout',
  state: '/api/state',
  telemetry: '/api/telemetry',
  hardwareTelemetry: '/api/hardware/telemetry',
  hardwareEvent: '/api/hardware/event',
  hardwareGps: '/api/hardware/gps',
  hardwareSos: '/api/hardware/sos',
  hardwareStatus: '/api/hardware/status',
  deviceButton: '/api/device/button',
  simulationStop: '/api/simulation/stop',
  simulationClear: '/api/simulation/clear',
  sos: '/api/sos',
  alertCancel: '/api/alert/cancel',
  contacts: '/api/contacts',
  incidents: '/api/incidents',
  thresholds: '/api/thresholds',
  settings: '/api/settings',
  rotateDeviceKey: '/api/devices/rotate-key',
} as const;

export function getWebSocketUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

function buildHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const safeRouteApi = {
  async getAuthStatus(token: string | null): Promise<AuthStatus> {
    const res = await fetch(API_ENDPOINTS.authStatus, {
      headers: buildHeaders(token),
    });
    return parseJsonResponse<AuthStatus>(res);
  },

  async setupOperator(name: string, email: string, passcode: string) {
    const res = await fetch(API_ENDPOINTS.authSetup, {
      method: 'POST',
      headers: buildHeaders(null),
      body: JSON.stringify({ name, email, passcode }),
    });
    return parseJsonResponse<{
      token: string;
      operatorEmail: string;
      operatorName: string;
    }>(res);
  },

  async loginOperator(email: string, passcode: string) {
    const res = await fetch(API_ENDPOINTS.authLogin, {
      method: 'POST',
      headers: buildHeaders(null),
      body: JSON.stringify({ email, passcode }),
    });
    return parseJsonResponse<{
      token: string;
      operatorEmail: string;
      operatorName: string;
    }>(res);
  },

  async logoutOperator(token: string | null): Promise<void> {
    await fetch(API_ENDPOINTS.authLogout, {
      method: 'POST',
      headers: buildHeaders(token),
    });
  },

  async getState(): Promise<AppStateSnapshot> {
    const res = await fetch(API_ENDPOINTS.state);
    return parseJsonResponse<AppStateSnapshot>(res);
  },

  async sendDemoTelemetry(token: string | null, payload: Record<string, unknown>) {
    const res = await fetch(API_ENDPOINTS.telemetry, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ ...payload, isSimulation: true }),
    });
    return parseJsonResponse<{
      ok: boolean;
      alertState: string;
      classification: string;
    }>(res);
  },

  async sendSimulatedButton(token: string | null, action: 'cancel' | 'sos') {
    const res = await fetch(API_ENDPOINTS.deviceButton, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ isSimulation: true, action }),
    });
    return parseJsonResponse<{ ok: boolean; alertState: string }>(res);
  },

  async stopSimulation(token: string | null) {
    const res = await fetch(API_ENDPOINTS.simulationStop, {
      method: 'POST',
      headers: buildHeaders(token),
    });
    return parseJsonResponse<{ ok: boolean }>(res);
  },

  async clearDemoHistory(token: string | null) {
    const res = await fetch(API_ENDPOINTS.simulationClear, {
      method: 'POST',
      headers: buildHeaders(token),
    });
    return parseJsonResponse<AppStateSnapshot>(res);
  },

  async triggerSos(token: string | null, reason?: string, isSimulation?: boolean) {
    const res = await fetch(API_ENDPOINTS.sos, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ reason, isSimulation }),
    });
    return parseJsonResponse<AppStateSnapshot>(res);
  },

  async cancelAlert(token: string | null, source: 'operator' | 'button') {
    const res = await fetch(API_ENDPOINTS.alertCancel, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ source }),
    });
    return parseJsonResponse<AppStateSnapshot>(res);
  },

  async acknowledgeIncident(token: string | null, id: string, notes?: string) {
    const res = await fetch(`${API_ENDPOINTS.incidents}/${encodeURIComponent(id)}/acknowledge`, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ notes }),
    });
    return parseJsonResponse(res);
  },

  async createContact(token: string | null, contact: Omit<EmergencyContact, 'id'>) {
    const res = await fetch(API_ENDPOINTS.contacts, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify(contact),
    });
    return parseJsonResponse<EmergencyContact>(res);
  },

  async updateContact(token: string | null, id: string, patch: Partial<EmergencyContact>) {
    const res = await fetch(`${API_ENDPOINTS.contacts}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: buildHeaders(token),
      body: JSON.stringify(patch),
    });
    return parseJsonResponse<EmergencyContact>(res);
  },

  async deleteContact(token: string | null, id: string) {
    const res = await fetch(`${API_ENDPOINTS.contacts}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: buildHeaders(token),
    });
    return parseJsonResponse<{ ok: boolean }>(res);
  },

  async updateThresholds(token: string | null, thresholds: DetectionThresholds) {
    const res = await fetch(API_ENDPOINTS.thresholds, {
      method: 'PUT',
      headers: buildHeaders(token),
      body: JSON.stringify(thresholds),
    });
    return parseJsonResponse<DetectionThresholds>(res);
  },

  async updateSettings(
    token: string | null,
    settings: SystemSettings & { vehicleLabel?: string; vehiclePlate?: string }
  ) {
    const res = await fetch(API_ENDPOINTS.settings, {
      method: 'PUT',
      headers: buildHeaders(token),
      body: JSON.stringify(settings),
    });
    return parseJsonResponse(res);
  },

  async rotateDeviceKey(token: string | null) {
    const res = await fetch(API_ENDPOINTS.rotateDeviceKey, {
      method: 'POST',
      headers: buildHeaders(token),
    });
    return parseJsonResponse<{ apiKey: string; apiKeyMasked: string }>(res);
  },
};
