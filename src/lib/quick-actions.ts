import type { DictKey } from "./i18n-dict";

/** The headline action above the chips on a file page: the exam-eve summary. */
export const EXAM_EVE: { label: DictKey; prompt: DictKey } = {
  label: "quickExamEve",
  prompt: "promptExamEve",
};

/** The plain chips under it, in display order. */
export const QUICK_ACTIONS: { label: DictKey; prompt: DictKey }[] = [
  { label: "quickIntro", prompt: "promptIntro" },
  { label: "quickSummary", prompt: "promptSummary" },
  { label: "quickSimplify", prompt: "promptSimplify" },
  { label: "quickExamples", prompt: "promptExamples" },
  { label: "quickDetailed", prompt: "promptDetailed" },
  { label: "quickQuiz", prompt: "promptQuiz" },
];
