import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const generateJson = vi.fn();
vi.mock("@/lib/gemini", () => ({
  generateJson: (...args: unknown[]) => generateJson(...args),
  docContext: (name: string, text: string) => `FILE: ${name}\n${text}`,
}));

const { MAX_PAIRS, cachedExplain, cleanPairs, explainPairs, pairsSpeech, pairsText } =
  await import("@/lib/bilingual");
const { db } = await import("@/lib/db");

const doc = {
  id: "lecture-1",
  name: "Anatomy.pdf",
  kind: "pdf" as const,
  mime: "application/pdf",
  size: 1000,
  text: "[Slide 1]\nالغشاء الخلوي\nThe cell membrane controls permeability.",
  createdAt: 1,
  updatedAt: 2,
};

beforeEach(async () => {
  generateJson.mockReset();
  const database = await db();
  for (const store of database.objectStoreNames) await database.clear(store);
});

describe("the explain shortcut", () => {
  it("keeps only real Arabic and English pairs, in order", () => {
    const pairs = cleanPairs([
      { ar: "الغشاء بيتحكم في الدخول.", en: "The membrane controls what enters." },
      { ar: "", en: "no Arabic" },
      { ar: "والـ permeability بتتأثر بالحرارة.", en: "Permeability changes with heat." },
      { ar: "ناقص إنجليزي" },
    ]);
    expect(pairs).toEqual([
      { ar: "الغشاء بيتحكم في الدخول.", en: "The membrane controls what enters." },
      { ar: "والـ permeability بتتأثر بالحرارة.", en: "Permeability changes with heat." },
    ]);
  });

  it("caps a runaway answer", () => {
    const many = Array.from({ length: MAX_PAIRS + 10 }, (_, i) => ({
      ar: `عربي ${i}`,
      en: `english ${i}`,
    }));
    expect(cleanPairs(many)).toHaveLength(MAX_PAIRS);
  });

  it("reads the Arabic line and then its English line, pair after pair", () => {
    const pairs = [
      { ar: "الأول", en: "first" },
      { ar: "التاني", en: "second" },
    ];
    const spoken = pairsSpeech(pairs);
    expect(spoken).toHaveLength(2);
    expect(spoken[0]!.runs.map((r) => r.lang)).toEqual(["ar", "en"]);
    expect(spoken[0]!.runs[0]!.text).toBe("الأول");
    expect(spoken[1]!.runs[1]!.text).toBe("second");
    expect(pairsText(pairs)).toBe("الأول\nfirst\nالتاني\nsecond");
  });

  it("writes the pairs once and replays them from the phone afterwards", async () => {
    generateJson.mockResolvedValue([
      { ar: "الغشاء الخلوي.", en: "The cell membrane." },
      { ar: "بيتحكم في الدخول.", en: "It controls what enters." },
      { ar: "والـ permeability.", en: "And the permeability." },
    ]);

    const first = await explainPairs(doc);
    const second = await explainPairs(doc);

    expect(generateJson).toHaveBeenCalledTimes(1);
    expect(first).toHaveLength(3);
    expect(second).toEqual(first);
    expect(await cachedExplain(doc)).toEqual(first);
  });

  it("writes them again when the file itself changed", async () => {
    generateJson.mockResolvedValue([
      { ar: "أ", en: "a" },
      { ar: "ب", en: "b" },
      { ar: "ج", en: "c" },
    ]);
    await explainPairs(doc);
    await explainPairs({ ...doc, updatedAt: 9 });
    expect(generateJson).toHaveBeenCalledTimes(2);
  });
});
