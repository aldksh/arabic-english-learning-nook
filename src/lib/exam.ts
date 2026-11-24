import { autoGrade } from "./grading";
import type { ExamResult, Mistake, Question } from "./types";

export const EXAM_MINUTES = [5, 10, 15, 20, 30, 45, 60];

/** About one minute per question, rounded up to the nearest offered option. */
export function suggestMinutes(count: number) {
  return EXAM_MINUTES.find((m) => m >= count) ?? EXAM_MINUTES[EXAM_MINUTES.length - 1]!;
}

export function gradeExam(questions: Question[], answers: string[]) {
  return questions.map((q, i) => autoGrade(q, answers[i] ?? ""));
}

export function examScore(marks: (boolean | null)[]) {
  return marks.length ? marks.filter((m) => m === true).length / marks.length : 0;
}

export type TopicStat = { topic: string; right: number; total: number; ratio: number; weak: boolean };

/** Right/total per topic, weakest first. A topic under 60% is weak. */
export function topicBreakdown(marks: (boolean | null)[], topics: string[] | undefined, fallback: string): TopicStat[] {
  const map = new Map<string, { right: number; total: number }>();
  marks.forEach((m, i) => {
    const topic = topics?.[i]?.trim() || fallback;
    const s = map.get(topic) ?? { right: 0, total: 0 };
    s.total += 1;
    if (m === true) s.right += 1;
    map.set(topic, s);
  });
  return [...map.entries()]
    .map(([topic, s]) => ({ topic, ...s, ratio: s.right / s.total, weak: s.right / s.total < 0.6 }))
    .sort((a, b) => a.ratio - b.ratio || b.total - a.total);
}

/** Stable id so the same question never appears twice in the mistakes bank. */
export function mistakeId(setId: string, q: Question) {
  let h = 0;
  const s = `${setId}|${q.question}`;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return `m_${(h >>> 0).toString(36)}`;
}

/** Wrong answers of an exam, ready to save into the mistakes bank (keeps the count of earlier misses). */
export function mistakesFrom(r: ExamResult, existing: Map<string, Mistake>, now: number): Mistake[] {
  const out: Mistake[] = [];
  r.marks.forEach((m, i) => {
    if (m !== false) return;
    const q = r.questions[i]!;
    const id = mistakeId(r.setId, q);
    const prev = existing.get(id);
    const topic = r.topics?.[i] || prev?.topic;
    const explanation = r.feedback?.[i] || prev?.explanation;
    out.push({
      id,
      question: q,
      given: r.answers[i] ?? "",
      setId: r.setId,
      setTitle: r.title,
      ...(topic ? { topic } : {}),
      ...(explanation ? { explanation } : {}),
      times: prev ? (prev.lastExam === r.id ? prev.times : prev.times + 1) : 1,
      lastExam: r.id,
      createdAt: prev?.lastExam === r.id ? prev.createdAt : now,
    });
  });
  return out;
}

export function formatClock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
