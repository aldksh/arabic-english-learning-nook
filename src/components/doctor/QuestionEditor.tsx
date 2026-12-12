import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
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
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Chip } from "@/components/doctor/FieldCard";
import { repo } from "@/lib/db";
import { useI18n } from "@/lib/i18n";
import { useRefresh } from "@/lib/queries";
import type { Question, QuestionSet, QuestionType } from "@/lib/types";

const TYPES: QuestionType[] = ["mcq", "tf", "short", "blank", "essay"];

/** A blank question of the given type, ready for the hand-written form. */
export function emptyQuestion(type: QuestionType = "mcq"): Question {
  const base: Question = { type, question: "", answer: type === "tf" ? "True" : "" };
  if (type === "mcq") return { ...base, options: ["", ""] };
  if (type === "tf") return { ...base, options: ["True", "False"] };
  return base;
}

type Draft = { index: number | "new"; question: Question };

/**
 * Edit one saved set's questions by hand: add, change (including which option is
 * correct), delete a single question, or move it up and down inside the set.
 */
export function QuestionsEditor({ set, onClose }: { set: QuestionSet | null; onClose: () => void }) {
  const { t } = useI18n();
  const refresh = useRefresh();
  const [questions, setQuestions] = useState<Question[]>(set?.questions ?? []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [toDelete, setToDelete] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setQuestions(set?.questions ?? []);
    setDraft(null);
    setToDelete(null);
  }, [set?.id]);

  if (!set) return null;

  const save = async (next: Question[]) => {
    setBusy(true);
    try {
      await repo.putSet({ ...set, questions: next });
      setQuestions(next);
      await refresh();
      return true;
    } catch {
      toast.error(t("err_storage"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const commit = async (q: Question, index: number | "new") => {
    const next = index === "new" ? [...questions, q] : questions.map((old, i) => (i === index ? q : old));
    if (await save(next)) {
      setDraft(null);
      toast.success(index === "new" ? t("questionAdded") : t("questionUpdated"));
    }
  };

  const move = async (from: number, to: number) => {
    if (to < 0 || to >= questions.length) return;
    const next = [...questions];
    const row = next[from];
    if (!row) return;
    next.splice(from, 1);
    next.splice(to, 0, row);
    await save(next);
  };

  const remove = async (index: number) => {
    setToDelete(null);
    if (await save(questions.filter((_, i) => i !== index))) toast.success(t("questionDeleted"));
  };

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent className="max-h-[90svh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto rounded-3xl bg-panel p-4 text-foreground">
          <DialogHeader className="space-y-0.5 pe-6 text-start">
            <DialogTitle className="text-start font-display text-lg font-black">{t("editQuestions")}</DialogTitle>
            <p className="break-words text-xs font-semibold text-muted-foreground" dir="auto">
              {set.title} · {questions.length} {t("questionsCount")}
            </p>
          </DialogHeader>

          {draft ? (
            <QuestionForm
              key={`${draft.index}`}
              initial={draft.question}
              busy={busy}
              onCancel={() => setDraft(null)}
              onSave={(q) => void commit(q, draft.index)}
            />
          ) : (
            <div className="grid gap-3">
              <Button variant="glow" size="pill" className="w-full" onClick={() => setDraft({ index: "new", question: emptyQuestion() })}>
                <Plus /> {t("addQuestion")}
              </Button>

              {questions.length === 0 ? (
                <p className="rounded-3xl bg-card p-5 text-center text-sm font-semibold text-muted-foreground shadow-card">
                  {t("noQuestionsInSet")}
                </p>
              ) : (
                <ol className="grid gap-2.5">
                  {questions.map((q, i) => (
                    <li key={i} className="rounded-3xl bg-card p-3 shadow-card">
                      <div className="flex items-start gap-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-secondary text-xs font-black text-secondary-foreground">
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="whitespace-pre-wrap break-words text-sm font-extrabold leading-relaxed" dir="auto">
                            {q.question}
                          </p>
                          <p className="mt-1 break-words text-xs font-semibold text-muted-foreground" dir="auto">
                            {t(`type_${q.type}`)} · {t("correctAnswer")}:{" "}
                            <b className="text-foreground">{answerLabel(q.answer, t)}</b>
                          </p>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center justify-end gap-1 border-t border-border pt-2">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="rounded-full"
                          aria-label={t("moveUp")}
                          title={t("moveUp")}
                          disabled={busy || i === 0}
                          onClick={() => void move(i, i - 1)}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="rounded-full"
                          aria-label={t("moveDown")}
                          title={t("moveDown")}
                          disabled={busy || i === questions.length - 1}
                          onClick={() => void move(i, i + 1)}
                        >
                          <ArrowDown />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="rounded-full"
                          aria-label={t("edit")}
                          title={t("edit")}
                          disabled={busy}
                          onClick={() => setDraft({ index: i, question: q })}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="rounded-full text-destructive"
                          aria-label={t("delete")}
                          title={t("delete")}
                          disabled={busy}
                          onClick={() => setToDelete(i)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => { if (!open) setToDelete(null); }}>
        <AlertDialogContent className="rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteQuestionTitle")}</AlertDialogTitle>
            <AlertDialogDescription className="break-words [overflow-wrap:anywhere]" dir="auto">
              {toDelete !== null ? questions[toDelete]?.question : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="text-sm font-semibold text-muted-foreground">{t("deleteQuestionBody")}</p>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (toDelete !== null) void remove(toDelete); }}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function answerLabel(answer: string, t: ReturnType<typeof useI18n>["t"]) {
  if (answer === "True") return t("trueLabel");
  if (answer === "False") return t("falseLabel");
  return answer;
}

function QuestionForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: Question;
  busy: boolean;
  onSave: (q: Question) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [type, setType] = useState<QuestionType>(initial.type);
  const [text, setText] = useState(initial.question);
  const [options, setOptions] = useState<string[]>(
    initial.type === "mcq" ? (initial.options?.length ? initial.options : ["", ""]) : [],
  );
  const [correct, setCorrect] = useState<number>(() => {
    const at = initial.type === "mcq" ? (initial.options ?? []).indexOf(initial.answer) : -1;
    return at >= 0 ? at : 0;
  });
  const [answer, setAnswer] = useState(initial.answer);
  const [explanation, setExplanation] = useState(initial.explanation ?? "");
  const [error, setError] = useState("");

  const isChoice = type === "mcq" || type === "tf";
  const tfAnswer = answer === "False" ? "False" : "True";

  const pickType = (next: QuestionType) => {
    setError("");
    if (next === type) return;
    if (next === "mcq") {
      const seeded = options.length ? options : answer.trim() ? [answer, ""] : ["", ""];
      setOptions(seeded);
      const at = seeded.indexOf(answer);
      setCorrect(at >= 0 ? at : 0);
    } else if (next === "tf") {
      setAnswer(tfAnswer);
    } else if (isChoice) {
      setAnswer(type === "mcq" ? (options[correct] ?? "") : tfAnswer);
    }
    setType(next);
  };

  const setOption = (i: number, value: string) =>
    setOptions((cur) => cur.map((o, at) => (at === i ? value : o)));

  const removeOption = (i: number) => {
    setOptions((cur) => cur.filter((_, at) => at !== i));
    setCorrect((cur) => (i < cur ? cur - 1 : i === cur ? 0 : cur));
  };

  const submit = () => {
    const question = text.trim();
    if (!question) return setError(t("errQuestionText"));
    const explanationText = explanation.trim();
    if (type === "mcq") {
      const cleaned = options.map((o) => o.trim());
      if (cleaned.length < 2 || cleaned.some((o) => !o)) return setError(t("errQuestionOptions"));
      const at = Math.min(Math.max(correct, 0), cleaned.length - 1);
      return onSave({
        type,
        question,
        options: cleaned,
        answer: cleaned[at] ?? "",
        ...(explanationText ? { explanation: explanationText } : {}),
      });
    }
    if (type === "tf") {
      return onSave({ type, question, options: ["True", "False"], answer: tfAnswer, ...(explanationText ? { explanation: explanationText } : {}) });
    }
    const answerText = answer.trim();
    if (!answerText) return setError(t("errQuestionAnswer"));
    return onSave({ type, question, answer: answerText, ...(explanationText ? { explanation: explanationText } : {}) });
  };

  return (
    <div className="grid gap-3">
      <div>
        <p className="mb-2 text-sm font-extrabold">{t("genTypes")}</p>
        <div className="flex flex-wrap gap-1.5">
          {TYPES.map((ty) => (
            <Chip key={ty} active={type === ty} onClick={() => pickType(ty)} className="h-auto min-h-10 px-3 py-1.5 text-xs">
              {t(`type_${ty}`)}
            </Chip>
          ))}
        </div>
      </div>

      <label className="grid gap-1.5">
        <span className="text-sm font-extrabold">{t("questionText")}</span>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("questionTextPlaceholder")}
          dir="auto"
          className="min-h-24 rounded-2xl bg-chip"
        />
      </label>

      {type === "mcq" && (
        <div className="grid gap-2">
          <p className="text-sm font-extrabold">{t("optionsTitle")}</p>
          <p className="-mt-1 text-xs font-semibold text-muted-foreground">{t("correctOptionHint")}</p>
          {options.map((option, i) => (
            <div key={i} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCorrect(i)}
                aria-pressed={correct === i}
                aria-label={t("correctOption")}
                className={`grid size-9 shrink-0 place-items-center rounded-xl border-2 font-black transition-colors ${
                  correct === i
                    ? "border-success bg-success text-success-foreground"
                    : "border-border bg-chip text-muted-foreground"
                }`}
              >
                {correct === i ? <Check className="size-4" /> : <span className="text-xs">{String.fromCharCode(65 + i)}</span>}
              </button>
              <Input
                value={option}
                onChange={(e) => setOption(i, e.target.value)}
                placeholder={`${t("optionPlaceholder")} ${String.fromCharCode(65 + i)}`}
                dir="auto"
                className="h-11 rounded-2xl bg-chip"
              />
              <Button
                size="icon"
                variant="ghost"
                className="shrink-0 rounded-full text-destructive"
                aria-label={t("delete")}
                disabled={options.length <= 2}
                onClick={() => removeOption(i)}
              >
                <X />
              </Button>
            </div>
          ))}
          <Button variant="soft" size="sm" className="justify-self-start rounded-full" onClick={() => setOptions((cur) => [...cur, ""])}>
            <Plus /> {t("addOption")}
          </Button>
        </div>
      )}

      {type === "tf" && (
        <div>
          <p className="mb-2 text-sm font-extrabold">{t("correctAnswer")}</p>
          <div className="grid grid-cols-2 gap-2">
            <Chip active={tfAnswer === "True"} onClick={() => setAnswer("True")}>
              {t("trueLabel")}
            </Chip>
            <Chip active={tfAnswer === "False"} onClick={() => setAnswer("False")}>
              {t("falseLabel")}
            </Chip>
          </div>
        </div>
      )}

      {!isChoice && (
        <label className="grid gap-1.5">
          <span className="text-sm font-extrabold">{t("correctAnswer")}</span>
          {type === "essay" ? (
            <Textarea
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder={t("answerPlaceholder")}
              dir="auto"
              className="min-h-32 rounded-2xl bg-chip"
            />
          ) : (
            <Input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder={t("answerPlaceholder")}
              dir="auto"
              className="h-11 rounded-2xl bg-chip"
            />
          )}
          {type === "blank" && <span className="text-xs font-semibold text-muted-foreground">{t("blankAlternativesHint")}</span>}
        </label>
      )}

      <label className="grid gap-1.5">
        <span className="text-sm font-extrabold">{t("explanationTitle")}</span>
        <Textarea
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
          placeholder={t("explanationPlaceholder")}
          dir="auto"
          className="min-h-20 rounded-2xl bg-chip"
        />
      </label>

      {error && (
        <p className="rounded-2xl bg-destructive/10 p-3 text-sm font-bold text-destructive" dir="auto">
          {error}
        </p>
      )}

      <div className="sticky bottom-0 -mx-1 grid grid-cols-2 gap-2 bg-panel/95 py-2 backdrop-blur">
        <Button variant="soft" size="pill" disabled={busy} onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button variant="glow" size="pill" disabled={busy} onClick={submit}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />} {t("saveQuestion")}
        </Button>
      </div>
    </div>
  );
}
