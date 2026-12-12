import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Check, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Markdown } from '@/components/doctor/Markdown';
import { PageHeader, Panel } from '@/components/doctor/PageHeader';
import { QuestionInput } from '@/components/doctor/QuestionInput';
import { repo } from '@/lib/db';
import { autoGrade } from '@/lib/grading';
import { useI18n } from '@/lib/i18n';
import { useMistakes, useRefresh } from '@/lib/queries';
import { dueMistakes } from '@/lib/review';
import type { Mistake } from '@/lib/types';
import target from '@/assets/target.webp';

export const Route = createFileRoute('/mistakes')({
  head: () => ({ meta: [
    { title: 'Mistakes bank — The Doctor' }, { name: 'description', content: 'Retry the study questions you got wrong in exams.' },
    { property: 'og:title', content: 'Mistakes bank — The Doctor' }, { property: 'og:description', content: 'Review and master your exam mistakes.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }), component: MistakesPage,
});
function MistakesPage() {
  const { t } = useI18n();
  const mistakes = useMistakes().data ?? [];
  const refresh = useRefresh();
  const [retry, setRetry] = useState<Mistake[] | null>(null);
  const due = dueMistakes(mistakes);
  return <main><PageHeader title={t('mistakesTitle')} image={target} back /><Panel>
    {retry ? <Retry key={retry.map(m => m.id).join('|')} items={retry} onDone={() => setRetry(null)} /> : <>
      {due.length > 0 && <div className="mb-4 rounded-2xl border-s-4 border-gold-deep bg-card p-3 shadow-card">
        <p className="text-sm font-extrabold">{t('reviewTitle')}</p>
        <p className="mt-1 text-xs font-semibold text-muted-foreground">{t('reviewDueCount').replace('{n}', String(due.length))}</p>
        <ul className="mt-2 grid gap-2">{due.slice(0, 3).map(m => <li key={m.id} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 break-words text-sm font-bold [overflow-wrap:anywhere]" dir="auto">{m.question.question}</span>
          <Button size="sm" variant="soft" onClick={async () => { await repo.putMistake({ ...m, reviewedAt: Date.now() }); await refresh(); toast.success(t('reviewDoneToast')); }}>{t('reviewDone')}</Button>
        </li>)}</ul>
        <Button variant="glow" className="mt-3 w-full" onClick={() => setRetry(due)}>{t('reviewStart')}</Button>
      </div>}
      {mistakes.length > 0 && <Button variant="hero" size="xl" className="mb-4 w-full whitespace-normal" onClick={() => setRetry(mistakes)}><RotateCcw />{t('retryMistakes')}</Button>}
      {!mistakes.length && <p className="py-8 text-center font-bold text-muted-foreground">{t('noMistakes')}</p>}
      <ul className="grid gap-3">{mistakes.map(m => <li key={m.id} className="rounded-2xl border-s-4 border-destructive bg-card p-4 shadow-card">
        <div className="flex items-start gap-2"><h2 className="min-w-0 flex-1 break-words font-extrabold" dir="auto">{m.question.question}</h2><Button variant="ghost" size="icon" aria-label={t('delete')} onClick={async () => { if (window.confirm(t('deleteSetConfirm'))) { await repo.deleteMistake(m.id); await refresh(); } }}><Trash2 className="text-destructive" /></Button></div>
        <p className="mt-2 text-xs font-bold text-muted-foreground" dir="auto">{m.setTitle} · {m.topic} · {t('missedTimes').replace('{n}', String(m.times))}</p>
        <p className="mt-3 text-sm text-primary" dir="auto"><b>{t('correctAnswer')}: </b>{m.question.answer}</p>
        {m.explanation && <div className="mt-2 text-sm"><Markdown>{m.explanation}</Markdown></div>}
      </li>)}</ul>
    </>}
  </Panel></main>;
}
function Retry({ items, onDone }: { items: Mistake[]; onDone: () => void }) {
  const { t } = useI18n();
  const refresh = useRefresh();
  const [index, setIndex] = useState(0);
  const [given, setGiven] = useState('');
  const [checked, setChecked] = useState<boolean | null | undefined>(undefined);
  const [mastered, setMastered] = useState(0);
  const [busy, setBusy] = useState(false);
  const item = items[index];
  const mark = async (correct: boolean) => {
    setBusy(true);
    try {
      if (correct && item) { await repo.deleteMistake(item.id); setMastered(n => n + 1); }
      setChecked(correct); await refresh();
    } catch { toast.error(t('err_storage')); } finally { setBusy(false); }
  };
  if (!item) return <div className="py-8 text-center"><Check className="mx-auto size-12 text-success" /><h2 className="mt-4 font-extrabold">{t('mastered').replace('{n}', String(mastered))}</h2><Button variant="glow" className="mt-4" onClick={onDone}>{t('backToMistakes')}</Button></div>;
  return <div><p className="mb-4 font-bold text-muted-foreground">{t('questionOf')} {index + 1} {t('of')} {items.length}</p>
    <QuestionInput question={item.question} value={given} onChange={setGiven} disabled={checked !== undefined || busy} />
    {checked === undefined ? <Button className="mt-4 w-full" variant="glow" disabled={!given.trim() || busy} onClick={() => {
      const grade = autoGrade(item.question, given); if (grade === null) setChecked(null); else void mark(grade);
    }}>{t('checkAnswer')}</Button> : <div className="mt-4 border-t border-border pt-4">
      <p className={`font-extrabold ${checked ? 'text-success' : 'text-destructive'}`}>{t(checked ? 'correctLabel' : 'incorrectLabel')}</p>
      <p className="my-3 font-bold" dir="auto">{t('correctAnswer')}: {item.question.answer}</p>
      {item.explanation && <Markdown>{item.explanation}</Markdown>}
      {checked === null ? <div className="mt-3 flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void mark(true)}>{t('markRight')}</Button><Button disabled={busy} variant="soft" onClick={() => void mark(false)}>{t('markWrong')}</Button></div> : <Button variant="hero" className="mt-4 w-full" onClick={() => { setIndex(n => n + 1); setGiven(''); setChecked(undefined); }}>{t('nextQuestion')}</Button>}
    </div>}
    <Button variant="ghost" className="mt-3 w-full" disabled={busy} onClick={onDone}>{t('backToMistakes')}</Button>
  </div>;
}
