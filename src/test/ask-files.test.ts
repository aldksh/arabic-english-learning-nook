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
describe("searching inside the whole library", () => {
  it("finds a word inside any lecture, with the page it sits on and its surroundings", async () => {
    const { searchInside } = await import("@/lib/search");
    const docs = [
      { id: "a", name: "06 - Bacterial fish diseases", kind: "pdf" as const, mime: "application/pdf", size: 1, createdAt: 1, updatedAt: 1,
        text: "[Page 2]\nAeromonas causes ulcers in fish.\n[Page 3]\nThe nidus forms on damaged skin." },
      { id: "b", name: "Urinary", kind: "pdf" as const, mime: "application/pdf", size: 1, createdAt: 1, updatedAt: 1,
        text: "[Page 4]\nThe nidus is the stone core." },
    ];
    const hits = searchInside(docs, "nidus");
    expect(hits).toHaveLength(2);
    expect(hits[0]?.docId).toBe("a");
    expect(hits[0]?.where).toBe("Page 3");
    expect(hits[0]?.match).toBe("nidus");
    expect(hits[1]?.where).toBe("Page 4");
  });

  it("ignores the Arabic letter shapes that differ only in spelling", async () => {
    const { searchInside } = await import("@/lib/search");
    const docs = [{ id: "a", name: "x", kind: "text" as const, mime: "text/plain", size: 1, createdAt: 1, updatedAt: 1, text: "الحصوة نواة أساسية" }];
    expect(searchInside(docs, "الحصوه")).toHaveLength(1);
    expect(searchInside(docs, "ا")).toHaveLength(0);
  });
});
