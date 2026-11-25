import { createFileRoute, Link } from '@tanstack/react-router';
import { Layers, Loader2, Play, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DocSelect } from '@/components/doctor/DocSelect';
import { KeyNotice } from '@/components/doctor/KeyNotice';
import { PageHeader, Panel } from '@/components/doctor/PageHeader';
import { useFlashcardGeneration } from '@/components/doctor/useFlashcardGeneration';
import { repo } from '@/lib/db';
import { useI18n } from '@/lib/i18n';
import { useDecks, useDocs, useRefresh } from '@/lib/queries';
import { dueCards } from '@/lib/srs';
import books from '@/assets/books.webp';

export const Route = createFileRoute('/flashcards/')({
  head: () => ({ meta: [
    { title: 'Flashcards — The Doctor' }, { name: 'description', content: 'Review your own lecture flashcards with spaced repetition.' },
    { property: 'og:title', content: 'Flashcards — The Doctor' }, { property: 'og:description', content: 'Question and answer flashcards from your study files.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }), component: FlashcardsPage,
});
function FlashcardsPage() {
  const { t } = useI18n();
  const decks = useDecks().data ?? [];
  const docs = useDocs().data ?? [];
  const refresh = useRefresh();
  const [docId, setDocId] = useState('');
  const { generate, busy } = useFlashcardGeneration();
  const selected = docs.find(d => d.id === docId) ?? docs[0];
  return <main><PageHeader title={t('flashTitle')} image={books} back /><Panel>
    <KeyNotice />
    <h2 className="mb-3 font-extrabold">{t('flashFromFile')}</h2>
    <DocSelect docs={docs} value={selected?.id ?? ''} onChange={setDocId} placeholder={t('chooseYourFile')} />
    <Button variant="hero" size="xl" className="mt-3 w-full whitespace-normal" disabled={!selected || busy} onClick={() => selected && void generate(selected)}>
      {busy ? <Loader2 className="animate-spin" /> : <Layers />}{t(busy ? 'generatingFlashcards' : 'genFlashcards')}
    </Button>
    <ul className="mt-6 grid gap-3">{decks.map(d => {
      const due = dueCards(d, Date.now()).length;
      return <li key={d.id} className="rounded-3xl bg-card p-4 shadow-card">
        <div className="flex items-start justify-between gap-2"><div className="min-w-0"><h2 className="break-words font-extrabold" dir="auto">{d.title}</h2>
        <p className="mt-1 text-sm font-bold text-muted-foreground">{d.cards.length} {t('cardsCount')} · <span className="text-primary">{due} {t('dueToday')}</span></p></div>
        <Button size="icon" variant="ghost" aria-label={t('delete')} onClick={async () => {
          if (!window.confirm(t('deleteDeckConfirm'))) return;
          await repo.deleteDeck(d.id); await refresh();
        }}><Trash2 className="text-destructive" /></Button></div>
        <Button asChild variant="glow" className="mt-3 w-full"><Link to="/flashcards/$deckId" params={{ deckId: d.id }}><Play />{t('studyNow')}</Link></Button>
      </li>;
    })}</ul>
    {!decks.length && <p className="mt-6 text-center font-bold text-muted-foreground">{t('noDecks')}</p>}
  </Panel></main>;
}
