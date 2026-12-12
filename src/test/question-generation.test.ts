import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanQuestions, generateQuestions } from '@/lib/ai';
import { autoGrade } from '@/lib/grading';
import { generateJson } from '@/lib/gemini';
import type { StudyDoc } from '@/lib/types';

vi.mock('@/lib/gemini', async (original) => ({
  ...await original<typeof import('@/lib/gemini')>(),
  generateJson: vi.fn(),
}));

const doc: StudyDoc = { id: 'lecture', name: 'Lecture.txt', kind: 'text', mime: 'text/plain', size: 30, text: 'The heart pumps blood. Lungs exchange gases.', createdAt: 0, updatedAt: 0 };
const short = { type: 'short', question: 'What does the heart do?', answer: 'It pumps blood.' };
const essay = { type: 'essay', question: 'Compare the roles of the heart and lungs.', answer: 'The heart pumps blood. The lungs exchange gases.', options: ['Not a choice question'] };

afterEach(() => vi.clearAllMocks());

describe('written question generation', () => {
  it('keeps essays and simple short-answer questions as free text without options', () => {
    expect(cleanQuestions([short, essay])).toEqual([short, { type: 'essay', question: essay.question, answer: essay.answer }]);
  });

  it('repairs an omitted essay type and returns both selected written types', async () => {
    vi.mocked(generateJson).mockResolvedValueOnce([short]).mockResolvedValueOnce([essay]);
    const questions = await generateQuestions(doc, ['short', 'essay'], 2, 'easy');
    expect(questions.map(q => q.type)).toEqual(['short', 'essay']);
    expect(generateJson).toHaveBeenCalledTimes(2);
    const repair = vi.mocked(generateJson).mock.calls[1]?.[0];
    expect(repair?.json?.schema).toMatchObject({ items: { properties: { type: { enum: ['essay'] } } } });
  });

  it('does not save a choice-only response when written types were selected', async () => {
    vi.mocked(generateJson).mockResolvedValue([{ type: 'mcq', question: 'Which organ pumps blood?', options: ['Heart', 'Lungs'], answer: 'Heart' }]);
    await expect(generateQuestions(doc, ['short', 'essay'], 2, 'easy')).rejects.toMatchObject({ kind: 'parse' });
    expect(generateJson).toHaveBeenCalledTimes(3);
  });

  it('returns exactly the chosen total with every selected type represented', async () => {
    vi.mocked(generateJson).mockResolvedValue([
      short, { ...short, question: 'What do lungs do?', answer: 'Exchange gases.' }, essay,
      { type: 'tf', question: 'The heart pumps blood.', answer: 'True' },
      { type: 'mcq', question: 'Which organ pumps blood?', options: ['Heart', 'Lungs'], answer: 'Heart' },
      { type: 'blank', question: 'The _____ pumps blood.', answer: 'heart' },
    ]);
    const questions = await generateQuestions(doc, ['mcq', 'tf', 'short', 'essay', 'blank'], 5, 'medium');
    expect(questions).toHaveLength(5);
    expect(new Set(questions.map(q => q.type))).toEqual(new Set(['mcq', 'tf', 'short', 'essay', 'blank']));
  });

  it('allows essay answers to be reviewed rather than marking different wording wrong', () => {
    expect(autoGrade({ type: 'essay', question: essay.question, answer: essay.answer }, 'Blood is circulated by the heart while gases are exchanged in the lungs.')).toBeNull();
  });
});
