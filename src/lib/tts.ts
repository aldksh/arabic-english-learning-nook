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

/** The voice from the tutor app, for the Arabic. */
export const TTS_VOICE = "Kore";
/**
 * The English voice. The scientific terms inside the explanation are English, and he wants
 * them said the British way, so the English pieces go to their own voice.
 */
export const TTS_VOICE_EN = "Erinome";
/** The BCP-47 code that makes Gemini read English with a British accent. */
export const TTS_LANGUAGE_EN = "en-GB";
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
  /** For a quota answer: how long Gemini said to wait, in seconds. */
  constructor(
    public kind: TtsErrorKind,
    message?: string,
    public retryAfter?: number,
  ) {
    super(message ?? kind);
  }
}

/** "Try again in about 3 minutes", for the quota message. */
export function quotaWaitText(seconds: number | undefined, lang: "en" | "ar") {
  if (!seconds || seconds <= 0 || !Number.isFinite(seconds)) return "";
  const mins = Math.max(1, Math.ceil(seconds / 60));
  if (lang === "ar")
    return mins === 1 ? "جرّب تاني بعد دقيقة تقريباً." : `جرّب تاني بعد ${mins} دقيقة تقريباً.`;
  return mins === 1 ? "Try again in about a minute." : `Try again in about ${mins} minutes.`;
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

/** Which voice reads a piece: the Arabic one, or the British English one. */
export type SpeechLang = "ar" | "en";
export type SpeechPart = { text: string; lang: SpeechLang };

const ARABIC_CHAR = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_CHAR = /[A-Za-z\u00C0-\u024F]/;

const latinLetters = (s: string) => (s.match(/[A-Za-z\u00C0-\u024F]/g) ?? []).length;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/**
 * Cuts a sentence into its Arabic runs and the English runs between them, so the English
 * terms can be read by the British voice instead of being carried by the Arabic one.
 */
export function splitLanguages(text: string): SpeechPart[] {
  const raw: SpeechPart[] = [];
  let buf = "";
  let lang: SpeechLang | null = null;
  const flush = () => {
    const s = buf.trim();
    if (s) raw.push({ text: s, lang: lang ?? "ar" });
    buf = "";
  };
  for (const ch of text) {
    const next: SpeechLang | null = ARABIC_CHAR.test(ch) ? "ar" : LATIN_CHAR.test(ch) ? "en" : null;
    if (next && lang && next !== lang) flush();
    if (next) lang = next;
    buf += ch;
  }
  flush();

  // A one-letter or one-word scrap (a lone "a", "pH", "DNA") sounds wrong on its own voice,
  // so it stays inside the Arabic sentence it sits in. Real terms keep their own voice.
  const out: SpeechPart[] = [];
  for (const part of raw) {
    const tiny = part.lang === "en" && words(part.text) < 2 && latinLetters(part.text) < 5;
    const prev = out[out.length - 1];
    if (!prev) {
      out.push({ ...part });
      continue;
    }
    if (tiny || prev.lang === part.lang) {
      out[out.length - 1] = { ...prev, text: `${prev.text} ${part.text}` };
      continue;
    }
    out.push({ ...part });
  }
  return out;
}

/**
 * One request's worth of speech: the runs in it, in the order they are spoken. The text is cut
 * into the same chunks as before, so a lecture costs the same number of Gemini calls it always
 * did; inside a chunk the Arabic and the English are two speakers of one request.
 */
export type SpeechChunk = { text: string; parts: SpeechPart[] };

/** Which voice setup a chunk needs: Arabic only, English only, or both in one request. */
export function chunkMode(chunk: SpeechChunk) {
  const langs = new Set(chunk.parts.map((p) => p.lang));
  if (langs.size === 1) return langs.has("en") ? "en" : "ar";
  return "mix";
}

/** A whole lecture goes to Gemini in one request whenever it fits, so one listen is one call. */
const MAX_ONE_REQUEST = 8000;
/** Only a text too long for one request is cut, and then into the fewest pieces that fit. */
const SPLIT_AT = 4000;

const toChunk = (text: string): SpeechChunk => ({ text, parts: splitLanguages(text) });

export function speechChunks(text: string): SpeechChunk[] {
  const clean = plainForSpeech(text);
  if (!clean) return [];
  if (clean.length <= MAX_ONE_REQUEST) return [toChunk(clean)];
  return chunkForTts(clean, SPLIT_AT, 2000).map(toChunk);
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
    if (buf && buf.length + 1 + s.length > max) flush();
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

const cacheId = (text: string, lang: SpeechLang) =>
  `${lang === "en" ? TTS_VOICE_EN : TTS_VOICE}:${lang}:${digest(text)}`;

/** One made piece of speech: its bytes and what kind of audio they are. */
export type Audio = { data: Uint8Array; type: string };

type TtsRow = { id: string; data: Uint8Array; type: string; at: number; size: number };

async function readCache(id: string): Promise<Audio | null> {
  try {
    const row = (await (await db()).get("tts", id)) as TtsRow | undefined;
    if (!row?.data) return null;
    return { data: row.data, type: row.type || "audio/wav" };
  } catch {
    return null;
  }
}

async function writeCache(id: string, audio: Audio) {
  try {
    const d = await db();
    await d.put("tts", {
      id,
      data: audio.data,
      type: audio.type,
      at: Date.now(),
      size: audio.data.length,
    });
    const all = ((await d.getAll("tts")) as TtsRow[]).sort((a, b) => a.at - b.at);
    let count = all.length;
    let bytes = all.reduce((n, r) => n + (r.size ?? 0), 0);
    while (all.length && (count > MAX_ENTRIES || bytes > MAX_BYTES)) {
      const row = all.shift()!;
      await d.delete("tts", row.id);
      bytes -= row.size ?? 0;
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
function wavFromPcm(bytes: Uint8Array, rate: number): Uint8Array {
  const out = new Uint8Array(44 + bytes.length);
  const v = new DataView(out.buffer);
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
  out.set(bytes, 44);
  return out;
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
  if (res.status === 429 || m.includes("resource_exhausted") || m.includes("quota")) {
    // The wait Gemini asked for: the header first, then the "retry in 27s" in its message.
    const header = Number(res.headers?.get?.("retry-after") ?? NaN);
    const said = Number(/retry in ([\d.]+)s/i.exec(msg)?.[1] ?? NaN);
    const wait =
      Number.isFinite(header) && header > 0 ? header : Number.isFinite(said) ? said : undefined;
    return new TtsError("quota", msg, wait);
  }
  if (m.includes("billing") || m.includes("free tier")) return new TtsError("billing", msg);
  if (m.includes("location is not supported")) return new TtsError("location", msg);
  if (
    m.includes("service_disabled") ||
    m.includes("has not been used in project") ||
    m.includes("it is disabled")
  )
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

/** How the two speakers are named inside a mixed request. */
const SPEAKER_AR = "Doctor";
const SPEAKER_EN = "Tutor";

/**
 * The voice setup for one chunk. Arabic stays on Kore with no language field, which is what
 * gives the Egyptian colloquial reading he knows. A chunk that also carries English terms is
 * sent as two speakers in ONE request: Kore for the Arabic runs and the English voice with
 * en-GB for the English runs, so the terms are pronounced the British way without spending a
 * request per term.
 */
export type SpeechConfig = {
  voiceConfig?: { prebuiltVoiceConfig: { voiceName: string } };
  multiSpeakerVoiceConfig?: {
    speakerVoiceConfigs: { speaker: string; voiceConfig: { voice: string } }[];
  };
  languageCode?: string;
};

export function speechConfigFor(chunk: SpeechChunk): SpeechConfig {
  const mode = chunkMode(chunk);
  if (mode === "ar") return { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } };
  if (mode === "en")
    return {
      voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE_EN } },
      languageCode: TTS_LANGUAGE_EN,
    };
  return {
    multiSpeakerVoiceConfig: {
      speakerVoiceConfigs: [
        { speaker: SPEAKER_AR, voiceConfig: { voice: TTS_VOICE } },
        { speaker: SPEAKER_EN, voiceConfig: { voice: TTS_VOICE_EN } },
      ],
    },
    languageCode: TTS_LANGUAGE_EN,
  };
}

/** The parts of the request body: one per run when two voices are in play, one otherwise. */
function requestParts(chunk: SpeechChunk) {
  if (chunkMode(chunk) !== "mix") return [{ text: chunk.text }];
  return chunk.parts.map((part) => ({
    text: part.text,
    speechMetadata: { speaker: part.lang === "en" ? SPEAKER_EN : SPEAKER_AR },
  }));
}

/** Flipped off the first time a model refuses two speakers, so it costs one request, not one each. */
let twoSpeakersWork = true;

/** Back to the two-voice plan: a new key, or a new day, may take what the last one refused. */
export function resetSpeechPlan() {
  twoSpeakersWork = true;
}

/** One voice for the whole chunk: the English one when the chunk is English, otherwise Kore. */
function singleVoiceConfig(chunk: SpeechChunk): SpeechConfig {
  return chunkMode(chunk) === "en"
    ? {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE_EN } },
        languageCode: TTS_LANGUAGE_EN,
      }
    : { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } };
}

