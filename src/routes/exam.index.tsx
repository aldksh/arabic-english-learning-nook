import { createFileRoute, Link } from '@tanstack/react-router';
import { Clock, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader, Panel } from '@/components/doctor/PageHeader';
import { useI18n } from '@/lib/i18n';
import { useSets } from '@/lib/queries';
import target from '@/assets/target.webp';

export const Route = createFileRoute('/exam/')({
  head: () => ({ meta: [
    { title: 'Exam mode — The Doctor' }, { name: 'description', content: 'Pick a saved set of study questions and sit a timed exam.' },
    { property: 'og:title', content: 'Exam mode — The Doctor' }, { property: 'og:description', content: 'Timed exams with results and topic feedback.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: ExamPicker,
});

/** The exam door: pick which saved set to be examined on. */
function ExamPicker() {
  const { t, lang } = useI18n();
  const sets = useSets().data ?? [];

  return (
    <main>
      <PageHeader title={t('navExam')} subtitle={t('examPickHint')} image={target} back />
      <Panel>
        {sets.length === 0 ? (
          <div className="grid gap-3 rounded-3xl bg-card p-5 text-center shadow-card">
            <p className="text-sm font-semibold text-muted-foreground">{t('noSets')}</p>
            <Button asChild variant="glow" className="mx-auto rounded-full">
              <Link to="/questions"><Play /> {t('navQuestions')}</Link>
            </Button>
          </div>
        ) : (
          <ul className="grid gap-2.5">
            {sets.map((s) => (
              <li key={s.id}>
                <Link
                  to="/exam/$setId"
                  params={{ setId: s.id }}
                  className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-3xl bg-card p-3 shadow-card"
                >
                  <span
                    className={`grid size-12 shrink-0 place-items-center rounded-2xl font-display text-sm font-black ${
                      typeof s.lastScore === 'number' ? 'bg-gradient-gold text-gold-foreground' : 'bg-secondary text-secondary-foreground'
                    }`}
                  >
                    {typeof s.lastScore === 'number' ? `${Math.round(s.lastScore * 100)}%` : s.questions.length}
                  </span>
                  <div className={`min-w-0 ${lang === 'ar' ? 'text-right' : 'text-left'}`}>
                    <p className="whitespace-normal font-extrabold [overflow-wrap:anywhere]" dir="auto">{s.title}</p>
                    <p className="text-xs font-semibold text-muted-foreground">
                      {s.questions.length} {t('questionsCount')}
                    </p>
                  </div>
                  <span className="grid size-10 place-items-center rounded-full bg-gradient-gold text-gold-foreground shadow-gold">
                    <Clock className="size-5" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </main>
  );
}
