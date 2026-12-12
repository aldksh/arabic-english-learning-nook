/**
 * Read-aloud voice for The Doctor.
 *
 * It is Google Gemini TTS with the "Kore" voice — the same voice Mostafa pointed at
 * in the tutor app — called straight from the browser with the student's own Gemini
 * key. There is deliberately no device-voice fallback: if the cloud voice cannot be
 * made, we say why in plain Egyptian Arabic instead of switching to the phone's
 * robotic voice.
 *
 * Generated audio is cached in IndexedDB, so hearing an answer a second time costs
 * nothing and works with no connection.
 */
import { db } from "./db";

/** The voice from the tutor app. */
export const TTS_VOICE = "Kore";
/** Cheapest first; the rest are there because a key may not have the newest TTS model. */
const TTS_MODELS = [
  "gemini-3.8-flash-lite-tts",
  "gemini-3.8-flash-tts",
  "gemini-3.1-flash-tts-preview",
  "gemini-2.5-flash-preview-tts",
];
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const KEY_STORE = "doctor.geminiKey";
/** Gemini TTS takes 4000 characters per request; smaller chunks start playing sooner. */
const MAX_CHUNK = 1200;
const MIN_CHUNK = 400;
const MAX_ENTRIES = 150;
const MAX_BYTES = 30 * 1024 * 1024;

export type TtsErrorKind =
  | "no_key"
  | "offline"
  | "playback"
  | "quota"
  | "billing"
  | "invalid_key"
  | "api_disabled"
  | "location"
  | "unavailable"
  | "no_models"
  | "bad_request"
  | "unknown";

export class TtsError extends Error {
  constructor(public kind: TtsErrorKind, message?: string) {
    super(message ?? kind);
  }
}

