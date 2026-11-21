import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { ChatMessage, Note, QuestionSet, SimilarResult, StudyDoc, StudyPlan } from "./types";

interface DoctorDB extends DBSchema {
  docs: { key: string; value: StudyDoc; indexes: { updatedAt: number } };
  messages: { key: string; value: ChatMessage; indexes: { docId: string } };
  notes: { key: string; value: Note; indexes: { docId: string } };
  sets: { key: string; value: QuestionSet };
  similar: { key: string; value: SimilarResult };
  plans: { key: string; value: StudyPlan };
}

let dbPromise: Promise<IDBPDatabase<DoctorDB>> | null = null;

export function db() {
  if (!dbPromise) {
    dbPromise = openDB<DoctorDB>("the-doctor", 1, {
      upgrade(d) {
        const docs = d.createObjectStore("docs", { keyPath: "id" });
        docs.createIndex("updatedAt", "updatedAt");
        d.createObjectStore("messages", { keyPath: "id" }).createIndex("docId", "docId");
        d.createObjectStore("notes", { keyPath: "id" }).createIndex("docId", "docId");
        d.createObjectStore("sets", { keyPath: "id" });
        d.createObjectStore("similar", { keyPath: "id" });
        d.createObjectStore("plans", { keyPath: "id" });
      },
    });
  }
  return dbPromise;
}

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

const byNewest = <T extends { createdAt: number }>(a: T, b: T) => b.createdAt - a.createdAt;

export const repo = {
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
  async deleteSet(id: string) {
    await (await db()).delete("sets", id);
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
};
