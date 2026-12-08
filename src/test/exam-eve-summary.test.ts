import { describe, expect, it } from "vitest";
import { ar, en } from "@/lib/i18n-dict";
import { EXAM_EVE, QUICK_ACTIONS } from "@/lib/quick-actions";

describe("exam-eve summary", () => {
  it("is offered on the file page", () => {
    expect(EXAM_EVE).toEqual({ label: "quickExamEve", prompt: "promptExamEve" });
    expect(QUICK_ACTIONS.some((q) => q.label === "quickExamEve")).toBe(false);
  });
  it("has an Arabic label and prompt", () => {
    const a = ar as Record<string, string>;
    expect(a["quickExamEve"]).toBe("ملخص ليلة الامتحان");
    expect(a["promptExamEve"]).toContain("كل تعريف");
    expect(a["promptExamEve"]).toContain("المقارنات");
    expect(a["promptExamEve"]).toContain("الأرقام");
    expect(a["promptExamEve"]).toContain("الأسئلة المتوقعة");
    expect(a["promptExamEve"]).toContain("المصطلحات العلمية");
  });
  it("asks for the parts the user listed", () => {
    const p = en.promptExamEve.toLowerCase();
    expect(p).toContain("key points");
    expect(p).toContain("every definition");
    expect(p).toContain("comparisons");
    expect(p).toContain("numbers and classifications");
    expect(p).toContain("most likely to come up");
    expect(p).toContain("scannable");
    expect(p).toContain("egyptian colloquial arabic");
    expect(p).toContain("terms in english");
  });
  it("labels every quick action in both languages", () => {
    const a = ar as Record<string, string>;
    for (const q of [EXAM_EVE, ...QUICK_ACTIONS]) {
      expect(en[q.label]).toBeTruthy();
      expect((ar as Record<string, string>)[q.label]).toBeTruthy();
      expect(en[q.prompt]).toBeTruthy();
      expect((ar as Record<string, string>)[q.prompt]).toBeTruthy();
    }
  });
});
