export type SubjectFolder = "lectures" | "sections" | "questions";
export type DocKind = "pdf" | "word" | "ppt" | "excel" | "image" | "text";

export type StudyDoc = {
  id: string;
  name: string;
  kind: DocKind;
  mime: string;
  size: number;
  text: string;
  /** Subject folder name. */
  category?: string;
  folder?: SubjectFolder;
  createdAt: number;
  updatedAt: number;
  blob?: Blob;
};

export type ChatMessage = {
  id: string;
  docId: string;
  role: "user" | "model";
  text: string;
  /** Optional image or voice note the student attached. */
  media?: { kind: "image" | "audio"; mime: string; blob: Blob };
  createdAt: number;
};

export type Note = { id: string; docId: string; text: string; createdAt: number };

export type QuestionType = "mcq" | "tf" | "short" | "essay" | "blank";
export type Difficulty = "easy" | "medium" | "hard";

export type Question = {
  type: QuestionType;
  question: string;
  options?: string[];
  answer: string;
  explanation?: string;
};

export type QuestionSet = {
  id: string;
  title: string;
  docId?: string;
  source: "generate" | "similar";
  questions: Question[];
  types?: QuestionType[];
  difficulty?: Difficulty;
  lastScore?: number; // 0..1
  createdAt: number;
};

export type SimilarResult = {
  id: "latest";
  title: string;
  refName: string;
  docId: string;
  questions: Question[];
  createdAt: number;
};

export type StudyPlan = {
  id: string;
  title: string;
  docIds: string[];
  days: number;
  content: string;
  createdAt: number;
};

/** One flashcard and its spaced-repetition schedule. */
export type Flashcard = {
  id: string;
  front: string;
  back: string;
  /** How many times in a row the student knew it (0 = new or just forgotten). */
  step: number;
  /** When the card is next due (ms timestamp). */
  due: number;
  reviews: number;
  lapses: number;
};

export type Deck = {
  id: string;
  title: string;
  docId: string;
  cards: Flashcard[];
  createdAt: number;
  updatedAt: number;
};

export type ExamResult = {
  id: string;
  setId: string;
  title: string;
  minutes: number;
  /** Seconds the student actually used. */
  usedSec: number;
  questions: Question[];
  answers: string[];
  /** true/false per question; null = could not be auto-marked yet. */
  marks: (boolean | null)[];
  topics?: string[];
  /** Short explanation for each wrong answer (by index). */
  feedback?: string[];
  analyzed: boolean;
  score: number; // 0..1
  createdAt: number;
};

export type ExamDraft = {
  id: string;
  setId: string;
  title: string;
  questions: Question[];
  minutes: number;
  startedAt: number;
  deadline: number;
  answers: string[];
  index: number;
};

export type Mistake = {
  id: string;
  question: Question;
  given: string;
  setId: string;
  setTitle: string;
  topic?: string;
  explanation?: string;
  times: number;
  /** Exam that last added this mistake (so re-saving the same exam doesn't count twice). */
  lastExam: string;
  createdAt: number;
  /** When he last revised this one, so the two-day reminder starts again from there. */
  reviewedAt?: number;
};

export type AskSource = { docId: string; docName: string; label: string };

export type AskMessage = {
  id: string;
  role: "user" | "model";
  text: string;
  scope: string; // "all" or a docId
  found?: boolean;
  sources?: AskSource[];
  createdAt: number;
};

/** A lecture recorded in the hall: the audio lives in parts so a long session survives a reload. */
export type Recording = {
  id: string;
  title: string;
  createdAt: number;
  durationSec: number;
  mime: string;
  segments: Blob[];
  transcript?: string;
  notes?: string;
  status: "new" | "working" | "done" | "failed";
  error?: string;
};
