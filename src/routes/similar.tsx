import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BookOpen, FileDown, FileQuestion, FileText, Hash, Lightbulb, Loader2, Play, Save, Trash2, Upload, WandSparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DocSelect } from "@/components/doctor/DocSelect";
import { Chip, FieldCard } from "@/components/doctor/FieldCard";
import { KeyNotice } from "@/components/doctor/KeyNotice";
import { PageHeader, Panel } from "@/components/doctor/PageHeader";
import { generateSimilar } from "@/lib/ai";
import { repo, uid } from "@/lib/db";
import { downloadWord, printHtml, questionsHtml, questionsPlainText } from "@/lib/export";
import { ACCEPT, ExtractError, extractFile } from "@/lib/extract";
import { GeminiError } from "@/lib/gemini";
import { errorText, useI18n } from "@/lib/i18n";
import { useDocs, useRefresh, useSimilar } from "@/lib/queries";
import wand from "@/assets/wand.webp";

export const Route = createFileRoute("/similar")({
  head: () => ({
    meta: [
      { title: "Similar Questions — The Doctor" },
      { name: "description", content: "Upload sample exam questions and a lecture to get new questions in the same style." },
      { property: "og:title", content: "Similar Questions — The Doctor" },
      { property: "og:description", content: "New exam questions in the same style as your sample, from your lecture." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SimilarPage,
});

const COUNTS = [5, 10, 15, 20, 30, 50];

function SimilarPage() {
  const { t, dir } = useI18n();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const docs = useDocs().data ?? [];
  const result = useSimilar().data ?? null;
  const [ref, setRef] = useState<{ name: string; text: string } | null>(null);
  const [refBusy, setRefBusy] = useState(false);
  const [docId, setDocId] = useState("");
  const [count, setCount] = useState(10);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!docId && docs[0]) setDocId(docs[0].id);
  }, [docs, docId]);

  const pickRef = async (f: File | undefined) => {
    if (!f) return;
    setRefBusy(true);
    try {
      const { text } = await extractFile(f);
      setRef({ name: f.name, text });
    } catch (e) {
      toast.error(errorText(t, e instanceof ExtractError || e instanceof GeminiError ? e.kind : "read"));
    } finally {
      setRefBusy(false);
    }
  };

  const run = async () => {
    const doc = docs.find((d) => d.id === docId);
    if (!ref || !doc) {
      toast.error(t("simNeed"));
      return;
    }
    setBusy(true);
    try {
      const questions = await generateSimilar(ref.text, doc, count);
      await repo.putSimilar({
        id: "latest",
        title: `${doc.name.replace(/\.[^.]+$/, "")} — ${t("navSimilar")}`,
        refName: ref.name,
        docId: doc.id,
        questions,
        createdAt: Date.now(),
      });
      await refresh();
    } catch (e) {
      toast.error(errorText(t, e instanceof GeminiError ? e.kind : "unknown"));
    } finally {
      setBusy(false);
    }
  };

  const startQuiz = async () => {
    if (!result) return;
    const id = uid();
    await repo.putSet({ id, title: result.title, docId: result.docId, source: "similar", questions: result.questions, createdAt: Date.now() });
    await refresh();
    navigate({ to: "/quiz/$quizId", params: { quizId: id } });
  };

  const saveToLibrary = async () => {
    if (!result) return;
    const text = questionsPlainText(result.questions);
    const now = Date.now();
    await repo.putDoc({
      id: uid(),
      name: `${result.title}.txt`,
      kind: "text",
      mime: "text/plain",
      size: new Blob([text]).size,
      text,
      createdAt: now,
      updatedAt: now,
      blob: new Blob([text], { type: "text/plain" }),
    });
    await refresh();
    toast.success(t("savedToLibrary"));
  };

  return (
    <main>
      <PageHeader title={t("simTitle")} subtitle={t("simSub")} image={wand} back />
      <Panel>
        <KeyNotice />
        <div className="grid gap-3">
          <FieldCard icon={FileQuestion} title={t("simRef")}>
            <button
              type="button"
              disabled={refBusy}
              onClick={() => input.current?.click()}
              className="flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-primary/35 bg-chip p-3 text-start"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                {refBusy ? <Loader2 className="size-5 animate-spin" /> : ref ? <FileText className="size-5" /> : <Upload className="size-5" />}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-bold" dir="auto">
                {ref ? ref.name : t("simRefPick")}
              </span>
            </button>
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => {
                void pickRef(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </FieldCard>

          <FieldCard icon={BookOpen} title={t("simDoc")} tone="blue">
            {docs.length ? (
              <DocSelect docs={docs} value={docId} onChange={setDocId} placeholder={t("simDoc")} />
            ) : (
              <p className="text-sm font-semibold text-muted-foreground">{t("noDocsForQuiz")}</p>
            )}
          </FieldCard>

          <FieldCard icon={Hash} title={t("simCount")} tone="gold">
            <div className="grid grid-cols-6 gap-1.5">
              {COUNTS.map((n) => (
                <Chip key={n} active={count === n} onClick={() => setCount(n)} className="px-0">
                  {n}
                </Chip>
              ))}
            </div>
          </FieldCard>

          <Button variant="glow" size="xl" className="mt-1 w-full" disabled={busy || !ref || !docId} onClick={run}>
            {busy ? <Loader2 className="animate-spin" /> : <WandSparkles />} {busy ? t("simBuilding") : t("simButton")}
          </Button>

          <div className="flex items-start gap-2 rounded-2xl bg-secondary p-3 text-sm font-semibold text-secondary-foreground">
            <Lightbulb className="size-5 shrink-0 text-gold-deep" />
            {t("simTip")}
          </div>
        </div>

        {result && (
          <section className="mt-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-black">{t("simResult")}</h2>
              <Button
                size="icon"
                variant="ghost"
                className="rounded-full text-destructive"
                aria-label={t("deleteSimilar")}
                onClick={async () => {
                  if (!window.confirm(t("deleteSimilarConfirm"))) return;
                  await repo.clearSimilar();
                  await refresh();
                }}
              >
                <Trash2 />
              </Button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button variant="hero" className="rounded-2xl" onClick={startQuiz}>
                <Play /> {t("startOnlineQuiz")}
              </Button>
              <Button variant="soft" className="rounded-2xl" onClick={saveToLibrary}>
                <Save /> {t("saveToLibrary")}
              </Button>
              <Button variant="outline" className="rounded-2xl" onClick={() => printHtml(questionsHtml(result.title, result.questions, true, dir))}>
                <FileDown /> {t("downloadPdf")}
              </Button>
              <Button
                variant="outline"
                className="rounded-2xl"
                onClick={() => downloadWord(result.title, questionsHtml(result.title, result.questions, true, dir))}
              >
                <FileText /> {t("downloadWord")}
              </Button>
            </div>
            <ol className="mt-3 grid gap-2.5">
              {result.questions.map((q, i) => (
                <li key={i} className="rounded-3xl bg-card p-4 text-sm shadow-card" dir="auto">
                  <p className="font-extrabold">
                    {i + 1}. {q.question}
                  </p>
                  {q.options && (
                    <ol className="mt-2 grid gap-1 ps-5" style={{ listStyleType: "upper-alpha" }}>
                      {q.options.map((o) => (
                        <li key={o} className={o === q.answer ? "font-extrabold text-success" : ""}>
                          {o}
                        </li>
                      ))}
                    </ol>
                  )}
                  <p className="mt-2 rounded-xl bg-secondary px-3 py-1.5 text-secondary-foreground">
                    <b>{t("answer")}:</b> {q.answer}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        )}
      </Panel>
    </main>
  );
}
