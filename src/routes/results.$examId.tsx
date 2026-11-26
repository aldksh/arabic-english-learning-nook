import { createFileRoute, Link } from '@tanstack/react-router';
import { CheckCircle2, Loader2, Printer, Sparkles, Trophy, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Markdown } from '@/components/doctor/Markdown';
import { PageHeader, Panel } from '@/components/doctor/PageHeader';
import { PrintMenu } from '@/components/doctor/PrintMenu';
import { analyzeExam } from '@/lib/ai';
import { formatClock, topicBreakdown } from '@/lib/exam';
import { saveExam } from '@/lib/exam-save';
import { GeminiError, useGeminiKey } from '@/lib/gemini';
import { errorText, useI18n } from '@/lib/i18n';
import { useExam, useRefresh } from '@/lib/queries';
import type { ExamResult } from '@/lib/types';
import clipboard from '@/assets/clipboard.webp';

export const Route = createFileRoute('/results/$examId')({
  head: () => ({ meta: [
    { title: 'Exam results — The Doctor' }, { name: 'description', content: 'Review your exam score, answers, and weak study topics.' },
    { property: 'og:title', content: 'Exam results — The Doctor' }, { property: 'og:description', content: 'Review exam mistakes and feedback by topic.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }), component: ResultPage,
});
function ResultPage() {
  const { examId } = Route.useParams();
  const { t } = useI18n();
  const query = useExam(examId);
  if (query.isPending) return <div className="grid min-h-64 place-items-center"><Loader2 className="animate-spin text-gold" /></div>;
  if (!query.data) return <main><PageHeader title={t('examNotFound')} back /><Panel><Link to="/questions">{t('backToQuestions')}</Link></Panel></main>;
  return <Results key={examId} result={query.data} />;
}
function Results({ result }: { result: ExamResult }) {
  const { t } = useI18n();
  const refresh = useRefresh();
  const { record } = useGeminiKey();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const auto = useRef(false);
  const analyze = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const analysis = await analyzeExam(result.questions, result.answers, result.marks);
      if (analysis.topics.some(topic => !topic) || analysis.marks.some(mark => mark === null)) throw new GeminiError('parse');
      await saveExam({ ...result, ...analysis, analyzed: true }); await refresh();
    } catch (e) { setError(errorText(t, e instanceof GeminiError ? e.kind : 'storage')); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (record?.key && !result.analyzed && !auto.current) { auto.current = true; void analyze(); }
  }, [record?.key, result.analyzed]);
  const mark = async (index: number, correct: boolean) => {
    const marks = [...result.marks]; marks[index] = correct;
    try { await saveExam({ ...result, marks }); await refresh(); } catch { toast.error(t('err_storage')); }
  };
  const unresolved = result.marks.includes(null);
  const topics = topicBreakdown(result.marks, result.topics, t('generalTopic'));
  const wrong = result.marks.filter(m => m === false).length;
  return <main><PageHeader title={t('examResults')} subtitle={result.title} image={clipboard} back /><Panel>
    <div className="flex flex-col items-center gap-2 py-3 text-center"><Trophy className="size-12 text-gold-deep" />
      <p className="font-display text-5xl font-black text-primary">{Math.round(result.score * 100)}%</p>
      <p className="font-bold">{result.marks.filter(m => m === true).length} {t('rightCount')} · {wrong} {t('wrongCount')}</p>
      {unresolved && <p className="text-sm font-bold text-destructive">{t('provisionalScore')}</p>}
      <p className="text-sm font-bold text-muted-foreground">{t('timeUsed')}: <b dir="ltr">{formatClock(result.usedSec)}</b></p>
    </div>
    {!result.analyzed && <div className="my-4 border-y border-border py-4">
      {!record?.key && <p className="mb-3 text-sm text-muted-foreground">{t('analysisNeedsKey')}</p>}
      {error && <p role="alert" className="mb-3 text-sm font-bold text-destructive">{error}</p>}
      <Button variant="glow" className="h-auto min-h-11 w-full whitespace-normal py-3" disabled={busy || !record?.key} onClick={() => void analyze()}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />}{t(busy ? 'analyzing' : 'retry')}</Button>
      {!record?.key && <Button asChild variant="soft" className="mt-2 w-full"><Link to="/settings">{t('openSettings')}</Link></Button>}
    </div>}
    {result.topics?.some(Boolean) && <section className="my-5">
      <h2 className="mb-3 text-lg font-extrabold">{t('byTopic')}</h2>
      {topics.map(s => <div key={s.topic} className="mb-4"><div className="mb-1 flex justify-between gap-3 text-sm font-bold"><span dir="auto" className={s.weak ? 'text-destructive' : 'text-primary'}>{s.topic} {s.weak && `· ${t('weakTopic')}`}</span><span>{s.right}/{s.total}</span></div><Progress value={s.ratio * 100} /></div>)}
    </section>}
    {wrong > 0 && <Button asChild variant="hero" className="my-3 w-full"><Link to="/mistakes">{t('openMistakes')} ({wrong})</Link></Button>}
    <div className="grid gap-3">{result.questions.map((q, i) => <article key={i} className={`rounded-2xl border-s-4 bg-card p-4 shadow-card ${result.marks[i] === true ? 'border-success' : result.marks[i] === false ? 'border-destructive' : 'border-gold'}`}>
      <div className="mb-2 flex items-start gap-2">{result.marks[i] === true ? <CheckCircle2 className="mt-1 size-5 shrink-0 text-success" /> : <XCircle className="mt-1 size-5 shrink-0 text-destructive" />}<h3 className="break-words font-extrabold" dir="auto">{i + 1}. {q.question}</h3></div>
      <p className="whitespace-pre-wrap text-sm" dir="auto"><b>{t('yourAnswer')}: </b>{result.answers[i] || t('noAnswer')}</p>
      <p className="mt-2 whitespace-pre-wrap text-sm text-primary" dir="auto"><b>{t('correctAnswer')}: </b>{q.answer}</p>
      {(result.feedback?.[i] || q.explanation) && <div className="mt-3 text-sm"><Markdown>{result.feedback?.[i] || q.explanation || ''}</Markdown></div>}
      {result.marks[i] === null && <div className="mt-3"><p className="text-sm font-bold">{t('needsMarking')}</p><div className="mt-2 flex gap-2"><Button variant="soft" disabled={busy} onClick={() => void mark(i, true)}>{t('markRight')}</Button><Button variant="outline" disabled={busy} onClick={() => void mark(i, false)}>{t('markWrong')}</Button></div></div>}
    </article>)}</div>
    <div className="mt-5 grid gap-3"><PrintMenu title={result.title} questions={result.questions} trigger={<Button variant="soft" className="w-full"><Printer />{t('printOptions')}</Button>} />
      <Button asChild variant="glow"><Link to="/exam/$setId" params={{ setId: result.setId }}>{t('retakeExam')}</Link></Button>
      <Button asChild variant="soft"><Link to="/questions">{t('backToQuestions')}</Link></Button>
    </div>
  </Panel></main>;
}
