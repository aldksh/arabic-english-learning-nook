/**
 * «اشرح»: the whole lecture explained as pairs. Every idea comes as one Arabic sentence and its
 * English equivalent right after it, so the screen shows the Arabic line and the English line
 * together and the voice reads them in that order: Egyptian Arabic, then British English.
 *
 * The pairs are written once per file and kept on the phone, so the second time needs no key.
 */
import { db } from "./db";
import { docContext, generateJson } from "./gemini";
import type { DeviceSentence } from "./device-voice";
import type { StudyDoc } from "./types";

export type Pair = { ar: string; en: string };

/** Long lectures are covered, not read whole: this is what keeps the explanation listenable. */
const MAX_CHARS = 60_000;
/** Enough pairs for a full lecture without turning the card into a wall of text. */
export const MAX_PAIRS = 40;
const TARGET_PAIRS = "24 to 40";

export type ExplainRecord = { id: string; sig: string; pairs: Pair[]; at: number };

const signature = (doc: StudyDoc) => `${doc.updatedAt}:${doc.text.length}`;
const recordId = (doc: StudyDoc) => `${doc.id}:explain`;

const SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: { ar: { type: "STRING" }, en: { type: "STRING" } },
    required: ["ar", "en"],
  },
};

function prompt(doc: StudyDoc) {
  return `The student is a veterinary medicine student in Egypt. He will hear this lecture, not read it.

Explain this lecture as pairs. Every pair is one idea: first the Arabic sentence in Egyptian colloquial Arabic (عامية مصرية) the way an Egyptian doctor explains to his student, with every scientific term kept in English exactly as it appears in the file; then the same idea in plain English, one sentence, the same meaning.

Rules:
- One Arabic sentence and its English equivalent, then the next pair. Never two Arabic sentences in a row, never two English ones.
- Keep the order of the lecture, and say where you are: «في السلايد ٥» / "on slide 5", matching the [Page n] or [Slide n] markers.
- Explain, do not read out: why it matters, when it happens, what makes it different.
- Plain running speech in both languages: no headings, no bullets, no markdown, no emoji, no brackets.
- Give the pairs as JSON: an array of objects with "ar" and "en". Nothing else outside the JSON.
- ${TARGET_PAIRS} pairs, covering the whole lecture.

${docContext(doc.name, doc.text.slice(0, MAX_CHARS))}`;
}

/** Keeps only real pairs, in order, and drops anything the model padded them with. */
export function cleanPairs(raw: unknown): Pair[] {
  if (!Array.isArray(raw)) return [];
  const out: Pair[] = [];
  for (const item of raw) {
    const ar = typeof (item as Pair)?.ar === "string" ? (item as Pair).ar.trim() : "";
    const en = typeof (item as Pair)?.en === "string" ? (item as Pair).en.trim() : "";
    if (!ar || !en) continue;
    out.push({ ar, en });
    if (out.length >= MAX_PAIRS) break;
  }
  return out;
}

export async function cachedExplain(doc: StudyDoc): Promise<Pair[] | null> {
  try {
    const row = (await (await db()).get("lecture", recordId(doc))) as unknown as
      ExplainRecord | undefined;
    if (!row || row.sig !== signature(doc) || !Array.isArray(row.pairs)) return null;
    return row.pairs;
  } catch {
    return null;
  }
}

/** The pairs for this file, written now if they are not already saved. */
export async function explainPairs(doc: StudyDoc): Promise<Pair[]> {
  const hit = await cachedExplain(doc);
  if (hit?.length) return hit;
  const raw = await generateJson<unknown>({
    temperature: 0.6,
    json: { schema: SCHEMA },
    contents: [{ role: "user", parts: [{ text: prompt(doc) }] }],
  });
  const pairs = cleanPairs(raw);
  if (pairs.length < 3) throw new Error("empty_explanation");
  try {
    await (
      await db()
    ).put("lecture", {
      id: recordId(doc),
      sig: signature(doc),
      pairs,
      at: Date.now(),
    } as unknown as { id: string; sig: string; script: string; at: number });
  } catch {
    /* listening now matters more than saving */
  }
  return pairs;
}

/** What the voices read, in order: the Arabic line, then its English line, pair after pair. */
export function pairsSpeech(pairs: Pair[]): DeviceSentence[] {
  return pairs.map((p) => ({
    text: `${p.ar} ${p.en}`,
    runs: [
      { text: p.ar, lang: "ar" as const },
      { text: p.en, lang: "en" as const },
    ],
  }));
}

/** The same pairs as one text, for the Gemini voice and for the downloaded file. */
export function pairsText(pairs: Pair[]): string {
  return pairs.map((p) => `${p.ar}\n${p.en}`).join("\n");
}
