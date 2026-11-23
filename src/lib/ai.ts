import { docContext, generate, generateJson, GeminiError, STUDY_FORMAT } from "./gemini";
import { stripMarks } from "./emphasis";
import type { Difficulty, Question, QuestionType, StudyDoc } from "./types";

const QUESTION_SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      type: { type: "STRING", enum: ["mcq", "tf", "short", "blank"] },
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
    const type: QuestionType = (["mcq", "tf", "short", "blank"] as const).includes(q.type as QuestionType)
      ? (q.type as QuestionType)
      : "short";
    let options = Array.isArray(q.options) ? q.options.filter((o) => typeof o === "string" && o.trim()) : undefined;
    if (type === "tf") options = ["True", "False"];
    if (type === "mcq" && (!options || options.length < 2)) continue;
    if (type === "mcq" && options && !options.includes(q.answer)) {
      const hit = options.find((o) => o.trim().toLowerCase() === q.answer!.trim().toLowerCase());
      if (hit) q.answer = hit;
      else continue;
    }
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

export async function generateQuestions(doc: StudyDoc, types: QuestionType[], count: number, difficulty: Difficulty) {
  const raw = await generateJson<unknown>({
    system:
      "You are an expert university examiner. Write exam questions ONLY from the given study file. Write the questions in the same language as the file.",
    json: { schema: QUESTION_SCHEMA },
    temperature: 0.7,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `${docContext(doc.name, doc.text)}

Write exactly ${count} ${difficulty} questions covering the whole file evenly.
Allowed types: ${types.join(", ")} (mix them fairly).
${TYPE_RULES}
Return a JSON array only.`,
          },
        ],
      },
    ],
  });
  return cleanQuestions(raw);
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
