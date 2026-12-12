import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Bookmark, ExternalLink, FileText, ImagePlus, Mic, Pencil, Plus, Square, X, Layers, Loader2, MoreVertical, Printer, RotateCcw, Send, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Chip } from "@/components/doctor/FieldCard";
import { FileIcon, formatSize } from "@/components/doctor/FileIcon";
import { KeyNotice } from "@/components/doctor/KeyNotice";
import { Markdown } from "@/components/doctor/Markdown";
import { PageHeader, Panel } from "@/components/doctor/PageHeader";
import { ContentView } from "@/components/doctor/Slides";
import { ListenLecture } from "@/components/doctor/ListenLecture";
import { SpeakButton } from "@/components/doctor/SpeakButton";
import { useFlashcardGeneration } from "@/components/doctor/useFlashcardGeneration";
import { repo, uid } from "@/lib/db";
import { getSummary, makeSummary, type LectureSummary } from "@/lib/summary";
import { liveRun, rememberDoc, rememberScroll, rememberVisit, scrollFor } from "@/lib/explain-session";
import { printSection, printSheet } from "@/lib/export";
import { blobToBase64, docContext, GeminiError, stream, TUTOR_SYSTEM, type Content } from "@/lib/gemini";
import { errorText, useI18n } from "@/lib/i18n";
import { EXAM_EVE, QUICK_ACTIONS } from "@/lib/quick-actions";
import { useDoc, useMessages, useNotes, useRefresh } from "@/lib/queries";
import type { ChatMessage, StudyDoc } from "@/lib/types";

export const Route = createFileRoute("/doc/$docId")({
  validateSearch: (s: Record<string, unknown>): { q: string | undefined } => ({
    q: typeof s["q"] === "string" ? (s["q"] as string) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Study session — The Doctor" },
      { name: "description", content: "Ask The Doctor anything about your study file and get clear explanations." },
      { property: "og:title", content: "Study session — The Doctor" },
      { property: "og:description", content: "Explanations, summaries and examples from your own study file." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DocPage,
});

function DocPage() {
  const { docId } = Route.useParams();
  const { q } = Route.useSearch();
  const { t } = useI18n();
  const docQ = useDoc(docId);

  if (docQ.isPending) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Loader2 className="size-8 animate-spin text-gold" />
      </div>
    );
  }
  if (!docQ.data) {
    return (
      <main>
        <PageHeader title={t("docNotFound")} back />
        <Panel>
          <Button asChild variant="glow" size="pill">
            <Link to="/library">{t("navLibrary")}</Link>
          </Button>
        </Panel>
      </main>
    );
  }
  return <Session doc={docQ.data} initialQ={q} />;
}

/** How far down the answer he is, 0–100. */
function scrollPercent() {
  if (typeof window === "undefined") return 0;
  const span = document.documentElement.scrollHeight - window.innerHeight;
  if (span <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((window.scrollY / span) * 100)));
}

