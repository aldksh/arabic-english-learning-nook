import { describe, expect, it } from "vitest";
import { cleanQuestions } from "@/lib/ai";
import { detectKind, ExtractError, extractFile, MAX_BYTES } from "@/lib/extract";
import { autoGrade, score } from "@/lib/grading";

describe("file rules", () => {
  it("limits uploads to 50 MB", () => {
    expect(MAX_BYTES).toBe(50 * 1024 * 1024);
  });
  it("rejects files over 50 MB", async () => {
    const big = new File([new Uint8Array(MAX_BYTES + 1)], "big.txt", { type: "text/plain" });
    await expect(extractFile(big)).rejects.toMatchObject({ kind: "too_large" });
  });
  it("accepts the old binary Office formats", () => {
    expect(detectKind(new File(["x"], "old.doc"))).toEqual({ kind: "word", sub: "doc" });
    expect(detectKind(new File(["x"], "old.ppt"))).toEqual({ kind: "ppt", sub: "ppt" });
  });
  it("still refuses a type nothing can read", () => {
    expect(() => detectKind(new File(["x"], "notes.xyz"))).toThrow(ExtractError);
  });
});

describe("quiz grading", () => {
  it("grades multiple choice by exact option", () => {
    const q = { type: "mcq" as const, question: "?", options: ["2", "4"], answer: "4" };
    expect(autoGrade(q, "4")).toBe(true);
    expect(autoGrade(q, "2")).toBe(false);
  });
  it("accepts fill-in-the-blank answers ignoring case and punctuation", () => {
    expect(autoGrade({ type: "blank", question: "_____", answer: "Atria" }, " atria. ")).toBe(true);
  });
  it("asks the student to self-mark short answers that differ", () => {
    expect(
      autoGrade({ type: "short", question: "?", answer: "Relaxation" }, "the heart relaxes"),
    ).toBeNull();
  });
  it("scores right answers over total", () => {
    expect(score([true, false, true, undefined], 4).ratio).toBe(0.5);
  });
  it("drops multiple choice questions whose answer is not an option", () => {
    const out = cleanQuestions([
      { type: "mcq", question: "a", options: ["x", "y"], answer: "z" },
      { type: "tf", question: "b", answer: "true" },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.answer).toBe("True");
  });
});
