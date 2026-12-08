import { BACKUP_APP, buildBackup, backupFingerprint } from "./backup";

/**
 * Public OAuth client for The Doctor (Google Cloud project the-doctor-backup).
 * A client ID is not a secret; the browser token model never uses a client secret.
 */
export const DRIVE_CLIENT_ID = "713590323169-u4r8gh4481astbqlbhtcpvfmsedduihc.apps.googleusercontent.com";
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const FOLDER_NAME = "The Doctor Backups";
/** How many automatic backups are kept in the folder before the oldest is removed. */
export const DRIVE_KEEP = 7;

const CONNECTED_KEY = "doctor.drive";
/** Fired when the Drive link is created or removed, so the auto-uploader can start or stop. */
export const DRIVE_CHANGED = "doctor:drive-changed";
const FOLDER_KEY = "doctor.driveFolder";
const LAST_AT_KEY = "doctor.driveLastAt";
const LAST_FP_KEY = "doctor.driveLastFp";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";

export type DriveProblem = "auth" | "denied" | "network" | "api";
export class DriveError extends Error {
  kind: DriveProblem;
  constructor(kind: DriveProblem) {
    super(kind);
    this.kind = kind;
  }
}

type TokenResponse = { access_token?: string; expires_in?: number; error?: string };

let cached: { value: string; exp: number } | null = null;
let gisLoader: Promise<void> | null = null;

export const driveConnected = () => window.localStorage.getItem(CONNECTED_KEY) === "1";
export const driveLastAt = () => Number(window.localStorage.getItem(LAST_AT_KEY) || 0) || null;
export function driveDisconnect() {
  window.localStorage.removeItem(CONNECTED_KEY);
  window.localStorage.removeItem(FOLDER_KEY);
  window.localStorage.removeItem(LAST_AT_KEY);
  window.localStorage.removeItem(LAST_FP_KEY);
  cached = null;
  window.dispatchEvent(new Event(DRIVE_CHANGED));
}

function loadGis(): Promise<void> {
  if (gisLoader) return gisLoader;
  gisLoader = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-gis]");
    if (existing) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.dataset["gis"] = "1";
    script.onload = () => resolve();
    script.onerror = () => reject(new DriveError("network"));
    document.head.appendChild(script);
  });
  return gisLoader;
}

type TokenClient = { requestAccessToken: (overrides?: Record<string, unknown>) => void };

/**
 * Gets a Drive access token. `interactive` opens Google's consent popup, which must run from a
 * user gesture; without it Google only answers silently when consent already exists.
 */
export async function driveToken(interactive: boolean): Promise<string> {
  if (cached && Date.now() < cached.exp - 60_000) return cached.value;
  await loadGis();
  const gis = (window as unknown as { google?: { accounts?: { oauth2?: { initTokenClient?: (c: unknown) => TokenClient } } } })
    .google?.accounts?.oauth2;
  if (!gis?.initTokenClient) throw new DriveError("network");
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const client = gis.initTokenClient!({
      client_id: DRIVE_CLIENT_ID,
      scope: SCOPE,
      prompt: interactive ? "" : "none",
      callback: (res: TokenResponse) => {
        if (settled) return;
        settled = true;
        if (res.access_token) {
          cached = { value: res.access_token, exp: Date.now() + (res.expires_in ?? 3600) * 1000 };
          resolve(res.access_token);
        } else {
          reject(new DriveError(res.error === "access_denied" ? "denied" : "auth"));
        }
      },
      error_callback: () => {
        if (settled) return;
        settled = true;
        reject(new DriveError("auth"));
      },
    });
    try {
      client.requestAccessToken();
    } catch {
      settled = true;
      reject(new DriveError("auth"));
    }
  });
}

async function call<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
  } catch {
    throw new DriveError("network");
  }
  if (res.status === 401) throw new DriveError("auth");
  if (!res.ok) throw new DriveError("api");
  return (await res.json()) as T;
}

