import { db } from "./db";
import type {
  AskMessage,
  ChatMessage,
  Deck,
  ExamDraft,
  ExamResult,
  Mistake,
  Note,
  QuestionSet,
  SimilarResult,
  StudyDoc,
  StudyPlan,
} from "./types";

/** Marker written into every backup so a foreign zip is refused. */
export const BACKUP_APP = "the-doctor";
/** Bumped only when the shape of the file changes; readers accept anything up to this. */
export const BACKUP_VERSION = 1;

const FILE_DIR = "files/";
const MEDIA_DIR = "media/";
const MANIFEST = "backup.json";

const STORES = [
  "docs",
  "messages",
  "notes",
  "sets",
  "similar",
  "plans",
  "decks",
  "exams",
  "mistakes",
  "ask",
  "drafts",
] as const;

export type BackupCounts = {
  docs: number;
  notes: number;
  subjects: number;
  sets: number;
  decks: number;
  plans: number;
  exams: number;
  mistakes: number;
  ask: number;
  bytes: number;
};

export type BackupManifest = {
  app: string;
  version: number;
  createdAt: number;
  counts: BackupCounts;
  /** Device preferences plus the subject list; the Gemini key is deliberately never written into a backup. */
  settings: { lang?: string; dark?: boolean; subjects?: string[] };
  stores: {
    docs: (Omit<StudyDoc, "blob"> & { file?: string })[];
    messages: (Omit<ChatMessage, "media"> & { media?: { kind: "image" | "audio"; mime: string; file: string } })[];
    notes: Note[];
    sets: QuestionSet[];
    similar: SimilarResult[];
    plans: StudyPlan[];
    decks: Deck[];
    exams: ExamResult[];
    mistakes: Mistake[];
    ask: AskMessage[];
    drafts: ExamDraft[];
  };
};

export type BackupProblem = "not_zip" | "not_backup" | "too_new" | "broken" | "empty";

export class BackupError extends Error {
  kind: BackupProblem;
  constructor(kind: BackupProblem) {
    super(kind);
    this.kind = kind;
  }
}

export type ParsedBackup = { manifest: BackupManifest; zip: import("jszip") };

const SUBJECTS_KEY = "doctor.subjects";

/** Subject names live in localStorage next to the documents, so an empty subject survives too. */
function readSavedSubjects(): string[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SUBJECTS_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((name): name is string => typeof name === "string") : [];
  } catch {
    return [];
  }
}

const emptyCounts = (): BackupCounts => ({
  docs: 0,
  notes: 0,
  subjects: 0,
  sets: 0,
  decks: 0,
  plans: 0,
  exams: 0,
  mistakes: 0,
  ask: 0,
  bytes: 0,
});

/** `the-doctor-backup-2026-12-08-0654.zip`, local time, so two backups never overwrite each other. */
export function backupName(at = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `the-doctor-backup-${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}.zip`;
}

