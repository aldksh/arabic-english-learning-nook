import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Bookmark, ExternalLink, Layers, Loader2, MoreVertical, Printer, RotateCcw, Send, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Chip } from "@/components/doctor/FieldCard";
import { FileIcon, formatSize } from "@/components/doctor/FileIcon";
import { KeyNotice } from "@/components/doctor/KeyNotice";
import { Markdown } from "@/components/doctor/Markdown";
import { PageHeader, Panel } from "@/components/doctor/PageHeader";
import { useFlashcardGeneration } from "@/components/doctor/useFlashcardGeneration";
import { repo, uid } from "@/lib/db";
import { printSection } from "@/lib/export";
import { docContext, GeminiError, stream, TUTOR_SYSTEM, type Content } from "@/lib/gemini";
import { errorText, useI18n } from "@/lib/i18n";
import type { DictKey } from "@/lib/i18n-dict";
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

const QUICK: { label: DictKey; prompt: DictKey }[] = [
  { label: "quickIntro", prompt: "promptIntro" },
  { label: "quickSummary", prompt: "promptSummary" },
  { label: "quickSimplify", prompt: "promptSimplify" },
  { label: "quickExamples", prompt: "promptExamples" },
  { label: "quickDetailed", prompt: "promptDetailed" },
  { label: "quickQuiz", prompt: "promptQuiz" },
];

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

function Session({ doc, initialQ }: { doc: StudyDoc; initialQ: string | undefined }) {
  const { t, dir } = useI18n();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const flash = useFlashcardGeneration();
  const msgs = useMessages(doc.id).data ?? [];
  const notes = useNotes(doc.id).data ?? [];
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [streaming, setStreaming] = useState("");
  const [error, setError] = useState<{ kind: string; prompt: string } | null>(null);
  const [tab, setTab] = useState("chat");
  const [clearOpen, setClearOpen] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const autoSent = useRef(false);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs.length, streaming]);

  const ask = async (prompt: string) => {
    const text = prompt.trim();
    if (!text || pending) return;
    setError(null);
    setInput("");
    setTab("chat");
    const history = await repo.listMessages(doc.id);
    const userMsg: ChatMessage = { id: uid(), docId: doc.id, role: "user", text, createdAt: Date.now() };
    await repo.putMessage(userMsg);
    await refresh();
    setPending(text);
    setStreaming("");
    const contents: Content[] = [
      { role: "user", parts: [{ text: docContext(doc.name, doc.text) }] },
      { role: "model", parts: [{ text: "I've read the file. What would you like to know?" }] },
      ...history.slice(-20).map((m) => ({ role: m.role, parts: [{ text: m.text }] }) as Content),
      { role: "user", parts: [{ text }] },
    ];
    try {
      const full = await stream({ system: TUTOR_SYSTEM, contents }, setStreaming);
      await repo.putMessage({ id: uid(), docId: doc.id, role: "model", text: full, createdAt: Date.now() });
      await repo.putDoc({ ...doc, updatedAt: Date.now() });
    } catch (e) {
      setError({ kind: e instanceof GeminiError ? e.kind : "unknown", prompt: text });
    } finally {
      setPending(null);
      setStreaming("");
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
      <PageHeader
        title={doc.name}
        subtitle={`${formatSize(doc.size)} · ${doc.text.length.toLocaleString()} ${t("chars")}`}
        back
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
      <Panel className="pb-44">
        <KeyNotice />
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="grid h-12 w-full grid-cols-3 rounded-2xl bg-card p-1 shadow-card">
            <TabsTrigger value="chat" className="rounded-xl font-bold data-[state=active]:bg-gradient-primary data-[state=active]:text-primary-foreground">
              {t("chatTab")}
            </TabsTrigger>
            <TabsTrigger value="content" className="rounded-xl font-bold data-[state=active]:bg-gradient-primary data-[state=active]:text-primary-foreground">
              {t("contentTab")}
            </TabsTrigger>
            <TabsTrigger value="notes" className="rounded-xl font-bold data-[state=active]:bg-gradient-primary data-[state=active]:text-primary-foreground">
              {t("notesTab")} {notes.length > 0 && `(${notes.length})`}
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
                    {m.text}
                  </div>
                ) : (
                  <div key={m.id} className="me-2 rounded-3xl rounded-es-md bg-card px-4 py-3 shadow-card">
                    <Markdown>{m.text}</Markdown>
                    <div className="no-print mt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => saveNote(m.text)}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-primary hover:bg-secondary"
                      >
                        <Bookmark className="size-3.5" /> {t("saveNote")}
                      </button>
                    </div>
                  </div>
                ),
              )}
              {pending && (
                <div className="me-2 rounded-3xl rounded-es-md bg-card px-4 py-3 shadow-card">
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
                  <Button size="sm" variant="soft" className="rounded-full" onClick={() => ask(error.prompt)}>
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
          </TabsContent>

          <TabsContent value="content" className="mt-4">
            <pre className="max-h-[65vh] overflow-auto whitespace-pre-wrap rounded-3xl bg-card p-4 font-sans text-sm leading-relaxed shadow-card" dir="auto">
              {doc.text}
            </pre>
          </TabsContent>

          <TabsContent value="notes" className="mt-4">
            {notes.length === 0 ? (
              <p className="rounded-3xl bg-card p-5 text-center text-sm font-semibold text-muted-foreground shadow-card">{t("noNotes")}</p>
            ) : (
              <div id="notes-print" className="grid gap-3">
                {notes.map((n) => (
                  <div key={n.id} className="rounded-3xl border-s-4 border-gold bg-card p-4 shadow-card">
                    <Markdown>{n.text}</Markdown>
                    <div className="no-print mt-1 flex justify-end">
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
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </Panel>

      {tab === "chat" && (
        <div className="no-print fixed inset-x-0 bottom-[5.6rem] z-30 mx-auto max-w-md px-3">
          <div className="no-scrollbar mb-2 flex gap-2 overflow-x-auto">
            {QUICK.map((qk) => (
              <Chip key={qk.label} onClick={() => ask(t(qk.prompt))} className="h-9 bg-card text-xs shadow-card">
                <Sparkles className="size-3.5 text-gold-deep" /> {t(qk.label)}
              </Chip>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(input);
            }}
            className="flex items-end gap-2 rounded-3xl border border-border bg-card p-2 shadow-card"
          >
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void ask(input);
                }
              }}
              rows={1}
              dir="auto"
              placeholder={t("askPlaceholder")}
              className="max-h-32 min-h-10 resize-none border-0 bg-transparent text-card-foreground shadow-none focus-visible:ring-0"
            />
            <Button type="submit" variant="glow" size="icon" className="size-10 shrink-0 rounded-2xl" disabled={!input.trim() || !!pending} aria-label="Send">
              {pending ? <Loader2 className="animate-spin" /> : <Send className="rtl:-scale-x-100" />}
            </Button>
          </form>
        </div>
      )}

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
