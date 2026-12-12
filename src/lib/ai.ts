import { docContext, EMPHASIS_NOTE, generate, generateJson, GeminiError, STUDY_FORMAT } from "./gemini";
import { stripMarks } from "./emphasis";
import type { Difficulty, Question, QuestionType, StudyDoc } from "./types";

// ---------- Subjects ----------
/** Character budget for one subject's files, about what a single lecture may use. */
export const SUBJECT_CHARS = 500_000;

export type Subject = { name: string; docs: StudyDoc[] };

/** Groups the library by the subject each file is filed under, in the library's own order. */
export function subjectsOf(docs: StudyDoc[]): Subject[] {
  const map = new Map<string, StudyDoc[]>();
  for (const d of docs) {
    const name = d.category?.trim();
    if (!name) continue;
    map.set(name, [...(map.get(name) ?? []), d]);
  }
  return [...map.entries()]
    .map(([name, list]) => ({ name, docs: [...list].sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The text sent to the model for a whole subject, with each file marked so answers can be traced. */
export function subjectContext(subject: Subject, budget = SUBJECT_CHARS) {
  const per = Math.floor(budget / Math.max(1, subject.docs.length));
  const parts = subject.docs.map((d, i) => `----- FILE ${i + 1}: ${d.name} -----\n${d.text.slice(0, per)}`);
  return `SUBJECT: ${subject.name} — ${subject.docs.length} ${subject.docs.length === 1 ? "file" : "files"}\n${parts.join("\n\n")}`;
}

const QUESTION_SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      type: { type: "STRING", enum: ["mcq", "tf", "short", "essay", "blank"] },
      question: { type: "STRING" },
      options: { type: "ARRAY", items: { type: "STRING" } },
      answer: { type: "STRING" },
      explanation: { type: "STRING" },
    },
    required: ["type", "question", "answer"],
  },
};

const TYPE_RULES = `Question type rules:
- "mcq": exactly 4 options in "options"; "answer" must be the exact text of the correct option.
- "tf": a statement; "options" = ["True","False"]; "answer" is "True" or "False".
- "short": a question needing a 1–3 sentence answer; "answer" is the model answer.
- "essay": an open-ended explain, discuss or compare question requiring several paragraphs; "answer" is a structured model essay grounded in the file. Do not include options for "essay" or "short".
- "blank": a sentence with "_____" marking the missing word(s); "answer" is the missing word(s).
Every question has a one-sentence "explanation" of why the answer is correct.`;

export function cleanQuestions(raw: unknown): Question[] {
  if (!Array.isArray(raw)) throw new GeminiError("parse");
  const out: Question[] = [];
  for (const q of raw as Partial<Question>[]) {
    if (!q || typeof q.question !== "string" || typeof q.answer !== "string") continue;
    q.question = stripMarks(q.question);
    q.answer = stripMarks(q.answer);
    if (Array.isArray(q.options)) q.options = q.options.map((o) => (typeof o === "string" ? stripMarks(o) : o));
    if (typeof q.explanation === "string") q.explanation = stripMarks(q.explanation);
    const type: QuestionType = (["mcq", "tf", "short", "essay", "blank"] as const).includes(q.type as QuestionType)
      ? (q.type as QuestionType)
      : "short";
    let options = Array.isArray(q.options) ? q.options.filter((o) => typeof o === "string" && o.trim()) : undefined;
    if (type === "tf") options = ["True", "False"];
    if (type === "mcq" && (!options || options.length < 2)) continue;
    if (type === "mcq" && options && !options.includes(q.answer)) {
      const answer = q.answer.trim().toLowerCase();
      const hit = options.find((o) => o.trim().toLowerCase() === answer);
      if (hit) q.answer = hit;
      else continue;
    }
    if (!q.question.trim() || !q.answer.trim()) continue;
    out.push({
      type,
      question: q.question.trim(),
      ...((type === "mcq" || type === "tf") && options ? { options } : {}),
      answer: type === "tf" ? (/^t|صح/i.test(q.answer) ? "True" : "False") : q.answer.trim(),
      ...(q.explanation ? { explanation: q.explanation } : {}),
    });
  }
  if (!out.length) throw new GeminiError("parse");
  return out;
}

/** One lecture, or every file of a subject at once. */
export async function generateQuestions(doc: StudyDoc | StudyDoc[], types: QuestionType[], count: number, difficulty: Difficulty) {
  const material = Array.isArray(doc) ? subjectContext({ name: doc[0]?.category?.trim() || "", docs: doc }) : docContext(doc.name, doc.text);
  const selected = [...new Set(types)];
  if (!selected.length || !Number.isInteger(count) || count < selected.length) throw new GeminiError("bad_request");
  const quotas = selected.map((type, i) => ({ type, count: Math.floor(count / selected.length) + (i < count % selected.length ? 1 : 0) }));
  const questions: Question[] = [];
  const seen = new Set<string>();
  const request = async (needed: typeof quotas) => {
    const raw = await generateJson<unknown>({
    system:
      "You are an expert university examiner. Write exam questions ONLY from the given study file. Write the questions in the same language as the file.",
    json: { schema: {
      ...QUESTION_SCHEMA,
      items: { ...QUESTION_SCHEMA.items, properties: { ...QUESTION_SCHEMA.items.properties, type: { type: "STRING", enum: needed.map(item => item.type) } } },
    } },
    temperature: 0.7,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `${material}

Write exactly ${needed.reduce((sum, item) => sum + item.count, 0)} ${difficulty} questions covering ${Array.isArray(doc) ? "all of these files" : "the whole file"} evenly.
Required counts by type (do not omit or substitute any type): ${needed.map(item => `${item.type}: ${item.count}`).join(", ")}.
Allowed types: ${needed.map(item => item.type).join(", ")} ONLY.
${questions.length ? `Do not repeat these already generated questions:\n${questions.map(q => q.question).join("\n")}` : ""}
${TYPE_RULES}
Return a JSON array only.`,
          },
        ],
      },
    ],
  });
    return cleanQuestions(raw);
  };
  // Repair omitted types rather than silently saving an incomplete, choice-only set.
  for (let attempt = 0; attempt < 3; attempt++) {
    const needed = quotas.map(item => ({ ...item, count: item.count - questions.filter(q => q.type === item.type).length })).filter(item => item.count > 0);
    if (!needed.length) return questions;
    let batch: Question[];
    try {
      batch = await request(needed);
    } catch (error) {
      if (error instanceof GeminiError && error.kind === "parse") continue;
      throw error;
    }
    for (const q of batch) {
      const quota = quotas.find(item => item.type === q.type);
      const key = q.question.trim().toLowerCase();
      if (!quota || seen.has(key) || questions.filter(item => item.type === q.type).length >= quota.count) continue;
      seen.add(key);
      questions.push(q);
    }
  }
  if (questions.length !== count) throw new GeminiError("parse");
  return questions;
}