/** Turns a markdown answer into something that reads well out loud. */
export function plainForSpeech(md: string) {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*>\s*\[![^\]]+\]\s*/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*#{1,6}\s*/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "، ")
    .replace(/^\s*\d+[.)]\s+/gm, "، ")
    .replace(/[|*_`~]/g, " ")
    .replace(/==/g, "")
    .replace(/!!/g, "")
    .replace(/⟦|⟧/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits the text into chunks Gemini can voice in one request, at sentence boundaries. */
export function chunkForTts(text: string, max = MAX_CHUNK, min = MIN_CHUNK): string[] {
  const sentences = text.match(/[^.!?؟\n]+[.!?؟]*/g) ?? [text];
  const out: string[] = [];
  let buf = "";
  const flush = () => {
    const s = buf.trim();
    if (s) out.push(s);
    buf = "";
  };
  for (const raw of sentences) {
    let s = raw.trim();
    if (!s) continue;
    if (buf && (buf.length + 1 + s.length) > max) flush();
    while (s.length > max) {
      const cut = Math.max(s.lastIndexOf(" ", max), Math.floor(max * 0.6));
      flush();
      out.push(s.slice(0, cut).trim());
      s = s.slice(cut).trim();
    }
    if (!s) continue;
    buf = buf ? `${buf} ${s}` : s;
    if (buf.length >= min) flush();
  }
  flush();
  return out;
}

function readKey(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY_STORE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { key?: string };
    return parsed?.key?.trim() || null;
  } catch {
    return null;
  }
}

function digest(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}-${s.length.toString(36)}`;
}

const cacheId = (text: string) => `${TTS_VOICE}:${digest(text)}`;

type TtsRow = { id: string; blob: Blob; at: number; bytes: number };

async function readCache(id: string): Promise<Blob | null> {
  try {
    const row = (await (await db()).get("tts", id)) as TtsRow | undefined;
    return row?.blob ?? null;
  } catch {
    return null;
  }
}

async function writeCache(id: string, blob: Blob) {
  try {
    const d = await db();
    await d.put("tts", { id, blob, at: Date.now(), bytes: blob.size });
    const all = ((await d.getAll("tts")) as TtsRow[]).sort((a, b) => a.at - b.at);
    let count = all.length;
    let bytes = all.reduce((n, r) => n + (r.bytes ?? 0), 0);
    while (all.length && (count > MAX_ENTRIES || bytes > MAX_BYTES)) {
      const row = all.shift()!;
      await d.delete("tts", row.id);
      bytes -= row.bytes ?? 0;
      count -= 1;
    }
  } catch {
    /* the cache is a nicety, never a reason to fail */
  }
}

function b64Bytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Gemini returns raw 16-bit mono PCM for some models; wrap it so the browser can play it. */
function wavFromPcm(bytes: Uint8Array, rate: number) {
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const ascii = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  ascii(0, "RIFF");
  v.setUint32(4, 36 + bytes.length, true);
  ascii(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ascii(36, "data");
  v.setUint32(40, bytes.length, true);
  return new Blob([header, bytes as unknown as BlobPart], { type: "audio/wav" });
}

async function failure(res: Response): Promise<TtsError> {
  let msg = "";
  try {
    const j = (await res.json()) as { error?: { message?: string; status?: string } };
    msg = `${j.error?.status ?? ""} ${j.error?.message ?? ""}`;
  } catch {
    /* no body */
  }
  const m = msg.toLowerCase();
  if (res.status === 429 || m.includes("resource_exhausted") || m.includes("quota")) return new TtsError("quota", msg);
  if (m.includes("billing") || m.includes("free tier")) return new TtsError("billing", msg);
  if (m.includes("location is not supported")) return new TtsError("location", msg);
  if (m.includes("service_disabled") || m.includes("has not been used in project") || m.includes("it is disabled"))
    return new TtsError("api_disabled", msg);
  if (res.status === 401 || res.status === 403 || m.includes("api key") || m.includes("api_key"))
    return new TtsError("invalid_key", msg);
  if (res.status === 404) return new TtsError("no_models", msg);
  if (res.status >= 500) return new TtsError("unavailable", msg);
  if (res.status === 400) return new TtsError("bad_request", msg);
  return new TtsError("unknown", msg);
}

type TtsResponse = {
  candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[];
  promptFeedback?: { blockReason?: string };
};

async function synth(model: string, text: string, key: string): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } },
        },
      }),
    });
  } catch (e) {
    throw new TtsError("offline", String(e));
  }
  if (!res.ok) throw await failure(res);
  const j = (await res.json()) as TtsResponse;
  const part = (j.candidates?.[0]?.content?.parts ?? []).find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) throw new TtsError("no_models");
  const mime = part.inlineData.mimeType ?? "";
  const bytes = b64Bytes(part.inlineData.data);
  if (/l16|pcm/i.test(mime)) {
    const rate = Number(/rate=(\d+)/i.exec(mime)?.[1] ?? 24000);
    return wavFromPcm(bytes, rate);
  }
  return new Blob([bytes as unknown as BlobPart], { type: mime || "audio/wav" });
}

/** Audio for one chunk: from the cache when we have it, otherwise generated and cached. */
export async function ttsBlob(text: string): Promise<Blob> {
  const clean = text.trim();
  if (!clean) throw new TtsError("bad_request");
  const id = cacheId(clean);
  const hit = await readCache(id);
  if (hit) return hit;
  if (typeof navigator !== "undefined" && !navigator.onLine) throw new TtsError("offline");
  const key = readKey();
  if (!key) throw new TtsError("no_key");
  let last: TtsError | null = null;
  for (const model of TTS_MODELS) {
    try {
      const blob = await synth(model, clean, key);
      await writeCache(id, blob);
      return blob;
    } catch (e) {
      const err = e instanceof TtsError ? e : new TtsError("unknown", String(e));
      // A key-level problem will not fix itself on the next model.
      if (err.kind === "no_key" || err.kind === "offline" || err.kind === "invalid_key" || err.kind === "api_disabled" || err.kind === "location")
        throw err;
      last = err;
    }
  }
  throw last ?? new TtsError("unknown");
}

