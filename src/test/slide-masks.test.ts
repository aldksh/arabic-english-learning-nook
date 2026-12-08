import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { dueBoxes, getMasks, newBox, putMasks, reviewBox } from "@/lib/masks";
import { AGAIN_MS, DAY_MS } from "@/lib/srs";

beforeEach(async () => {
  const database = await db();
  for (const store of database.objectStoreNames) await database.clear(store);
});

describe("covering parts of a slide", () => {
  it("keeps a box inside the slide whatever the drag did", () => {
    const box = newBox(-10, 120, 200, -5);
    expect(box.x).toBe(0);
    expect(box.y).toBe(100);
    expect(box.w).toBe(100);
    expect(box.h).toBe(1);
  });

  it("saves the boxes for one slide and brings them back", async () => {
    const a = newBox(10, 20, 30, 8);
    const b = newBox(50, 60, 20, 10);
    await putMasks("doc-1", 3, [a, b]);
    expect(await getMasks("doc-1", 3)).toEqual([a, b]);
    expect(await getMasks("doc-1", 4)).toEqual([]);
    await putMasks("doc-1", 3, []);
    expect(await getMasks("doc-1", 3)).toEqual([]);
  });

  it("spaces a covered part like a flashcard: knew it moves it days ahead, not yet brings it back", () => {
    const now = 1_700_000_000_000;
    const box = newBox(5, 5, 20, 10, now);
    const knew = reviewBox(box, true, now);
    expect(knew.step).toBe(1);
    expect(knew.due).toBe(now + DAY_MS);
    expect(knew.reviews).toBe(1);

    const later = reviewBox(knew, true, now + DAY_MS);
    expect(later.step).toBe(2);
    expect(later.due).toBe(now + DAY_MS + 3 * DAY_MS);

    const missed = reviewBox(later, false, now);
    expect(missed.step).toBe(0);
    expect(missed.due).toBe(now + AGAIN_MS);
    expect(missed.lapses).toBe(1);
  });

  it("counts the boxes due today, and nothing after", () => {
    const now = 1_700_000_000_000;
    const fresh = newBox(1, 1, 10, 10, now);
    const later = { ...newBox(2, 2, 10, 10, now), due: now + 5 * DAY_MS };
    expect(dueBoxes([fresh, later], now).map((b) => b.id)).toEqual([fresh.id]);
  });
});
