import { useEffect, useRef, useState } from "react";
import type { UserRole } from "@/types";

const configuredApiUrl =
  typeof import.meta !== "undefined" ? import.meta.env?.["VITE_API_URL"] : undefined;

function isLocalApiUrl(url: string | undefined) {
  if (!url) return true;
  try {
    return ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
  } catch {
    return true;
  }
}

export const isPublicDemoBuild =
  typeof import.meta !== "undefined" &&
  import.meta.env?.PROD === true &&
  isLocalApiUrl(configuredApiUrl);

export const API_BASE = configuredApiUrl || "http://localhost:8001/api/v1";

export const WS_BASE =
  (typeof import.meta !== "undefined" && import.meta.env?.["VITE_WS_URL"]) ||
  "ws://localhost:8001/ws/stream";

export interface CreatedLoginId {
  name: string;
  email: string;
  role: UserRole;
  plantCode: string;
}

export const PLANT_OPTIONS = [
  { code: "AUR", id: "aurangabad", name: "Goodyear Aurangabad (India)" },
  { code: "BAL", id: "ballabgarh", name: "Goodyear Ballabgarh (India)" },
  { code: "PUL", id: "pulandian", name: "Goodyear Pulandian (China)" },
  { code: "KUN", id: "kunshan", name: "Goodyear Kunshan (China)" },
  { code: "QIN", id: "qingdao", name: "Goodyear Qingdao City (China)" },
  { code: "IDN", id: "indonesia", name: "Goodyear Indonesia (Bogor)" },
  { code: "THA", id: "thailand", name: "Goodyear Thailand (Pathum Thani)" },
];

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  Owner: "All 7 AP plants · Thresholds & Level-3 escalations",
  "Plant Manager": "Assigned plant · Level-2 escalations",
  Supervisor: "Assigned boilers · Level-1 alerts",
  Viewer: "Read-only dashboards & reports",
};

const BACKEND_ROLE_TO_UI: Record<string, UserRole> = {
  owner: "Owner",
  plant_manager: "Plant Manager",
  supervisor: "Supervisor",
  operator: "Supervisor",
  viewer: "Viewer",
};

const UI_ROLE_TO_BACKEND: Record<UserRole, string> = {
  Owner: "owner",
  "Plant Manager": "plant_manager",
  Supervisor: "supervisor",
  Viewer: "viewer",
};

const PLANT_CODE_MAP: Record<string, string> = {
  AUR: "aurangabad",
  BAL: "ballabgarh",
  PUL: "pulandian",
  KUN: "kunshan",
  QIN: "qingdao",
  IDN: "indonesia",
  THA: "thailand",
};

export function plantCodeToId(code?: string): string {
  if (!code) return "aurangabad";
  return PLANT_CODE_MAP[code.toUpperCase()] ?? "aurangabad";
}

export function resolveRoleAndPlant(
  email: string,
  explicitRole?: UserRole,
  explicitPlantCode?: string,
): { role: UserRole; plantId: string } {
  if (explicitRole) {
    return { role: explicitRole, plantId: plantCodeToId(explicitPlantCode) };
  }
  const normalized = email.trim().toLowerCase();
  const plantMatch = normalized.match(/\.(aur|bal|pul|kun|qin|idn|tha)@/);
  const inferredPlantId = plantMatch ? plantCodeToId(plantMatch[1]) : "aurangabad";
  const storedRoleValue =
    typeof window !== "undefined" ? localStorage.getItem("bw_user_role") : null;
  const storedRole = storedRoleValue
    ? (BACKEND_ROLE_TO_UI[storedRoleValue] ?? (storedRoleValue as UserRole))
    : null;
  const storedPlant = typeof window !== "undefined" ? localStorage.getItem("bw_user_plant") : null;
  if (storedRole) {
    return { role: storedRole, plantId: storedPlant || inferredPlantId };
  }

  const plantId = inferredPlantId;

  if (normalized.startsWith("manager.")) return { role: "Plant Manager", plantId };
  if (normalized.startsWith("sup") || normalized.startsWith("op"))
    return { role: "Supervisor", plantId };
  if (normalized.startsWith("viewer.")) return { role: "Viewer", plantId };
  return { role: "Owner", plantId };
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("bw_token");
}

export function getStoredEmail(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem("bw_email") || "";
}