/* ------------------------------------------------------------------ playback */

export type TtsStatus = "idle" | "loading" | "playing" | "paused";
export type TtsState = { id: string | null; status: TtsStatus; rate: number; index: number; total: number };

const RATE_STORE = "doctor.ttsRate";
export const RATES = [1, 1.25, 1.5, 2] as const;

function readRate(): number {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(RATE_STORE);
    const n = raw ? Number(raw) : 1;
    return RATES.includes(n as (typeof RATES)[number]) ? n : 1;
  } catch {
    return 1;
  }
}

let state: TtsState = { id: null, status: "idle", rate: readRate(), index: 0, total: 0 };
const stateListeners = new Set<() => void>();
function setState(patch: Partial<TtsState>) {
  state = { ...state, ...patch };
  stateListeners.forEach((fn) => fn());
}

/**
 * What is being read right now, so the answer's button still shows the truth after the page
 * has been unmounted and mounted again, and so only one answer speaks at a time.
 */
export const ttsStore = {
  subscribe(fn: () => void) {
    stateListeners.add(fn);
    return () => {
      stateListeners.delete(fn);
    };
  },
  get: (): TtsState => state,
};

/** The id a button uses to know whether this text is the one speaking. */
export const speechId = (text: string) => cacheId(plainForSpeech(text));

export function setRate(rate: number) {
  const next = RATES.includes(rate as (typeof RATES)[number]) ? rate : 1;
  try {
    window.localStorage.setItem(RATE_STORE, String(next));
  } catch {
    /* private mode */
  }
  if (player) player.playbackRate = next;
  setState({ rate: next });
}

/** Lock-screen and headphone controls, and the reason Android keeps the audio session alive. */
function setSession(title: string | null) {
  try {
    const ms = typeof navigator === "undefined" ? null : navigator.mediaSession;
    if (!ms) return;
    if (!title) {
      ms.metadata = null;
      return;
    }
    ms.metadata = new MediaMetadata({ title, artist: "The Doctor" });
    ms.setActionHandler("play", () => resumeTts());
    ms.setActionHandler("pause", () => pauseTts());
    ms.setActionHandler("stop", () => stopTts());
  } catch {
    /* not supported on this browser */
  }
}

let player: HTMLAudioElement | null = null;
let stopPlayback: (() => void) | null = null;
let playbackStopped = false;
let paused = false;
/** Resolves the loop that is waiting between two chunks while the voice is paused. */
let resumeGate: (() => void) | null = null;

/** A 44-byte silent WAV, played on the tap so the phone lets the real audio follow. */
const SILENCE =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=";

function el(): HTMLAudioElement {
  if (!player) player = new Audio();
  return player;
}

/** Call inside the tap: after a network wait the phone would refuse to start audio. */
export function unlockAudio() {
  try {
    const a = el();
    a.src = SILENCE;
    void a.play().catch(() => undefined);
  } catch {
    /* nothing to unlock */
  }
}

export function stopTts() {
  playbackStopped = true;
  paused = false;
  setSession(null);
  setState({ id: null, status: "idle", index: 0, total: 0 });
  stopPlayback?.();
  stopPlayback = null;
  const gate = resumeGate;
  resumeGate = null;
  gate?.();
}

/**
 * Holds the voice on the word it reached, without losing the place. The next `resumeTts`
 * carries on from that word, even when the pause landed between two chunks.
 */
export function pauseTts() {
  if (playbackStopped || paused) return;
  paused = true;
  setState({ status: "paused" });
  try {
    player?.pause();
  } catch {
    /* nothing is playing yet */
  }
}

/** Carries on from where `pauseTts` held the voice. */
export function resumeTts() {
  if (!paused) return;
  paused = false;
  setState({ status: "playing" });
  const gate = resumeGate;
  resumeGate = null;
  if (gate) {
    gate();
    return;
  }
  try {
    void player?.play().catch(() => undefined);
  } catch {
    /* nothing to resume */
  }
}

