/** "Ask my files": split Library files into page/slide chunks and pick the relevant ones for a question. */
import type { StudyDoc } from "./types";

export type Chunk = { id: string; docId: string; docName: string; label: string; text: string };

/** Character budget of file text sent with one question. */
export const ASK_BUDGET = 240_000;
const SECTION_CHARS = 3_000;

const MARKER = /\[(Page|Slide) (\d+)\]|\[Sheet: ([^\]\n]+)\]/g;

/** Splits on the [Page N] / [Slide N] / [Sheet: X] markers added during extraction; other files get numbered parts. */
export function chunkDoc(doc: StudyDoc): Omit<Chunk, "id">[] {
  const text = doc.text;
  const marks = [...text.matchAll(MARKER)];
  const base = { docId: doc.id, docName: doc.name };
  if (marks.length) {
    return marks
      .map((m, i) => {
        const start = (m.index ?? 0) + m[0].length;
        const end = marks[i + 1]?.index ?? text.length;
        const label = m[3] ? `Sheet ${m[3].trim()}` : `${m[1]} ${m[2]}`;
        return { ...base, label, text: text.slice(start, end).trim() };
      })
      .filter((c) => c.text);
  }
  const out: Omit<Chunk, "id">[] = [];
  const paras = text.split(/\n\s*\n/);
  let buf = "";
  const push = () => {
    if (buf.trim()) out.push({ ...base, label: `Part ${out.length + 1}`, text: buf.trim() });
    buf = "";
  };
  for (const p of paras) {
    if (buf && buf.length + p.length > SECTION_CHARS) push();
    buf += (buf ? "\n\n" : "") + p;
    while (buf.length > SECTION_CHARS * 2) {
      const head = buf.slice(0, SECTION_CHARS);
      buf = buf.slice(SECTION_CHARS);
      out.push({ ...base, label: `Part ${out.length + 1}`, text: head.trim() });
    }
  }
  push();
  return out;
}

export function chunkDocs(docs: StudyDoc[]): Chunk[] {
  return docs.flatMap(chunkDoc).map((c, i) => ({ ...c, id: `S${i + 1}` }));
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[⟦⟧]/g, "");

export function tokens(s: string) {
  return norm(s).match(/[\p{L}\p{N}]{3,}/gu) ?? [];
}

/** Every chunk when they fit the budget; otherwise the best keyword matches (kept in file order). */
export function selectChunks(chunks: Chunk[], question: string, budget = ASK_BUDGET): Chunk[] {
  const total = chunks.reduce((n, c) => n + c.text.length, 0);
  if (total <= budget) return chunks;
  const q = new Set(tokens(question));
  const df = new Map<string, number>();
  const toks = chunks.map((c) => new Set(tokens(c.text)));
  for (const set of toks) for (const w of q) if (set.has(w)) df.set(w, (df.get(w) ?? 0) + 1);
  const scored = chunks.map((c, i) => {
    let s = 0;
    for (const w of q) if (toks[i]!.has(w)) s += Math.log(1 + chunks.length / (df.get(w) ?? 1));
    // the name of a file counts too ("in lecture 3…")
    for (const w of tokens(c.docName)) if (q.has(w)) s += 2;
    return { c, i, s };
  });
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  const picked: typeof scored = [];
  let used = 0;
  for (const x of scored) {
    if (used + x.c.text.length > budget) continue;
    picked.push(x);
    used += x.c.text.length;
  }
  return picked.sort((a, b) => a.i - b.i).map((x) => x.c);
}

/** Groups the cited chunks per file: "Page 2, Page 5". Unknown ids are ignored. */
export function citeSources(ids: string[], chunks: Chunk[]) {
  const byId = new Map(chunks.map((c) => [c.id, c]));
  const out: { docId: string; docName: string; label: string }[] = [];
  for (const id of ids) {
    const c = byId.get(id.trim().replace(/^\[|\]$/g, ""));
    if (!c) continue;
    const prev = out.find((o) => o.docId === c.docId);
    if (!prev) out.push({ docId: c.docId, docName: c.docName, label: c.label });
    else if (!prev.label.split(", ").includes(c.label)) prev.label += `, ${c.label}`;
  }
  return out;
}