export function isLoggedIn(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem("bw_logged_in") === "1";
}

export function isDemoSession(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem("bw_demo_mode") === "1";
}

export function startDemoSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("bw_token");
  localStorage.removeItem("bw_refresh_token");
  localStorage.setItem("bw_email", "demo.owner@goodyear-ap.com");
  localStorage.setItem("bw_user_name", "AP Demo Owner");
  localStorage.setItem("bw_user_role", "Owner");
  localStorage.setItem("bw_user_plant", "aurangabad");
  localStorage.setItem("bw_demo_mode", "1");
  localStorage.setItem("bw_logged_in", "1");
  window.dispatchEvent(new Event("bw-auth-changed"));
}

export function subscribeAuth(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => listener();
  window.addEventListener("bw-auth-changed", handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener("bw-auth-changed", handler);
    window.removeEventListener("storage", handler);
  };
}

export function useAuthSession({
  clearDemoSessionOnLoad = false,
}: { clearDemoSessionOnLoad?: boolean } = {}) {
  const [hydrated, setHydrated] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    if (clearDemoSessionOnLoad && isDemoSession()) logout();
    setLoggedIn(isLoggedIn());
    setHydrated(true);
    return subscribeAuth(() => {
      setLoggedIn(isLoggedIn());
    });
  }, [clearDemoSessionOnLoad]);

  return { hydrated, loggedIn };
}

export function logout() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("bw_token");
  localStorage.removeItem("bw_refresh_token");
  localStorage.removeItem("bw_email");
  localStorage.removeItem("bw_user_name");
  localStorage.removeItem("bw_user_role");
  localStorage.removeItem("bw_user_plant");
  localStorage.removeItem("bw_demo_mode");
  localStorage.removeItem("bw_logged_in");
  window.dispatchEvent(new Event("bw-auth-changed"));
}

export function getCreatedLoginIds(): CreatedLoginId[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("bw_custom_accounts");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CreatedLoginId[]) : [];
  } catch {
    return [];
  }
}

function saveCreatedLoginId(entry: CreatedLoginId) {
  if (typeof window === "undefined") return;
  const current = getCreatedLoginIds().filter((item) => item.email !== entry.email);
  localStorage.setItem("bw_custom_accounts", JSON.stringify([...current, entry]));
}

interface OfflineCredential extends CreatedLoginId {
  passwordHash: string;
}

async function hashLocalPassword(password: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const bytes = new TextEncoder().encode(password);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return password;
}

function getOfflineUsers(): OfflineCredential[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("bw_offline_users");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineCredential[]) : [];
  } catch {
    return [];
  }
}

async function saveOfflineUser(entry: CreatedLoginId, password: string) {
  if (typeof window === "undefined") return;
  const passwordHash = await hashLocalPassword(password);
  const current = getOfflineUsers().filter((u) => u.email !== entry.email);
  localStorage.setItem(
    "bw_offline_users",
    JSON.stringify([...current, { ...entry, passwordHash }]),
  );
}

function parseErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object") {
    const record = err as { detail?: unknown; error?: { message?: unknown } };
    if (typeof record.detail === "string") return record.detail;
    if (Array.isArray(record.detail) && record.detail[0]?.msg) return String(record.detail[0].msg);
    if (typeof record.error?.message === "string") return record.error.message;
  }
  return fallback;
}

