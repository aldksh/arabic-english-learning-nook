import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const generateMock = vi.fn();
vi.mock("@/lib/gemini", () => ({
  generate: (...args: unknown[]) => generateMock(...args),
  docContext: (name: string, text: string) => `FILE: ${name}\n${text}`,
}));

const { db } = await import("@/lib/db");
const { lectureScript, lectureSignature } = await import("@/lib/lecture");
const { chunkForTts } = await import("@/lib/tts");

const script =
  "المحاضرة دي بتتكلم عن الغشاء الخلوي ووظيفته. " +
  "في السلايد ١ بنشوف إن الغشاء بيتحكم في دخول وخروج المواد من الخلية عن طريق الـ permeability. " +
  "واللي لازم تفتكره: إن الـ phospholipid bilayer هو الأساس، والـ proteins هي اللي بتنظم المرور.";

const doc = {
  id: "lecture-1",
  name: "Anatomy.pdf",
  kind: "pdf" as const,
  mime: "application/pdf",
  size: 1000,
  text: "[Page 1]\nالغشاء الخلوي\nThe cell membrane controls permeability.",
  createdAt: 1,
  updatedAt: 2,
};

beforeEach(async () => {
  generateMock.mockReset();
  generateMock.mockResolvedValue(script);
  const database = await db();
  for (const store of database.objectStoreNames) await database.clear(store);
});

describe("listen to the lecture", () => {
  it("writes the walkthrough once and replays it from the phone afterwards", async () => {
    const first = await lectureScript(doc);
    const second = await lectureScript(doc);

    expect(generateMock).toHaveBeenCalledTimes(1);
    expect(first).toBe(script);
    expect(second).toBe(script);
  });

  it("writes a fresh walkthrough when the file itself changed", async () => {
    await lectureScript(doc);
    await lectureScript({ ...doc, updatedAt: 3, text: `${doc.text}\n[Page 2]\nMore.` });
    expect(generateMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the same chunks for the same script, so cached audio keeps matching", () => {
    const a = chunkForTts(script);
    const b = chunkForTts(script);
    expect(a).toEqual(b);
    expect(a.join(" ")).toContain("phospholipid bilayer");
    expect(a.every((c) => c.length <= 1200)).toBe(true);
  });

  it("changes the signature only when the file content changes", () => {
    expect(lectureSignature(doc)).toBe(lectureSignature({ ...doc }));
    expect(lectureSignature(doc)).not.toBe(lectureSignature({ ...doc, updatedAt: 9 }));
  });
});
