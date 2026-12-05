import { Link } from '@tanstack/react-router';
import { Loader2, Mic, Send, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { askFiles } from '@/lib/ai';
import { chunkDocs, citeSources, selectChunks } from '@/lib/ask';
import { repo, uid } from '@/lib/db';
import { GeminiError } from '@/lib/gemini';
import { errorText, useI18n } from '@/lib/i18n';
import { useAskHistory, useDocs, useRefresh } from '@/lib/queries';
import { Markdown } from './Markdown';

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null; start: () => void; stop: () => void; abort: () => void;
};
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

export function AskFiles() {
  const { t, lang, dir } = useI18n();
  const docs = useDocs().data ?? [];
  const messages = useAskHistory().data ?? [];
  const refresh = useRefresh();
  const [scope, setScope] = useState('all');
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const recognition = useRef<Recognition | null>(null);
  const pending = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const visible = messages.filter(m => m.scope === scope);

  useEffect(() => () => { recognition.current?.abort(); }, []);
  useEffect(() => { if (visible.length) end.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length, busy]);
  useEffect(() => { if (scope !== 'all' && !docs.some(d => d.id === scope)) setScope('all'); }, [docs, scope]);

  const speak = () => {
    if (listening) { recognition.current?.stop(); return; }
    const w = window as SpeechWindow;
    const Speech = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Speech) { toast.error(t('noSpeech')); return; }
    const r = new Speech();
    recognition.current = r;
    r.lang = lang === 'ar' ? 'ar-EG' : 'en-US'; r.continuous = false; r.interimResults = false;
    r.onresult = event => {
      const text = Array.from(event.results).map(result => result[0]?.transcript ?? '').join(' ');
      setQuestion(prev => [prev.trim(), text.trim()].filter(Boolean).join(' '));
    };
    r.onerror = event => { setListening(false); toast.error(t(event.error === 'not-allowed' ? 'micDenied' : 'noSpeech')); };
    r.onend = () => setListening(false);
    try { r.start(); setListening(true); } catch { toast.error(t('noSpeech')); }
  };

  const send = async () => {
    const text = question.trim();
    if (!text || pending.current) return;
    const selected = docs.filter(d => scope === 'all' || d.id === scope);
    if (!selected.length) { toast.error(t('askNoFiles')); return; }
    pending.current = true; setBusy(true); setError(''); recognition.current?.stop();
    try {
      const chunks = selectChunks(chunkDocs(selected), text);
      if (!chunks.length) { setError(t('err_empty')); return; }
      const response = await askFiles(text, chunks, visible.map(m => ({ role: m.role, text: m.text })), lang);
      const sources = citeSources(response.sources, chunks);
      const found = response.found && sources.length > 0;
      const now = Date.now();
      await repo.putAsk({ id: uid(), role: 'user', text, scope, createdAt: now });
      await repo.putAsk({ id: uid(), role: 'model', text: found ? response.answer : t('notInFiles'), scope, found, sources: found ? sources : [], createdAt: now + 1 });
      setQuestion(''); await refresh();
    } catch (e) { setError(errorText(t, e instanceof GeminiError ? e.kind : 'storage')); }
    finally { pending.current = false; setBusy(false); }
  };
  const label = (value: string) => value.replace(/Page /g, `${t('pageL')} `).replace(/Slide /g, `${t('slideL')} `).replace(/Sheet /g, `${t('sheetL')} `).replace(/Part /g, `${t('partL')} `);

  return <section className="min-w-0" aria-label={t('askTitle')}>
    <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <div className="min-w-0 flex-1"><label className="mb-2 block text-sm font-bold">{t('askScope')}</label>
        <Select value={scope} onValueChange={setScope} disabled={busy} dir={dir}>
          <SelectTrigger className="h-auto min-h-9 w-full min-w-0 overflow-hidden whitespace-normal bg-card text-start [&>span]:min-w-0 [&>span]:flex-1 [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:[overflow-wrap:anywhere] [&>svg]:shrink-0"><SelectValue /></SelectTrigger>
          <SelectContent className="w-[var(--radix-select-trigger-width)] min-w-0 max-w-[calc(100vw-2rem)] [&_[data-radix-select-viewport]]:min-w-0">
            <SelectItem value="all" className="min-w-0 ps-2 pe-8 text-start [&>span:last-child]:min-w-0 [&>span:last-child]:flex-1 [&>span:last-child]:whitespace-normal [&>span:last-child]:[overflow-wrap:anywhere] [&>span:first-child]:start-auto [&>span:first-child]:end-2">{t('allFiles')}</SelectItem>
            {docs.map(d => <SelectItem key={d.id} value={d.id} className="min-w-0 ps-2 pe-8 text-start [&>span:last-child]:min-w-0 [&>span:last-child]:flex-1 [&>span:first-child]:start-auto [&>span:first-child]:end-2"><span dir="auto" className="block min-w-0 whitespace-normal text-start [overflow-wrap:anywhere]">{d.name}</span></SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Button variant="ghost" size="icon" aria-label={t('clearChat')} title={t('clearChat')} disabled={busy || !messages.length} onClick={async () => {
        if (!window.confirm(t('deleteExplanationConfirm'))) return;
        try { await repo.clearAsk(); await refresh(); } catch { toast.error(t('err_storage')); }
      }}><Trash2 /></Button>
    </div>
    {!docs.length && <Button asChild variant="soft" className="w-full whitespace-normal"><Link to="/library">{t('askNoFiles')}</Link></Button>}
    <div className="grid gap-4" aria-live="polite">
      {visible.map(m => <article key={m.id} className={m.role === 'user' ? 'ms-8 rounded-2xl bg-secondary p-4 text-secondary-foreground' : 'min-w-0 border-b border-border py-4'}>
        {m.role === 'user' ? <p dir="auto" className="whitespace-pre-wrap break-words font-bold">{m.text}</p> : <>
          {m.found === false ? <p className="font-bold text-muted-foreground">{t('notInFiles')}</p> : <Markdown>{m.text}</Markdown>}
          {(m.sources?.length ?? 0) > 0 && <div className="mt-4 grid gap-2 border-t border-border pt-3"><p className="text-xs font-extrabold text-primary">{t('sourceLabel')}</p>
            {m.sources?.map(s => <div key={s.docId} className="flex min-w-0 items-center gap-2"><div className="min-w-0 flex-1 text-xs"><p dir="auto" className="break-words font-extrabold">{s.docName}</p><p className="text-muted-foreground">{label(s.label)}</p></div><Button asChild variant="soft" size="sm" disabled={!docs.some(d => d.id === s.docId)}><Link to="/doc/$docId" params={{ docId: s.docId }} search={{ q: undefined }}>{t('openFile')}</Link></Button></div>)}
          </div>}
        </>}
      </article>)}
      {busy && <p className="flex items-center gap-2 py-4 text-sm font-bold text-primary"><Loader2 className="size-4 animate-spin" />{t('searchingFiles')}</p>}
      <div ref={end} />
    </div>
    {error && <p role="alert" className="my-3 text-sm font-bold text-destructive">{error}</p>}
    <form className="mt-4 border-t border-border pt-4" onSubmit={e => { e.preventDefault(); void send(); }}>
      <Textarea dir="auto" value={question} onChange={e => setQuestion(e.target.value)} aria-label={t('askFilesPlaceholder')} placeholder={t('askFilesPlaceholder')} disabled={busy || !docs.length} className="min-h-24 resize-y bg-card" />
      <div className="mt-2 flex items-center justify-end gap-2">
        {listening && <span className="min-w-0 flex-1 text-xs font-bold text-primary">{t('listening')}</span>}
        <Button type="button" variant="soft" size="icon" title={t('speak')} aria-label={t('speak')} aria-pressed={listening} onClick={speak} disabled={busy || !docs.length}>{listening ? <Square /> : <Mic />}</Button>
        <Button type="submit" variant="hero" size="icon" aria-label={t('askTitle')} disabled={busy || !question.trim() || !docs.length}>{busy ? <Loader2 className="animate-spin" /> : <Send className="rtl:-scale-x-100" />}</Button>
      </div>
    </form>
  </section>;
}