/**
 * A review reminder for the questions he got wrong.
 *
 * There is no server behind this app, so nothing can arrive while it is closed: what this
 * does is mark each mistake as due two days after he made it, and show him what is due the
 * next time he opens the app. Reviewing it clears it until two days later.
 */
import type { Mistake } from "./types";

export const REVIEW_AFTER_MS = 2 * 24 * 60 * 60 * 1000;

/** When this mistake wants to be seen again. */
export function dueAt(m: Mistake) {
  const last = Math.max(m.reviewedAt ?? 0, m.createdAt);
  return last + REVIEW_AFTER_MS;
}

export function isDue(m: Mistake, now = Date.now()) {
  return dueAt(m) <= now;
}

/** Everything waiting to be revised, the longest waiting first. */
export function dueMistakes(mistakes: Mistake[], now = Date.now()) {
  return mistakes.filter((m) => isDue(m, now)).sort((a, b) => dueAt(a) - dueAt(b));
}

/** "باقي يوم" / "متأخر 3 أيام" — how far a review is from its date. */
export function daysApart(from: number, to: number) {
  return Math.round((to - from) / (24 * 60 * 60 * 1000));
}
