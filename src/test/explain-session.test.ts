import { beforeEach, describe, expect, it } from "vitest";
import { lastDocId, liveRun, rememberDoc, rememberScroll, scrollFor } from "@/lib/explain-session";

describe("the open explanation survives moving between tabs", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("remembers the file he was explaining", () => {
    expect(lastDocId()).toBeNull();
    rememberDoc("doc-1");
    expect(lastDocId()).toBe("doc-1");
  });

  it("keeps his place in the answer, and starts at the top for a new file", () => {
    expect(scrollFor("doc-1")).toBe(0);
    rememberScroll("doc-1", 1400);
    expect(scrollFor("doc-1")).toBe(1400);
    expect(scrollFor("doc-2")).toBe(0);
  });

  it("keeps an answer that is still being written outside the page", () => {
    const seen: string[] = [];
    const stop = liveRun.subscribe(() => seen.push("change"));
    liveRun.start("doc-1");
    expect(liveRun.get()).toEqual({ docId: "doc-1", text: "" });
    liveRun.update("doc-1", "## الحصوات");
    expect(liveRun.get()?.text).toBe("## الحصوات");
    liveRun.update("other", "ignored");
    expect(liveRun.get()?.text).toBe("## الحصوات");
    liveRun.end("doc-1");
    expect(liveRun.get()).toBeNull();
    expect(seen.length).toBe(3);
    stop();
    liveRun.start("doc-2");
    expect(seen.length).toBe(3);
    liveRun.end("doc-2");
  });
});

describe("carrying on where he stopped", () => {
  it("lists the lectures he opened, newest first, without duplicates", async () => {
    const { recentDocs, rememberVisit } = await import("@/lib/explain-session");
    window.sessionStorage.clear();
    rememberVisit({ id: "a", name: "Lecture A", at: 1, pct: 10 });
    rememberVisit({ id: "b", name: "Lecture B", at: 2, pct: 55 });
    rememberVisit({ id: "a", name: "Lecture A", at: 3, pct: 70 });
    const list = recentDocs();
    expect(list.map((v) => v.id)).toEqual(["a", "b"]);
    expect(list[0]?.pct).toBe(70);
  });
});