/** The app's own folder; drive.file means it can only ever see files this app created. */
async function folderId(token: string, create: boolean): Promise<string | null> {
  const saved = window.localStorage.getItem(FOLDER_KEY);
  if (saved) return saved;
  const q = encodeURIComponent(
    `mimeType = 'application/vnd.google-apps.folder' and name = '${FOLDER_NAME}' and trashed = false`,
  );
  const found = await call<{ files?: { id: string }[] }>(token, `${API}/files?q=${q}&spaces=drive&fields=files(id,name)`);
  if (found.files?.length) {
    window.localStorage.setItem(FOLDER_KEY, found.files[0]!.id);
    return found.files[0]!.id;
  }
  if (!create) return null;
  const made = await call<{ id: string }>(token, `${API}/files?fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: "application/vnd.google-apps.folder", appProperties: { app: BACKUP_APP } }),
  });
  window.localStorage.setItem(FOLDER_KEY, made.id);
  return made.id;
}

export type DriveBackup = { id: string; name: string; createdTime: string; size?: string };

export async function driveList(interactive: boolean): Promise<DriveBackup[]> {
  const token = await driveToken(interactive);
  const parent = await folderId(token, false);
  if (!parent) return [];
  const q = encodeURIComponent(`'${parent}' in parents and trashed = false`);
  const res = await call<{ files?: DriveBackup[] }>(
    token,
    `${API}/files?q=${q}&orderBy=createdTime desc&pageSize=25&fields=files(id,name,createdTime,size)`,
  );
  return res.files ?? [];
}

/** Uploads a fresh backup; returns the file id. Prunes older copies so the folder stays small. */
export async function driveUpload(token?: string): Promise<{ id: string; name: string }> {
  const access = token ?? (await driveToken(false));
  const parent = await folderId(access, true);
  if (!parent) throw new DriveError("api");
  const file = await buildBackup();
  const meta = JSON.stringify({ name: file.name, parents: [parent], appProperties: { app: BACKUP_APP } });
  const boundary = `doctor-${Math.random().toString(36).slice(2)}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${file.type || "application/zip"}\r\n\r\n`,
    file,
    `\r\n--${boundary}--`,
  ]);
  let res: Response;
  try {
    res = await fetch(`${UPLOAD}/files?uploadType=multipart&fields=id,name`, {
      method: "POST",
      headers: { Authorization: `Bearer ${access}`, "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
  } catch {
    throw new DriveError("network");
  }
  if (res.status === 401) throw new DriveError("auth");
  if (!res.ok) throw new DriveError("api");
  const saved = (await res.json()) as { id: string; name: string };
  window.localStorage.setItem(LAST_AT_KEY, String(Date.now()));
  window.localStorage.setItem(LAST_FP_KEY, await backupFingerprint());
  const all = await driveList(true).catch(() => [] as DriveBackup[]);
  for (const old of all.slice(DRIVE_KEEP)) {
    await fetch(`${API}/files/${old.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${access}` } }).catch(() => {});
  }
  return saved;
}

export async function driveDownload(id: string, name: string): Promise<File> {
  const token = await driveToken(true);
  let res: Response;
  try {
    res = await fetch(`${API}/files/${id}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new DriveError("network");
  }
  if (res.status === 401) throw new DriveError("auth");
  if (!res.ok) throw new DriveError("api");
  const blob = await res.blob();
  return new File([blob], name || "the-doctor-backup.zip", { type: "application/zip" });
}

/** True when this device has already pushed this exact data set. */
export async function driveIsCurrent(): Promise<boolean> {
  const fp = await backupFingerprint();
  return fp === window.localStorage.getItem(LAST_FP_KEY);
}

export async function driveConnect(): Promise<void> {
  const token = await driveToken(true);
  await folderId(token, true);
  window.localStorage.setItem(CONNECTED_KEY, "1");
  window.dispatchEvent(new Event(DRIVE_CHANGED));
  await driveUpload(token);
}
