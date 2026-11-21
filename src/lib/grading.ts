import type { Question } from "./types";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u064B-\u0652]/g, "") // Arabic diacritics
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Returns true/false when the answer can be graded automatically, null when the student must self-mark. */
export function autoGrade(q: Question, given: string): boolean | null {
  if (q.type === "mcq" || q.type === "tf") return given === q.answer;
  const a = norm(given);
  const b = norm(q.answer);
  if (!a) return false;
  if (a === b) return true;
  if (q.type === "blank") {
    const alts = q.answer.split(/[\/|,]| or | أو /).map(norm).filter(Boolean);
    if (alts.includes(a)) return true;
    return null;
  }
  return null;
}

export function score(results: (boolean | undefined)[], total: number) {
  const right = results.filter(Boolean).length;
  return { right, total, ratio: total ? right / total : 0 };
}
