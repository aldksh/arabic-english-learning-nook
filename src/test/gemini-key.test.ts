import { describe, expect, it } from "vitest";
import { cleanKey, isPlausibleKey, orderModels, pickModels } from "@/lib/gemini";

describe("Gemini key handling", () => {
  it("strips spaces, line breaks and quotes from a pasted key", () => {
    expect(cleanKey(' "AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q"\n')).toBe("AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q");
  });
  it("accepts a normal AI Studio key", () => {
    expect(isPlausibleKey("AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q")).toBe(true);
  });
  it("rejects text that is far too short to be a key", () => {
    expect(isPlausibleKey("hello")).toBe(false);
  });
  it("puts the fastest model first and skips image or audio models", () => {
    const picked = pickModels(["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-flash-image", "gemini-2.5-flash-preview-tts"]);
    expect(picked[0]).toBe("gemini-2.5-flash-lite");
    expect(picked).not.toContain("gemini-2.5-flash-image");
    expect(picked).not.toContain("gemini-2.5-flash-preview-tts");
  });
});

describe("keys pasted from phones and Arabic keyboards", () => {
  it("removes invisible direction marks and non-breaking spaces", () => {
    expect(cleanKey("\u200FAIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q\u00A0")).toBe("AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q");
  });
  it("converts full-width letters and Arabic-Indic digits to plain characters", () => {
    expect(cleanKey("ＡＩｚａ١٢٣")).toBe("AIza123");
  });
  it("accepts keys in newer formats that contain dots", () => {
    expect(isPlausibleKey("AQ.Ab8RN6KzExampleExampleExample")).toBe(true);
  });
});

describe("model switching", () => {
  it("tries the remembered working model first", () => {
    expect(orderModels(["a", "b", "c"], "b", {}, 0)).toEqual(["b", "a", "c"]);
  });
  it("moves a model that just failed to the back until its cool-down ends", () => {
    expect(orderModels(["a", "b", "c"], null, { a: 100 }, 50)).toEqual(["b", "c", "a"]);
    expect(orderModels(["a", "b", "c"], null, { a: 100 }, 150)).toEqual(["a", "b", "c"]);
  });
});
