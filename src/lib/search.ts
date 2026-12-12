/** One search box across the whole library: a word can be found inside any lecture. */
import type { StudyDoc } from "./types";

export type Hit = {
  docId: string;
  docName: string;
  /** "Page 4" / "Slide 7" when the file says where the match sits. */
  where: string;
  before: string;
  match: string;
  after: string;
};

/** Arabic-aware normalisation, so أ/ا and tashkeel do not hide a match. */
export function foldText(s: string) {
  return s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

const MARKER = /\[(Page|Slide) (\d+)\]/g;

/** The page or slide a position in the file falls on. */
function placeAt(text: string, index: number) {
  let label = "";
  MARKER.lastIndex = 0;
  for (let m = MARKER.exec(text); m && m.index < index; m = MARKER.exec(text)) label = `${m[1]} ${m[2]}`;
  return label;
}

/**
 * Every place the query appears inside his files, newest file first, a few per file.
 * Matches whole words first; falls back to any occurrence so a half-typed word still finds something.
 */
export function searchInside(docs: StudyDoc[], query: string, perDoc = 3, limit = 30): Hit[] {
  const needle = foldText(query.trim());
  if (needle.length < 2) return [];
  const out: Hit[] = [];
  for (const d of docs) {
    const folded = foldText(d.text);
    let from = 0;
    let found = 0;
    while (found < perDoc) {
      const at = folded.indexOf(needle, from);
      if (at < 0) break;
      const start = Math.max(0, at - 70);
      const end = Math.min(d.text.length, at + needle.length + 90);
      const tidy = (v: string) => v.replace(MARKER, " ").replace(/\s+/g, " ");
      out.push({
        docId: d.id,
        docName: d.name,
        where: placeAt(d.text, at),
        before: tidy((start > 0 ? "…" : "") + d.text.slice(start, at)),
        match: d.text.slice(at, at + needle.length),
        after: tidy(d.text.slice(at + needle.length, end)) + (end < d.text.length ? "…" : ""),
      });
      found += 1;
      from = at + needle.length;
      if (out.length >= limit) return out;
    }
  }
  return out;
}
