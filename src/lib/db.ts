import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { ar, en } from "./i18n-dict";
import type {
  AskMessage,
  ChatMessage,
  Deck,
  ExamResult,
  ExamDraft,
  Mistake,
  Note,
  QuestionSet,
  Recording,
  SimilarResult,
  StudyDoc,
  StudyPlan,
} from "./types";

interface DoctorDB extends DBSchema {
  docs: { key: string; value: StudyDoc; indexes: { updatedAt: number } };
  messages: { key: string; value: ChatMessage; indexes: { docId: string } };
  notes: { key: string; value: Note; indexes: { docId: string } };
  sets: { key: string; value: QuestionSet };
  similar: { key: string; value: SimilarResult };
  plans: { key: string; value: StudyPlan };
  decks: { key: string; value: Deck };
  exams: { key: string; value: ExamResult };
  mistakes: { key: string; value: Mistake };
  ask: { key: string; value: AskMessage };
  drafts: { key: string; value: ExamDraft };
  tts: {
    key: string;
    value: { id: string; data: Uint8Array; type: string; at: number; size: number };
  };
  lecture: { key: string; value: { id: string; sig: string; script: string; at: number } };
  masks: {
    key: string;
    value: { id: string; docId: string; slide: number; boxes: unknown[]; at: number };
  };
  summary: { key: string; value: { id: string; docId: string; text: string; at: number } };
  recordings: { key: string; value: Recording };
}

let dbPromise: Promise<IDBPDatabase<DoctorDB>> | null = null;

export function db() {
  if (!dbPromise) {
    dbPromise = openDB<DoctorDB>("the-doctor", 8, {
      upgrade(d, oldVersion) {
        if (oldVersion < 1) {
          const docs = d.createObjectStore("docs", { keyPath: "id" });
          docs.createIndex("updatedAt", "updatedAt");
          d.createObjectStore("messages", { keyPath: "id" }).createIndex("docId", "docId");
          d.createObjectStore("notes", { keyPath: "id" }).createIndex("docId", "docId");
          d.createObjectStore("sets", { keyPath: "id" });
          d.createObjectStore("similar", { keyPath: "id" });
          d.createObjectStore("plans", { keyPath: "id" });
        }
        if (oldVersion < 2) {
          d.createObjectStore("decks", { keyPath: "id" });
          d.createObjectStore("exams", { keyPath: "id" });
          d.createObjectStore("mistakes", { keyPath: "id" });
          d.createObjectStore("ask", { keyPath: "id" });
        }
        if (oldVersion < 3) d.createObjectStore("drafts", { keyPath: "id" });
        // Read-aloud audio, so hearing an answer again costs nothing and works offline.
        if (oldVersion < 4) d.createObjectStore("tts", { keyPath: "id" });
        // The spoken walkthrough of a lecture, written once and replayed from the device.
        if (oldVersion < 5) d.createObjectStore("lecture", { keyPath: "id" });
        // Parts of a slide he covered to test himself on.
        if (oldVersion < 6) d.createObjectStore("masks", { keyPath: "id" });
        if (oldVersion < 7) d.createObjectStore("summary", { keyPath: "id" });
        // Lectures recorded in the hall, with their audio, waiting to be transcribed.
        if (oldVersion < 8) d.createObjectStore("recordings", { keyPath: "id" });
      },
    });
  }
  return dbPromise;
}

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

/** How many "Ask my files" messages are kept. */
export const ASK_HISTORY = 30;

const byNewest = <T extends { createdAt: number }>(a: T, b: T) => b.createdAt - a.createdAt;

