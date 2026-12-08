import type { DictKey } from "./i18n-dict";

/**
 * The chips above the ask box on a file page, in display order.
 * `strong` marks the headline action, drawn filled instead of plain.
 */
export const QUICK_ACTIONS: { label: DictKey; prompt: DictKey; strong?: boolean }[] = [
  { label: "quickExamEve", prompt: "promptExamEve", strong: true },
  { label: "quickIntro", prompt: "promptIntro" },
  { label: "quickSummary", prompt: "promptSummary" },
  { label: "quickSimplify", prompt: "promptSimplify" },
  { label: "quickExamples", prompt: "promptExamples" },
  { label: "quickDetailed", prompt: "promptDetailed" },
  { label: "quickQuiz", prompt: "promptQuiz" },
];
