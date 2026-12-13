/**
 * Reading aloud on the phone itself: the browser's own speech engine, no Gemini key, no quota
 * and no connection. Arabic runs go to an Egyptian Arabic voice (ar-EG, or any Arabic voice the
 * phone has) and English runs to a British one (en-GB, or any English voice), so the terms keep
 * the pronunciation he wants.
 *
 * It reads sentence by sentence so the screen can show the sentence being spoken, and a pause
 * keeps the place: resuming starts again at the sentence that was being read.
 */
import { splitLanguages, type SpeechLang } from "./tts";

export type DeviceRun = { text: string; lang: SpeechLang };
export type DeviceSentence = { text: string; runs: DeviceRun[] };

export const DEVICE_RATES = [1, 1.25, 1.5, 1.75, 2] as const;

export class DeviceError extends Error {
  constructor(public kind: "unsupported" | "no_arabic" | "empty") {
    super(kind);
  }
}

export function deviceSupported() {
  return (
    typeof window !== "undefined" &&
    typeof window.speechSynthesis !== "undefined" &&
    typeof window.SpeechSynthesisUtterance !== "undefined"
  );
}

/** The lecture, cut into the sentences the screen will follow, each with its voice runs. */
export function deviceScript(text: string): DeviceSentence[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?؟]+[.!?؟]*/g) ?? [clean];
  return sentences
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => ({ text: s, runs: splitLanguages(s) }));
}

export type DeviceVoices = {
  arabic: SpeechSynthesisVoice | null;
  english: SpeechSynthesisVoice | null;
  all: SpeechSynthesisVoice[];
};

const tag = (v: SpeechSynthesisVoice) => (v.lang || "").toLowerCase().replace("_", "-");

/** The Egyptian voice when the phone has one, then any Arabic one; the British voice, then any English. */
export function pickVoices(all: SpeechSynthesisVoice[]): DeviceVoices {
  const arabic =
    all.find((v) => tag(v) === "ar-eg") ??
    all.find((v) => tag(v) === "ar") ??
    all.find((v) => tag(v).startsWith("ar-")) ??
    null;
  const english =
    all.find((v) => tag(v) === "en-gb") ??
    all.find((v) => tag(v).startsWith("en-gb")) ??
    all.find((v) => tag(v) === "en") ??
    all.find((v) => tag(v).startsWith("en-")) ??
    null;
  return { arabic, english, all };
}

export function deviceVoices(): DeviceVoices {
  if (!deviceSupported()) return { arabic: null, english: null, all: [] };
  try {
    return pickVoices(window.speechSynthesis.getVoices());
  } catch {
    return { arabic: null, english: null, all: [] };
  }
}

/* ------------------------------------------------------------------ playback */

export type DeviceStatus = "idle" | "speaking" | "paused";
export type DeviceState = { status: DeviceStatus; index: number; total: number; rate: number };

const RATE_KEY = "doctor.deviceRate";

function readRate() {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(RATE_KEY);
    const n = raw ? Number(raw) : 1;
    return DEVICE_RATES.includes(n as (typeof DEVICE_RATES)[number]) ? n : 1;
  } catch {
    return 1;
  }
}

let state: DeviceState = { status: "idle", index: 0, total: 0, rate: readRate() };
const listeners = new Set<() => void>();

function set(patch: Partial<DeviceState>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}

export const deviceStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  get: (): DeviceState => state,
};

let script: DeviceSentence[] = [];
let stopped = true;
let running: Promise<void> | null = null;

export function deviceSetRate(rate: number) {
  const next = DEVICE_RATES.includes(rate as (typeof DEVICE_RATES)[number]) ? rate : 1;
  try {
    window.localStorage.setItem(RATE_KEY, String(next));
  } catch {
    /* private mode */
  }
  set({ rate: next });
}

/** Stops for good and forgets the place. */
export function deviceStop() {
  stopped = true;
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* nothing was speaking */
  }
  set({ status: "idle", index: 0, total: 0 });
}

/** Holds the voice between two sentences; `deviceResume` starts again at that sentence. */
export function devicePause() {
  if (state.status !== "speaking") return;
  stopped = true;
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* nothing was speaking */
  }
  set({ status: "paused" });
}

export function deviceResume() {
  if (state.status !== "paused") return;
  void run(state.index);
}

/** Reads the lecture from the start. Throws when the phone cannot say the words. */
export function deviceStart(sentences: DeviceSentence[]): Promise<void> {
  if (!deviceSupported()) return Promise.reject(new DeviceError("unsupported"));
  if (!sentences.length) return Promise.reject(new DeviceError("empty"));
  script = sentences;
  return run(0);
}

function speakOne(run: DeviceRun, voices: DeviceVoices, rate: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const voice = run.lang === "en" ? voices.english : voices.arabic;
    if (!voice) {
      reject(new DeviceError(run.lang === "en" ? "unsupported" : "no_arabic"));
      return;
    }
    const u = new SpeechSynthesisUtterance(run.text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate;
    u.onend = () => resolve();
    // A device that refuses one run should not kill the whole lecture.
    u.onerror = () => resolve();
    try {
      window.speechSynthesis.speak(u);
    } catch (e) {
      reject(new DeviceError("unsupported"));
      void e;
    }
  });
}

async function run(from: number): Promise<void> {
  stopped = false;
  const voices = deviceVoices();
  const rate = state.rate;
  set({ status: "speaking", index: from, total: script.length });
  running = (async () => {
    for (let i = from; i < script.length; i++) {
      if (stopped) return;
      set({ index: i });
      for (const piece of script[i]!.runs) {
        if (stopped) return;
        await speakOne(piece, voices, rate);
      }
    }
    if (!stopped) set({ status: "idle", index: 0, total: script.length });
  })();
  try {
    await running;
  } catch (e) {
    stopped = true;
    set({ status: "idle", index: 0 });
    throw e;
  } finally {
    running = null;
  }
}

/** True when the phone has an Arabic voice at all, so the card can say so before it starts. */
export function deviceHasArabic() {
  return Boolean(deviceVoices().arabic);
}

/**
 * Chrome fills its voice list a moment after the page loads, and an empty list at that moment
 * does not mean the phone has no voices. This waits for it, then answers with what is there.
 */
export function waitForVoices(timeoutMs = 1500): Promise<DeviceVoices> {
  const first = deviceVoices();
  if (first.all.length || !deviceSupported()) return Promise.resolve(first);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.speechSynthesis.removeEventListener?.("voiceschanged", finish);
      resolve(deviceVoices());
    };
    window.speechSynthesis.addEventListener?.("voiceschanged", finish);
    setTimeout(finish, timeoutMs);
  });
}
