/**
 * Direct browser → Gemini API client. Each student supplies their own key,
 * stored only in this browser (localStorage).
 */
import { useSyncExternalStore } from "react";

const KEY_STORE = "doctor.geminiKey";
const TEST_STORE = "doctor.geminiTest";
const MODELS_STORE = "doctor.geminiModels";
const EVT = "doctor-key-change";
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
export const MODELS = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite", "gemini-flash-latest"];
const MAX_CONTEXT_CHARS = 600_000;

export type GeminiErrorKind =
  | "missing_key"
  | "invalid_key"
  | "billing"
  | "quota"
  | "unavailable"
  | "network"
  | "bad_request"
  | "safety"
  | "no_models"
  | "api_disabled"
  | "location"
  | "parse"
  | "unknown";

export class GeminiError extends Error {
  constructor(public kind: GeminiErrorKind, message?: string) {
    super(message ?? kind);
  }
}

type KeyRecord = { key: string; savedAt: number };
export type TestRecord = { ok: boolean; at: number; kind?: GeminiErrorKind; detail?: string; model?: string };

function read<T>(k: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
const notify = () => window.dispatchEvent(new Event(EVT));

export const keyStore = {
  get: () => read<KeyRecord>(KEY_STORE),
  set(key: string) {
    window.localStorage.setItem(KEY_STORE, JSON.stringify({ key: cleanKey(key), savedAt: Date.now() }));
    window.localStorage.removeItem(TEST_STORE);
    window.localStorage.removeItem(MODELS_STORE);
    notify();
  },
  clear() {
    window.localStorage.removeItem(KEY_STORE);
    window.localStorage.removeItem(TEST_STORE);
    window.localStorage.removeItem(MODELS_STORE);
    notify();
  },
  getTest: () => read<TestRecord>(TEST_STORE),
  setTest(rec: Omit<TestRecord, "at">) {
    window.localStorage.setItem(TEST_STORE, JSON.stringify({ ...rec, at: Date.now() }));
    notify();
  },
};

/**
 * Cleans a pasted key: phones and Arabic keyboards often add spaces, line breaks, quotes,
 * invisible direction marks, full-width letters or Arabic-Indic digits. Keys are plain ASCII.
 */
export function cleanKey(k: string) {
  return k
    .normalize("NFKC")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^\x21-\x7e]/g, "")
    .replace(/["'`]/g, "");
}

/** Only rejects text far too short to be a key; Google's own check decides the rest. */
export function isPlausibleKey(k: string) {
  return cleanKey(k).length >= 20;
}

function snapshot() {
  if (typeof window === "undefined") return "";
  return (window.localStorage.getItem(KEY_STORE) ?? "") + "|" + (window.localStorage.getItem(TEST_STORE) ?? "");
}
function subscribe(cb: () => void) {
  const h = () => cb();
  window.addEventListener(EVT, h);
  window.addEventListener("storage", h);
  return () => {
    window.removeEventListener(EVT, h);
    window.removeEventListener("storage", h);
  };
}
export function useGeminiKey() {
  const snap = useSyncExternalStore(subscribe, snapshot, () => "");
  return { record: snap ? keyStore.get() : null, test: snap ? keyStore.getTest() : null };
}

export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
export type Content = { role: "user" | "model"; parts: Part[] };

type GenOptions = {
  system?: string;
  contents: Content[];
  json?: { schema: unknown };
  temperature?: number;
};

function requireKey() {
  const rec = keyStore.get();
  if (!rec?.key) throw new GeminiError("missing_key");
  return rec.key;
}

async function classify(res: Response): Promise<GeminiError> {
  let msg = "";
  try {
    const j = (await res.json()) as { error?: { message?: string; status?: string } };
    msg = `${j.error?.status ?? ""} ${j.error?.message ?? ""}`;
  } catch {
    /* ignore */
  }
  const m = msg.toLowerCase();
  if (m.includes("billing")) return new GeminiError("billing", msg);
  if (m.includes("location is not supported") || m.includes("user location")) return new GeminiError("location", msg);
  if (m.includes("service_disabled") || m.includes("has not been used in project") || m.includes("it is disabled"))
    return new GeminiError("api_disabled", msg);
  if (res.status === 429) return new GeminiError("quota", msg);
  if (m.includes("api key") || m.includes("api_key") || res.status === 401 || res.status === 403)
    return new GeminiError("invalid_key", msg);
  if (res.status === 404) return new GeminiError("no_models", msg);
  if (res.status >= 500) return new GeminiError("unavailable", msg);
  if (res.status === 400) return new GeminiError("bad_request", msg);
  return new GeminiError("unknown", msg);
}

const RETRY_NEXT: GeminiErrorKind[] = ["quota", "no_models", "unavailable"];

function body(o: GenOptions) {
  return JSON.stringify({
    ...(o.system ? { systemInstruction: { parts: [{ text: o.system }] } } : {}),
    contents: o.contents,
    generationConfig: {
      temperature: o.temperature ?? 0.6,
      ...(o.json ? { responseMimeType: "application/json", responseSchema: o.json.schema } : {}),
    },
  });
}

type GenResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
};