/** Reads the whole device store into one zip file: a manifest plus every file's original bytes. */
export async function buildBackup(): Promise<File> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  const d = await db();
  const [docs, messages, notes, sets, similar, plans, decks, exams, mistakes, ask, drafts] = await Promise.all([
    d.getAll("docs"),
    d.getAll("messages"),
    d.getAll("notes"),
    d.getAll("sets"),
    d.getAll("similar"),
    d.getAll("plans"),
    d.getAll("decks"),
    d.getAll("exams"),
    d.getAll("mistakes"),
    d.getAll("ask"),
    d.getAll("drafts"),
  ]);

  let bytes = 0;

  const cleanDocs = docs.map((doc) => {
    const { blob, ...rest } = doc;
    if (blob && blob.size > 0) {
      const path = `${FILE_DIR}${doc.id}`;
      zip.file(path, blob, { binary: true, compression: "STORE" });
      bytes += blob.size;
      return { ...rest, file: path };
    }
    return { ...rest };
  });

  const cleanMessages = messages.map((m) => {
    const { media, ...rest } = m;
    if (media?.blob && media.blob.size > 0) {
      const path = `${MEDIA_DIR}${m.id}`;
      zip.file(path, media.blob, { binary: true, compression: "STORE" });
      bytes += media.blob.size;
      return { ...rest, media: { kind: media.kind, mime: media.mime, file: path } };
    }
    return { ...rest };
  });

  const savedSubjects = readSavedSubjects();
  const subjects = new Set([
    ...docs.map((doc) => doc.category).filter((c): c is string => !!c),
    ...savedSubjects,
  ]);
  const counts: BackupCounts = {
    docs: docs.length,
    notes: notes.length,
    subjects: subjects.size,
    sets: sets.length,
    decks: decks.length,
    plans: plans.length,
    exams: exams.length,
    mistakes: mistakes.length,
    ask: ask.length,
    bytes,
  };

  const lang = window.localStorage.getItem("doctor.lang");
  const dark = window.localStorage.getItem("doctor.dark");

  const manifest: BackupManifest = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    createdAt: Date.now(),
    counts,
    settings: {
      ...(lang === "ar" || lang === "en" ? { lang } : {}),
      ...(dark === "1" || dark === "0" ? { dark: dark === "1" } : {}),
      subjects: savedSubjects,
    },
    stores: {
      docs: cleanDocs,
      messages: cleanMessages,
      notes,
      sets,
      similar,
      plans,
      decks,
      exams,
      mistakes,
      ask,
      drafts,
    },
  };

  zip.file(MANIFEST, JSON.stringify(manifest));
  const blob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
    mimeType: "application/zip",
  });
  return new File([blob], backupName(), { type: "application/zip" });
}

/** Hands the file to the phone's share sheet; falls back to a plain download. */
export async function shareBackup(file: File): Promise<"shared" | "downloaded" | "cancelled"> {
  const nav = navigator as Navigator & { canShare?: (data?: ShareData) => boolean };
  if (typeof nav.share === "function" && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: file.name });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      // Anything else (share refused, activation expired) drops to a normal download.
    }
  }
  downloadFile(file, file.name);
  return "downloaded";
}

function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Opens a backup file and checks it before anything on the device is touched. */
export async function readBackup(file: File): Promise<ParsedBackup> {
  const JSZip = (await import("jszip")).default;
  let zip: import("jszip");
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new BackupError("not_zip");
  }
  const entry = zip.file(MANIFEST);
  if (!entry) throw new BackupError("not_backup");
  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(await entry.async("string")) as BackupManifest;
  } catch {
    throw new BackupError("broken");
  }
  if (!manifest || manifest.app !== BACKUP_APP) throw new BackupError("not_backup");
  if (typeof manifest.version !== "number" || manifest.version > BACKUP_VERSION) throw new BackupError("too_new");
  const stores = manifest.stores;
  if (!stores || !Array.isArray(stores.docs) || !Array.isArray(stores.notes)) throw new BackupError("broken");
  return { manifest, zip };
}

export type RestoreMode = "merge" | "replace";

/**
 * Puts a checked backup back into the device store.
 * merge keeps everything already there and overwrites only matching ids; replace clears first.
 */