export async function generateSimilar(refText: string, doc: StudyDoc, count: number) {
  const raw = await generateJson<unknown>({
    system:
      "You are an expert university examiner. You copy the STYLE of sample exam questions, but take every fact ONLY from the lecture provided.",
    json: { schema: QUESTION_SCHEMA },
    temperature: 0.8,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `SAMPLE QUESTIONS (style reference only — do not copy their facts):
----- SAMPLE START -----
${refText.slice(0, 120_000)}
----- SAMPLE END -----

LECTURE (the only source of information):
${docContext(doc.name, doc.text)}

Write exactly ${count} NEW exam questions that match the sample's format, question types, length, wording style, difficulty and language, but whose content comes only from the lecture. Don't repeat the sample questions.
${TYPE_RULES}
Return a JSON array only.`,
          },
        ],
      },
    ],
  });
  return cleanQuestions(raw);
}

export async function generatePlan(docs: StudyDoc[], days: number, lang: "en" | "ar") {
  const perDoc = Math.floor(400_000 / Math.max(1, docs.length));
  const material = docs
    .map((d, i) => `### Lecture ${i + 1}: ${d.name}\n${d.text.slice(0, perDoc)}`)
    .join("\n\n");
  return generate({
    system:
      "You are an expert study coach for university students. You build realistic, motivating revision plans.",
    temperature: 0.6,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `${material}

Create a ${days}-day revision plan for the lectures above.
- Split topics across days by size and difficulty; give each day a heading "Day N — focus".
- For each day list: topics to study (from the lectures), an estimated time, an active-recall task, and 2–3 quick self-test questions.
- Leave the final day for full revision and a mock exam (if ${days} > 1).
- Finish with short exam tips in a "> [!EXAM] ..." callout.
Write in ${lang === "ar" ? "Arabic, keeping scientific terms in English" : "English"}.
${STUDY_FORMAT}`,
          },
        ],
      },
    ],
  });
}

