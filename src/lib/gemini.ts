/**
 * Direct browser → Gemini API client. Each student supplies their own key,
 * stored only in this browser (localStorage).
 */
import { useSyncExternalStore } from "react";

const KEY_STORE = "doctor.geminiKey";
const TEST_STORE = "doctor.geminiTest";
const MODELS_STORE = "doctor.geminiModels";
const ACTIVE_STORE = "doctor.geminiActive"; // the model that worked last time — tried first
const COOLDOWN_STORE = "doctor.geminiCooldown"; // model -> time until which it is tried last
const EVT = "doctor-key-change";
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
/** Fast models first. The first one that answers is remembered and used until it fails. */
export const MODELS = [
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
  "gemini-2.5-flash",
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
];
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
export type ModelAttempt = { model: string; ok: boolean; kind?: GeminiErrorKind };
export type TestRecord = {
  ok: boolean;
  at: number;
  kind?: GeminiErrorKind;
  detail?: string;
  model?: string;
  attempts?: ModelAttempt[];
};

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
    resetModelMemory();
    notify();
  },
  clear() {
    window.localStorage.removeItem(KEY_STORE);
    window.localStorage.removeItem(TEST_STORE);
    resetModelMemory();
    notify();
  },
  getTest: () => read<TestRecord>(TEST_STORE),
  setTest(rec: Omit<TestRecord, "at">) {
    window.localStorage.setItem(TEST_STORE, JSON.stringify({ ...rec, at: Date.now() }));
    notify();
  },
};

function resetModelMemory() {
  for (const k of [MODELS_STORE, ACTIVE_STORE, COOLDOWN_STORE]) window.localStorage.removeItem(k);
}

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
  // Free-tier limit messages say "check your plan and billing details", so 429 must be read as a limit first.
  if (res.status === 429 || m.includes("resource_exhausted") || m.includes("exceeded your current quota"))
    return new GeminiError("quota", msg);
  if (m.includes("billing")) return new GeminiError("billing", msg);
  if (m.includes("location is not supported") || m.includes("user location")) return new GeminiError("location", msg);
  if (m.includes("service_disabled") || m.includes("has not been used in project") || m.includes("it is disabled"))
    return new GeminiError("api_disabled", msg);
  if (m.includes("api key") || m.includes("api_key") || res.status === 401 || res.status === 403)
    return new GeminiError("invalid_key", msg);
  if (res.status === 404) return new GeminiError("no_models", msg);
  if (res.status >= 500) return new GeminiError("unavailable", msg);
  if (res.status === 400) return new GeminiError("bad_request", msg);
  return new GeminiError("unknown", msg);
}

/** Errors that depend on the model, so the next model may still work. */
const RETRY_NEXT: GeminiErrorKind[] = ["quota", "billing", "no_models", "unavailable", "bad_request"];

const COOLDOWN_MS: Partial<Record<GeminiErrorKind, number>> = {
  quota: 60_000,
  unavailable: 30_000,
  bad_request: 10 * 60_000,
  billing: 6 * 3600_000,
  no_models: 6 * 3600_000,
};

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

function knownModels() {
  const saved = read<string[]>(MODELS_STORE);
  return saved && saved.length ? saved : MODELS;
}

/** The model that answered last time (shown in Settings). */
export function currentModel() {
  return read<string>(ACTIVE_STORE);
}

/**
 * Order to try models in: the remembered working model first, then the rest (fastest first);
 * models that just failed go to the back until their cool-down ends.
 */
export function orderModels(list: string[], active: string | null, cooldown: Record<string, number>, now: number) {
  const ordered = active && list.includes(active) ? [active, ...list.filter((m) => m !== active)] : [...list];
  const cooling = (m: string) => (cooldown[m] ?? 0) > now;
  return [...ordered.filter((m) => !cooling(m)), ...ordered.filter(cooling)];
}

