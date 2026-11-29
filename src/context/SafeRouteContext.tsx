import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { getWebSocketUrl, safeRouteApi } from '../services/api';
import type { ToastItem } from '../components/ToastContainer';
import type {
  AccountRole,
  AppStateSnapshot,
  AuthStatus,
  DetectionThresholds,
  EmergencyContact,
  NavSection,
  OperatorSummary,
  SystemSettings,
  WsServerMessage,
} from '../types/telemetry';

export type SimScenario =
  | 'normal_drive'
  | 'road_disturbance'
  | 'suspicious_movement'
  | 'impact_crash'
  | 'rollover_crash';

interface SafeRouteContextValue {
  snapshot: AppStateSnapshot | null;
  loading: boolean;
  loadError: string | null;
  authStatus: AuthStatus | null;
  operators: OperatorSummary[];
  operatorsLoading: boolean;
  isEntered: boolean;
  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;
  wsConnected: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  benchModalOpen: boolean;
  setBenchModalOpen: (open: boolean) => void;
  sosModalOpen: boolean;
  setSosModalOpen: (open: boolean) => void;
  simRunning: boolean;
  simScenario: SimScenario;
  toasts: ToastItem[];
  notify: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
  enterObserverMode: () => void;
  exitToLanding: () => void;
  refreshAuthStatus: () => Promise<void>;
  registerAccount: (
    name: string,
    email: string,
    password: string,
    operatorCode?: string
  ) => Promise<string | null>;
  setupOperator: (name: string, email: string, password: string) => Promise<string | null>;
  loginOperator: (email: string, password: string) => Promise<string | null>;
  authorizeAsOperator: (operatorCode: string) => Promise<string | null>;
  logoutOperator: () => Promise<void>;
  refreshOperators: () => Promise<void>;
  addOperator: (payload: {
    name: string;
    email: string;
    passcode: string;
    role: AccountRole;
  }) => Promise<string | null>;
  updateOperatorAccount: (
    id: string,
    patch: { name?: string; role?: AccountRole; active?: boolean; passcode?: string }
  ) => Promise<string | null>;
  removeOperatorAccount: (id: string) => Promise<string | null>;
  triggerManualSos: (reason?: string, isSimulation?: boolean) => Promise<void>;
  cancelActiveAlert: (source?: 'operator' | 'button') => Promise<void>;
  acknowledgeIncident: (id: string, notes?: string) => Promise<void>;
  createContact: (contact: Omit<EmergencyContact, 'id'>) => Promise<string | null>;
  updateContact: (id: string, patch: Partial<EmergencyContact>) => Promise<string | null>;
  deleteContact: (id: string) => Promise<void>;
  updateThresholds: (thresholds: DetectionThresholds) => Promise<string | null>;
  updateSettings: (
    settings: SystemSettings & { vehicleLabel?: string; vehiclePlate?: string }
  ) => Promise<string | null>;
  rotateDeviceKey: () => Promise<{ apiKey?: string; error?: string }>;
  startBenchSimulation: (scenario: SimScenario) => void;
  stopBenchSimulation: () => Promise<void>;
  clearDemoHistory: () => Promise<void>;
  injectSingleTestPacket: (scenario: SimScenario) => Promise<void>;
  triggerSimulatedButtonCancel: () => Promise<void>;
}

const SafeRouteContext = createContext<SafeRouteContextValue | null>(null);