// ---------- Flashcards ----------

export const FLASHCARD_MIN = 15;
export const FLASHCARD_MAX = 30;

const FLASHCARD_SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: { front: { type: "STRING" }, back: { type: "STRING" } },
    required: ["front", "back"],
  },
};

/** Keeps well-formed cards, removes duplicates and caps the deck at 30. */
export function cleanFlashcards(raw: unknown): { front: string; back: string }[] {
  if (!Array.isArray(raw)) throw new GeminiError("parse");
  const seen = new Set<string>();
  const out: { front: string; back: string }[] = [];
  for (const c of raw as { front?: unknown; back?: unknown }[]) {
    if (!c || typeof c.front !== "string" || typeof c.back !== "string") continue;
    const front = stripMarks(c.front).trim();
    const back = stripMarks(c.back).trim();
    const key = front.toLowerCase();
    if (!front || !back || seen.has(key)) continue;
    seen.add(key);
    out.push({ front, back });
    if (out.length >= FLASHCARD_MAX) break;
  }
  if (!out.length) throw new GeminiError("parse");
  return out;
}

export async function generateFlashcards(doc: StudyDoc) {
  const raw = await generateJson<unknown>({
    system:
      "You are an expert university tutor who writes excellent revision flashcards. Use ONLY the given study file. Write the cards in the same language as the file (keep scientific terms in English).",
    json: { schema: FLASHCARD_SCHEMA },
    temperature: 0.5,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `${docContext(doc.name, doc.text)}

Write between ${FLASHCARD_MIN} and ${FLASHCARD_MAX} flashcards covering the most important facts of the whole file (more cards for longer files).
- "front": one clear question or term (max ~20 words).
- "back": a short answer (one sentence or a few words, max ~30 words).
- One fact per card, no duplicates. Prefer points the professor emphasised.
Return a JSON array only.`,
          },
        ],
      },
    ],
  });
  const cards = cleanFlashcards(raw);
  if (cards.length < FLASHCARD_MIN) throw new GeminiError("parse");
  return cards;
}

// ---------- Exam analysis ----------

const ANALYSIS_SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      index: { type: "INTEGER" },
      topic: { type: "STRING" },
      correct: { type: "BOOLEAN" },
      explanation: { type: "STRING" },
    },
    required: ["index", "topic"],
  },
};

export type ExamAnalysis = { topics: string[]; feedback: string[]; marks: (boolean | null)[] };

