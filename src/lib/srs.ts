/**
 * Simple spaced repetition: "I knew it" moves a card 1 → 3 → 7 days ahead;
 * "Review again" brings it back in a few minutes (and later in the same session).
 */
import type { Deck, Flashcard } from "./types";

export const DAY_MS = 24 * 3600_000;
export const INTERVAL_DAYS = [1, 3, 7] as const;
export const AGAIN_MS = 10 * 60_000;

export function newCard(id: string, front: string, back: string, now: number): Flashcard {
  return { id, front, back, step: 0, due: now, reviews: 0, lapses: 0 };
}

export function review(card: Flashcard, knew: boolean, now: number): Flashcard {
  if (!knew) return { ...card, step: 0, due: now + AGAIN_MS, reviews: card.reviews + 1, lapses: card.lapses + 1 };
  const days = INTERVAL_DAYS[Math.min(Math.max(0, card.step), INTERVAL_DAYS.length - 1)] ?? 7;
  return { ...card, step: card.step + 1, due: now + days * DAY_MS, reviews: card.reviews + 1 };
}

export function endOfDay(now: number) {
  const d = new Date(now);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

export const isDueToday = (c: Flashcard, now: number) => c.due <= endOfDay(now);

export function dueCards(deck: Deck, now: number) {
  return deck.cards.filter((c) => isDueToday(c, now)).sort((a, b) => a.due - b.due);
}

export function countDue(decks: Deck[], now: number) {
  return decks.reduce((n, d) => n + d.cards.filter((c) => isDueToday(c, now)).length, 0);
}