async function synth(model: string, chunk: SpeechChunk, key: string): Promise<Audio> {
  const mode = chunkMode(chunk);
  const post = (speechConfig: SpeechConfig, parts: unknown[]) =>
    fetch(`${BASE}/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig },
      }),
    });

  let res: Response;
  try {
    if (mode === "mix" && twoSpeakersWork) {
      res = await post(speechConfigFor(chunk), requestParts(chunk));
      // A model that cannot take two speakers still gets the read, in one voice, and this is
      // remembered so no later chunk pays for the same refusal.
      if (!res.ok && res.status === 400) {
        twoSpeakersWork = false;
        res = await post(singleVoiceConfig(chunk), [{ text: chunk.text }]);
      }
    } else {
      res = await post(singleVoiceConfig(chunk), [{ text: chunk.text }]);
      if (!res.ok && res.status === 400 && mode === "en") {
        res = await post({ voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE_EN } } }, [
          { text: chunk.text },
        ]);
      }
    }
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
    return { data: wavFromPcm(bytes, rate), type: "audio/wav" };
  }
  return { data: bytes, type: mime || "audio/wav" };
}

const chunkCacheId = (chunk: SpeechChunk) => `${chunkMode(chunk)}:${digest(chunk.text)}`;

/** Problems that asking again cannot fix, so the run stops instead of burning quota. */
const FATAL = new Set<TtsErrorKind>([
  "no_key",
  "offline",
  "invalid_key",
  "api_disabled",
  "location",
  "quota",
]);

/** Audio for one chunk: from the cache when we have it, otherwise generated and cached. */
export async function chunkAudio(chunk: SpeechChunk): Promise<Audio> {
  try {
    return await chunkAudioOnce(chunk);
  } catch (e) {
    const err = e instanceof TtsError ? e : new TtsError("unknown", String(e));
    // Too long for one request: cut it in two and ask for each half instead of failing.
    if (err.kind === "bad_request" && chunk.text.length > 1200) {
      const halves = chunkForTts(chunk.text, Math.ceil(chunk.text.length / 2), 600);
      if (halves.length > 1) {
        const pieces: Audio[] = [];
        for (const half of halves) pieces.push(await chunkAudioOnce(toChunk(half)));
        return mergeAudio(pieces);
      }
    }
    throw err;
  }
}

async function chunkAudioOnce(chunk: SpeechChunk): Promise<Audio> {
  if (!chunk.text.trim()) throw new TtsError("bad_request");
  const id = chunkCacheId(chunk);
  const hit = await readCache(id);
  if (hit) return hit;
  if (typeof navigator !== "undefined" && !navigator.onLine) throw new TtsError("offline");
  const key = readKey();
  if (!key) throw new TtsError("no_key");
  let last: TtsError | null = null;
  for (const model of TTS_MODELS) {
    try {
      const audio = await synth(model, chunk, key);
      await writeCache(id, audio);
      return audio;
    } catch (e) {
      const err = e instanceof TtsError ? e : new TtsError("unknown", String(e));
      // A key, connection or quota problem will not fix itself on the next model.
      if (FATAL.has(err.kind)) throw err;
      last = err;
    }
  }
  throw last ?? new TtsError("unknown");
}

/** Audio for one piece of text on its own, read by one voice. */
export async function ttsAudio(text: string, lang: SpeechLang = "ar"): Promise<Audio> {
  return chunkAudio({ text, parts: [{ text, lang }] });
}

/** The same piece as a blob, ready for the audio element. */
export async function ttsBlob(text: string, lang: SpeechLang = "ar"): Promise<Blob> {
  const audio = await ttsAudio(text, lang);
  return new Blob([audio.data as unknown as BlobPart], { type: audio.type });
}

/* ------------------------------------------------------------------ playback */

export type TtsStatus = "idle" | "loading" | "playing" | "paused";
export type TtsState = {
  id: string | null;
  status: TtsStatus;
  rate: number;
  index: number;
  total: number;
};

const RATE_STORE = "doctor.ttsRate";
/** The last one is the fastest the phone can play without the words turning to mush. */
export const RATES = [1, 1.25, 1.5, 2, 2.5, 3] as const;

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
export const speechId = (text: string) => `speech:${digest(plainForSpeech(text))}`;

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
  const parts = speechChunks(text);
  if (!parts.length) return;
  setState({ id: speechId(text), status: "loading", index: 0, total: parts.length });
  setSession(plainForSpeech(text).slice(0, 70));

  // Fetch a couple of chunks ahead of the playhead, so the voice does not fall silent between
  // two pieces while the next one is still being made.
  const ready: (Audio | null | undefined)[] = new Array(parts.length).fill(undefined);
  const failed: (TtsError | null)[] = new Array(parts.length).fill(null);
  const inflight = new Map<number, Promise<void>>();
  const fetchAt = (i: number) => {
    if (i < 0 || i >= parts.length || ready[i] !== undefined || inflight.has(i)) return;
    const job = chunkAudio(parts[i]!)
      .then((b) => {
        ready[i] = b;
      })
      .catch((e) => {
        ready[i] = null;
        failed[i] = e instanceof TtsError ? e : new TtsError("unknown", String(e));
      })
      .finally(() => inflight.delete(i));
    inflight.set(i, job);
  };
  for (let i = 0; i < Math.min(3, parts.length); i++) fetchAt(i);

  let started = false;
  for (let i = 0; i < parts.length; i++) {
    fetchAt(i + 1);
    fetchAt(i + 2);
    let blob = ready[i] ?? null;
    if (blob === null && ready[i] === undefined) {
      await (inflight.get(i) ?? Promise.resolve());
      if (playbackStopped) return;
      blob = ready[i] ?? null;
    }
    if (playbackStopped) return;
    // A key or connection problem will not fix itself by asking again.
    const broke = failed[i];
    if (!blob && broke && FATAL.has(broke.kind)) throw broke;
    if (!blob) blob = await chunkAudio(parts[i]!);
    const position = i;
    // A pause that landed between two chunks holds the next one back instead of skipping it.
    if (!(await waitWhilePaused())) return;
    await play(new Blob([blob.data as unknown as BlobPart], { type: blob.type }), () => {
      setState({ status: "playing", index: position + 1 });
      handlers.onProgress?.(position + 1, parts.length);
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

/** The whole recording as one WAV file: every piece the voice made, joined in order. */
type WavInfo = { rate: number; channels: number; bits: number; data: Uint8Array };

function readWav(buf: Uint8Array): WavInfo | null {
  if (buf.byteLength < 44) return null;
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (off: number) =>
    String.fromCharCode(
      v.getUint8(off),
      v.getUint8(off + 1),
      v.getUint8(off + 2),
      v.getUint8(off + 3),
    );
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let off = 12;
  let rate = 0;
  let channels = 0;
  let bits = 0;
  let data: Uint8Array | null = null;
  while (off + 8 <= buf.byteLength) {
    const id = tag(off);
    const size = v.getUint32(off + 4, true);
    const body = off + 8;
    if (id === "fmt ") {
      channels = v.getUint16(body + 2, true);
      rate = v.getUint32(body + 4, true);
      bits = v.getUint16(body + 14, true);
    } else if (id === "data") {
      data = buf.subarray(body, body + Math.min(size, buf.byteLength - body));
      break;
    }
    off = body + size + (size % 2);
  }
  if (!data || !rate || !channels || !bits) return null;
  return { rate, channels, bits, data };
}

function wavFromFloat(samples: Float32Array, rate: number) {
  const bytes = new Uint8Array(samples.length * 2);
  const v = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    v.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return wavFromPcm(bytes, rate);
}

/**
 * Joins the pieces into one file. WAV pieces are stitched byte for byte, which keeps the file
 * small and needs no decoding; anything else is decoded and written again as WAV.
 */
export async function mergeAudio(pieces: Audio[]): Promise<Audio> {
  if (pieces.length === 1) return pieces[0]!;
  const infos: WavInfo[] = [];
  for (const piece of pieces) {
    const info = readWav(piece.data);
    if (!info) return mergeDecoded(pieces);
    infos.push(info);
  }
  const first = infos[0];
  if (!first) return mergeDecoded(pieces);
  const same = infos.every(
    (i) => i.rate === first.rate && i.channels === first.channels && i.bits === first.bits,
  );
  if (!same) return mergeDecoded(pieces);

  const total = infos.reduce((n, i) => n + i.data.length, 0);
  const out = new Uint8Array(44 + total);
  const v = new DataView(out.buffer);
  const ascii = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  ascii(0, "RIFF");
  v.setUint32(4, 36 + total, true);
  ascii(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, first.channels, true);
  v.setUint32(24, first.rate, true);
  v.setUint32(28, first.rate * first.channels * (first.bits / 8), true);
  v.setUint16(32, first.channels * (first.bits / 8), true);
  v.setUint16(34, first.bits, true);
  ascii(36, "data");
  v.setUint32(40, total, true);
  let at = 44;
  for (const info of infos) {
    out.set(info.data, at);
    at += info.data.length;
  }
  return { data: out, type: "audio/wav" };
}

/** The joined pieces as one blob, ready for a download link. */
export async function mergeWav(pieces: Audio[]): Promise<Blob> {
  const audio = await mergeAudio(pieces);
  return new Blob([audio.data as unknown as BlobPart], { type: audio.type });
}

async function mergeDecoded(pieces: Audio[]): Promise<Audio> {
  const Ctor =
    typeof window === "undefined"
      ? null
      : (window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (!Ctor) throw new TtsError("playback");
  const ctx = new Ctor();
  try {
    const buffers: AudioBuffer[] = [];
    for (const piece of pieces) {
      const copy = piece.data.slice();
      buffers.push(await ctx.decodeAudioData(copy.buffer as ArrayBuffer));
    }
    const first = buffers[0];
    if (!first) throw new TtsError("playback");
    const length = buffers.reduce((n, b) => n + b.length, 0);
    const samples = new Float32Array(length);
    let at = 0;
    for (const b of buffers) {
      const channel = b.getChannelData(0);
      samples.set(channel, at);
      at += channel.length;
    }
    return { data: wavFromFloat(samples, first.sampleRate), type: "audio/wav" };
  } finally {
    void ctx.close?.();
  }
}

/** A name the phone's download folder can hold, built from the file he is listening to. */
export function audioFileName(base: string) {
  const clean = base
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return `${clean || "The Doctor"} - The Doctor.wav`;
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name.endsWith(".wav") ? name : `${name}.wav`;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

export type DownloadProgress = (done: number, total: number) => void;

/**
 * Puts the whole recording on the phone as one audio file. Pieces already heard come from the
 * cache, so a second download costs nothing.
 */
export async function downloadSpeech(
  text: string,
  name: string,
  onProgress?: DownloadProgress,
): Promise<void> {
  const parts = speechChunks(text);
  if (!parts.length) throw new TtsError("bad_request");
  onProgress?.(0, parts.length);
  // A lecture that fits one request is one file, straight from that one answer. Anything already
  // heard comes from the cache, so a second download asks for nothing. If a piece cannot be made
  // the download stops before saving, so a half-made file is never left behind.
  const pieces: Audio[] = [];
  for (let i = 0; i < parts.length; i++) {
    pieces.push(await chunkAudio(parts[i]!));
    onProgress?.(i + 1, parts.length);
  }
  const audio = await mergeAudio(pieces);
  saveBlob(new Blob([audio.data as unknown as BlobPart], { type: audio.type }), name);
}

/** Which sentence to show for a voice failure, in the student's language. */
export function voiceMessageKey(kind: string) {
  if (kind === "no_key") return "ttsNoKey" as const;
  if (kind === "offline" || kind === "network") return "ttsOffline" as const;
  if (kind === "playback") return "ttsPlayback" as const;
  if (kind === "unknown") return "ttsUnknown" as const;
  return `err_${kind}`;
}
