/**
 * Recording a lecture in the hall, and turning it into text later.
 *
 * The hall has no internet, so the recorder never touches the network: the microphone goes
 * straight into MediaRecorder, the audio is kept in parts (five minutes each) so a long lecture
 * survives a reload or a killed tab, and everything lives in IndexedDB. Transcription is a
 * separate step he runs afterwards, one part at a time, when there is a connection.
 */
import { db, uid } from "./db";
import { blobToBase64, generate, GeminiError, STUDY_FORMAT, TUTOR_SYSTEM } from "./gemini";
import type { Recording } from "./types";

/** Five minutes of Opus is about a megabyte, well inside what one request may carry. */
export const SEGMENT_MS = 5 * 60 * 1000;

const TRANSCRIBE = `This is a recording of a university lecture, mostly Arabic with English medical terms.
Write out everything that is said, in order, as clean readable text:
- Keep the lecturer's Arabic in Arabic and the English terms in English, exactly as spoken.
- Break it into short paragraphs, one idea each, and put a "## " heading on each big topic he moves to.
- Do not summarise, do not add anything that was not said, and do not comment on the audio.
- If a few seconds are unclear, write [غير واضح] there and carry on.`;

const NOTES = `Turn this lecture transcript into study notes the student can revise from.
- Keep the order of the lecture and everything that was said; drop the repetition and the side talk.
- Open with "## " headings per topic, then numbered "### " stages, then short bullets.
- Keep the English medical terms in ((double brackets)) and add the page-free essentials only.
- Put every definition in ++green++, every warning or common mistake in %%red%%, and one ==highlight== per stage.
- End with a short stage "الأرقام اللي لازم تفتكرها" for every number, dose and classification in the lecture.`;

export async function listRecordings(): Promise<Recording[]> {
  const all = await (await db()).getAll("recordings");
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getRecording(id: string): Promise<Recording | null> {
  return (await (await db()).get("recordings", id)) ?? null;
}

export async function saveRecording(row: Recording): Promise<void> {
  await (await db()).put("recordings", row);
}

export async function deleteRecording(id: string): Promise<void> {
  await (await db()).delete("recordings", id);
}

/** The type the phone can actually record; Safari records mp4, Chrome and Android record webm. */
export function pickMime(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  for (const m of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return "";
}

export type RecorderHandlers = {
  /** A finished part, ready to be kept. */
  onPart: (blob: Blob, partIndex: number) => void;
  /** Every tick, with the seconds recorded so far. */
  onTick: (elapsedSec: number, parts: number) => void;
  onError: (message: string) => void;
};

/**
 * One microphone, cut into parts: each part is a complete file, so a two-hour lecture becomes
 * twenty-four small files that can be transcribed one by one instead of one file nothing can carry.
 */
export class LectureRecorder {
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private rotate: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  private carried = 0;
  private parts = 0;
  private mime = "";
  private stopped = true;
  paused = false;

  constructor(private handlers: RecorderHandlers) {}

  get recording() {
    return this.rec?.state === "recording";
  }

  get seconds() {
    return this.carried + (this.paused || this.stopped ? 0 : (Date.now() - this.startedAt) / 1000);
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
    this.mime = pickMime();
    this.stopped = false;
    this.carried = 0;
    this.parts = 0;
    this.cut();
    this.timer = setInterval(() => this.handlers.onTick(this.seconds, this.parts), 1000);
    this.handlers.onTick(0, 0);
  }

  private cut() {
    if (!this.stream) return;
    this.chunks = [];
    const rec = this.mime ? new MediaRecorder(this.stream, { mimeType: this.mime }) : new MediaRecorder(this.stream);
    rec.ondataavailable = (e) => {
      if (e.data.size) this.chunks.push(e.data);
    };
    rec.onerror = () => this.handlers.onError("recorder");
    rec.onstop = () => {
      if (!this.chunks.length) return;
      const blob = new Blob(this.chunks, { type: this.mime || this.chunks[0]!.type || "audio/webm" });
      this.chunks = [];
      this.parts += 1;
      this.handlers.onPart(blob, this.parts);
    };
    rec.start();
    this.rec = rec;
    this.startedAt = Date.now();
    this.rotate = setTimeout(() => {
      this.carried = this.seconds;
      this.rec?.stop();
      this.cut();
    }, SEGMENT_MS);
  }

  pause() {
    if (this.rec?.state === "recording") {
      this.rec.pause();
      this.paused = true;
      this.carried = this.seconds;
    }
  }

  resume() {
    if (this.rec?.state === "paused") {
      this.rec.resume();
      this.paused = false;
      this.startedAt = Date.now();
    }
  }

  /** Stops the microphone, hands over the last part, and releases everything. */
  async stop(): Promise<number> {
    const total = Math.round(this.seconds);
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    if (this.rotate) clearTimeout(this.rotate);
    this.timer = null;
    this.rotate = null;
    await new Promise<void>((resolve) => {
      const rec = this.rec;
      if (!rec || rec.state === "inactive") return resolve();
      rec.addEventListener("stop", () => resolve(), { once: true });
      try {
        rec.stop();
      } catch {
        resolve();
      }
    });
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.rec = null;
    this.paused = false;
    return total;
  }
}

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(rest)}` : `${m}:${two(rest)}`;
}

export type TranscribeProgress = (done: number, total: number) => void;

/**
 * Transcribes every part, then writes the notes from the whole transcript.
 * Needs a connection and his own Gemini key; nothing here runs offline.
 */
export async function transcribeRecording(row: Recording, onProgress: TranscribeProgress = () => {}): Promise<Recording> {
  const total = row.segments.length;
  const pieces: string[] = [];
  for (let i = 0; i < total; i += 1) {
    onProgress(i, total);
    const blob = row.segments[i]!;
    const data = await blobToBase64(blob);
    const text = await generate({
      temperature: 0.1,
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: blob.type || row.mime || "audio/webm", data } }, { text: TRANSCRIBE }] }],
    });
    if (!text.trim()) throw new GeminiError("parse");
    pieces.push(text.trim());
  }
  onProgress(total, total);
  const transcript = pieces.join("\n\n");
  const notes = await generate({
    system: TUTOR_SYSTEM,
    temperature: 0.4,
    contents: [{ role: "user", parts: [{ text: `${transcript}\n\n${NOTES}\n${STUDY_FORMAT}` }] }],
  });
  const next: Recording = { ...row, transcript, notes, status: "done" };
  delete next.error;
  return next;
}

/** A name for the recording: the day and the hour he started, so he can tell two lectures apart. */
export function recordingTitle(at: number, lang: "ar" | "en"): string {
  const d = new Date(at);
  const date = d.toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "long" });
  const time = d.toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-GB", { hour: "2-digit", minute: "2-digit" });
  return lang === "ar" ? `محاضرة ${date} · ${time}` : `Lecture ${date} · ${time}`;
}

export const newRecordingId = () => uid();
