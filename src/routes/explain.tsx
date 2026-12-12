import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ChevronDown, CloudUpload, Loader2, Play, Search, Send, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { StudyDoc } from "@/lib/types";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AskFiles } from "@/components/doctor/AskFiles";
import { DocSelect } from "@/components/doctor/DocSelect";
import { Chip } from "@/components/doctor/FieldCard";
import { FileIcon } from "@/components/doctor/FileIcon";
import { KeyNotice } from "@/components/doctor/KeyNotice";
import { PageHeader, Panel } from "@/components/doctor/PageHeader";
import { useUpload } from "@/components/doctor/useUpload";
import { ACCEPT } from "@/lib/extract";
import { useI18n } from "@/lib/i18n";
import type { DictKey } from "@/lib/i18n-dict";
import { useDocs } from "@/lib/queries";
import { recentDocs } from "@/lib/explain-session";
import explainArt from "@/assets/explain.webp";

export const Route = createFileRoute("/explain")({
  head: () => ({
    meta: [
      { title: "Explain — The Doctor" },
      { name: "description", content: "Upload a study file and ask anything about it. Get simple, clear explanations." },
      { property: "og:title", content: "Explain — The Doctor" },
      { property: "og:description", content: "Ask about your study material and get clear explanations." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ExplainPage,
});

const EXAMPLES: { label: DictKey; prompt: DictKey }[] = [
  { label: "exSummarize", prompt: "promptSummary" },
  { label: "exExplainTopic", prompt: "promptExplainTopic" },
  { label: "exKeyPoints", prompt: "promptKeyPoints" },
  { label: "exSimple", prompt: "promptSimplify" },
];

function ExplainPage() {
  const { t, dir } = useI18n();
  const navigate = useNavigate();
  const docs = useDocs().data ?? [];
  const [docId, setDocId] = useState("");
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { uploadMany, busy, stepLabel } = useUpload();
  // Read after mount: the server has no session storage, so rendering it there would mismatch.
  const [recent, setRecent] = useState<ReturnType<typeof recentDocs>>([]);
  useEffect(() => setRecent(recentDocs()), []);

  useEffect(() => {
    if (!docId && docs[0]) setDocId(docs[0].id);
  }, [docs, docId]);

  const go = (question: string) => {
    if (!docId) {
      toast.error(t("pickFileFirst"));
      return;
    }
    navigate({ to: "/doc/$docId", params: { docId }, search: { q: question.trim() || undefined } });
  };

  const onFiles = async (files: File[]) => {
    if (!files.length) return;
    const saved = await uploadMany(files);
    const first = saved[0];
    if (first && saved.length === 1 && files.length === 1)
      navigate({ to: "/doc/$docId", params: { docId: first.id }, search: { q: t("promptIntro") } });
    else if (saved.length > 1) navigate({ to: "/library" });
  };

  return (
    <main>
      <PageHeader title={t("explainTitle")} subtitle={t("explainSub")} />
      <div className="-mt-6 flex justify-center px-6 pb-2">
        <img src={explainArt} alt="" width={360} height={240} className="w-full max-w-xs animate-float object-contain drop-shadow-[0_0_40px_oklch(0.75_0.17_70/0.5)]" />
      </div>
      <Panel>
        <KeyNotice />
        {recent.length > 0 && (
          <div className="mb-4">
            <p className="mb-2 text-sm font-extrabold">{t("resumeTitle")}</p>
            <div className="grid gap-2">
              {recent.map((v) => (
                <Link
                  key={v.id}
                  to="/doc/$docId"
                  params={{ docId: v.id }}
                  search={{ q: undefined }}
                  className="flex min-w-0 items-center gap-2.5 rounded-2xl bg-card p-2.5 shadow-card"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-gold text-gold-foreground">
                    <Play className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-bold [overflow-wrap:anywhere]" dir="auto">{v.name}</span>
                    <span className="text-[0.7rem] font-semibold text-muted-foreground">
                      {t("resumeAt").replace("{n}", String(v.pct))}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}
        <Tabs defaultValue="explain" dir={dir}>
          <TabsList className="mb-5 grid h-12 w-full grid-cols-2 bg-secondary">
            <TabsTrigger value="explain" className="h-full whitespace-normal font-bold">{t('modeExplain')}</TabsTrigger>
            <TabsTrigger value="ask" className="h-full whitespace-normal font-bold">{t('modeAsk')}</TabsTrigger>
          </TabsList>
          <TabsContent value="ask"><AskFiles /></TabsContent>
          <TabsContent value="explain">
        <Button variant="ghost"
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="flex h-auto w-full flex-col items-center whitespace-normal rounded-3xl border-2 border-dashed border-primary/35 bg-card p-6 text-center shadow-card transition-colors hover:border-primary/70"
        >
          <span className="grid size-16 place-items-center rounded-full bg-secondary text-primary">
            {busy ? <Loader2 className="size-8 animate-spin" /> : <CloudUpload className="size-8" />}
          </span>
          <span className="mt-3 font-display text-lg font-black">{busy ? stepLabel : t("uploadToExplain")}</span>
          <span className="mt-1 text-xs font-semibold text-muted-foreground">{t("uploadToExplainHint")}</span>
          <span className="mt-4 inline-flex h-11 items-center rounded-full bg-gradient-primary px-8 font-extrabold text-primary-foreground shadow-lift">
            {t("chooseFile")}
          </span>
        </Button>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          multiple
          className="hidden"
          onChange={(e) => {
            void onFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />

        {docs.length > 0 && (
          <>
            <div className="my-5 flex items-center gap-3 text-sm font-bold text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              {t("or")}
              <span className="h-px flex-1 bg-border" />
            </div>
            <p className="mb-2 text-sm font-extrabold">{t("pickFromLibrary")}</p>
            <DocSelect docs={docs} value={docId} onChange={setDocId} placeholder={t("pickFromLibrary")} />
          </>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            go(q);
          }}
          className="mt-4 flex items-center gap-2 rounded-full border border-border bg-card p-1.5 ps-4 shadow-card"
        >
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            dir="auto"
            placeholder={t("askAnyQuestion")}
            className="h-10 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
          />
          <Button type="submit" variant="glow" size="icon" className="size-10 shrink-0 rounded-full" aria-label={t('askTitle')}>
            <Send className="rtl:-scale-x-100" />
          </Button>
        </form>

        <p className="mb-2 mt-5 text-sm font-extrabold">{t("exampleQuestions")}</p>
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <Chip key={ex.label} onClick={() => go(t(ex.prompt))} className="h-9 text-xs">
              <Sparkles className="size-3.5 text-gold-deep" /> {t(ex.label)}
            </Chip>
          ))}
        </div>

        {docs.length > 0 && <ExplainFileList docs={docs} />}
          </TabsContent>
        </Tabs>
      </Panel>
    </main>
  );
}

function ExplainFileList({ docs }: { docs: StudyDoc[] }) {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const map = new Map<string, StudyDoc[]>();
    for (const d of docs) {
      if (q && !d.name.toLocaleLowerCase().includes(q)) continue;
      const key = d.category ?? "";
      map.set(key, [...(map.get(key) ?? []), d]);
    }
    return [...map.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  }, [docs, query]);
  const align = lang === "ar" ? "text-right" : "text-left";
  return (
    <div className="mt-6 min-w-0">
      <p className="mb-2 text-sm font-extrabold">{t("recentFiles")}</p>
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} dir="auto" placeholder={t("searchPlaceholder")} aria-label={t("searchPlaceholder")} className="h-11 rounded-2xl bg-card ps-9" />
      </div>
      {groups.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{t("noResults")}</p>}
      <div className="grid min-w-0 gap-3">
        {groups.map(([key, items]) => {
          const name = key || t("unsorted");
          const isClosed = !query && closed[key];
          return (
            <section key={key || "__other"} className="min-w-0">
              <button type="button" onClick={() => setClosed((c) => ({ ...c, [key]: !c[key] }))} aria-expanded={!isClosed}
                className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-xl px-1 py-2 text-sm font-bold">
                <span className={`line-clamp-2 min-w-0 break-words text-start [overflow-wrap:anywhere] ${align}`} dir="auto" title={name}>{name}</span>
                <span className="shrink-0 rounded-full bg-secondary px-2 text-xs text-secondary-foreground">{items.length}</span>
                <ChevronDown className="size-4 shrink-0 transition-transform" />
              </button>
              {!isClosed && (
                <div className="grid min-w-0 gap-2">
                  {items.map((d) => (
                    <Link key={d.id} to="/doc/$docId" params={{ docId: d.id }} search={{ q: undefined }} title={d.name}
                      className="grid min-w-0 max-w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3 overflow-hidden rounded-2xl bg-card p-2.5 shadow-card">
                      <FileIcon kind={d.kind} size="sm" />
                      <span dir="auto" className={`line-clamp-2 min-w-0 break-words text-start text-sm [overflow-wrap:anywhere] ${align}`}>{d.name}</span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
