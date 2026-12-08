import { BACKUP_APP, buildBackup, backupFingerprint } from "./backup";

/**
 * Public OAuth client for The Doctor (Google Cloud project the-doctor-backup).
 * A client ID is not a secret; the browser token model never uses a client secret.
 */
export const DRIVE_CLIENT_ID = "713590323169-u4r8gh4481astbqlbhtcpvfmsedduihc.apps.googleusercontent.com";
/**
 * drive.file lets the app create and read only the files it made itself.
 * openid/email are only used to show which Google account was picked.
 */
const SCOPE = "openid email https://www.googleapis.com/auth/drive.file";
/** Folder the app keeps its backups in, inside whichever Drive the person chooses. */
export const DRIVE_FOLDER = "The Doctor Backups";
/** How many backups are kept in the folder before the oldest is removed. */
export const DRIVE_KEEP = 7;

const ACCOUNT_KEY = "doctor.driveAccount";
const AUTO_KEY = "doctor.driveAuto";
const LAST_AT_KEY = "doctor.driveLastAt";
const LAST_FP_KEY = "doctor.driveLastFp";
/** Fired when the chosen account, the automatic switch or the link itself changes. */
export const DRIVE_CHANGED = "doctor:drive-changed";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const USERINFO = "https://openidconnect.googleapis.com/v1/userinfo";

export type DriveProblem = "auth" | "denied" | "network" | "api";
export class DriveError extends Error {
  kind: DriveProblem;
  constructor(kind: DriveProblem) {
    super(kind);
    this.kind = kind;
  }
}

/** localStorage is not available while the site is rendered on the server, so guard every access. */
const hasWindow = () => typeof window !== "undefined";
const read = (key: string) => (hasWindow() ? window.localStorage.getItem(key) : null);
const write = (key: string, value: string) => {
  if (hasWindow()) window.localStorage.setItem(key, value);
};
const drop = (key: string) => {
  if (hasWindow()) window.localStorage.removeItem(key);
};
const announce = () => {
  if (hasWindow()) window.dispatchEvent(new Event(DRIVE_CHANGED));
};

type TokenResponse = { access_token?: string; expires_in?: number; error?: string };

let cached: { value: string; exp: number; email: string } | null = null;
let gisLoader: Promise<void> | null = null;

/** The Google account chosen last, if any. Remembered for convenience, never uploaded to silently. */
export const driveAccount = () => read(ACCOUNT_KEY);
/** Automatic upload after changes. Off unless the person turns it on for a chosen account. */
export const driveAutoOn = () => read(AUTO_KEY) === "1" && !!driveAccount();
export function driveSetAuto(on: boolean) {
  if (on && driveAccount()) write(AUTO_KEY, "1");
  else drop(AUTO_KEY);
  announce();
}
export const driveLastAt = () => Number(read(LAST_AT_KEY) || 0) || null;
/** Forgets the account on this device. Files already in the person's Drive stay there. */
export function driveDisconnect() {
  drop(ACCOUNT_KEY);
  drop(AUTO_KEY);
  drop(LAST_AT_KEY);
  drop(LAST_FP_KEY);
  cached = null;
  announce();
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

async function whoami(access: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(USERINFO, { headers: { Authorization: `Bearer ${access}` } });
  } catch {
    throw new DriveError("network");
  }
  if (res.status === 401) throw new DriveError("auth");
  if (!res.ok) throw new DriveError("api");
  const data = (await res.json()) as { email?: string };
  if (!data.email) throw new DriveError("api");
  return data.email;
}

/**
 * Gets a Drive access token.
 * `interactive` opens Google's account chooser, which must run from a user gesture; without it
 * Google only answers silently, and only for an account that already granted permission.
 */