/** Gives every question a topic, marks free-text answers the app couldn't mark, and explains each wrong answer. */
export async function analyzeExam(questions: Question[], answers: string[], marks: (boolean | null)[]): Promise<ExamAnalysis> {
  const list = questions
    .map((q, i) => {
      const status = marks[i] === true ? "RIGHT" : marks[i] === false ? "WRONG" : "NEEDS MARKING";
      return `#${i} [${q.type}] ${q.question}${q.options ? `\nOptions: ${q.options.join(" | ")}` : ""}
Correct answer: ${q.answer}
Student answer: ${answers[i]?.trim() || "(no answer)"}
Status: ${status}`;
    })
    .join("\n\n");
  const raw = await generateJson<unknown>({
    system:
      "You are a kind, precise university examiner reviewing a student's exam. Write in the same language as the questions (keep scientific terms in English).",
    json: { schema: ANALYSIS_SCHEMA },
    temperature: 0.3,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `${list}

For EVERY question return an object with:
- "index": the question number.
- "topic": the topic it tests, 1–4 words. Reuse the same topic name for related questions so they can be grouped (aim for 2–6 topics in total).
- "correct": only for "NEEDS MARKING" questions — true if the student's answer means the same as the correct answer, otherwise false.
- "explanation": only for wrong answers (WRONG, or NEEDS MARKING that you mark false) — 1–2 short sentences on why the student's answer is wrong and why the correct answer is right.
Return a JSON array only.`,
          },
        ],
      },
    ],
  });
  if (!Array.isArray(raw)) throw new GeminiError("parse");
  const topics = questions.map(() => "");
  const feedback = questions.map(() => "");
  const out = [...marks];
  for (const r of raw as { index?: unknown; topic?: unknown; correct?: unknown; explanation?: unknown }[]) {
    const i = typeof r?.index === "number" ? r.index : -1;
    if (i < 0 || i >= questions.length) continue;
    if (typeof r.topic === "string") topics[i] = stripMarks(r.topic).trim();
    if (out[i] === null && typeof r.correct === "boolean") out[i] = r.correct;
    if (out[i] === false && typeof r.explanation === "string") feedback[i] = stripMarks(r.explanation).trim();
  }
  return { topics, feedback, marks: out };
}

// ---------- Ask my files ----------

const ASK_SCHEMA = {
  type: "OBJECT",
  properties: {
    found: { type: "BOOLEAN" },
    answer: { type: "STRING" },
    sources: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["found", "answer", "sources"],
};

export type AskAnswer = { found: boolean; answer: string; sources: string[] };

export async function askFiles(
  question: string,
  chunks: { id: string; docName: string; label: string; text: string }[],
  history: { role: "user" | "model"; text: string }[],
  lang: "en" | "ar",
): Promise<AskAnswer> {
  const excerpts = chunks
    .map((c) => `<<${c.id}>> FILE: ${c.docName} | ${c.label}\n${c.text}`)
    .join("\n\n");
  const past = history
    .slice(-6)
    .map((m) => `${m.role === "user" ? "Student" : "You"}: ${m.text.slice(0, 1500)}`)
    .join("\n");
  const raw = await generateJson<Partial<AskAnswer>>({
    system: `You answer a student's question using ONLY the excerpts of their own study files. Never use outside knowledge and never guess.
Reply in the language of the question (${lang === "ar" ? "usually Arabic" : "usually English"}); in Arabic write in Egyptian colloquial Arabic (عامية مصرية), not Modern Standard Arabic, and keep scientific and medical terms in English exactly as they appear in the file.`,
    json: { schema: ASK_SCHEMA },
    temperature: 0.2,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `EXCERPTS (each starts with its id like <<S3>>):
${excerpts}
${EMPHASIS_NOTE}
${past ? `\nEARLIER CONVERSATION (for context only):\n${past}\n` : ""}
QUESTION: ${question}

Rules:
- If the excerpts contain the answer: "found": true, "answer": a clear, well-organised Markdown answer (short sections or bullets, **bold** key terms, wrap the single most important phrase in ==double equals==, professor-emphasised points in !!double exclamation marks!!), "sources": the ids (e.g. "S3") of every excerpt you used.
- If the answer is NOT in the excerpts: "found": false, "answer": one or two sentences saying clearly that your files don't cover this (mention what related topic they do cover, if any), "sources": [].
Return JSON only.`,
          },
        ],
      },
    ],
  });
  if (!raw || typeof raw.answer !== "string") throw new GeminiError("parse");
  const allowed = new Set(chunks.map(c => c.id));
  const sources = Array.isArray(raw.sources) ? raw.sources.filter((s): s is string => typeof s === "string").map(s => s.trim().replace(/^\[|\]$/g, '')).filter(s => allowed.has(s)) : [];
  const found = raw.found === true && sources.length > 0;
  return { found, answer: raw.answer.replace(/[⟦⟧]/g, "").trim(), sources: found ? sources : [] };
}