export async function registerAccount(
  input: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    plantCode: string;
    autoSignIn?: boolean;
  },
  options: { requireBackend?: boolean } = {},
): Promise<{ role: UserRole; plantId: string; offlineDemo?: boolean }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const cleanName = input.name.trim();
  if (!cleanName || !normalizedEmail || input.password.length < 6) {
    throw new Error("Enter a name, valid email, and password (at least 6 characters).");
  }

  const accountRecord: CreatedLoginId = {
    name: cleanName,
    email: normalizedEmail,
    role: input.role,
    plantCode: input.plantCode,
  };

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: cleanName,
        email: normalizedEmail,
        password: input.password,
        role: UI_ROLE_TO_BACKEND[input.role],
        plant_code: input.plantCode,
      }),
    });
  } catch {
    if (options.requireBackend) {
      throw new Error("Cannot connect to the backend. Check the API URL and try again.");
    }
    const existing = getOfflineUsers().some((u) => u.email === normalizedEmail);
    if (existing) {
      throw new Error("An account with this email already exists.");
    }
    await saveOfflineUser(accountRecord, input.password);
    saveCreatedLoginId(accountRecord);
    if (input.autoSignIn) {
      localStorage.removeItem("bw_token");
      localStorage.removeItem("bw_refresh_token");
      localStorage.setItem("bw_email", normalizedEmail);
      localStorage.setItem("bw_user_name", cleanName);
      localStorage.setItem("bw_user_role", input.role);
      localStorage.setItem("bw_user_plant", plantCodeToId(input.plantCode));
      localStorage.setItem("bw_logged_in", "1");
      window.dispatchEvent(new Event("bw-auth-changed"));
    }
    return { role: input.role, plantId: plantCodeToId(input.plantCode), offlineDemo: true };
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseErrorMessage(err, `Registration failed (${res.status})`));
  }

  const data = await res.json();
  saveCreatedLoginId(accountRecord);
  if (!options.requireBackend) {
    await saveOfflineUser(accountRecord, input.password);
  }

  if (input.autoSignIn) {
    localStorage.setItem("bw_token", data.access_token);
    localStorage.setItem("bw_refresh_token", data.refresh_token);
    localStorage.setItem("bw_email", normalizedEmail);
    localStorage.setItem("bw_user_name", cleanName);
    localStorage.setItem("bw_user_role", input.role);
    localStorage.setItem("bw_user_plant", plantCodeToId(input.plantCode));
    localStorage.setItem("bw_logged_in", "1");
    window.dispatchEvent(new Event("bw-auth-changed"));
  }

  return { role: input.role, plantId: plantCodeToId(input.plantCode) };
}

export async function loginWithEmail(
  email: string,
  password = "",
  options: { requireBackend?: boolean } = {},
) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !password) {
    throw new Error("Please enter both email and password.");
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: normalizedEmail, password }),
    });
  } catch {
    if (options.requireBackend) {
      throw new Error("Cannot connect to the backend. Check the API URL and try again.");
    }
    const passwordHash = await hashLocalPassword(password);
    const offlineUser = getOfflineUsers().find(
      (u) => u.email === normalizedEmail && u.passwordHash === passwordHash,
    );
    if (offlineUser) {
      localStorage.removeItem("bw_token");
      localStorage.removeItem("bw_refresh_token");
      localStorage.setItem("bw_email", normalizedEmail);
      localStorage.setItem("bw_user_name", offlineUser.name);
      localStorage.setItem("bw_user_role", offlineUser.role);
      localStorage.setItem("bw_user_plant", plantCodeToId(offlineUser.plantCode));
      localStorage.setItem("bw_logged_in", "1");
      window.dispatchEvent(new Event("bw-auth-changed"));
      return {
        access_token: "",
        refresh_token: "",
        expires_in: 1800,
        role: offlineUser.role,
        plantId: plantCodeToId(offlineUser.plantCode),
        offlineDemo: true,
      };
    }
    throw new Error("Cannot connect to backend server, or account not registered.");
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseErrorMessage(err, `Invalid email or password (${res.status})`));
  }

  const data = await res.json();
  let resolvedRole: UserRole = resolveRoleAndPlant(normalizedEmail).role;
  let resolvedPlantId = resolveRoleAndPlant(normalizedEmail).plantId;
  let resolvedName = normalizedEmail;

  try {
    const meRes = await fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    if (meRes.ok) {
      const me = (await meRes.json()) as { name?: string; role?: string };
      const backendRole = me.role ? BACKEND_ROLE_TO_UI[me.role] : undefined;
      if (backendRole) {
        resolvedRole = backendRole;
      }
      if (me.name) {
        resolvedName = me.name;
      }
    } else if (options.requireBackend) {
      throw new Error("Unable to load your account profile from the backend.");
    }
  } catch (error) {
    if (options.requireBackend) {
      throw error instanceof Error
        ? error
        : new Error("Unable to load your account profile from the backend.");
    }
  }

  const createdMatch = getCreatedLoginIds().find((item) => item.email === normalizedEmail);
  if (createdMatch) {
    resolvedPlantId = plantCodeToId(createdMatch.plantCode);
  }

  localStorage.setItem("bw_token", data.access_token);
  localStorage.setItem("bw_refresh_token", data.refresh_token);
  localStorage.setItem("bw_email", normalizedEmail);
  localStorage.setItem("bw_user_name", resolvedName);
  localStorage.setItem("bw_user_role", resolvedRole);
  localStorage.setItem("bw_user_plant", resolvedPlantId);
  localStorage.setItem("bw_logged_in", "1");
  window.dispatchEvent(new Event("bw-auth-changed"));
  return { ...data, role: resolvedRole, plantId: resolvedPlantId, name: resolvedName };
}

