import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { BarChart3, Clock, FileText, Hash, Layers, ListChecks, Loader2, Play, Printer, Trash2, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { PrintMenu } from "@/components/doctor/PrintMenu";
import { DocSelect } from "@/components/doctor/DocSelect";
import { Chip, FieldCard } from "@/components/doctor/FieldCard";
import { FileIcon } from "@/components/doctor/FileIcon";
import { KeyNotice } from "@/components/doctor/KeyNotice";
import { PageHeader, Panel } from "@/components/doctor/PageHeader";
import { generateQuestions, subjectsOf } from "@/lib/ai";
import { repo, uid } from "@/lib/db";
import { GeminiError } from "@/lib/gemini";
import { errorText, useI18n } from "@/lib/i18n";
import { useDocs, useRefresh, useSets } from "@/lib/queries";
import type { Difficulty, QuestionSet, QuestionType } from "@/lib/types";
import target from "@/assets/target.webp";

export const Route = createFileRoute("/questions")({
  head: () => ({
    meta: [
      { title: "Questions — The Doctor" },
      { name: "description", content: "Generate multiple choice, true/false, short answer and fill-in-the-blank quizzes from your files." },
      { property: "og:title", content: "Questions — The Doctor" },
      { property: "og:description", content: "Generate practice quizzes from your study files." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: QuestionsPage,
});

const COUNTS = [5, 10, 15, 20, 30, 50];
const TYPES: QuestionType[] = ["mcq", "tf", "short", "essay", "blank"];
const DIFFS: Difficulty[] = ["easy", "medium", "hard"];

function QuestionsPage() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const docs = useDocs().data ?? [];
  const sets = useSets().data ?? [];
  const [docId, setDocId] = useState("");
  const [types, setTypes] = useState<QuestionType[]>(TYPES);
  const [count, setCount] = useState(10);
  const [diff, setDiff] = useState<Difficulty>("medium");
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<QuestionSet | null>(null);
  // "" = one file; a subject name = every file filed under it.
  const [subject, setSubject] = useState("");

  useEffect(() => {
    if (!docId && docs[0]) setDocId(docs[0].id);
  }, [docs, docId]);

  const subjects = subjectsOf(docs);
  const subjectDocs = subjects.find((s) => s.name === subject)?.docs ?? [];

  const toggleType = (ty: QuestionType) =>
    setTypes((cur) => (cur.includes(ty) ? cur.filter((x) => x !== ty) : [...cur, ty]));

  const run = async () => {
    const chosen = subject ? subjectDocs : [];
    const doc = chosen[0] ?? docs.find((d) => d.id === docId);
    if (!doc) {
      toast.error(t("noDocsForQuiz"));
      return;
    }
    if (!types.length) {
      toast.error(t("genPickType"));
      return;
    }
    setBusy(true);
    try {
      const questions = await generateQuestions(chosen.length ? chosen : doc, types, count, diff);
      const id = uid();
      await repo.putSet({
        id,
        title: chosen.length ? subject : doc.name.replace(/\.[^.]+$/, ""),
        docId: doc.id,
        source: "generate",
        questions,
        types,
        difficulty: diff,
        createdAt: Date.now(),
      });
      await refresh();
      navigate({ to: "/quiz/$quizId", params: { quizId: id } });
    } catch (e) {
      toast.error(errorText(t, e instanceof GeminiError ? e.kind : "unknown"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <PageHeader title={t("questionsTitle")} subtitle={t("questionsSub")} image={target} />
      <Panel>
        <KeyNotice />
        <div className="grid gap-3">
          {subjects.length > 0 && (
            <FieldCard icon={Layers} title={t("chooseSubject")} tone="blue">
              <div className="flex flex-wrap gap-2">
                <Chip active={!subject} onClick={() => setSubject("")} className="h-auto min-h-10 whitespace-normal px-3 py-2 text-sm">
                  {t("oneFile")}
                </Chip>
                {subjects.map((sub) => (
                  <Chip
                    key={sub.name}
                    active={subject === sub.name}
                    onClick={() => setSubject(sub.name)}
                    className="h-auto min-h-10 whitespace-normal px-3 py-2 text-sm"
                  >
                    {sub.name} · {sub.docs.length}
                  </Chip>
                ))}
              </div>
              <p className="mt-2 text-xs font-semibold text-muted-foreground">
                {subject ? `${t("wholeSubjectHint")}` : t("subjectHint")}{" "}
                <Link to="/library" className="font-extrabold text-primary underline">
                  {t("editGrouping")}
                </Link>
              </p>
            </FieldCard>
          )}

          <FieldCard icon={FileText} title={subject ? t("filesInSubject") : t("chooseYourFile")}>
            {subject ? (
              <ul className="grid gap-1.5">
                {subjectDocs.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 rounded-xl bg-secondary/60 px-2 py-1.5 text-sm font-semibold" dir="auto">
                    <FileIcon kind={d.kind} size="sm" />
                    <span className="min-w-0 break-words [overflow-wrap:anywhere]">{d.name}</span>
                  </li>
                ))}
              </ul>
            ) : docs.length ? (
              <DocSelect docs={docs} value={docId} onChange={setDocId} placeholder={t("chooseYourFile")} />
            ) : (
              <div className="text-sm font-semibold text-muted-foreground">
                {t("noDocsForQuiz")}{" "}
                <Link to="/library" className="font-extrabold text-primary underline">
                  {t("navLibrary")}
                </Link>
              </div>
            )}
          </FieldCard>

          <FieldCard icon={ListChecks} title={t("genTypes")} tone="blue">
            <div className="grid grid-cols-2 gap-2">
              {TYPES.map((ty) => (
                <Chip key={ty} active={types.includes(ty)} onClick={() => toggleType(ty)} className="min-h-12 h-auto min-w-0 whitespace-normal rounded-2xl px-2 py-2 text-sm">
                  {t(`type_${ty}`)}
                </Chip>
              ))}
            </div>
          </FieldCard>

          <FieldCard icon={Hash} title={t("genCount")} tone="gold">
            <div className="grid grid-cols-6 gap-1.5">
              {COUNTS.map((n) => (
                <Chip key={n} active={count === n} onClick={() => setCount(n)} className="px-0">
                  {n}
                </Chip>
              ))}
            </div>
          </FieldCard>

          <FieldCard icon={BarChart3} title={t("genDifficulty")} tone="green">
            <div className="grid grid-cols-3 gap-2">
              {DIFFS.map((d) => (
                <Chip key={d} active={diff === d} onClick={() => setDiff(d)} className="h-auto min-h-11 min-w-0 whitespace-normal px-2 py-2">
                  {t(`diff_${d}`)}
                </Chip>
              ))}
            </div>
          </FieldCard>

          <Button variant="hero" size="xl" className="mt-1 w-full" disabled={busy || !docs.length} onClick={run}>
            {busy ? <Loader2 className="animate-spin" /> : <Zap />} {busy ? t("generating") : t("genButton")}
          </Button>
        </div>

        <h2 className="mb-2 mt-7 font-display text-lg font-black">{t("savedSets")}</h2>
        {sets.length === 0 ? (
          <p className="rounded-3xl bg-card p-5 text-center text-sm font-semibold text-muted-foreground shadow-card">{t("noSets")}</p>
        ) : (
          <ul className="grid gap-2.5">
            {sets.map((s) => (
              <li key={s.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-3xl bg-card p-3 shadow-card">
                <span
                  className={`grid size-12 shrink-0 place-items-center rounded-2xl font-display text-sm font-black ${
                    typeof s.lastScore === "number" ? "bg-gradient-gold text-gold-foreground" : "bg-secondary text-secondary-foreground"
                  }`}
                >
                  {typeof s.lastScore === "number" ? `${Math.round(s.lastScore * 100)}%` : s.questions.length}
                </span>
                <div className={`min-w-0 ${lang === "ar" ? "text-right" : "text-left"}`}>
                  <p
                    className={`whitespace-normal font-extrabold [overflow-wrap:anywhere] ${lang === "ar" ? "text-right" : "text-left"}`}
                    dir="auto"
                  >
                    {s.title}
                  </p>
                  <p className="text-xs font-semibold text-muted-foreground">
                    {s.questions.length} {t("questionsCount")}
                    {s.source === "similar" ? ` · ${t("navSimilar")}` : s.difficulty ? ` · ${t(`diff_${s.difficulty}`)}` : ""}
                  </p>
                </div>
                <div className="col-span-2 flex items-center justify-end gap-2 border-t border-border pt-3">
                <Button asChild size="sm" variant="glow" className="rounded-full">
                  <Link to="/quiz/$quizId" params={{ quizId: s.id }}>
                    <Play /> {t("startQuiz")}
                  </Link>
                </Button>
                <PrintMenu
                  title={s.title}
                  questions={s.questions}
                  trigger={
                    <Button size="icon" variant="ghost" className="rounded-full" aria-label={t("printOptions")}>
                      <Printer />
                    </Button>
                  }
                >
                  <DropdownMenuItem onClick={() => void navigate({ to: '/exam/$setId', params: { setId: s.id } })}><Clock />{t('startExam')}</DropdownMenuItem>
                </PrintMenu>
                <Button
                  size="icon"
                  variant="ghost"
                  className="rounded-full text-destructive"
                  aria-label={t("delete")}
                  title={t("delete")}
                  onClick={() => setToDelete(s)}
                >
                  <Trash2 />
                </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <AlertDialog open={!!toDelete} onOpenChange={(open) => { if (!open) setToDelete(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("deleteSetTitle")}</AlertDialogTitle>
              <AlertDialogDescription className="break-words [overflow-wrap:anywhere]" dir="auto">
                {toDelete?.title}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <p className="text-sm font-semibold text-muted-foreground">{t("deleteSetBody")}</p>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={async () => {
                  const target = toDelete;
                  if (!target) return;
                  setToDelete(null);
                  await repo.deleteSet(target.id);
                  await refresh();
                  toast.success(t("deleteSetDone"));
                }}
              >
                {t("delete")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Panel>
    </main>
  );
}
