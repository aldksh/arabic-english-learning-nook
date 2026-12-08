/**
 * Cover parts of a slide and test yourself on them.
 *
 * A box is stored as percentages of the slide, so it stays in the right place whatever the
 * phone width or the zoom. Each box is scheduled with the same spaced repetition as the
 * flashcards: "I knew it" moves it 1 → 3 → 7 days ahead, "not yet" brings it back shortly.
 */
import { db } from "./db";
import { isDueToday, review } from "./srs";
import type { Flashcard } from "./types";

export type MaskBox = {
  id: string;
  /** Percentages of the slide, 0 to 100. */
  x: number;
  y: number;
  w: number;
  h: number;
  step: number;
  due: number;
  reviews: number;
  lapses: number;
};

export type MaskSet = { id: string; docId: string; slide: number; boxes: MaskBox[]; at: number };

export const maskId = (docId: string, slide: number) => `${docId}:${slide}`;

let seq = 0;
export function newBox(x: number, y: number, w: number, h: number, now = Date.now()): MaskBox {
  seq += 1;
  return {
    id: `mask-${now.toString(36)}-${seq}`,
    x: Math.max(0, Math.min(100, x)),
    y: Math.max(0, Math.min(100, y)),
    w: Math.max(1, Math.min(100, w)),
    h: Math.max(1, Math.min(100, h)),
    step: 0,
    due: now,
    reviews: 0,
    lapses: 0,
  };
}

export async function getMasks(docId: string, slide: number): Promise<MaskBox[]> {
  try {
    const row = (await (await db()).get("masks", maskId(docId, slide))) as MaskSet | undefined;
    return row?.boxes ?? [];
  } catch {
    return [];
  }
}

export async function putMasks(docId: string, slide: number, boxes: MaskBox[]): Promise<void> {
  try {
    const d = await db();
    if (!boxes.length) {
      await d.delete("masks", maskId(docId, slide));
      return;
    }
    await d.put("masks", { id: maskId(docId, slide), docId, slide, boxes, at: Date.now() } satisfies MaskSet);
  } catch {
    /* keeping the slide usable matters more than saving the boxes */
  }
}

/** The same spacing the flashcards use, applied to one covered part of a slide. */
export function reviewBox(box: MaskBox, knew: boolean, now = Date.now()): MaskBox {
  const card: Flashcard = { id: box.id, front: "", back: "", step: box.step, due: box.due, reviews: box.reviews, lapses: box.lapses };
  const next = review(card, knew, now);
  return { ...box, step: next.step, due: next.due, reviews: next.reviews, lapses: next.lapses };
}

export function dueBoxes(boxes: MaskBox[], now = Date.now()): MaskBox[] {
  return boxes.filter((b) => isDueToday(b as unknown as Flashcard, now));
}
