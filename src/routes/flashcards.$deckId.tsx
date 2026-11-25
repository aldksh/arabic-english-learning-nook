import { createFileRoute, Link } from '@tanstack/react-router';
import { Check, Layers, Loader2, RotateCcw, Trophy } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PageHeader, Panel } from '@/components/doctor/PageHeader';
import { repo } from '@/lib/db';
import { useI18n } from '@/lib/i18n';
import { useDeck, useRefresh } from '@/lib/queries';
import { dueCards, review } from '@/lib/srs';
import type { Deck } from '@/lib/types';
import books from '@/assets/books.webp';

export const Route = createFileRoute('/flashcards/$deckId')({
  head: () => ({ meta: [
    { title: 'Flashcard review — The Doctor' }, { name: 'description', content: 'Review one flashcard at a time and save your next review date.' },
    { property: 'og:title', content: 'Flashcard review — The Doctor' }, { property: 'og:description', content: 'Recall, flip, and review your lecture cards.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }), component: DeckPage,
});
function DeckPage() {
  const { deckId } = Route.useParams();
  const query = useDeck(deckId);
  const { t } = useI18n();
  if (query.isPending) return <div className="grid min-h-64 place-items-center"><Loader2 className="animate-spin text-gold" /></div>;
  if (!query.data) return <main><PageHeader title={t('deckNotFound')} back /><Panel><Link to="/flashcards">{t('backToDecks')}</Link></Panel></main>;
  return <ReviewSession key={deckId} initial={query.data} />;
}
function ReviewSession({ initial }: { initial: Deck }) {
  const { t, dir } = useI18n();
  const refresh = useRefresh();
  const [deck, setDeck] = useState(initial);
  const [queue, setQueue] = useState(() => dueCards(initial, Date.now()).map(c => c.id));
  const [flipped, setFlipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [known, setKnown] = useState(0);
  const [again, setAgain] = useState(0);
  const repeated = useRef(new Set<string>());
  const startX = useRef<number | null>(null);
  const swiped = useRef(false);
  const card = deck.cards.find(c => c.id === queue[0]);
  const mark = async (knew: boolean) => {
    if (!card || !flipped || busy) return;
    setBusy(true);
    try {
      const next = { ...deck, cards: deck.cards.map(c => c.id === card.id ? review(c, knew, Date.now()) : c), updatedAt: Date.now() };
      await repo.putDeck(next);
      setDeck(next);
      const tail = queue.slice(1);
      if (!knew && !repeated.current.has(card.id)) { tail.push(card.id); repeated.current.add(card.id); }
      setQueue(tail); setFlipped(false);
      if (knew) setKnown(n => n + 1); else setAgain(n => n + 1);
      await refresh();
    } catch { toast.error(t('err_storage')); } finally { setBusy(false); }
  };
  return <main><PageHeader title={deck.title} subtitle={t('flashTitle')} back /><Panel>
    {card ? <>
      <div className="mb-4 flex items-center justify-between text-sm font-bold text-muted-foreground"><span><Layers className="inline size-4" /> {t('cardsLeft').replace('{n}', String(queue.length))}</span><span>{known + again} {t('reviewAnswers')}</span></div>
      <Button variant="ghost" className="relative h-80 w-full overflow-hidden whitespace-normal rounded-3xl border border-primary/20 bg-card p-6 text-center shadow-lift motion-safe:transition-transform motion-safe:duration-300"
        aria-label={t('flashFlip')} aria-pressed={flipped} disabled={busy}
        onPointerDown={e => { startX.current = e.clientX; swiped.current = false; }}
        onPointerUp={e => { const delta = e.clientX - (startX.current ?? e.clientX); startX.current = null;
          if (Math.abs(delta) > 60 && flipped) { swiped.current = true; void mark(dir === 'rtl' ? delta < 0 : delta > 0); }
        }} onClick={() => { if (!swiped.current) setFlipped(v => !v); swiped.current = false; }}>
        <span className="flex h-full w-full flex-col items-center justify-center gap-5"><span className="text-xs font-extrabold uppercase text-primary">{t(flipped ? 'flashAnswer' : 'flashQuestion')}</span>
        <span key={flipped ? 'back' : 'front'} dir="auto" className="max-h-52 w-full overflow-y-auto break-words text-2xl font-extrabold leading-relaxed motion-safe:animate-rise">{flipped ? card.back : card.front}</span></span>
      </Button>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button size="xl" variant="outline" className="whitespace-normal px-3 text-destructive" disabled={!flipped || busy} onClick={() => void mark(false)}><RotateCcw />{t('reviewAgain')}</Button>
        <Button size="xl" variant="hero" className="whitespace-normal px-3" disabled={!flipped || busy} onClick={() => void mark(true)}><Check />{t('knewIt')}</Button>
      </div>
    </> : <div className="flex flex-col items-center gap-4 py-8 text-center">
      <img src={books} alt="" width={120} height={120} />
      <Trophy className="size-10 text-gold-deep" /><h2 className="text-xl font-black">{t(known + again ? 'sessionDone' : 'allCaughtUp')}</h2>
      {(known + again) > 0 && <p className="font-bold text-muted-foreground">{t('sessionStats').replace('{k}', String(known)).replace('{a}', String(again))}</p>}
      <Button variant="soft" onClick={() => { setQueue(deck.cards.map(c => c.id)); repeated.current.clear(); setKnown(0); setAgain(0); }}>{t('practiceAll')}</Button>
      <Button asChild variant="glow"><Link to="/flashcards">{t('backToDecks')}</Link></Button>
    </div>}
  </Panel></main>;
}
