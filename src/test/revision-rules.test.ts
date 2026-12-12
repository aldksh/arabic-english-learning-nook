import { describe, expect, it } from 'vitest';
import { cleanFlashcards, FLASHCARD_MIN, FLASHCARD_MAX } from '@/lib/ai';
import { chunkDocs, citeSources, selectChunks } from '@/lib/ask';
import { examScore, gradeExam, mistakesFrom, topicBreakdown } from '@/lib/exam';
import { countDue, DAY_MS, newCard, review } from '@/lib/srs';
import type { ExamResult, StudyDoc } from '@/lib/types';

const now = new Date(2026, 10, 26, 12).getTime();
const doc: StudyDoc = { id: 'lecture', name: 'Lecture.pdf', kind: 'pdf', mime: 'application/pdf', size: 50, text: '[Page 1]\nThe heart pumps blood.\n[Page 2]\nThe lungs exchange oxygen.', createdAt: now, updatedAt: now };
const result: ExamResult = { id: 'exam-one', setId: 'set', title: 'Exam', minutes: 5, usedSec: 30, questions: [{ type: 'tf', question: 'The heart pumps blood.', answer: 'True' }, { type: 'tf', question: 'Lungs pump blood.', answer: 'False' }], answers: ['True', 'True'], marks: [true, false], analyzed: false, score: 0, createdAt: now };

describe('flashcard rules', () => {
  it('uses the requested 15–30 card range and caps decks at 30', () => {
    expect(FLASHCARD_MIN).toBe(15);
    expect(FLASHCARD_MAX).toBe(30);
    expect(cleanFlashcards(Array.from({ length: 40 }, (_, i) => ({ front: `Question ${i}`, back: 'Answer' })))).toHaveLength(30);
  });
  it('schedules known cards after 1, 3, then 7 days', () => {
    let card = newCard('c', 'Q', 'A', now);
    for (const days of [1, 3, 7]) { card = review(card, true, now); expect(card.due).toBe(now + days * DAY_MS); }
  });
  it('brings forgotten cards back sooner than one day and resets their step', () => {
    const card = review({ ...newCard('c', 'Q', 'A', now), step: 3 }, false, now);
    expect(card.due).toBe(now + 10 * 60_000);
    expect(card.step).toBe(0);
    expect(card.lapses).toBe(1);
  });
  it('counts only cards due today for Home', () => {
    const cards = [newCard('a', 'Q', 'A', now), review(newCard('b', 'Q', 'A', now), true, now)];
    expect(countDue([{ id: 'deck', title: 'Deck', docId: doc.id, cards, createdAt: now, updatedAt: now }], now)).toBe(1);
  });
});
describe('exam rules', () => {
  it('grades against saved answers and scores 1 out of 2 as 50%', () => {
    expect(gradeExam(result.questions, result.answers)).toEqual([true, false]);
    expect(examScore([true, false])).toBe(0.5);
  });
  it('automatically saves every wrong question without including correct ones', () => {
    const mistakes = mistakesFrom(result, new Map(), now);
    expect(mistakes).toHaveLength(1);
    expect(mistakes[0]?.question.question).toBe('Lungs pump blood.');
    expect(mistakes[0]?.given).toBe('True');
  });
  it('does not double count analysis of the same exam but counts a new retake', () => {
    const first = mistakesFrom(result, new Map(), now);
    const existing = new Map(first.map(m => [m.id, m]));
    expect(mistakesFrom(result, existing, now)[0]?.times).toBe(1);
    expect(mistakesFrom({ ...result, id: 'exam-two' }, existing, now)[0]?.times).toBe(2);
  });
  it('groups weak topics by their actual results', () => {
    const topics = topicBreakdown([true, false], ['Heart', 'Lungs'], 'General');
    expect(topics.find(t => t.topic === 'Lungs')).toMatchObject({ right: 0, total: 1, weak: true });
    expect(topics.find(t => t.topic === 'Heart')).toMatchObject({ right: 1, total: 1, weak: false });
  });
});
describe('file source rules', () => {
  it('preserves file identity and actual PDF page numbers', () => {
    const chunks = chunkDocs([doc]);
    expect(chunks.map(c => c.label)).toEqual(['Page 1', 'Page 2']);
    expect(citeSources(['S2', 'invented'], chunks)).toEqual([{ docId: 'lecture', docName: 'Lecture.pdf', label: 'Page 2' }]);
  });
  it('selects relevant file text within the request budget', () => {
    const chunks = chunkDocs([doc]);
    expect(selectChunks(chunks, 'oxygen', 30).map(c => c.label)).toEqual(['Page 2']);
  });
});
describe("the two-day review reminder", () => {
  const base = { question: { type: "tf" as const, question: "q", answer: "True" }, given: "False", setId: "s", setTitle: "t", times: 1, lastExam: "e" };
  const day = 24 * 60 * 60 * 1000;

  it("waits two days after the mistake, then asks for a review", async () => {
    const { isDue, dueAt } = await import("@/lib/review");
    const made = 1_000_000;
    const m = { ...base, id: "m", createdAt: made };
    expect(dueAt(m)).toBe(made + 2 * day);
    expect(isDue(m, made + day)).toBe(false);
    expect(isDue(m, made + 2 * day)).toBe(true);
  });

  it("starts the two days again once he has revised it", async () => {
    const { isDue, dueMistakes } = await import("@/lib/review");
    const made = 1_000_000;
    const reviewed = made + 3 * day;
    const list = [
      { ...base, id: "old", createdAt: made },
      { ...base, id: "done", createdAt: made, reviewedAt: reviewed },
    ];
    const due = dueMistakes(list, reviewed + day);
    expect(due.map((m) => m.id)).toEqual(["old"]);
    expect(isDue(list[1]!, reviewed + day)).toBe(false);
    expect(isDue(list[1]!, reviewed + 2 * day)).toBe(true);
  });
});
