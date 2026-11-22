import { afterEach, describe, expect, it, vi } from "vitest";
import { keyStore, testConnection } from "@/lib/gemini";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("key check lists every model it tried", () => {
  it("falls back to the next model after a usage limit and records both tries", async () => {
    keyStore.set("AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("?pageSize")) {
          return json(200, {
            models: ["gemini-2.5-flash-lite", "gemini-2.0-flash"].map((m) => ({
              name: `models/${m}`,
              supportedGenerationMethods: ["generateContent"],
            })),
          });
        }
        if (url.includes("gemini-2.5-flash-lite")) return json(429, { error: { message: "quota" } });
        return json(200, { candidates: [{ content: { parts: [{ text: "OK" }] } }] });
      }),
    );
    const rec = await testConnection();
    expect(rec.ok).toBe(true);
    expect(rec.model).toBe("gemini-2.0-flash");
    expect(rec.attempts).toEqual([
      { model: "gemini-2.5-flash-lite", ok: false, kind: "quota" },
      { model: "gemini-2.0-flash", ok: true },
    ]);
  });

  it("keeps the list of tried models when every model fails", async () => {
    keyStore.set("AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("?pageSize")
          ? json(200, { models: [{ name: "models/gemini-2.0-flash", supportedGenerationMethods: ["generateContent"] }] })
          : json(429, { error: { message: "quota" } }),
      ),
    );
    await expect(testConnection()).rejects.toThrow();
    expect(keyStore.getTest()?.attempts).toEqual([{ model: "gemini-2.0-flash", ok: false, kind: "quota" }]);
  });
});