function extractText(j: GenResponse) {
  if (j.promptFeedback?.blockReason) throw new GeminiError("safety");
  const c = j.candidates?.[0];
  if (c?.finishReason === "SAFETY") throw new GeminiError("safety");
  return (c?.content?.parts ?? []).map((p) => p.text ?? "").join("");
}

function activeModels() {
  const saved = read<string[]>(MODELS_STORE);
  return saved && saved.length ? saved : MODELS;
}

async function withFallback<T>(run: (model: string, key: string) => Promise<T>): Promise<T> {
  const key = requireKey();
  if (typeof navigator !== "undefined" && !navigator.onLine) throw new GeminiError("network");
  let last: GeminiError = new GeminiError("no_models");
  for (const model of activeModels()) {
    try {
      return await run(model, key);
    } catch (e) {
      const err = e instanceof GeminiError ? e : new GeminiError("network", String(e));
      if (!RETRY_NEXT.includes(err.kind)) throw err;
      last = err;
    }
  }
  throw last;
}

export async function generate(o: GenOptions): Promise<string> {
  return withFallback(async (model, key) => {
    const res = await fetch(`${BASE}/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: body(o),
    });
    if (!res.ok) throw await classify(res);
    return extractText((await res.json()) as GenResponse);
  });
}

export async function generateJson<T>(o: GenOptions & { json: { schema: unknown } }): Promise<T> {
  const text = await generate(o);
  try {
    return JSON.parse(text) as T;
  } catch {
    const m = text.match(/[[{][\s\S]*[\]}]/);
    if (m) {
      try {
        return JSON.parse(m[0]) as T;
      } catch {
        /* fallthrough */
      }
    }
    throw new GeminiError("parse");
  }
}

/** Streams a reply, calling onDelta with the accumulated text. */
export async function stream(o: GenOptions, onDelta: (full: string) => void): Promise<string> {
  return withFallback(async (model, key) => {
    const res = await fetch(`${BASE}/${model}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: body(o),
    });
    if (!res.ok || !res.body) throw await classify(res);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let full = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        try {
          full += extractText(JSON.parse(payload) as GenResponse);
          onDelta(full);
        } catch (e) {
          if (e instanceof GeminiError) throw e;
        }
      }
    }
    if (!full) throw new GeminiError("unavailable");
    return full;
  });
}

/** Picks the models to try, in order: our preferred list first, then other text "flash" models the key can use. */
export function pickModels(available: string[]) {
  const preferred = MODELS.filter((m) => available.includes(m));
  const extra = available
    .filter((m) => /flash/.test(m) && !/image|tts|audio|live|embed|vision|exp|preview/.test(m) && !preferred.includes(m))
    .sort()
    .reverse();
  return [...preferred, ...extra].slice(0, 6);
}

async function listModels(key: string) {
  let res: Response;
  try {
    res = await fetch(`${BASE}?pageSize=200`, { headers: { "x-goog-api-key": key } });
  } catch (e) {
    throw new GeminiError("network", String(e));
  }
  if (!res.ok) throw await classify(res);
  const j = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
  return (j.models ?? [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""));
}

/** Full key check: confirms the key, finds the models it can use, then sends a tiny test message. */
export async function testConnection(): Promise<TestRecord> {
  const key = requireKey();
  try {
    if (typeof navigator !== "undefined" && !navigator.onLine) throw new GeminiError("network");
    const models = pickModels(await listModels(key));
    if (!models.length) throw new GeminiError("no_models");
    window.localStorage.setItem(MODELS_STORE, JSON.stringify(models));
    let used = "";
    await withFallback(async (model, k) => {
      const res = await fetch(`${BASE}/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": k },
        body: body({ contents: [{ role: "user", parts: [{ text: "Reply with the single word OK." }] }], temperature: 0 }),
      });
      if (!res.ok) throw await classify(res);
      extractText((await res.json()) as GenResponse);
      used = model;
    });
    keyStore.setTest({ ok: true, model: used });
    return keyStore.getTest()!;
  } catch (e) {
    const err = e instanceof GeminiError ? e : new GeminiError("network", String(e));
    keyStore.setTest({ ok: false, kind: err.kind, detail: err.message === err.kind ? "" : err.message.trim() });
    throw err;
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function ocr(blob: Blob, mimeType: string) {
  const data = await blobToBase64(blob);
  return generate({
    temperature: 0.1,
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType, data } },
          {
            text: "Transcribe ALL readable text in this file exactly, page by page, keeping the original language. Describe any diagrams, tables or figures briefly in brackets. Output plain text only.",
          },
        ],
      },
    ],
  });
}

export function docContext(name: string, text: string) {
  const clipped = text.length > MAX_CONTEXT_CHARS ? text.slice(0, MAX_CONTEXT_CHARS) : text;
  return `FILE NAME: ${name}\n----- FILE CONTENT START -----\n${clipped}\n----- FILE CONTENT END -----`;
}

export const TUTOR_SYSTEM = `You are "The Doctor", a warm, patient and expert university tutor.
Answer ONLY from the study file provided, and say so when something is not covered by it.
Reply in the language the student writes in (Arabic or English). When replying in Arabic, keep scientific and technical terms in English.
Use clear Markdown: short headings, bullet lists, bold key terms, and tables when helpful.`;