export const SafeRouteProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [snapshot, setSnapshot] = useState<AppStateSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [operators, setOperators] = useState<OperatorSummary[]>([]);
  const [operatorsLoading, setOperatorsLoading] = useState<boolean>(false);
  const [isEntered, setIsEntered] = useState<boolean>(false);
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [benchModalOpen, setBenchModalOpen] = useState<boolean>(false);
  const [sosModalOpen, setSosModalOpen] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [simRunning, setSimRunning] = useState<boolean>(false);
  const [simScenario, setSimScenario] = useState<SimScenario>('normal_drive');
  const simTimerRef = useRef<number | null>(null);
  const simStepRef = useRef<number>(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4200);
    },
    [dismissToast]
  );

  const fetchAuthStatus = useCallback(async (tokenOverride?: string | null) => {
    try {
      const data = await safeRouteApi.getAuthStatus(tokenOverride ?? null);
      setAuthStatus(data);
    } catch {
      // Transient boot failure ignored; WS/state check handles display
    }
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    await fetchAuthStatus(authToken);
  }, [authToken, fetchAuthStatus]);

  const refreshOperators = useCallback(async () => {
    if (!authToken) {
      setOperators([]);
      return;
    }
    setOperatorsLoading(true);
    try {
      const data = await safeRouteApi.listOperators(authToken);
      setOperators(data.operators);
    } catch {
      setOperators([]);
    } finally {
      setOperatorsLoading(false);
    }
  }, [authToken]);

  const fetchInitialState = useCallback(async () => {
    setLoading(true);
    try {
      const data = await safeRouteApi.getState();
      setSnapshot(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach SafeRoute backend.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus(authToken);
    fetchInitialState();
  }, [fetchAuthStatus, fetchInitialState, authToken]);

  useEffect(() => {
    if (authToken && authStatus?.role === 'admin') {
      refreshOperators();
    } else {
      setOperators([]);
    }
  }, [authToken, authStatus?.role, refreshOperators]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;
    let failedAttempts = 0;
    let everOpened = false;

    const connect = () => {
      if (unmounted) return;
      try {
        ws = new WebSocket(getWebSocketUrl());
      } catch {
        setWsConnected(false);
        return;
      }

      ws.onopen = () => {
        if (!unmounted) {
          everOpened = true;
          failedAttempts = 0;
          setWsConnected(true);
          setLoadError(null);
        }
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as WsServerMessage;
          if (msg && msg.payload) {
            setSnapshot(msg.payload);
            setLoading(false);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setWsConnected(false);
        if (!everOpened) {
          failedAttempts += 1;
          // On serverless hosts like Vercel, WebSockets are unsupported; fall back cleanly to HTTP polling
          if (failedAttempts >= 2) {
            return;
          }
        }
        reconnectTimer = window.setTimeout(connect, 2500);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  // Automatic HTTP polling fallback whenever WebSocket is unavailable (e.g., Vercel Serverless)
  useEffect(() => {
    if (wsConnected) return;
    let cancelled = false;
    const poll = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      try {
        const data = await safeRouteApi.getState();
        if (!cancelled) {
          setSnapshot(data);
          setLoadError(null);
          setLoading(false);
        }
      } catch {
        // Keep last snapshot during transient network blips
      }
    };
    const timer = window.setInterval(poll, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [wsConnected]);

  const syncSnapshotIfPolling = useCallback(async () => {
    if (wsConnected) return;
    try {
      const data = await safeRouteApi.getState();
      setSnapshot(data);
    } catch {
      // Ignore transient poll error
    }
  }, [wsConnected]);

  const requireAuthOrPrompt = useCallback(
    (requiredLevel: 'operator' | 'admin' = 'operator'): boolean => {
      if (!authToken) {
        setAuthModalOpen(true);
        notify({
          tone: 'info',
          title: 'Sign-in required',
          message:
            requiredLevel === 'admin'
              ? 'Sign in with an Administrator (ADMIN) account to change system settings or user roles.'
              : 'Sign in with an authorized Operator or Admin account to run controls or modify settings.',
        });
        return false;
      }
      if (requiredLevel === 'admin' && authStatus?.role !== 'admin') {
        notify({
          tone: 'warning',
          title: 'Administrator (ADMIN) permissions required',
          message:
            'Only an ADMIN account can modify hardware settings, rotate device keys, or manage user roles.',
        });
        return false;
      }
      if (authStatus?.role !== 'operator' && authStatus?.role !== 'admin') {
        notify({
          tone: 'warning',
          title: 'Operator permissions required',
          message:
            'Your account has standard User (view-only) access. Request Operator authorization in Settings.',
        });
        return false;
      }
      return true;
    },
    [authStatus?.role, authToken, notify]
  );

  const enterObserverMode = useCallback(() => {
    setIsEntered(true);
  }, []);

  const exitToLanding = useCallback(() => {
    setIsEntered(false);
  }, []);

  const registerAccount = useCallback(
    async (
      name: string,
      email: string,
      password: string,
      operatorCode?: string
    ): Promise<string | null> => {
      try {
        const data = await safeRouteApi.registerAccount(name, email, password, operatorCode);
        setAuthToken(data.token);
        await fetchAuthStatus(data.token);
        setIsEntered(true);
        notify({
          tone: 'success',
          title:
            data.role === 'admin'
              ? 'Administrator account registered'
              : data.role === 'operator'
              ? 'Operator account registered'
              : 'User account registered',
          message:
            data.role === 'admin'
              ? `Signed in as ${data.operatorName} (Admin)`
              : data.role === 'operator'
              ? `Signed in as ${data.operatorName} (Operator)`
              : `Signed in as ${data.operatorName} (Standard User · View-Only)`,
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Network error during registration';
      }
    },
    [fetchAuthStatus, notify]
  );

  const setupOperator = useCallback(
    async (name: string, email: string, password: string): Promise<string | null> => {
      try {
        const data = await safeRouteApi.setupOperator(name, email, password);
        setAuthToken(data.token);
        await fetchAuthStatus(data.token);
        setIsEntered(true);
        notify({
          tone: 'success',
          title: 'Primary Administrator initialized',
          message: `Signed in as ${data.operatorName} (Admin)`,
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Network error during administrator setup';
      }
    },
    [fetchAuthStatus, notify]
  );

  const loginOperator = useCallback(
    async (email: string, password: string): Promise<string | null> => {
      try {
        const data = await safeRouteApi.loginOperator(email, password);
        setAuthToken(data.token);
        await fetchAuthStatus(data.token);
        setIsEntered(true);
        const roleLabel =
          data.role === 'admin'
            ? 'Admin'
            : data.role === 'operator'
            ? 'Operator'
            : 'Standard User';
        notify({
          tone: 'success',
          title: 'Signed in to SafeRoute',
          message: `${data.operatorName} (${roleLabel})`,
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Network error during sign-in';
      }
    },
    [fetchAuthStatus, notify]
  );

  const authorizeAsOperator = useCallback(
    async (operatorCode: string): Promise<string | null> => {
      if (!authToken) return 'Please sign in first.';
      try {
        const data = await safeRouteApi.authorizeAsOperator(authToken, operatorCode);
        setAuthToken(data.token);
        await fetchAuthStatus(data.token);
        notify({
          tone: 'success',
          title:
            data.role === 'admin'
              ? 'Administrator permissions granted'
              : 'Operator permissions granted',
          message:
            data.role === 'admin'
              ? 'Your account now has full Administrator access.'
              : 'Your account now has Operator access.',
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Authorization failed';
      }
    },
    [authToken, fetchAuthStatus, notify]
  );

  const stopBenchSimulation = useCallback(async () => {
    if (simTimerRef.current !== null) {
      window.clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    setSimRunning(false);
    if (!authToken || (authStatus?.role !== 'operator' && authStatus?.role !== 'admin')) return;
    try {
      await safeRouteApi.stopSimulation(authToken);
      await syncSnapshotIfPolling();
      notify({
        tone: 'info',
        title: 'Demonstration Mode stopped',
        message: 'Returned to live hardware status monitoring.',
      });
    } catch {
      // Ignore stop error
    }
  }, [authStatus?.role, authToken, notify, syncSnapshotIfPolling]);

  const clearDemoHistory = useCallback(async () => {
    if (!requireAuthOrPrompt()) return;
    if (simTimerRef.current !== null) {
      window.clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    setSimRunning(false);
    try {
      const updated = await safeRouteApi.clearDemoHistory(authToken);
      setSnapshot(updated);
      notify({
        tone: 'success',
        title: 'Simulated demonstration records cleared',
        message: 'Any real Arduino UNO hardware records remain preserved.',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Failed to clear demonstration records',
        message: err instanceof Error ? err.message : 'Server error',
      });
    }
  }, [authToken, notify, requireAuthOrPrompt]);

  const logoutOperator = useCallback(async () => {
    await stopBenchSimulation();
    if (authToken) {
      await safeRouteApi.logoutOperator(authToken).catch(() => undefined);
    }
    setAuthToken(null);
    setOperators([]);
    await fetchAuthStatus(null);
    setIsEntered(false);
  }, [authToken, fetchAuthStatus, stopBenchSimulation]);

  const addOperator = useCallback(
    async (payload: {
      name: string;
      email: string;
      passcode: string;
      role: AccountRole;
    }): Promise<string | null> => {
      if (!requireAuthOrPrompt('admin')) return 'Administrator sign-in required';
      try {
        await safeRouteApi.createOperator(authToken, payload);
        await refreshOperators();
        await fetchAuthStatus(authToken);
        notify({
          tone: 'success',
          title:
            payload.role === 'admin'
              ? 'Administrator account added'
              : payload.role === 'operator'
              ? 'Authorized operator added'
              : 'User account added',
          message: `${payload.name} (${payload.role})`,
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Failed to create account';
      }
    },
    [authToken, fetchAuthStatus, notify, refreshOperators, requireAuthOrPrompt]
  );

  const updateOperatorAccount = useCallback(
    async (
      id: string,
      patch: { name?: string; role?: AccountRole; active?: boolean; passcode?: string }
    ): Promise<string | null> => {
      if (!requireAuthOrPrompt('admin')) return 'Administrator sign-in required';
      try {
        await safeRouteApi.updateOperator(authToken, id, patch);
        await refreshOperators();
        await fetchAuthStatus(authToken);
        notify({
          tone: 'success',
          title: 'Account permissions updated',
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Failed to update account';
      }
    },
    [authToken, fetchAuthStatus, notify, refreshOperators, requireAuthOrPrompt]
  );

  const removeOperatorAccount = useCallback(
    async (id: string): Promise<string | null> => {
      if (!requireAuthOrPrompt('admin')) return 'Administrator sign-in required';
      try {
        await safeRouteApi.deleteOperator(authToken, id);
        await refreshOperators();
        await fetchAuthStatus(authToken);
        notify({
          tone: 'info',
          title: 'Account access revoked',
        });
        return null;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to remove account';
        notify({ tone: 'error', title: 'Account removal failed', message: msg });
        return msg;
      }
    },
    [authToken, fetchAuthStatus, notify, refreshOperators, requireAuthOrPrompt]
  );

  const buildScenarioPacket = useCallback((scenario: SimScenario, step: number) => {
    const baseLat = 12.971598 + step * 0.00011;
    const baseLng = 77.594566 + Math.sin(step * 0.15) * 0.00009;

    const basePacket = (() => {
      if (scenario === 'normal_drive') {
        const jitter = (amp: number) => (Math.random() - 0.5) * amp;
        return {
          deviceId: 'SAFEROUTE_001',
          accelerationX: Number((0.04 + jitter(0.12)).toFixed(3)),
          accelerationY: Number((-0.02 + jitter(0.1)).toFixed(3)),
          accelerationZ: Number((0.99 + jitter(0.06)).toFixed(3)),
          gyroscopeX: Number(jitter(4).toFixed(2)),
          gyroscopeY: Number(jitter(3).toFixed(2)),
          gyroscopeZ: Number(jitter(5).toFixed(2)),
          pitch: Number((1.2 + jitter(2.5)).toFixed(1)),
          roll: Number((-0.8 + jitter(2.2)).toFixed(1)),
          yaw: (42 + step * 2) % 360,
          vibrationDetected: false,
          vibrationIntensity: Math.round(8 + Math.random() * 14),
          pulseCount: Math.round(Math.random() * 2),
          gpsAvailable: true,
          latitude: Number(baseLat.toFixed(6)),
          longitude: Number(baseLng.toFixed(6)),
          speedKmh: Number((36 + Math.sin(step * 0.4) * 4).toFixed(1)),
          altitudeM: 918.4,
          courseDeg: 45,
          satellites: 9,
          hdop: 1.05,
          deviceStatus: 'SIMULATED',
          eventType: 'NORMAL',
        };
      }

      if (scenario === 'road_disturbance') {
        return {
          deviceId: 'SAFEROUTE_001',
          accelerationX: 0.42,
          accelerationY: -0.28,
          accelerationZ: 1.28,
          gyroscopeX: 14.2,
          gyroscopeY: -11.5,
          gyroscopeZ: 6.4,
          pitch: 6.5,
          roll: -4.2,
          yaw: (44 + step * 2) % 360,
          vibrationDetected: true,
          vibrationIntensity: 84,
          pulseCount: 28,
          gpsAvailable: true,
          latitude: Number(baseLat.toFixed(6)),
          longitude: Number(baseLng.toFixed(6)),
          speedKmh: 31.5,
          altitudeM: 918.5,
          courseDeg: 45,
          satellites: 9,
          hdop: 1.08,
          deviceStatus: 'SIMULATED',
          eventType: 'ROAD_DISTURBANCE',
        };
      }

      if (scenario === 'suspicious_movement') {
        return {
          deviceId: 'SAFEROUTE_001',
          accelerationX: 1.62,
          accelerationY: -1.18,
          accelerationZ: 1.12,
          gyroscopeX: 58.0,
          gyroscopeY: -44.0,
          gyroscopeZ: 28.0,
          pitch: 18.2,
          roll: -33.4,
          yaw: (55 + step * 2) % 360,
          vibrationDetected: false,
          vibrationIntensity: 62,
          pulseCount: 16,
          gpsAvailable: true,
          latitude: Number(baseLat.toFixed(6)),
          longitude: Number(baseLng.toFixed(6)),
          speedKmh: 22.0,
          altitudeM: 918.6,
          courseDeg: 52,
          satellites: 8,
          hdop: 1.12,
          deviceStatus: 'SIMULATED',
          eventType: 'SUSPICIOUS_MOVEMENT',
        };
      }

      if (scenario === 'rollover_crash') {
        return {
          deviceId: 'SAFEROUTE_001',
          accelerationX: 2.35,
          accelerationY: 2.18,
          accelerationZ: -0.45,
          gyroscopeX: 142.0,
          gyroscopeY: 185.6,
          gyroscopeZ: 64.2,
          pitch: 14.0,
          roll: 67.5,
          yaw: 112,
          vibrationDetected: true,
          vibrationIntensity: 91,
          pulseCount: 64,
          gpsAvailable: true,
          latitude: Number(baseLat.toFixed(6)),
          longitude: Number(baseLng.toFixed(6)),
          speedKmh: 0,
          altitudeM: 918.1,
          courseDeg: 112,
          satellites: 8,
          hdop: 1.2,
          deviceStatus: 'SIMULATED',
          eventType: 'POSSIBLE_ACCIDENT',
        };
      }

      return {
        deviceId: 'SAFEROUTE_001',
        accelerationX: 3.42,
        accelerationY: -2.14,
        accelerationZ: 1.35,
        gyroscopeX: 118.4,
        gyroscopeY: -94.2,
        gyroscopeZ: 78.5,
        pitch: 24.5,
        roll: -36.8,
        yaw: 88,
        vibrationDetected: true,
        vibrationIntensity: 96,
        pulseCount: 82,
        gpsAvailable: true,
        latitude: Number(baseLat.toFixed(6)),
        longitude: Number(baseLng.toFixed(6)),
        speedKmh: 0,
        altitudeM: 918.2,
        courseDeg: 88,
        satellites: 9,
        hdop: 1.08,
        deviceStatus: 'SIMULATED',
        eventType: 'POSSIBLE_ACCIDENT',
      };
    })();

    return {
      ...basePacket,
      accelUnit: 'g',
      testMode: false,
    };
  }, []);

  const injectSingleTestPacket = useCallback(
    async (scenario: SimScenario) => {
      if (!requireAuthOrPrompt()) return;
      simStepRef.current += 1;
      const payload = buildScenarioPacket(scenario, simStepRef.current);
      try {
        await safeRouteApi.sendDemoTelemetry(authToken, payload);
        await syncSnapshotIfPolling();
      } catch (err) {
        notify({
          tone: 'error',
          title: 'Failed to inject demo telemetry',
          message: err instanceof Error ? err.message : 'Server error',
        });
      }
    },
    [authToken, buildScenarioPacket, notify, requireAuthOrPrompt, syncSnapshotIfPolling]
  );

  const startBenchSimulation = useCallback(
    (scenario: SimScenario) => {
      if (!requireAuthOrPrompt()) return;
      setSimScenario(scenario);
      setSimRunning(true);
      if (simTimerRef.current !== null) {
        window.clearInterval(simTimerRef.current);
      }
      const sendTick = () => {
        simStepRef.current += 1;
        const payload = buildScenarioPacket(scenario, simStepRef.current);
        safeRouteApi
          .sendDemoTelemetry(authToken, payload)
          .then(() => syncSnapshotIfPolling())
          .catch(() => undefined);
      };
      sendTick();
      simTimerRef.current = window.setInterval(sendTick, 1200);
      notify({
        tone: 'warning',
        title: 'Demonstration Mode active',
        message: `Streaming simulated "${scenario.replace(/_/g, ' ')}" packets.`,
      });
    },
    [authToken, buildScenarioPacket, notify, requireAuthOrPrompt, syncSnapshotIfPolling]
  );

  useEffect(() => {
    return () => {
      if (simTimerRef.current !== null) {
        window.clearInterval(simTimerRef.current);
      }
    };
  }, []);

  const triggerSimulatedButtonCancel = useCallback(async () => {
    if (!requireAuthOrPrompt()) return;
    try {
      await safeRouteApi.sendSimulatedButton(authToken, 'cancel');
      await syncSnapshotIfPolling();
      notify({
        tone: 'success',
        title: 'False alert cancelled via push button',
        message: 'Event archived as a cancelled warning.',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Cancel failed',
        message: err instanceof Error ? err.message : 'Server error',
      });
    }
  }, [authToken, notify, requireAuthOrPrompt, syncSnapshotIfPolling]);

  const triggerManualSos = useCallback(
    async (reason?: string, isSimulation?: boolean) => {
      if (!requireAuthOrPrompt()) return;
      try {
        const data = await safeRouteApi.triggerSos(authToken, reason, isSimulation);
        setSnapshot(data);
        setSosModalOpen(false);
        notify({
          tone: 'error',
          title: 'Emergency SOS Confirmed',
          message: 'Incident created and responder dispatch log updated.',
        });
      } catch (err) {
        notify({
          tone: 'error',
          title: 'SOS Dispatch Error',
          message: err instanceof Error ? err.message : 'Unable to trigger SOS',
        });
      }
    },
    [authToken, notify, requireAuthOrPrompt]
  );

  const cancelActiveAlert = useCallback(
    async (source: 'operator' | 'button' = 'operator') => {
      if (!requireAuthOrPrompt()) return;
      try {
        const data = await safeRouteApi.cancelAlert(authToken, source);
        setSnapshot(data);
        notify({
          tone: 'success',
          title: 'Alert cleared',
          message: 'Vehicle monitoring returned to normal baseline.',
        });
      } catch (err) {
        notify({
          tone: 'error',
          title: 'Cancellation error',
          message: err instanceof Error ? err.message : 'Server error',
        });
      }
    },
    [authToken, notify, requireAuthOrPrompt]
  );

  const acknowledgeIncident = useCallback(
    async (id: string, notes?: string) => {
      if (!requireAuthOrPrompt()) return;
      try {
        await safeRouteApi.acknowledgeIncident(authToken, id, notes);
        await syncSnapshotIfPolling();
        notify({
          tone: 'success',
          title: `Incident ${id} acknowledged`,
        });
      } catch (err) {
        notify({
          tone: 'error',
          title: 'Acknowledge failed',
          message: err instanceof Error ? err.message : 'Server error',
        });
      }
    },
    [authToken, notify, requireAuthOrPrompt, syncSnapshotIfPolling]
  );

  const createContact = useCallback(
    async (contact: Omit<EmergencyContact, 'id'>): Promise<string | null> => {
      if (!requireAuthOrPrompt()) return 'Operator sign-in required';
      try {
        await safeRouteApi.createContact(authToken, contact);
        await syncSnapshotIfPolling();
        notify({
          tone: 'success',
          title: 'Emergency contact added',
          message: contact.name,
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Failed to add contact';
      }
    },
    [authToken, notify, requireAuthOrPrompt, syncSnapshotIfPolling]
  );

  const updateContact = useCallback(
    async (id: string, patch: Partial<EmergencyContact>): Promise<string | null> => {
      if (!requireAuthOrPrompt()) return 'Operator sign-in required';
      try {
        await safeRouteApi.updateContact(authToken, id, patch);
        await syncSnapshotIfPolling();
        notify({
          tone: 'success',
          title: 'Contact updated',
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Failed to update contact';
      }
    },
    [authToken, notify, requireAuthOrPrompt, syncSnapshotIfPolling]
  );

  const deleteContact = useCallback(
    async (id: string) => {
      if (!requireAuthOrPrompt()) return;
      try {
        await safeRouteApi.deleteContact(authToken, id);
        await syncSnapshotIfPolling();
        notify({
          tone: 'info',
          title: 'Emergency contact removed',
        });
      } catch (err) {
        notify({
          tone: 'error',
          title: 'Delete failed',
          message: err instanceof Error ? err.message : 'Server error',
        });
      }
    },
    [authToken, notify, requireAuthOrPrompt, syncSnapshotIfPolling]
  );

  const updateThresholds = useCallback(
    async (thresholds: DetectionThresholds): Promise<string | null> => {
      if (!requireAuthOrPrompt()) return 'Operator sign-in required';
      try {
        await safeRouteApi.updateThresholds(authToken, thresholds);
        await syncSnapshotIfPolling();
        notify({
          tone: 'success',
          title: 'Detection thresholds saved',
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Failed to save thresholds';
      }
    },
    [authToken, notify, requireAuthOrPrompt, syncSnapshotIfPolling]
  );

  const updateSettings = useCallback(
    async (
      settings: SystemSettings & { vehicleLabel?: string; vehiclePlate?: string }
    ): Promise<string | null> => {
      if (!requireAuthOrPrompt('admin')) return 'Administrator sign-in required';
      try {
        await safeRouteApi.updateSettings(authToken, settings);
        await syncSnapshotIfPolling();
        notify({
          tone: 'success',
          title: 'System settings saved',
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Failed to save settings';
      }
    },
    [authToken, notify, requireAuthOrPrompt, syncSnapshotIfPolling]
  );

  const rotateDeviceKey = useCallback(async (): Promise<{
    apiKey?: string;
    error?: string;
  }> => {
    if (!requireAuthOrPrompt('admin')) return { error: 'Administrator sign-in required' };
    try {
      const data = await safeRouteApi.rotateDeviceKey(authToken);
      await syncSnapshotIfPolling();
      notify({
        tone: 'success',
        title: 'Arduino UNO / Python Bridge device key rotated',
        message: 'Set SAFEROUTE_DEVICE_KEY in your laptop Python bridge environment.',
      });
      return { apiKey: data.apiKey };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Failed to rotate device key' };
    }
  }, [authToken, notify, requireAuthOrPrompt, syncSnapshotIfPolling]);

  return (
    <SafeRouteContext.Provider
      value={{
        snapshot,
        loading,
        loadError,
        authStatus,
        operators,
        operatorsLoading,
        isEntered,
        activeSection,
        setActiveSection,
        wsConnected,
        authModalOpen,
        setAuthModalOpen,
        benchModalOpen,
        setBenchModalOpen,
        sosModalOpen,
        setSosModalOpen,
        simRunning,
        simScenario,
        toasts,
        notify,
        dismissToast,
        enterObserverMode,
        exitToLanding,
        refreshAuthStatus,
        registerAccount,
        setupOperator,
        loginOperator,
        authorizeAsOperator,
        logoutOperator,
        refreshOperators,
        addOperator,
        updateOperatorAccount,
        removeOperatorAccount,
        triggerManualSos,
        cancelActiveAlert,
        acknowledgeIncident,
        createContact,
        updateContact,
        deleteContact,
        updateThresholds,
        updateSettings,
        rotateDeviceKey,
        startBenchSimulation,
        stopBenchSimulation,
        clearDemoHistory,
        injectSingleTestPacket,
        triggerSimulatedButtonCancel,
      }}
    >
      {children}
    </SafeRouteContext.Provider>
  );
};

export function useSafeRoute(): SafeRouteContextValue {
  const ctx = useContext(SafeRouteContext);
  if (!ctx) throw new Error('useSafeRoute must be used inside SafeRouteProvider');
  return ctx;
}