async function token(interactive: boolean, force = false): Promise<string> {
  const want = driveAccount() ?? undefined;
  if (!force && cached && Date.now() < cached.exp - 60_000 && (!want || cached.email === want)) return cached.value;
  await loadGis();
  const gis = (window as unknown as { google?: { accounts?: { oauth2?: { initTokenClient?: (c: unknown) => TokenClient } } } })
    .google?.accounts?.oauth2;
  if (!gis?.initTokenClient) throw new DriveError("network");
  const got = await new Promise<{ value: string; exp: number }>((resolve, reject) => {
    let settled = false;
    // A popup that closes without handing the token back would otherwise leave the button spinning forever.
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new DriveError("auth"));
    }, 45_000);
    const finish = (fn: () => void) => {
      window.clearTimeout(timer);
      fn();
    };
    const client = gis.initTokenClient!({
      client_id: DRIVE_CLIENT_ID,
      scope: SCOPE,
      // "" asks Google to decide; "select_account" always shows the chooser; "none" never shows UI.
      prompt: interactive ? "select_account" : "none",
      login_hint: want,
      callback: (res: TokenResponse) => {
        if (settled) return;
        settled = true;
        const value = res.access_token;
        if (value) {
          finish(() => resolve({ value, exp: Date.now() + (res.expires_in ?? 3600) * 1000 }));
        } else {
          finish(() => reject(new DriveError(res.error === "access_denied" ? "denied" : "auth")));
        }
      },
      error_callback: () => {
        if (settled) return;
        settled = true;
        finish(() => reject(new DriveError("auth")));
      },
    });
    try {
      client.requestAccessToken();
    } catch {
      settled = true;
      finish(() => reject(new DriveError("auth")));
    }
  });
  const email = await whoami(got.value);
  cached = { value: got.value, exp: got.exp, email };
  if (read(ACCOUNT_KEY) !== email) {
    write(ACCOUNT_KEY, email);
    announce();
  }
  return got.value;
}

async function call<T>(tokenValue: string, url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${tokenValue}` } });
  } catch {
    throw new DriveError("network");
  }
  if (res.status === 401) throw new DriveError("auth");
  if (!res.ok) throw new DriveError("api");
  return (await res.json()) as T;
}

/** The app's own folder in the chosen Drive; drive.file means it can only ever see what it created. */
async function folderId(access: string, create: boolean): Promise<string | null> {
  const q = encodeURIComponent(
    `mimeType = 'application/vnd.google-apps.folder' and name = '${DRIVE_FOLDER}' and trashed = false`,
  );
  const found = await call<{ files?: { id: string }[] }>(access, `${API}/files?q=${q}&spaces=drive&fields=files(id,name)`);
  if (found.files?.length) return found.files[0]!.id;
  if (!create) return null;
  const made = await call<{ id: string }>(access, `${API}/files?fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: DRIVE_FOLDER,
      mimeType: "application/vnd.google-apps.folder",
      appProperties: { app: BACKUP_APP },
    }),
  });
  return made.id;
}

export type DriveBackup = { id: string; name: string; createdTime: string; size?: string };

/**
 * Runs Google's account chooser and remembers the picked account. Nothing is uploaded here:
 * the caller shows the account and the folder, and only then asks for confirmation.
 */
export async function driveChoose(force = false): Promise<string> {
  const current = driveAccount();
  if (!force && current) {
    // Reuse a live token, or ask Google silently for a new one: no popup, so nothing can get stuck.
    if (cached && Date.now() < cached.exp - 60_000 && cached.email === current) return cached.email;
    try {
      await token(false);
      if (cached?.email) return cached.email;
    } catch {
      // No silent token (expired session, or the person signed out): fall back to the chooser.
    }
  }
  // The popup is only for picking an account or granting permission for the first time.
  await token(true, true);
  return cached?.email ?? "";
}

export async function driveList(): Promise<DriveBackup[]> {
  const access = await token(false);
  const parent = await folderId(access, false);
  if (!parent) return [];
  const q = encodeURIComponent(`'${parent}' in parents and trashed = false`);
  const res = await call<{ files?: DriveBackup[] }>(
    access,
    `${API}/files?q=${q}&orderBy=createdTime desc&pageSize=25&fields=files(id,name,createdTime,size)`,
  );
  return res.files ?? [];
}

/** Uploads a fresh backup to the chosen account; returns the file id. Prunes older copies. */
export async function driveUpload(): Promise<{ id: string; name: string }> {
  const access = await token(false);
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
  write(LAST_AT_KEY, String(Date.now()));
  write(LAST_FP_KEY, await backupFingerprint());
  const all = await driveList().catch(() => [] as DriveBackup[]);
  for (const old of all.slice(DRIVE_KEEP)) {
    await fetch(`${API}/files/${old.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${access}` } }).catch(() => {});
  }
  return saved;
}

export async function driveDownload(id: string, name: string): Promise<File> {
  const access = await token(false);
  let res: Response;
  try {
    res = await fetch(`${API}/files/${id}?alt=media`, { headers: { Authorization: `Bearer ${access}` } });
  } catch {
    throw new DriveError("network");
  }
  if (res.status === 401) throw new DriveError("auth");
  if (!res.ok) throw new DriveError("api");
  const blob = await res.blob();
  return new File([blob], name || "the-doctor-backup.zip", { type: "application/zip" });
}

/** True when this device has already pushed this exact data set to the chosen account. */
export async function driveIsCurrent(): Promise<boolean> {
  const fp = await backupFingerprint();
  return fp === read(LAST_FP_KEY);
}