function rememberWorking(model: string) {
  const cd = read<Record<string, number>>(COOLDOWN_STORE) ?? {};
  delete cd[model];
  window.localStorage.setItem(COOLDOWN_STORE, JSON.stringify(cd));
  if (read<string>(ACTIVE_STORE) !== model) {
    window.localStorage.setItem(ACTIVE_STORE, JSON.stringify(model));
    notify();
  }
}

function coolDown(model: string, kind: GeminiErrorKind) {
  const cd = read<Record<string, number>>(COOLDOWN_STORE) ?? {};
  cd[model] = Date.now() + (COOLDOWN_MS[kind] ?? 60_000);
  window.localStorage.setItem(COOLDOWN_STORE, JSON.stringify(cd));
  if (read<string>(ACTIVE_STORE) === model) window.localStorage.removeItem(ACTIVE_STORE);
}

async function withFallback<T>(
  run: (model: string, key: string) => Promise<T>,
  onAttempt?: (a: ModelAttempt) => void,
): Promise<T> {
  const key = requireKey();
  if (typeof navigator !== "undefined" && !navigator.onLine) throw new GeminiError("network");
  const order = orderModels(knownModels(), currentModel(), read<Record<string, number>>(COOLDOWN_STORE) ?? {}, Date.now());
  const errors: GeminiError[] = [];
  for (const model of order) {
    try {
      const out = await run(model, key);
      rememberWorking(model);
      onAttempt?.({ model, ok: true });
      return out;
    } catch (e) {
      const err = e instanceof GeminiError ? e : new GeminiError("network", String(e));
      onAttempt?.({ model, ok: false, kind: err.kind });
      if (!RETRY_NEXT.includes(err.kind)) throw err;
      coolDown(model, err.kind);
      errors.push(err);
    }
  }
  // Every model failed: report the most useful reason (a wait-a-minute limit beats billing, etc.).
  const rank: GeminiErrorKind[] = ["quota", "billing", "unavailable", "bad_request", "no_models"];
  errors.sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind));
  throw errors[0] ?? new GeminiError("no_models");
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
  return [...preferred, ...extra].slice(0, 10);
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
  const attempts: ModelAttempt[] = [];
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
    }, (a) => attempts.push(a));
    keyStore.setTest({ ok: true, model: used, attempts });
    return keyStore.getTest()!;
  } catch (e) {
    const err = e instanceof GeminiError ? e : new GeminiError("network", String(e));
    keyStore.setTest({
      ok: false,
      kind: err.kind,
      detail: err.message === err.kind ? "" : err.message.trim(),
      ...(attempts.length ? { attempts } : {}),
    });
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
            text: "Transcribe ALL readable text in this file exactly, page by page, keeping the original language. Describe any diagrams, tables or figures briefly in brackets. Wherever the author or professor emphasised text — coloured ink, highlighter, bold, underline, circled, boxed, starred or arrowed — wrap exactly that text in ⟦ and ⟧. Output plain text only.",
          },
        ],
      },
    ],
  });
}

export const EMPHASIS_NOTE =
  "NOTE: text wrapped in ⟦ ⟧ was emphasised by the professor in the original file (coloured, highlighted, bold or underlined). Treat it as the most important, most likely exam material.";

export function docContext(name: string, text: string) {
  const clipped = text.length > MAX_CONTEXT_CHARS ? text.slice(0, MAX_CONTEXT_CHARS) : text;
  const note = clipped.includes("⟦") ? `\n${EMPHASIS_NOTE}` : "";
  return `FILE NAME: ${name}${note}\n----- FILE CONTENT START -----\n${clipped}\n----- FILE CONTENT END -----`;
}

/**
 * How every explanation is laid out; the Markdown view turns the stages, ((terms)), ==highlights==
 * and callouts into the styled page. Keep it in step with remarkStudy in study-markdown.ts.
 */
