import type {
  AccountRole,
  AppStateSnapshot,
  AuthStatus,
  DetectionThresholds,
  EmergencyContact,
  IncidentRecord,
  OperatorRole,
  OperatorSummary,
  SystemSettings,
} from '../types/telemetry';

export const API_ENDPOINTS = {
  health: '/api/health',
  authStatus: '/api/auth/status',
  authRegister: '/api/auth/register',
  authSetup: '/api/auth/setup',
  authLogin: '/api/auth/login',
  authAuthorizeOperator: '/api/auth/authorize-operator',
  authLogout: '/api/auth/logout',
  operators: '/api/operators',
  state: '/api/state',
  telemetry: '/api/telemetry',
  telemetryLatest: '/api/telemetry/latest',
  telemetryHistory: '/api/telemetry/history',
  alerts: '/api/alerts',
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
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();
  const isJson = contentType.includes('application/json');

  if (!isJson) {
    if (res.status === 404) {
      throw new Error('Authentication or API endpoint was not found (404). Please verify the backend service.');
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error(`SafeRoute backend is temporarily unavailable (HTTP ${res.status}). Please retry in a moment.`);
    }
    if (!res.ok) {
      throw new Error(`Server returned an unexpected non-JSON error (HTTP ${res.status}).`);
    }
    throw new Error('Server returned an unexpected non-JSON response.');
  }

  let data: Record<string, unknown> = {};
  if (text.trim()) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(`Server returned malformed JSON (HTTP ${res.status}).`);
    }
  }

  if (!res.ok) {
    const msg =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed (HTTP ${res.status})`;
    throw new Error(msg);
  }

  return data as T;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error('Unable to reach the SafeRoute backend server. Check your connection and try again.');
  }
  return parseJsonResponse<T>(res);
}

export interface AuthSessionResponse {
  token: string;
  operatorEmail: string;
  operatorName: string;
  role: OperatorRole;
  authMode: 'SELF_REGISTRATION' | 'ENV_OPERATOR_GUARDED';
}

export const safeRouteApi = {
  async getAuthStatus(token: string | null): Promise<AuthStatus> {
    return requestJson<AuthStatus>(API_ENDPOINTS.authStatus, {
      headers: buildHeaders(token),
    });
  },

  async registerAccount(
    name: string,
    email: string,
    password: string,
    operatorCode?: string
  ): Promise<AuthSessionResponse> {
    return requestJson<AuthSessionResponse>(API_ENDPOINTS.authRegister, {
      method: 'POST',
      headers: buildHeaders(null),
      body: JSON.stringify({
        name,
        email,
        password,
        operatorCode: operatorCode?.trim() || undefined,
      }),
    });
  },

  async setupOperator(name: string, email: string, password: string): Promise<AuthSessionResponse> {
    return requestJson<AuthSessionResponse>(API_ENDPOINTS.authSetup, {
      method: 'POST',
      headers: buildHeaders(null),
      body: JSON.stringify({ name, email, password }),
    });
  },

  async loginOperator(email: string, password: string): Promise<AuthSessionResponse> {
    return requestJson<AuthSessionResponse>(API_ENDPOINTS.authLogin, {
      method: 'POST',
      headers: buildHeaders(null),
      body: JSON.stringify({ email, password }),
    });
  },

  async authorizeAsOperator(token: string, operatorCode: string): Promise<AuthSessionResponse> {
    return requestJson<AuthSessionResponse>(API_ENDPOINTS.authAuthorizeOperator, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ operatorCode }),
    });
  },

  async logoutOperator(token: string | null): Promise<void> {
    await requestJson<{ ok: boolean }>(API_ENDPOINTS.authLogout, {
      method: 'POST',
      headers: buildHeaders(token),
    }).catch(() => undefined);
  },

  async listOperators(token: string | null) {
    return requestJson<{ operators: OperatorSummary[] }>(API_ENDPOINTS.operators, {
      headers: buildHeaders(token),
    });
  },

  async createOperator(
    token: string | null,
    payload: { name: string; email: string; passcode: string; role: AccountRole }
  ) {
    return requestJson<{ operator: OperatorSummary }>(API_ENDPOINTS.operators, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify(payload),
    });
  },

  async updateOperator(
    token: string | null,
    id: string,
    patch: { name?: string; role?: AccountRole; active?: boolean; passcode?: string }
  ) {
    return requestJson<{ operator: OperatorSummary }>(
      `${API_ENDPOINTS.operators}/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: buildHeaders(token),
        body: JSON.stringify(patch),
      }
    );
  },

  async deleteOperator(token: string | null, id: string) {
    return requestJson<{ ok: boolean }>(`${API_ENDPOINTS.operators}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: buildHeaders(token),
    });
  },

  async getState(): Promise<AppStateSnapshot> {
    return requestJson<AppStateSnapshot>(API_ENDPOINTS.state, {
      headers: { Accept: 'application/json' },
    });
  },

  async getLatestTelemetry() {
    return requestJson<{ ok: boolean; databaseConnected: boolean; latest: Record<string, unknown> | null }>(
      API_ENDPOINTS.telemetryLatest,
      { headers: { Accept: 'application/json' } }
    );
  },

  async getTelemetryHistory(limit = 100, source?: 'arduino' | 'bench-sim') {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (source) qs.set('source', source);
    return requestJson<{ ok: boolean; count: number; records: Record<string, unknown>[] }>(
      `${API_ENDPOINTS.telemetryHistory}?${qs.toString()}`,
      { headers: { Accept: 'application/json' } }
    );
  },

  async getAlerts(limit = 100) {
    return requestJson<{ ok: boolean; count: number; alerts: IncidentRecord[] }>(
      `${API_ENDPOINTS.alerts}?limit=${limit}`,
      { headers: { Accept: 'application/json' } }
    );
  },

  async createAlert(token: string | null, payload: Record<string, unknown>) {
    return requestJson<{ ok: boolean; alert: IncidentRecord }>(API_ENDPOINTS.alerts, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify(payload),
    });
  },

  async sendDemoTelemetry(token: string | null, payload: Record<string, unknown>) {
    return requestJson<{
      ok: boolean;
      alertState: string;
      classification: string;
    }>(API_ENDPOINTS.telemetry, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ ...payload, isSimulation: true }),
    });
  },

  async sendSimulatedButton(token: string | null, action: 'cancel' | 'sos') {
    return requestJson<{ ok: boolean; alertState: string }>(API_ENDPOINTS.deviceButton, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ isSimulation: true, action }),
    });
  },

  async stopSimulation(token: string | null) {
    return requestJson<{ ok: boolean }>(API_ENDPOINTS.simulationStop, {
      method: 'POST',
      headers: buildHeaders(token),
    });
  },

  async clearDemoHistory(token: string | null) {
    return requestJson<AppStateSnapshot>(API_ENDPOINTS.simulationClear, {
      method: 'POST',
      headers: buildHeaders(token),
    });
  },

  async triggerSos(token: string | null, reason?: string, isSimulation?: boolean) {
    return requestJson<AppStateSnapshot>(API_ENDPOINTS.sos, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ reason, isSimulation }),
    });
  },

  async cancelAlert(token: string | null, source: 'operator' | 'button') {
    return requestJson<AppStateSnapshot>(API_ENDPOINTS.alertCancel, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ source }),
    });
  },

  async acknowledgeIncident(token: string | null, id: string, notes?: string) {
    return requestJson(`${API_ENDPOINTS.incidents}/${encodeURIComponent(id)}/acknowledge`, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ notes }),
    });
  },

  async createContact(token: string | null, contact: Omit<EmergencyContact, 'id'>) {
    return requestJson<EmergencyContact>(API_ENDPOINTS.contacts, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify(contact),
    });
  },

  async updateContact(token: string | null, id: string, patch: Partial<EmergencyContact>) {
    return requestJson<EmergencyContact>(`${API_ENDPOINTS.contacts}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: buildHeaders(token),
      body: JSON.stringify(patch),
    });
  },

  async deleteContact(token: string | null, id: string) {
    return requestJson<{ ok: boolean }>(`${API_ENDPOINTS.contacts}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: buildHeaders(token),
    });
  },

  async updateThresholds(token: string | null, thresholds: DetectionThresholds) {
    return requestJson<DetectionThresholds>(API_ENDPOINTS.thresholds, {
      method: 'PUT',
      headers: buildHeaders(token),
      body: JSON.stringify(thresholds),
    });
  },

  async updateSettings(
    token: string | null,
    settings: SystemSettings & { vehicleLabel?: string; vehiclePlate?: string }
  ) {
    return requestJson(API_ENDPOINTS.settings, {
      method: 'PUT',
      headers: buildHeaders(token),
      body: JSON.stringify(settings),
    });
  },

  async rotateDeviceKey(token: string | null) {
    return requestJson<{ apiKey: string; apiKeyMasked: string }>(API_ENDPOINTS.rotateDeviceKey, {
      method: 'POST',
      headers: buildHeaders(token),
    });
  },
};
