export type DocKind = "pdf" | "word" | "ppt" | "excel" | "image" | "text";

export type StudyDoc = {
  id: string;
  name: string;
  kind: DocKind;
  mime: string;
  size: number;
  text: string;
  category?: string;
  createdAt: number;
  updatedAt: number;
  blob?: Blob;
};

export type ChatMessage = {
  id: string;
  docId: string;
  role: "user" | "model";
  text: string;
  createdAt: number;
};

export type Note = { id: string; docId: string; text: string; createdAt: number };

export type QuestionType = "mcq" | "tf" | "short" | "blank";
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