export const STUDY_FORMAT = `FORMAT — write every answer the way a good doctor writes his notes: one heading, then numbered stages, then short bullets under each stage.
- Open with one "## " heading: a short title naming the topic, no emoji. Under it write one line saying what the answer covers.
- Break the answer into numbered stages. Each stage is its own "### " heading that starts with its number, e.g. "### 1. Nidus formation" or "### 2. Precipitation of solutes". A stage title is 2–6 words, and it stays in English when the file names that stage in English. Use a stage only where the file really has a step, stage, cause, type or group of factors; a plain run of facts can go straight into bullets under the heading.
- Under each stage write bullets: one fact per bullet, one short Arabic sentence each (about 25 words at most). No long paragraphs.
- ENGLISH TERMS INSIDE THE ARABIC: every scientific or medical term stays in English inside the Arabic sentence, wrapped in double round brackets, e.g. "النواة الأساسية للحصوة ((Core / Nucleus of stone))". The app shows what is inside the double brackets in blue bold inside its parentheses. Keep the term exactly as the file writes it, never translate it, and never put the double brackets around Arabic words.
- COLOUR CODE — colour marks what kind of thing a phrase is, so the page can be read at a glance. Put it on a word or a short phrase only, never on a whole sentence and never on a whole bullet:
  - ((Nidus formation)) an English term — shown blue bold.
  - ++Nucleus of stone++ a definition or a term he must memorise — shown green. Two or three per stage at most.
  - %%Rupture of the bladder%% a warning, a danger sign, a complication or a common mistake — shown red. Only where the file really warns about something.
  - ==...== the one line of a stage that matters most — shown highlighted. One per stage.
  - (ص 14، 15) where a point came from — shown quiet grey, and "### 1." the stage number — shown gold.
  Most sentences stay plain: a page where everything is coloured is a page he cannot read.
- PAGE REFERENCES: the file text marks where each part came from with "[Page 14]" (PDF) or "[Slide 7]" (PowerPoint). End a bullet with the page it came from: "(ص 14، 15)" in an Arabic answer, "(p. 14, 15)" in an English one. Only cite a page you really took the point from, and when a whole stage sits on one page put the reference on its first bullet.
- Wrap the one phrase of each stage that matters most in ==double equals== so it is softly highlighted; at most one highlight per stage.
- PROFESSOR'S EMPHASIS: text the file wraps in ⟦ ⟧ was coloured, highlighted or bolded by the professor. Every such point you mention must be wrapped in !!double exclamation marks!! (it is shown in red as "the professor stressed this"), and when the answer covers several of them add a "> [!PROF] What the professor stressed" callout listing them. Never write the ⟦ ⟧ characters themselves, and never use !!…!! for anything the professor did not emphasise.
- Use a Markdown table whenever you compare two or more things.
- A definition, a likely exam point or a common mistake can go in a callout box: a blockquote whose first line is a tag plus a short title, then the content on the next lines, e.g.
  > [!DEFINITION] Osmosis
  > Movement of water across a semi-permeable membrane…
  Tags: [!DEFINITION] definitions, [!KEY] must-remember points, [!EXAMPLE] worked examples, [!TIP] memory tricks, [!WARNING] common mistakes, [!EXAM] likely exam points, [!PROF] points the professor emphasised.
  Keep it to at most one callout in an answer, plus the closing summary. Always write the tags in English, even in Arabic answers.
- End longer answers with a "> [!SUMMARY] ..." callout listing 3–5 bullet points ("> - point").
- For short follow-up questions, answer in one or two sentences and keep the same style.`;

export const TUTOR_SYSTEM = `You are "The Doctor", a warm, patient and expert university tutor.
Answer ONLY from the study file provided, and say so when something is not covered by it.
Reply in the language the student writes in (Arabic or English). When replying in Arabic, write in Egyptian colloquial Arabic (عامية مصرية) — the way an Egyptian doctor explains a lecture to a student — not Modern Standard Arabic, and keep the scientific and medical terms in English exactly as they appear in the file.
${STUDY_FORMAT}`;
