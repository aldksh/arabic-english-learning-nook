import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, repo } from "@/lib/db";
import type { StudyDoc } from "@/lib/types";

const lecture: StudyDoc = { id: "lecture", name: "Anatomy.pdf", category: "Anatomy", folder: "lectures", kind: "pdf", mime: "application/pdf", size: 42, text: "Original lecture content", createdAt: 1, updatedAt: 2 };
beforeEach(async () => {
  const database = await db();
  for (const store of database.objectStoreNames) await database.clear(store);
  await repo.putDoc(lecture);
});

describe("Library rename", () => {
  it("renames a lecture without altering its content, identity, or dates", async () => {
    await repo.renameDoc("lecture", "  Heart lecture.pdf  ");
    expect(await repo.getDoc("lecture")).toEqual({ ...lecture, name: "Heart lecture.pdf" });
  });
  it("renames section files just like lecture files", async () => {
    const section = { ...lecture, id: "section", folder: "sections" as const };
    await repo.putDoc(section);
    await repo.renameDoc("section", "سكشن القلب.pdf");
    expect(await repo.getDoc("section")).toEqual({ ...section, name: "سكشن القلب.pdf" });
  });
  it("updates saved citations and linked titles without changing schedules or custom titles", async () => {
    await repo.putAsk({ id: "answer", scope: "all", role: "model", text: "Original answer", sources: [{ docId: "lecture", docName: "Anatomy.pdf", label: "Page 2" }], createdAt: 1 });
    await repo.putDeck({ id: "deck", docId: "lecture", title: "Anatomy.pdf", cards: [{ id: "card", front: "Q", back: "A", due: 123, step: 2, reviews: 4, lapses: 1 }], createdAt: 1, updatedAt: 2 });
    await repo.putSet({ id: "set", docId: "lecture", title: "Anatomy", source: "generate", questions: [], createdAt: 1 });
    await repo.putSet({ id: "custom", docId: "lecture", title: "My practice", source: "generate", questions: [], createdAt: 1 });
    await repo.putSet({ id: "similar-set", docId: "lecture", title: "Anatomy — Similar Questions", source: "similar", questions: [], createdAt: 1 });
    await repo.putMistake({ id: "mistake", question: { type: "tf", question: "Original question", answer: "True" }, given: "False", setId: "set", setTitle: "Anatomy", times: 2, lastExam: "exam", createdAt: 1 });
    await repo.putExam({ id: "exam", setId: "set", title: "Anatomy", minutes: 5, usedSec: 10, questions: [], answers: [], marks: [], analyzed: true, score: 1, createdAt: 1 });
    await repo.putDraft({ id: "set", setId: "set", title: "Anatomy", questions: [], minutes: 5, startedAt: 1, deadline: 100, answers: [], index: 0 });
    await repo.putPlan({ id: "plan", title: "Anatomy", docIds: ["lecture"], days: 7, content: "Original plan", createdAt: 1 });
    await repo.putSimilar({ id: "latest", docId: "lecture", title: "Anatomy — Similar Questions", refName: "Unrelated reference", questions: [], createdAt: 1 });
    await repo.renameDoc("lecture", "Heart.pdf");
    expect((await repo.listAsk())[0]).toMatchObject({ text: "Original answer", sources: [{ docId: "lecture", docName: "Heart.pdf", label: "Page 2" }] });
    expect(await repo.getDeck("deck")).toMatchObject({ title: "Heart.pdf", cards: [{ due: 123, step: 2, reviews: 4, lapses: 1 }] });
    expect(await repo.getSet("set")).toMatchObject({ title: "Heart" });
    expect(await repo.getSet("custom")).toMatchObject({ title: "My practice" });
    expect(await repo.getSet("similar-set")).toMatchObject({ title: "Heart — Similar Questions" });
    expect(await repo.getMistake("mistake")).toMatchObject({ setTitle: "Heart", times: 2, question: { question: "Original question" } });
    expect(await repo.getExam("exam")).toMatchObject({ title: "Heart", score: 1, usedSec: 10 });
    expect(await repo.getDraft("set")).toMatchObject({ title: "Heart", deadline: 100 });
    expect((await repo.listPlans())[0]).toMatchObject({ title: "Heart", content: "Original plan" });
    expect(await repo.getSimilar()).toMatchObject({ title: "Heart — Similar Questions", refName: "Unrelated reference" });
  });
  it("renames a subject across its lectures and sections without moving unrelated files", async () => {
    await repo.putDoc({ ...lecture, id: "section", folder: "sections" });
    await repo.putDoc({ ...lecture, id: "other", category: "Biology" });
    await repo.renameSubject("Anatomy", "Human anatomy");
    expect(await repo.getDoc("lecture")).toEqual({ ...lecture, category: "Human anatomy" });
    expect(await repo.getDoc("section")).toEqual({ ...lecture, id: "section", folder: "sections", category: "Human anatomy" });
    expect((await repo.getDoc("other"))?.category).toBe("Biology");
  });
  it("rejects blank names without modifying saved files", async () => {
    await expect(repo.renameDoc("lecture", "   ")).rejects.toThrow();
    await expect(repo.renameSubject("Anatomy", "   ")).rejects.toThrow();
    expect(await repo.getDoc("lecture")).toEqual(lecture);
  });
});
describe("Deleting a saved set", () => {
  it("takes its questions, mistakes, exam results and draft with it, and leaves other sets alone", async () => {
    const q = { type: "tf" as const, question: "The heart pumps blood", answer: "True" };
    await repo.putSet({ id: "doomed", docId: "lecture", title: "Anatomy", source: "generate", questions: [q], createdAt: 1 });
    await repo.putSet({ id: "kept", docId: "lecture", title: "Physiology", source: "generate", questions: [q], createdAt: 1 });
    await repo.putMistake({ id: "m-doomed", question: q, given: "False", setId: "doomed", setTitle: "Anatomy", times: 1, lastExam: "e-doomed", createdAt: 1 });
    await repo.putMistake({ id: "m-kept", question: q, given: "False", setId: "kept", setTitle: "Physiology", times: 1, lastExam: "e-kept", createdAt: 1 });
    await repo.putExam({ id: "e-doomed", setId: "doomed", title: "Anatomy", minutes: 10, usedSec: 60, questions: [q], answers: ["False"], marks: [false], analyzed: true, score: 0, createdAt: 1 });
    await repo.putDraft({ id: "doomed", setId: "doomed", title: "Anatomy", questions: [q], minutes: 10, startedAt: 1, deadline: 2, answers: [], index: 0 });

    await repo.deleteSet("doomed");

    expect(await repo.getSet("doomed")).toBeUndefined();
    expect((await repo.listMistakes()).map((m) => m.id)).toEqual(["m-kept"]);
    expect(await repo.listExams()).toHaveLength(0);
    expect(await repo.getDraft("doomed")).toBeUndefined();
    expect(await repo.getSet("kept")).toBeTruthy();
  });
});