/** Waits out a pause that landed between two chunks; false when playback was stopped. */
function waitWhilePaused(): Promise<boolean> {
  if (!paused) return Promise.resolve(!playbackStopped);
  return new Promise<boolean>((resolve) => {
    resumeGate = () => resolve(!playbackStopped);
  });
}

function play(blob: Blob, onStart?: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const a = el();
    const url = URL.createObjectURL(blob);
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      if (stopPlayback === cancel) stopPlayback = null;
      URL.revokeObjectURL(url);
      fn();
    };
    const cancel = () => {
      try {
        a.pause();
      } catch {
        /* already silent */
      }
      finish(resolve);
    };
    stopPlayback = cancel;
    a.onended = () => finish(resolve);
    a.onerror = () => finish(() => reject(new TtsError("playback")));
    a.onplaying = () => onStart?.();
    a.playbackRate = state.rate;
    a.src = url;
    a.play().catch((e) => finish(() => reject(new TtsError("playback", String(e)))));
  });
}

export type SpeakHandlers = {
  onStart?: () => void;
  onEnd?: () => void;
  /** Called as each chunk starts, so a player can show how far in it is. */
  onProgress?: (index: number, total: number) => void;
};

/** Reads the answer aloud in the Gemini voice, one cached chunk after another. */
export async function speakTts(text: string, handlers: SpeakHandlers = {}): Promise<void> {
  stopTts();
  playbackStopped = false;
  const clean = plainForSpeech(text);
  const chunks = chunkForTts(clean);
  if (!chunks.length) return;
  setState({ id: cacheId(clean), status: "loading", index: 0, total: chunks.length });
  setSession(clean.slice(0, 70));

  // Fetch a couple of chunks ahead of the playhead, so the voice does not fall silent between
  // two pieces while the next one is still being made.
  const ready: (Blob | null | undefined)[] = new Array(chunks.length).fill(undefined);
  const inflight = new Map<number, Promise<void>>();
  const fetchAt = (i: number) => {
    if (i < 0 || i >= chunks.length || ready[i] !== undefined || inflight.has(i)) return;
    const job = ttsBlob(chunks[i]!)
      .then((b) => {
        ready[i] = b;
      })
      .catch(() => {
        ready[i] = null;
      })
      .finally(() => inflight.delete(i));
    inflight.set(i, job);
  };
  for (let i = 0; i < Math.min(3, chunks.length); i++) fetchAt(i);

  let started = false;
  for (let i = 0; i < chunks.length; i++) {
    fetchAt(i + 1);
    fetchAt(i + 2);
    let blob = ready[i] ?? null;
    if (blob === null && ready[i] === undefined) {
      await (inflight.get(i) ?? Promise.resolve());
      if (playbackStopped) return;
      blob = ready[i] ?? null;
    }
    if (playbackStopped) return;
    if (!blob) blob = await ttsBlob(chunks[i]!);
    const position = i;
    // A pause that landed between two chunks holds the next one back instead of skipping it.
    if (!(await waitWhilePaused())) return;
    await play(blob, () => {
      setState({ status: "playing", index: position + 1 });
      handlers.onProgress?.(position + 1, chunks.length);
      if (!started) {
        started = true;
        handlers.onStart?.();
      }
    });
    if (playbackStopped) return;
  }
  handlers.onEnd?.();
  if (!playbackStopped) {
    setSession(null);
    setState({ id: null, status: "idle", index: 0, total: 0 });
  }
}

/** Which sentence to show for a voice failure, in the student's language. */
export function voiceMessageKey(kind: string) {
  if (kind === "no_key") return "ttsNoKey" as const;
  if (kind === "offline" || kind === "network") return "ttsOffline" as const;
  if (kind === "playback") return "ttsPlayback" as const;
  if (kind === "unknown") return "ttsUnknown" as const;
  return `err_${kind}`;
}
