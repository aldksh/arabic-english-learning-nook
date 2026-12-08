/**
 * "Listen to the lecture": turns one study file into a spoken walkthrough in Egyptian
 * Arabic, with the scientific terms kept in English and the slide or page number said
 * out loud as it goes.
 *
 * The script is written once and kept in the app's database, so the same walkthrough is
 * what plays every time; the audio itself is cached by the speech layer, so a second
 * listen works with no connection at all.
 */
import { db } from "./db";
import { docContext, generate } from "./gemini";
import type { StudyDoc } from "./types";

/** How much of the file goes to the model. Long lectures are prioritised, not read whole. */
const MAX_CHARS = 60_000;
/** Keeps one walkthrough around 8 to 11 minutes of speech. */
const TARGET_WORDS = "900 to 1300";

export type LectureScript = { id: string; sig: string; script: string; at: number };

/** A file whose text changed gets a fresh walkthrough. */
export const lectureSignature = (doc: StudyDoc) => `${doc.updatedAt}:${doc.text.length}`;

function prompt(doc: StudyDoc) {
  return `The student is a veterinary medicine student in Egypt. He is going to listen to this, not read it: he will be walking, on the bus, or away from his desk, holding only his phone.

Write the spoken walkthrough of this lecture, in Egyptian colloquial Arabic (عامية مصرية), the way an Egyptian doctor explains a lecture to his student. Keep every scientific and medical term in English exactly as it appears in the file.

Rules:
- Open with one sentence saying what this lecture is about.
- Follow the lecture in order. Each time you move to a new part, say where you are out loud: «في السلايد ٥» or «في صفحة ٧», matching the [Page n] or [Slide n] markers in the file.
- Explain the idea, do not just read it out: say why it matters, when it happens, what makes it different, and give one short example where it helps.
- Give extra weight to what the file marks as the professor's emphasis, and to anything that repeats.
- Plain running speech only: no headings, no bullet points, no stars, no markdown, no brackets, no emoji. It has to sound right when read aloud.
- Close with the three things he must remember.
- Length: ${TARGET_WORDS} words. If the file is too long for that, cover the most exam-likely parts and say plainly that the rest is in the file.

${docContext(doc.name, doc.text.slice(0, MAX_CHARS))}`;
}

/** Removes anything that would be read out as noise. */
function clean(script: string) {
  return script
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s*#{1,6}\s*/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/[*_`#]/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/⟦|⟧/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function cachedLecture(doc: StudyDoc): Promise<string | null> {
  try {
    const row = (await (await db()).get("lecture", doc.id)) as LectureScript | undefined;
    if (!row) return null;
    return row.sig === lectureSignature(doc) ? row.script : null;
  } catch {
    return null;
  }
}

/** The walkthrough for this file, written now if it is not already saved. */
export async function lectureScript(doc: StudyDoc): Promise<string> {
  const hit = await cachedLecture(doc);
  if (hit) return hit;
  const raw = await generate({
    temperature: 0.7,
    contents: [{ role: "user", parts: [{ text: prompt(doc) }] }],
  });
  const script = clean(raw);
  if (script.length < 200) throw new Error("empty_script");
  try {
    await (await db()).put("lecture", { id: doc.id, sig: lectureSignature(doc), script, at: Date.now() } satisfies LectureScript);
  } catch {
    /* playing it now matters more than saving it */
  }
  return script;
}
