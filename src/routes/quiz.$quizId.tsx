import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, CheckCircle2, Loader2, Printer, RotateCcw, Trophy, X, XCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { PageHeader, Panel } from "@/components/doctor/PageHeader";
import { repo } from "@/lib/db";
import { PrintMenu } from "@/components/doctor/PrintMenu";
import { autoGrade, score } from "@/lib/grading";
import { useI18n } from "@/lib/i18n";
import { useRefresh, useSet } from "@/lib/queries";
import type { QuestionSet } from "@/lib/types";
import clipboard from "@/assets/clipboard.webp";

export const Route = createFileRoute("/quiz/$quizId")({
  head: () => ({
    meta: [
      { title: "Quiz — The Doctor" },
      { name: "description", content: "Answer practice questions one by one and see your score." },
      { property: "og:title", content: "Quiz — The Doctor" },
      { property: "og:description", content: "Take a practice quiz made from your study file." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: QuizPage,
});

function QuizPage() {
  const { quizId } = Route.useParams();
  const { t } = useI18n();
  const q = useSet(quizId);
  if (q.isPending)
    return (
      <div className="grid min-h-screen place-items-center">
        <Loader2 className="size-8 animate-spin text-gold" />
      </div>
    );
  if (!q.data)
    return (
      <main>
        <PageHeader title={t("quizNotFound")} back />
        <Panel>
          <Button asChild variant="glow" size="pill">
            <Link to="/questions">{t("backToQuestions")}</Link>
          </Button>
        </Panel>
      </main>
    );
  return <Quiz key={q.data.id} set={q.data} />;
}

function Quiz({ set }: { set: QuestionSet }) {
  const { t } = useI18n();
  const refresh = useRefresh();
  const [idx, setIdx] = useState(0);
  const [given, setGiven] = useState("");
  const [checked, setChecked] = useState<boolean | null | undefined>(undefined); // undefined = not checked, null = needs self-mark
  const [results, setResults] = useState<(boolean | undefined)[]>([]);
  const [done, setDone] = useState(false);

  const total = set.questions.length;
  const q = set.questions[idx];
  if (!q) return null;
  const answered = checked === true || checked === false;

  const check = (value = given) => {
    setGiven(value);
    const r = autoGrade(q, value);
    setChecked(r);
    if (r !== null) setResults((cur) => Object.assign([...cur], { [idx]: r }));
  };
  const selfMark = (ok: boolean) => {
    setChecked(ok);
    setResults((cur) => Object.assign([...cur], { [idx]: ok }));
  };
  const next = async () => {
    if (idx + 1 < total) {
      setIdx(idx + 1);
      setGiven("");
      setChecked(undefined);
      return;
    }
    const s = score(results, total);
    await repo.putSet({ ...set, lastScore: s.ratio });
    await refresh();
    setDone(true);
  };
  const retake = () => {
    setIdx(0);
    setGiven("");
    setChecked(undefined);
    setResults([]);
    setDone(false);
  };

  if (done) {
    const s = score(results, total);
    const pct = Math.round(s.ratio * 100);
    return (
      <main>
        <PageHeader title={t("resultTitle")} subtitle={set.title} image={clipboard} back />
        <Panel>
          <div className="flex flex-col items-center rounded-3xl bg-card p-6 text-center shadow-card">
            <span className="grid size-20 place-items-center rounded-full bg-gradient-gold text-gold-foreground shadow-gold">
              <Trophy className="size-10" />
            </span>
            <p className="mt-3 font-display text-5xl font-black text-primary">{pct}%</p>
            <p className="mt-1 font-bold text-muted-foreground">
              {s.right} / {s.total}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button variant="glow" size="pill" onClick={retake}>
                <RotateCcw /> {t("retake")}
              </Button>
              <PrintMenu
                title={set.title}
                questions={set.questions}
                trigger={
                  <Button variant="soft" size="pill">
                    <Printer /> {t("printOptions")}
                  </Button>
                }
              />
            </div>
            <Link to="/questions" className="mt-4 text-sm font-extrabold text-primary underline">
              {t("backToQuestions")}
            </Link>
          </div>
          <ol className="mt-4 grid gap-2">
            {set.questions.map((qq, i) => (
              <li key={i} className="flex gap-2 rounded-2xl bg-card p-3 text-sm shadow-card">
                {results[i] ? (
                  <CheckCircle2 className="size-5 shrink-0 text-success" />
                ) : (
                  <XCircle className="size-5 shrink-0 text-destructive" />
                )}
                <div dir="auto">
                  <p className="font-bold">{qq.question}</p>
                  <p className="text-muted-foreground">
                    {t("correctAnswer")}: <b className="text-foreground">{display(qq.answer, t)}</b>
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      </main>
    );
  }

  return (
    <main>
      <PageHeader title={set.title} subtitle={`${t("questionOf")} ${idx + 1} ${t("of")} ${total}`} image={clipboard} back />
      <Panel>
        <Progress value={((idx + (answered ? 1 : 0)) / total) * 100} className="mb-4 h-2.5 bg-secondary" />
        <div className="rounded-3xl bg-card p-5 shadow-card">
          <span className="rounded-full bg-secondary px-3 py-1 text-xs font-extrabold text-secondary-foreground">
            {t(`type_${q.type}`)}
          </span>
          <p className="mt-3 font-display text-lg font-extrabold leading-snug" dir="auto">
            {q.question}
          </p>

          {q.options && q.options.length > 0 ? (
            <div className="mt-4 grid gap-2">
              {q.options.map((o, i) => {
                const isAnswer = o === q.answer;
                const isGiven = o === given;
                const state = !answered ? "idle" : isAnswer ? "right" : isGiven ? "wrong" : "idle";
                return (
                  <button
                    key={o}
                    type="button"
                    disabled={answered}
                    onClick={() => check(o)}
                    dir="auto"
                    className={`flex items-center gap-3 rounded-2xl border-2 p-3 text-start text-sm font-bold transition-all ${
                      state === "right"
                        ? "border-success bg-success/10"
                        : state === "wrong"
                          ? "border-destructive bg-destructive/10"
                          : "border-border bg-chip hover:border-primary/50"
                    }`}
                  >
                    <span
                      className={`grid size-8 shrink-0 place-items-center rounded-xl text-xs font-black ${
                        state === "right"
                          ? "bg-success text-success-foreground"
                          : state === "wrong"
                            ? "bg-destructive text-destructive-foreground"
                            : "bg-secondary text-secondary-foreground"
                      }`}
                    >
                      {state === "right" ? <Check className="size-4" /> : state === "wrong" ? <X className="size-4" /> : q.type === "tf" ? "" : String.fromCharCode(65 + i)}
                    </span>
                    {q.type === "tf" ? display(o, t) : o}
                  </button>
                );
              })}
            </div>
          ) : (
            <form
              className="mt-4 grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (checked === undefined && given.trim()) check();
              }}
            >
              {q.type === "short" || q.type === "essay" ? <Textarea
                aria-label={t("typeAnswer")}
                value={given}
                onChange={(e) => setGiven(e.target.value)}
                disabled={checked !== undefined}
                dir="auto"
                placeholder={t("typeAnswer")}
                className={q.type === "essay" ? "min-h-56 rounded-2xl bg-chip" : "min-h-28 rounded-2xl bg-chip"}
              /> : <Input
                value={given}
                onChange={(e) => setGiven(e.target.value)}
                disabled={checked !== undefined}
                dir="auto"
                placeholder={t("typeAnswer")}
                className="h-12 rounded-2xl bg-chip"
              />}
              {checked === undefined && (
                <Button type="submit" variant="glow" size="pill" disabled={!given.trim()}>
                  {t("checkAnswer")}
                </Button>
              )}
            </form>
          )}

          {checked !== undefined && (
            <div
              className={`mt-4 rounded-2xl p-3 text-sm ${
                checked === true ? "bg-success/10" : checked === false ? "bg-destructive/10" : "bg-secondary"
              }`}
              dir="auto"
            >
              {checked !== null && (
                <p className={`font-extrabold ${checked ? "text-success" : "text-destructive"}`}>
                  {checked ? t("correctLabel") : t("incorrectLabel")}
                </p>
              )}
              <p className="mt-1">
                <b>{q.type === "short" || q.type === "essay" ? t("modelAnswer") : t("correctAnswer")}:</b> {display(q.answer, t)}
              </p>
              {q.explanation && <p className="mt-1 text-muted-foreground">{q.explanation}</p>}
              {checked === null && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button size="sm" className="rounded-full bg-success text-success-foreground hover:bg-success/90" onClick={() => selfMark(true)}>
                    <Check /> {t("markRight")}
                  </Button>
                  <Button size="sm" variant="destructive" className="rounded-full" onClick={() => selfMark(false)}>
                    <X /> {t("markWrong")}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {answered && (
          <Button variant="hero" size="xl" className="mt-4 w-full" onClick={next}>
            {idx + 1 < total ? t("nextQuestion") : t("seeResult")}
          </Button>
        )}
      </Panel>
    </main>
  );
}

function display(answer: string, t: ReturnType<typeof useI18n>["t"]) {
  if (answer === "True") return t("trueLabel");
  if (answer === "False") return t("falseLabel");
  return answer;
}
