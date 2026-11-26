import { afterEach, describe, expect, it, vi } from 'vitest';
import { askFiles } from '@/lib/ai';
import { generateJson } from '@/lib/gemini';

vi.mock('@/lib/gemini', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/gemini')>(), generateJson: vi.fn() }));
afterEach(() => vi.clearAllMocks());
const chunks = [{ id: 'S1', docName: 'Lecture.pdf', label: 'Page 3', text: 'The heart pumps blood.' }];

describe('grounded file answers', () => {
  it('rejects invented source IDs instead of displaying a sourced answer', async () => {
    vi.mocked(generateJson).mockResolvedValue({ found: true, answer: 'Invented fact', sources: ['S99'] });
    expect(await askFiles('What pumps blood?', chunks, [], 'en')).toMatchObject({ found: false, sources: [] });
  });
  it('keeps only real supplied citations for a found answer', async () => {
    vi.mocked(generateJson).mockResolvedValue({ found: true, answer: 'The heart.', sources: ['[S1]', 'S99'] });
    expect(await askFiles('What pumps blood?', chunks, [], 'en')).toEqual({ found: true, answer: 'The heart.', sources: ['S1'] });
  });
  it('does not turn a not-found answer into a found answer', async () => {
    vi.mocked(generateJson).mockResolvedValue({ found: false, answer: 'Not in your files.', sources: ['S1'] });
    expect(await askFiles('What is quantum gravity?', chunks, [], 'en')).toMatchObject({ found: false, sources: [] });
  });
});