function Session({ doc, initialQ }: { doc: StudyDoc; initialQ: string | undefined }) {
  const { t, dir } = useI18n();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const flash = useFlashcardGeneration();
  const msgs = useMessages(doc.id).data ?? [];
  const notes = useNotes(doc.id).data ?? [];
  const [input, setInput] = useState("");
  // The answer being written lives outside the page, so leaving the tab does not lose it.
  const live = useSyncExternalStore(liveRun.subscribe, liveRun.get, () => null);
  const finishedRuns = useSyncExternalStore(liveRun.subscribe, liveRun.finishedCount, () => 0);
  const streaming = live?.docId === doc.id ? live.text : "";
  const pending = live?.docId === doc.id;
  const [error, setError] = useState<{ kind: string; prompt: string; media?: ChatMessage["media"] | null } | null>(null);
  const [tab, setTab] = useState("chat");
  const [sheet, setSheet] = useState<LectureSummary | null>(null);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const autoSent = useRef(false);
  const [media, setMedia] = useState<ChatMessage["media"] | null>(null);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const mediaUrl = (m: NonNullable<ChatMessage["media"]>) => URL.createObjectURL(m.blob);
  const toggleRecord = async () => {
    if (recording) { recorder.current?.stop(); return; }
    try {
      const streamIn = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(streamIn);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      r.onstop = () => {
        streamIn.getTracks().forEach((tr) => tr.stop());
        setRecording(false);
        const mime = (r.mimeType || "audio/webm").split(";")[0] ?? "audio/webm";
        if (parts.length) setMedia({ kind: "audio", mime, blob: new Blob(parts, { type: mime }) });
      };
      recorder.current = r;
      r.start();
      setRecording(true);
    } catch {
      toast.error(t("micDenied"));
    }
  };

  // Coming back to a file he was reading: hold his place instead of jumping to the end.
  const pendingScroll = useRef<number | null>(scrollFor(doc.id) || null);
  useEffect(() => {
    rememberDoc(doc.id);
    rememberVisit({ id: doc.id, name: doc.name, at: Date.now(), pct: scrollPercent() });
  }, [doc.id, doc.name]);
  useEffect(() => {
    const y = pendingScroll.current;
    if (y == null || !msgs.length) return;
    const id = window.setTimeout(() => {
      window.scrollTo(0, y);
      pendingScroll.current = null;
    }, 120);
    return () => window.clearTimeout(id);
  }, [msgs.length]);
  useEffect(() => {
    let timer = 0;
    const onScroll = () => {
      const y = window.scrollY;
      const pct = scrollPercent();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        rememberScroll(doc.id, y);
        rememberVisit({ id: doc.id, name: doc.name, at: Date.now(), pct });
      }, 150);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(timer);
    };
  }, [doc.id]);
  useEffect(() => {
    if (pendingScroll.current != null) return;
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs.length, streaming]);
  // A run that finished while he was on another tab: pull the saved answer in.
  useEffect(() => {
    if (finishedRuns) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishedRuns]);

  /** The one-page sheet: from the phone when it was made before, otherwise written now and saved. */
  const openSheet = async () => {
    if (sheetBusy) return;
    setSheetBusy(true);
    try {
      setSheet((await getSummary(doc.id)) ?? (await makeSummary(doc)));
    } catch (e) {
      toast.error(errorText(t, e instanceof GeminiError ? e.kind : "unknown"));
    } finally {
      setSheetBusy(false);
    }
  };

  const ask = async (prompt: string, attached: ChatMessage["media"] | null = null) => {
    const text = prompt.trim() || (attached ? t(attached.kind === "image" ? "imageDefaultPrompt" : "voiceDefaultPrompt") : "");
    if (!text || pending) return;
    setMedia(null);
    setError(null);
    setInput("");
    setTab("chat");
    const history = await repo.listMessages(doc.id);
    const userMsg: ChatMessage = { id: uid(), docId: doc.id, role: "user", text, ...(attached ? { media: attached } : {}), createdAt: Date.now() };
    await repo.putMessage(userMsg);
    await refresh();
    liveRun.start(doc.id);
    const contents: Content[] = [
      { role: "user", parts: [{ text: docContext(doc.name, doc.text) }] },
      { role: "model", parts: [{ text: "I've read the file. What would you like to know?" }] },
      ...history.slice(-20).map((m) => ({ role: m.role, parts: [{ text: m.text }] }) as Content),
      { role: "user", parts: attached ? [{ inlineData: { mimeType: attached.mime, data: await blobToBase64(attached.blob) } }, { text }] : [{ text }] },
    ];
    try {
      const full = await stream({ system: TUTOR_SYSTEM, contents }, (t) => liveRun.update(doc.id, t));
      await repo.putMessage({ id: uid(), docId: doc.id, role: "model", text: full, createdAt: Date.now() });
      await repo.putDoc({ ...doc, updatedAt: Date.now() });
    } catch (e) {
      setError({ kind: e instanceof GeminiError ? e.kind : "unknown", prompt: text, media: attached });
    } finally {
      liveRun.end(doc.id);
      await refresh();
    }
  };

  useEffect(() => {
    if (initialQ && !autoSent.current) {
      autoSent.current = true;
      navigate({ to: "/doc/$docId", params: { docId: doc.id }, search: { q: undefined }, replace: true });
      void ask(initialQ);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQ]);

  const addNote = async () => {
    const text = noteDraft.trim();
    if (!text) return;
    await repo.putNote({ id: uid(), docId: doc.id, text, createdAt: Date.now() });
    setNoteDraft("");
    await refresh();
    toast.success(t("noteSaved"));
  };

  const saveEdit = async () => {
    if (!editing) return;
    const text = editing.text.trim();
    const original = notes.find((n) => n.id === editing.id);
    if (!text || !original) {
      setEditing(null);
      return;
    }
    await repo.putNote({ ...original, text });
    setEditing(null);
    await refresh();
    toast.success(t("noteSaved"));
  };

  const saveNote = async (text: string) => {
    await repo.putNote({ id: uid(), docId: doc.id, text, createdAt: Date.now() });
    await refresh();
    toast.success(t("noteSaved"));
  };

  const openOriginal = () => {
    if (!doc.blob) return;
    const url = URL.createObjectURL(doc.blob);
    window.open(url, "_blank");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const printSheetNow = () => {
    const body = document.getElementById("sheet-body")?.innerHTML ?? "";
    if (body) printSheet(doc.name, body, dir);
  };

  const print = () => {
    const html =
      tab === "notes"
        ? document.getElementById("notes-print")?.innerHTML
        : tab === "content"
          ? `<pre style="white-space:pre-wrap;font-family:inherit">${doc.text.replace(/</g, "&lt;")}</pre>`
          : chatRef.current?.innerHTML;
    printSection(doc.name, html ?? "", dir);
  };

  return (
    <main>
      <Dialog open={!!sheet} onOpenChange={(open) => { if (!open) setSheet(null); }}>
        <DialogContent className="sheet-dialog max-h-[85vh] overflow-y-auto">
          <DialogHeader className="flex-row items-center justify-between gap-3 space-y-0">
            <DialogTitle>{t("onePage")}</DialogTitle>
            <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={printSheetNow}>
              <Printer className="size-4" /> {t("print")} A4
            </Button>
          </DialogHeader>
          {sheet && (
            <div id="sheet-body">
              <Markdown>{sheet.text}</Markdown>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <PageHeader
        title={doc.name}
        subtitle={`${formatSize(doc.size)} · ${doc.text.length.toLocaleString()} ${t("chars")}`}
        back
        onBack={() => navigate({ to: "/explain" })}
        action={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="Options" className="grid size-10 place-items-center rounded-full bg-glass text-night-foreground">
                <MoreVertical className="size-5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={flash.busy} onClick={() => void flash.generate(doc)}><Layers />{t(flash.busy ? 'generatingFlashcards' : 'genFlashcards')}</DropdownMenuItem>
              {doc.blob && (
                <DropdownMenuItem onClick={openOriginal}>
                  <ExternalLink /> {t("viewOriginal")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={print}>
                <Printer /> {t("print")}
              </DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onClick={() => setClearOpen(true)}>
                <Trash2 /> {t("deleteExplanation")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
      <Panel className="doc-panel doc-panel-wide">
        <KeyNotice />
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="grid h-11 w-full grid-cols-3 items-stretch gap-1 rounded-2xl border border-border/70 bg-card p-1 shadow-card">
            <TabsTrigger
              value="chat"
              className="h-full w-full min-w-0 truncate rounded-xl px-2 text-[0.82rem] font-bold leading-none text-muted-foreground shadow-none data-[state=active]:bg-gradient-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none"
            >
              {t("chatTab")}
            </TabsTrigger>
            <TabsTrigger
              value="content"
              className="h-full w-full min-w-0 truncate rounded-xl px-2 text-[0.82rem] font-bold leading-none text-muted-foreground shadow-none data-[state=active]:bg-gradient-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none"
            >
              {t("contentTab")}
            </TabsTrigger>
            <TabsTrigger
              value="notes"
              className="h-full w-full min-w-0 truncate rounded-xl px-2 text-[0.82rem] font-bold leading-none text-muted-foreground shadow-none data-[state=active]:bg-gradient-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none"
            >
              {t("notesTab")}
              {notes.length > 0 && <span className="ms-1 text-[0.7rem] opacity-80">{notes.length}</span>}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="chat" className="mt-4">
            {msgs.length === 0 && !pending && (
              <div className="mb-3 flex items-start gap-3 rounded-3xl bg-card p-4 shadow-card">
                <FileIcon kind={doc.kind} />
                <p className="text-sm font-semibold text-muted-foreground">{t("startConversation")}</p>
              </div>
            )}
            <div ref={chatRef} className="grid gap-3">
              {msgs.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="ms-10 rounded-3xl rounded-ee-md bg-gradient-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-lift" dir="auto">
                    {m.media?.kind === "image" && <img src={mediaUrl(m.media)} alt="" className="mb-2 max-h-60 w-full rounded-2xl object-contain" />}
                    {m.media?.kind === "audio" && <audio controls src={mediaUrl(m.media)} className="mb-2 w-full max-w-full" />}
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</p>
                  </div>
                ) : (
                  <div key={m.id} className="answer-card me-1 rounded-3xl rounded-es-md bg-card px-2 py-2.5 shadow-card">
                    <Markdown>{m.text}</Markdown>
                    <div className="no-print mt-1 flex flex-wrap items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => saveNote(m.text)}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-primary hover:bg-secondary"
                      >
                        <Bookmark className="size-3.5" /> {t("saveNote")}
                      </button>
                      <SpeakButton text={m.text} />
                    </div>
                  </div>
                ),
              )}
              {pending && (
                <div className="answer-card me-1 rounded-3xl rounded-es-md bg-card px-2 py-2.5 shadow-card">
                  {streaming ? (
                    <Markdown>{streaming}</Markdown>
                  ) : (
                    <p className="flex items-center gap-2 text-sm font-bold text-muted-foreground">
                      <Loader2 className="size-4 animate-spin text-primary" /> {t("thinking")}
                    </p>
                  )}
                </div>
              )}
            </div>
            {error && (
              <div className="mt-3 rounded-3xl border border-destructive/40 bg-card p-4 shadow-card">
                <p className="text-sm font-semibold text-destructive">{errorText(t, error.kind)}</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="soft" className="rounded-full" onClick={() => ask(error.prompt, error.media ?? null)}>
                    <RotateCcw /> {t("retry")}
                  </Button>
                  {["missing_key", "invalid_key", "api_disabled", "no_models", "location", "billing"].includes(error.kind) && (
                    <Button asChild size="sm" variant="glow" className="rounded-full">
                      <Link to="/settings">{t("openSettings")}</Link>
                    </Button>
                  )}
                </div>
              </div>
            )}
            <div ref={bottom} />
        <div className="no-print mt-4">
          <ListenLecture doc={doc} />
          <Button type="button" variant="soft" size="pill" className="mb-2 w-full gap-2" disabled={sheetBusy} onClick={() => void openSheet()}>
            {sheetBusy ? <Loader2 className="animate-spin" /> : <FileText className="size-4" />} {t(sheetBusy ? "ttsPreparing" : "onePage")}
          </Button>
          <Button
            type="button"
            variant="glow"
            size="pill"
            className="mb-2 w-full gap-2"
            onClick={() => ask(t(EXAM_EVE.prompt))}
          >
            <Sparkles className="size-4" /> {t(EXAM_EVE.label)}
          </Button>
          <div className="no-scrollbar mb-2 flex gap-2 overflow-x-auto">
            {QUICK_ACTIONS.map((qk) => (
              <Chip key={qk.label} onClick={() => ask(t(qk.prompt))} className="h-9 bg-card text-xs shadow-card">
                <Sparkles className="size-3.5 text-gold-deep" /> {t(qk.label)}
              </Chip>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(input, media);
            }}
            className="flex flex-wrap items-end gap-2 rounded-3xl border border-border bg-card p-2 shadow-card"
          >
            {media && (
              <div className="flex w-full min-w-0 items-center gap-2 rounded-2xl bg-secondary p-2">
                {media.kind === "image" ? <img src={mediaUrl(media)} alt="" className="size-14 rounded-xl object-cover" /> : <audio controls src={mediaUrl(media)} className="h-10 min-w-0 flex-1" />}
                {media.kind === "image" && <span className="min-w-0 flex-1 text-xs text-muted-foreground">{t("imageAttached")}</span>}
                <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={t("removeAttachment")} onClick={() => setMedia(null)}><X /></Button>
              </div>
            )}
            <input ref={imageInput} type="file" accept="image/*" className="hidden" onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) setMedia({ kind: "image", mime: f.type || "image/jpeg", blob: f });
            }} />
            <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0 rounded-2xl" disabled={!!pending || recording} aria-label={t("attachImage")} title={t("attachImage")} onClick={() => imageInput.current?.click()}><ImagePlus /></Button>
            <Button type="button" variant={recording ? "destructive" : "ghost"} size="icon" className="size-10 shrink-0 rounded-2xl" disabled={!!pending} aria-pressed={recording} aria-label={t("recordVoice")} title={t("recordVoice")} onClick={() => void toggleRecord()}>{recording ? <Square /> : <Mic />}</Button>
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void ask(input, media);
                }
              }}
              rows={1}
              dir="auto"
              placeholder={recording ? t("recordingVoice") : t("askPlaceholder")}
              className="max-h-32 min-h-10 min-w-0 flex-1 resize-none border-0 bg-transparent text-card-foreground shadow-none focus-visible:ring-0"
            />
            <Button type="submit" variant="glow" size="icon" className="size-10 shrink-0 rounded-2xl" disabled={(!input.trim() && !media) || !!pending || recording} aria-label="Send">
              {pending ? <Loader2 className="animate-spin" /> : <Send className="rtl:-scale-x-100" />}
            </Button>
          </form>
        </div>
          </TabsContent>

          <TabsContent value="content" className="mt-4">
            <ContentView doc={doc} />
          </TabsContent>

          <TabsContent value="notes" className="mt-3">
            <div className="rounded-2xl border border-border/70 bg-card p-2.5 shadow-card">
              <Textarea
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={t("notePlaceholder")}
                rows={3}
                dir="auto"
                className="min-h-24 resize-y border-0 bg-transparent px-1.5 py-1 text-base leading-relaxed shadow-none focus-visible:ring-0"
              />
              <div className="mt-1 flex justify-end">
                <Button size="sm" variant="glow" className="rounded-full" disabled={!noteDraft.trim()} onClick={() => void addNote()}>
                  <Plus className="size-4" /> {t("addNote")}
                </Button>
              </div>
            </div>
            {notes.length === 0 ? (
              <p className="mt-2 rounded-2xl bg-card p-4 text-center text-sm font-semibold text-muted-foreground shadow-card">{t("noNotes")}</p>
            ) : (
              <div id="notes-print" className="mt-2 grid gap-2.5">
                {notes.map((n) => (
                  <div key={n.id} className="rounded-2xl border-s-4 border-gold bg-card p-3 shadow-card">
                    {editing?.id === n.id ? (
                      <>
                        <Textarea
                          value={editing.text}
                          onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                          rows={4}
                          dir="auto"
                          className="min-h-24 resize-y bg-background px-2 py-1.5 text-base leading-relaxed"
                        />
                        <div className="mt-2 flex justify-end gap-2">
                          <Button size="sm" variant="soft" className="rounded-full" onClick={() => setEditing(null)}>
                            {t("cancel")}
                          </Button>
                          <Button size="sm" variant="glow" className="rounded-full" onClick={() => void saveEdit()}>
                            {t("saveChanges")}
                          </Button>
                        </div>
                      </>
                    ) : (
                      <>
                        <Markdown>{n.text}</Markdown>
                        <div className="no-print mt-1 flex justify-end gap-1">
                          <button
                            type="button"
                            aria-label={t("editNote")}
                            onClick={() => setEditing({ id: n.id, text: n.text })}
                            className="rounded-full p-1.5 text-primary hover:bg-secondary"
                          >
                            <Pencil className="size-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={t("delete")}
                            onClick={async () => {
                              await repo.deleteNote(n.id);
                              await refresh();
                            }}
                            className="rounded-full p-1.5 text-destructive hover:bg-secondary"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </Panel>

      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent className="rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteExplanation")}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteExplanationConfirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                await repo.clearMessages(doc.id);
                await refresh();
              }}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
