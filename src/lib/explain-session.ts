/**
 * What keeps an explanation open while the student moves around the app.
 *
 * The explanation page unmounts whenever he taps another tab, so the open file, his
 * place in the answer, and any answer still being written all have to live outside it.
 * - `lastDocId` remembers the file he was explaining, so the الشرح tab comes back to it.
 * - `scrollFor` / `rememberScroll` keep his place in the answer (sessionStorage: per tab).
 * - `liveRun` holds the answer that is still being written, so it survives the unmount
 *   and the page picks it up again when he comes back.
 */

const LAST_DOC = "doctor.lastDoc";
const SCROLL = "doctor.scroll.";

const storage = () => (typeof window === "undefined" ? null : window.sessionStorage);

export function lastDocId(): string | null {
  try {
    return storage()?.getItem(LAST_DOC) ?? null;
  } catch {
    return null;
  }
}

export function rememberDoc(docId: string) {
  try {
    storage()?.setItem(LAST_DOC, docId);
  } catch {
    /* private mode */
  }
}

export function scrollFor(docId: string): number {
  try {
    const raw = storage()?.getItem(SCROLL + docId);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function rememberScroll(docId: string, y: number) {
  try {
    storage()?.setItem(SCROLL + docId, String(Math.max(0, Math.round(y))));
  } catch {
    /* private mode */
  }
}

export type Visit = { id: string; name: string; at: number; pct: number };

const VISITS = "doctor.visits";

/** The lectures he has opened, newest first, so the explain page can offer to carry on. */
export function recentDocs(limit = 4): Visit[] {
  try {
    const raw = storage()?.getItem(VISITS);
    const list = raw ? (JSON.parse(raw) as Visit[]) : [];
    return Array.isArray(list) ? list.filter((v) => v && typeof v.id === "string").slice(0, limit) : [];
  } catch {
    return [];
  }
}

/** Records that he is reading this lecture, and how far down the answer he is. */
export function rememberVisit(visit: Visit) {
  try {
    const rest = recentDocs(20).filter((v) => v.id !== visit.id);
    storage()?.setItem(VISITS, JSON.stringify([visit, ...rest].slice(0, 8)));
  } catch {
    /* private mode */
  }
}

export type LiveRun = { docId: string; text: string };

let run: LiveRun | null = null;
let finished = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

/** The answer being written right now, for any page that wants to show it. */
export const liveRun = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  get: (): LiveRun | null => run,
  finishedCount: () => finished,
  start(docId: string) {
    run = { docId, text: "" };
    emit();
  },
  update(docId: string, text: string) {
    if (run?.docId !== docId) return;
    run = { docId, text };
    emit();
  },
  /** Called when the answer is saved (or failed), whether or not the page is still open. */
  end(docId: string) {
    if (run?.docId !== docId) return;
    run = null;
    finished += 1;
    emit();
  },
};