export async function apiFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  if (!isLoggedIn()) {
    throw new Error("Authentication required");
  }
  const token = getStoredToken();
  if (!token) {
    throw new Error("Backend session unavailable");
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (res.status === 401) {
    logout();
    throw new Error("Session expired. Please sign in again.");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseErrorMessage(err, `API Error ${res.status}`));
  }
  return res.json() as Promise<T>;
}

export interface WsEvent {
  type: "boiler_telemetry" | "alert_opened" | "alert_escalated" | "notification";
  data: Record<string, unknown>;
}

export function useLiveWebSocket(onEvent: (ev: WsEvent) => void) {
  const [connected, setConnected] = useState(false);
  const cbRef = useRef(onEvent);
  cbRef.current = onEvent;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let timer: number | undefined;

    const connect = () => {
      const token = getStoredToken();
      if (!token || !isLoggedIn() || closed) {
        timer = window.setTimeout(connect, 2000);
        return;
      }
      ws = new WebSocket(`${WS_BASE}?token=${encodeURIComponent(token)}`);
      ws.onopen = () => setConnected(true);
      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data) as WsEvent;
          cbRef.current(parsed);
        } catch {
          // ignore malformed frames
        }
      };
      ws.onclose = () => {
        setConnected(false);
        if (!closed) {
          timer = window.setTimeout(connect, 3000);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (timer) window.clearTimeout(timer);
      ws?.close();
    };
  }, []);

  return connected;
}

export const TRANSLATIONS: Record<string, Record<string, string>> = {
  en: {
    overviewTitle: "Asia-Pacific Fleet Overview",
    plantsTitle: "Plants & Boiler Fleet",
    alertsTitle: "Alert Centre & Escalation",
    thresholdsTitle: "Owner Threshold Manager",
    scheduleTitle: "Boiler ON/OFF Scheduling",
    reportsTitle: "Fleet Analytics & Reports",
    adminTitle: "Platform Administration",
  },
  "zh-CN": {
    overviewTitle: "亚太区锅炉车队总览",
    plantsTitle: "工厂与锅炉监控",
    alertsTitle: "警报中心与升级",
    thresholdsTitle: "所有者阈值管理",
    scheduleTitle: "锅炉启停排班",
    reportsTitle: "车队分析与报表",
    adminTitle: "平台管理",
  },
  id: {
    overviewTitle: "Ikhtisar Armada Asia-Pasifik",
    plantsTitle: "Pabrik & Armada Boiler",
    alertsTitle: "Pusat Peringatan & Eskalasi",
    thresholdsTitle: "Manajer Ambang Batas",
    scheduleTitle: "Jadwal ON/OFF Boiler",
    reportsTitle: "Analitik & Laporan",
    adminTitle: "Administrasi Platform",
  },
  th: {
    overviewTitle: "ภาพรวมหม้อไอน้ำเอเชียแปซิฟิก",
    plantsTitle: "โรงงานและหม้อไอน้ำ",
    alertsTitle: "ศูนย์แจ้งเตือนและการยกระดับ",
    thresholdsTitle: "จัดการค่าขีดจำกัด",
    scheduleTitle: "ตารางเวลาเปิด/ปิดหม้อไอน้ำ",
    reportsTitle: "รายงานและวิเคราะห์",
    adminTitle: "การจัดการระบบ",
  },
  hi: {
    overviewTitle: "एशिया-प्रशांत बॉयलर फ़्लीट अवलोकन",
    plantsTitle: "संयंत्र और बॉयलर",
    alertsTitle: "अलर्ट और एस्केलेशन केंद्र",
    thresholdsTitle: "थ्रेशोल्ड प्रबंधक",
    scheduleTitle: "बॉयलर शेड्यूलिंग",
    reportsTitle: "फ़्लीट विश्लेषण और रिपोर्ट",
    adminTitle: "प्रशासन",
  },
};
