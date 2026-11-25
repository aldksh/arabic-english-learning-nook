import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { toast } from 'sonner';
import { generateFlashcards } from '@/lib/ai';
import { repo, uid } from '@/lib/db';
import { GeminiError } from '@/lib/gemini';
import { errorText, useI18n } from '@/lib/i18n';
import { useRefresh } from '@/lib/queries';
import { newCard } from '@/lib/srs';
import type { StudyDoc } from '@/lib/types';

export function useFlashcardGeneration() {
  const [busy, setBusy] = useState(false);
  const { t } = useI18n();
  const refresh = useRefresh();
  const navigate = useNavigate();
  const generate = async (doc: StudyDoc) => {
    if (busy) return;
    setBusy(true);
    try {
      const raw = await generateFlashcards(doc);
      const now = Date.now();
      const id = uid();
      await repo.putDeck({ id, title: doc.name, docId: doc.id, createdAt: now, updatedAt: now,
        cards: raw.map(c => newCard(uid(), c.front, c.back, now)) });
      await refresh();
      toast.success(t('flashMade').replace('{n}', String(raw.length)));
      await navigate({ to: '/flashcards/$deckId', params: { deckId: id } });
    } catch (e) {
      toast.error(errorText(t, e instanceof GeminiError ? e.kind : 'storage'));
    } finally { setBusy(false); }
  };
  return { generate, busy };
}