export const repo = {
  async getDraft(setId: string) {
    return (await db()).get("drafts", setId);
  },
  async putDraft(draft: ExamDraft) {
    await (await db()).put("drafts", draft);
  },
  async deleteDraft(setId: string) {
    await (await db()).delete("drafts", setId);
  },
  async listDocs() {
    const all = await (await db()).getAll("docs");
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async getDoc(id: string) {
    return (await db()).get("docs", id);
  },
  async putDoc(doc: StudyDoc) {
    await (await db()).put("docs", doc);
  },
  async renameDoc(id: string, value: string) {
    const name = value.trim();
    if (!name) throw new Error("Empty name");
    const d = await db();
    const tx = d.transaction(
      ["docs", "ask", "decks", "sets", "plans", "similar", "exams", "drafts", "mistakes"],
      "readwrite",
    );
    const doc = await tx.objectStore("docs").get(id);
    if (!doc) {
      await tx.done;
      return;
    }
    const stem = (s: string) => s.replace(/\.[^.]+$/, "");
    const oldStem = stem(doc.name);
    const newStem = stem(name);
    const title = (s: string) =>
      s === doc.name
        ? name
        : s === oldStem
          ? newStem
          : s === `${oldStem} — ${en.navSimilar}` || s === `${oldStem} — ${ar.navSimilar}`
            ? newStem + s.slice(oldStem.length)
            : s;
    await tx.objectStore("docs").put({ ...doc, name });
    for (const m of await tx.objectStore("ask").getAll()) {
      if (m.sources?.some((s) => s.docId === id))
        await tx.objectStore("ask").put({
          ...m,
          sources: m.sources.map((s) => (s.docId === id ? { ...s, docName: name } : s)),
        });
    }
    for (const deck of await tx.objectStore("decks").getAll()) {
      if (deck.docId === id)
        await tx.objectStore("decks").put({ ...deck, title: title(deck.title) });
    }
    const renamedSets = new Map<string, { old: string; name: string }>();
    for (const set of await tx.objectStore("sets").getAll()) {
      if (set.docId !== id) continue;
      const next = title(set.title);
      if (next !== set.title) {
        renamedSets.set(set.id, { old: set.title, name: next });
        await tx.objectStore("sets").put({ ...set, title: next });
      }
    }
    for (const store of ["exams", "drafts"] as const) {
      for (const result of await tx.objectStore(store).getAll()) {
        const renamed = renamedSets.get(result.setId);
        if (renamed && result.title === renamed.old) {
          if (store === "exams" && "score" in result)
            await tx.objectStore("exams").put({ ...result, title: renamed.name });
          if (store === "drafts" && "startedAt" in result)
            await tx.objectStore("drafts").put({ ...result, title: renamed.name });
        }
      }
    }
    for (const mistake of await tx.objectStore("mistakes").getAll()) {
      const renamed = renamedSets.get(mistake.setId);
      if (renamed && mistake.setTitle === renamed.old)
        await tx.objectStore("mistakes").put({ ...mistake, setTitle: renamed.name });
    }
    const docs = await tx.objectStore("docs").getAll();
    const names = new Map(docs.map((item) => [item.id, item.name]));
    for (const plan of await tx.objectStore("plans").getAll()) {
      if (!plan.docIds.includes(id)) continue;
      const oldTitle = plan.docIds
        .map((key) => stem(key === id ? doc.name : (names.get(key) ?? "")))
        .join(" · ");
      if (plan.title === oldTitle)
        await tx.objectStore("plans").put({
          ...plan,
          title: plan.docIds.map((key) => stem(names.get(key) ?? "")).join(" · "),
        });
    }
    for (const similar of await tx.objectStore("similar").getAll()) {
      if (similar.docId === id && similar.title.startsWith(`${oldStem} — `))
        await tx
          .objectStore("similar")
          .put({ ...similar, title: newStem + similar.title.slice(oldStem.length) });
    }
    await tx.done;
  },
  async renameSubject(oldName: string, value: string) {
    const name = value.trim();
    if (!name) throw new Error("Empty name");
    const tx = (await db()).transaction("docs", "readwrite");
    for (const doc of await tx.store.getAll()) {
      if (doc.category === oldName) await tx.store.put({ ...doc, category: name });
    }
    await tx.done;
  },
  async deleteDoc(id: string) {
    const d = await db();
    const tx = d.transaction(["docs", "messages", "notes"], "readwrite");
    await tx.objectStore("docs").delete(id);
    for (const store of ["messages", "notes"] as const) {
      const keys = await tx.objectStore(store).index("docId").getAllKeys(id);
      for (const k of keys) await tx.objectStore(store).delete(k);
    }
    await tx.done;
  },
  async listMessages(docId: string) {
    const all = await (await db()).getAllFromIndex("messages", "docId", docId);
    return all.sort((a, b) => a.createdAt - b.createdAt);
  },
  async putMessage(m: ChatMessage) {
    await (await db()).put("messages", m);
  },
  async clearMessages(docId: string) {
    const d = await db();
    const keys = await d.getAllKeysFromIndex("messages", "docId", docId);
    const tx = d.transaction("messages", "readwrite");
    for (const k of keys) await tx.store.delete(k);
    await tx.done;
  },
  async listNotes(docId: string) {
    return (await (await db()).getAllFromIndex("notes", "docId", docId)).sort(byNewest);
  },
  async putNote(n: Note) {
    await (await db()).put("notes", n);
  },
  async deleteNote(id: string) {
    await (await db()).delete("notes", id);
  },
  async listSets() {
    return (await (await db()).getAll("sets")).sort(byNewest);
  },
  async getSet(id: string) {
    return (await db()).get("sets", id);
  },
  async putSet(s: QuestionSet) {
    await (await db()).put("sets", s);
  },
  /** Deletes a set and everything that points at it: its mistakes, exam results and drafts. */
  async deleteSet(id: string) {
    const d = await db();
    const tx = d.transaction(["sets", "mistakes", "exams", "drafts"], "readwrite");
    await tx.objectStore("sets").delete(id);
    for (const store of ["mistakes", "exams", "drafts"] as const) {
      for (const row of await tx.objectStore(store).getAll()) {
        if (row.setId === id) await tx.objectStore(store).delete(row.id);
      }
    }
    await tx.done;
  },
  async getSimilar() {
    return (await db()).get("similar", "latest");
  },
  async putSimilar(s: SimilarResult) {
    await (await db()).put("similar", s);
  },
  async clearSimilar() {
    await (await db()).delete("similar", "latest");
  },
  async listPlans() {
    return (await (await db()).getAll("plans")).sort(byNewest);
  },
  async putPlan(p: StudyPlan) {
    await (await db()).put("plans", p);
  },
  async deletePlan(id: string) {
    await (await db()).delete("plans", id);
  },
  async listDecks() {
    return (await (await db()).getAll("decks")).sort(byNewest);
  },
  async getDeck(id: string) {
    return (await db()).get("decks", id);
  },
  async putDeck(d: Deck) {
    await (await db()).put("decks", d);
  },
  async deleteDeck(id: string) {
    await (await db()).delete("decks", id);
  },
  async listExams() {
    return (await (await db()).getAll("exams")).sort(byNewest);
  },
  async getExam(id: string) {
    return (await db()).get("exams", id);
  },
  async putExam(e: ExamResult) {
    await (await db()).put("exams", e);
  },
  async listMistakes() {
    return (await (await db()).getAll("mistakes")).sort(byNewest);
  },
  async getMistake(id: string) {
    return (await db()).get("mistakes", id);
  },
  async putMistake(m: Mistake) {
    await (await db()).put("mistakes", m);
  },
  async deleteMistake(id: string) {
    await (await db()).delete("mistakes", id);
  },
  async listAsk() {
    return (await (await db()).getAll("ask")).sort((a, b) => a.createdAt - b.createdAt);
  },
  async putAsk(m: AskMessage) {
    const d = await db();
    await d.put("ask", m);
    // keep only a short history
    const all = (await d.getAll("ask")).sort((a, b) => a.createdAt - b.createdAt);
    const tx = d.transaction("ask", "readwrite");
    for (const old of all.slice(0, Math.max(0, all.length - ASK_HISTORY)))
      await tx.store.delete(old.id);
    await tx.done;
  },
  async clearAsk() {
    await (await db()).clear("ask");
  },
};
