import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Loader2, Play, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Chip } from '@/components/doctor/FieldCard';
import { PageHeader, Panel } from '@/components/doctor/PageHeader';
import { QuestionInput } from '@/components/doctor/QuestionInput';
import { repo, uid } from '@/lib/db';
import { EXAM_MINUTES, formatClock, gradeExam, suggestMinutes } from '@/lib/exam';
import { saveExam } from '@/lib/exam-save';
import { useI18n } from '@/lib/i18n';
import { useRefresh, useSet } from '@/lib/queries';
import type { ExamDraft, QuestionSet } from '@/lib/types';
import target from '@/assets/target.webp';

export const Route = createFileRoute('/exam/$setId')({
  head: () => ({ meta: [
    { title: 'Exam mode — The Doctor' }, { name: 'description', content: 'Take a timed exam from a saved set of study questions.' },
    { property: 'og:title', content: 'Exam mode — The Doctor' }, { property: 'og:description', content: 'Timed exams with results and topic feedback.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }), component: ExamPage,
});
function ExamPage() {
  const { setId } = Route.useParams();
  const { t } = useI18n();
  const setQ = useSet(setId);
  if (setQ.isPending) return <div className="grid min-h-64 place-items-center"><Loader2 className="animate-spin text-gold" /></div>;
  if (!setQ.data?.questions.length) return <main><PageHeader title={t('quizNotFound')} back /><Panel><Link to="/questions">{t('backToQuestions')}</Link></Panel></main>;
  return <Exam key={setId} set={setQ.data} />;
}
function Exam({ set }: { set: QuestionSet }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const [minutes, setMinutes] = useState(suggestMinutes(set.questions.length));
  const [draft, setDraft] = useState<ExamDraft | null>(null);
  const [ready, setReady] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const latest = useRef<ExamDraft | null>(null);
  const saving = useRef(Promise.resolve());
  const submitted = useRef(false);

  useEffect(() => {
    let active = true;
    void repo.getDraft(set.id).then(d => {
      if (!active) return;
      if (d) { latest.current = d; setDraft(d); setRemaining(Math.max(0, Math.ceil((d.deadline - Date.now()) / 1000))); }
      setReady(true);
    }).catch(() => { toast.error(t('err_storage')); if (active) setReady(true); });
    return () => { active = false; };
  }, [set.id, t]);

  const submit = useCallback(async (expired = false) => {
    const current = latest.current;
    if (!current || submitted.current) return;
    submitted.current = true; setBusy(true);
    try {
      await saving.current;
      const marks = gradeExam(current.questions, current.answers);
      const result = await saveExam({ id: current.id + '-result', setId: current.setId, title: current.title,
        questions: current.questions, answers: current.answers, marks, minutes: current.minutes,
        usedSec: Math.min(current.minutes * 60, Math.floor((Date.now() - current.startedAt) / 1000)),
        analyzed: false, score: 0, createdAt: Date.now() });
      await repo.deleteDraft(set.id); await refresh();
      if (expired) toast(t('timeUp'));
      await navigate({ to: '/results/$examId', params: { examId: result.id } });
    } catch { submitted.current = false; setBusy(false); toast.error(t('err_storage')); }
  }, [navigate, refresh, set.id, t]);

  useEffect(() => {
    if (!draft) return;
    const tick = () => {
      const sec = Math.max(0, Math.ceil((draft.deadline - Date.now()) / 1000));
      setRemaining(sec);
      if (sec === 0) void submit(true);
    };
    tick(); const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [draft?.deadline, submit]);

  const updateDraft = (next: ExamDraft) => {
    latest.current = next; setDraft(next);
    saving.current = saving.current.then(() => repo.putDraft(next)).catch(() => { toast.error(t('err_storage')); });
  };
  const begin = async () => {
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) return;
    setBusy(true);
    const now = Date.now();
    const next: ExamDraft = { id: set.id, setId: set.id, title: set.title, questions: set.questions,
      minutes, startedAt: now, deadline: now + minutes * 60000, answers: set.questions.map(() => ''), index: 0 };
    // A unique result id is retained while a draft survives reloads.
    next.id = uid();
    // Storage is indexed by set id; use a stable result identifier derived from start time instead.
    next.id = set.id;
    try { await repo.putDraft(next); latest.current = next; setDraft(next); setRemaining(minutes * 60); }
    catch { toast.error(t('err_storage')); } finally { setBusy(false); }
  };
  const q = draft?.questions[draft.index];
  const answered = draft?.answers.filter(a => a.trim()).length ?? 0;
  return <main><PageHeader title={t('examMode')} subtitle={set.title} image={draft ? undefined : target} /><Panel>
    {!ready ? <Loader2 className="mx-auto animate-spin" /> : !draft ? <>
      <h2 className="mb-3 font-extrabold">{t('examMinutes')}</h2>
      <div className="grid grid-cols-4 gap-2">{EXAM_MINUTES.map(m => <Chip key={m} active={minutes === m} onClick={() => setMinutes(m)}>{m}</Chip>)}</div>
      <label className="mt-4 block text-sm font-bold" htmlFor="exam-minutes">{t('customMinutes')}</label>
      <Input id="exam-minutes" type="number" min={1} max={180} value={minutes} onChange={e => setMinutes(Number(e.target.value))} className="mt-2 h-12 bg-card" />
      <Button variant="hero" size="xl" className="mt-5 w-full" disabled={busy || !Number.isInteger(minutes) || minutes < 1 || minutes > 180} onClick={() => void begin()}><Play />{t('beginExam')}</Button>
    </> : q ? <>
      <div className={`sticky top-0 z-20 -mx-4 flex items-center justify-between gap-3 bg-panel px-4 py-3 font-extrabold ${remaining <= 60 ? 'text-destructive' : 'text-primary'}`}>
        <span className="flex items-center gap-2"><Clock className="size-5" />{t('timeLeft')}</span><span dir="ltr" className="font-display text-2xl tabular-nums" role="timer">{formatClock(remaining)}</span>
      </div>
      <Progress className="my-3" value={100 * answered / draft.questions.length} />
      <p className="mb-4 text-sm font-bold text-muted-foreground">{t('questionOf')} {draft.index + 1} {t('of')} {draft.questions.length}</p>
      <QuestionInput question={q} value={draft.answers[draft.index] ?? ''} disabled={busy || remaining === 0}
        onChange={value => { const answers = [...draft.answers]; answers[draft.index] = value; updateDraft({ ...draft, answers }); }} />
      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button variant="soft" disabled={busy || draft.index === 0} onClick={() => updateDraft({ ...draft, index: draft.index - 1 })}>{t('prevQuestion')}</Button>
        <Button variant="glow" disabled={busy || draft.index + 1 === draft.questions.length} onClick={() => updateDraft({ ...draft, index: draft.index + 1 })}>{t('nextQuestion')}</Button>
      </div>
      <p className="mt-4 text-center text-sm font-bold text-muted-foreground">{t('answeredOf').replace('{n}', String(answered)).replace('{total}', String(draft.questions.length))}</p>
      <Button variant="hero" size="xl" className="mt-4 w-full" disabled={busy} onClick={() => {
        const missing = draft.questions.length - answered;
        if (window.confirm(missing ? t('finishConfirm').replace('{n}', String(missing)) : t('finishConfirmAll'))) void submit();
      }}>{busy ? <Loader2 className="animate-spin" /> : <Send />}{t('finishExam')}</Button>
    </> : null}
  </Panel></main>;
}