export async function restoreBackup(parsed: ParsedBackup, mode: RestoreMode): Promise<BackupCounts> {
  const { manifest, zip } = parsed;
  const stores = manifest.stores;

  const readBytes = async (path?: string) => {
    if (!path) return undefined;
    const entry = zip.file(path);
    if (!entry) return undefined;
    return entry.async("arraybuffer");
  };

  const docs: StudyDoc[] = [];
  for (const doc of stores.docs) {
    const { file, ...rest } = doc;
    const bytes = await readBytes(file);
    docs.push({
      ...(rest as Omit<StudyDoc, "blob">),
      ...(bytes ? { blob: new Blob([bytes], { type: doc.mime || "application/octet-stream" }) } : {}),
    });
  }

  const messages: ChatMessage[] = [];
  for (const message of stores.messages ?? []) {
    const { media, ...rest } = message;
    if (media?.file) {
      const bytes = await readBytes(media.file);
      messages.push({
        ...(rest as Omit<ChatMessage, "media">),
        ...(bytes ? { media: { kind: media.kind, mime: media.mime, blob: new Blob([bytes], { type: media.mime }) } } : {}),
      });
    } else {
      messages.push(rest as ChatMessage);
    }
  }

  const d = await db();
  const tx = d.transaction(STORES, "readwrite");
  if (mode === "replace") {
    await tx.objectStore("docs").clear();
    await tx.objectStore("messages").clear();
    await tx.objectStore("notes").clear();
    await tx.objectStore("sets").clear();
    await tx.objectStore("similar").clear();
    await tx.objectStore("plans").clear();
    await tx.objectStore("decks").clear();
    await tx.objectStore("exams").clear();
    await tx.objectStore("mistakes").clear();
    await tx.objectStore("ask").clear();
    await tx.objectStore("drafts").clear();
  }
  for (const doc of docs) await tx.objectStore("docs").put(doc);
  for (const message of messages) await tx.objectStore("messages").put(message);
  for (const note of stores.notes ?? []) await tx.objectStore("notes").put(note);
  for (const set of stores.sets ?? []) await tx.objectStore("sets").put(set);
  for (const similar of stores.similar ?? []) await tx.objectStore("similar").put(similar);
  for (const plan of stores.plans ?? []) await tx.objectStore("plans").put(plan);
  for (const deck of stores.decks ?? []) await tx.objectStore("decks").put(deck);
  for (const exam of stores.exams ?? []) await tx.objectStore("exams").put(exam);
  for (const mistake of stores.mistakes ?? []) await tx.objectStore("mistakes").put(mistake);
  for (const message of stores.ask ?? []) await tx.objectStore("ask").put(message);
  for (const draft of stores.drafts ?? []) await tx.objectStore("drafts").put(draft);
  await tx.done;

  // Preferences travel with the backup so a fresh phone comes back in his own language and theme.
  const { lang, dark, subjects: savedSubjects } = manifest.settings ?? {};
  if (lang === "ar" || lang === "en") window.localStorage.setItem("doctor.lang", lang);
  if (typeof dark === "boolean") window.localStorage.setItem("doctor.dark", dark ? "1" : "0");
  if (Array.isArray(savedSubjects)) {
    const incoming = savedSubjects.filter((name): name is string => typeof name === "string" && !!name.trim());
    // Merge keeps any subject that exists only on this phone; replace mirrors the backup exactly.
    const next = mode === "merge" ? [...new Set([...readSavedSubjects(), ...incoming])] : incoming;
    window.localStorage.setItem(SUBJECTS_KEY, JSON.stringify(next));
  }

  const subjects = new Set(docs.map((doc) => doc.category).filter((c): c is string => !!c));
  return {
    ...emptyCounts(),
    docs: docs.length,
    notes: (stores.notes ?? []).length,
    subjects: subjects.size,
    sets: (stores.sets ?? []).length,
    decks: (stores.decks ?? []).length,
    plans: (stores.plans ?? []).length,
    exams: (stores.exams ?? []).length,
    mistakes: (stores.mistakes ?? []).length,
    ask: (stores.ask ?? []).length,
    bytes: manifest.counts?.bytes ?? 0,
  };
}

/** A cheap value that changes whenever the device's data changes, so we never re-upload the same set. */
export async function backupFingerprint(): Promise<string> {
  const d = await db();
  const docs = await d.getAll("docs");
  const counts = await Promise.all(
    (["messages", "notes", "sets", "similar", "plans", "decks", "exams", "mistakes", "ask", "drafts"] as const).map(
      async (store) => (await d.getAllKeys(store)).length,
    ),
  );
  const docWeight = docs.reduce((sum, doc) => sum + doc.updatedAt + doc.size, 0);
  return [docs.length, docWeight, readSavedSubjects().length, ...counts].join(":");
}
