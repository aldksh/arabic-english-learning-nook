/**
 * One page per lecture, for the last few minutes before an exam: the core of it, the numbers
 * and definitions worth remembering, and the traps. Written once and saved with the file, so
 * opening it again costs nothing.
 */
import { db } from "./db";
import { docContext, generate, GeminiError, STUDY_FORMAT, TUTOR_SYSTEM } from "./gemini";
import type { StudyDoc } from "./types";

export type LectureSummary = { id: string; docId: string; text: string; at: number };

const ONE_PAGE = `Write a ONE-PAGE revision sheet for this lecture, the kind he can read in four or five minutes before the exam.
- Cover the whole lecture, not a part of it: the core of each topic in one line, then only what is worth memorising.
- Keep the shape of the notes: "## " title, numbered "### " stages, short bullets, English terms in ((double brackets)), the page each point came from, one ==highlight== per stage.
- Mark a definition or a term he must memorise with ++green++, and a trap, a common mistake or a danger sign with %%red%%.
- Include a short "الأرقام اللي لازم تفتكرها" stage listing every number, dose, percentage, classification and count that appears in the file, with the page for each.
- Include a short "الفخاخ" stage: the points students usually mix up or forget, each with the reason it catches people.
- Nothing else: no long explanations, no repetition, no filler. One page.`;

/** The saved sheet for a lecture, or null when it was never made. */
export async function getSummary(docId: string): Promise<LectureSummary | null> {
  try {
    const row = (await (await db()).get("summary", docId)) as LectureSummary | undefined;
    return row ?? null;
  } catch {
    return null;
  }
}

export async function saveSummary(row: LectureSummary) {
  await (await db()).put("summary", row);
}

export async function deleteSummary(docId: string) {
  await (await db()).delete("summary", docId);
}

/** Writes the sheet and saves it against the file. */
export async function makeSummary(doc: StudyDoc): Promise<LectureSummary> {
  const text = await generate({
    system: TUTOR_SYSTEM,
    temperature: 0.4,
    contents: [{ role: "user", parts: [{ text: `${docContext(doc.name, doc.text)}\n\n${ONE_PAGE}\n${STUDY_FORMAT}` }] }],
  });
  if (!text.trim()) throw new GeminiError("parse");
  const row: LectureSummary = { id: doc.id, docId: doc.id, text, at: Date.now() };
  await saveSummary(row);
  return row;
}
