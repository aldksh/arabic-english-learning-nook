import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FolderOpen, Layers, Loader2, MoreVertical, Plus, Search, Tag, Trash2, Wifi } from "lucide-react";
import { useMemo, useRef, useState } from "react";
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
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Chip } from "@/components/doctor/FieldCard";
import { FileIcon, formatSize } from "@/components/doctor/FileIcon";
import { PageHeader, Panel } from "@/components/doctor/PageHeader";
import { useUpload } from "@/components/doctor/useUpload";
import { useFlashcardGeneration } from "@/components/doctor/useFlashcardGeneration";
import { repo } from "@/lib/db";
import { ACCEPT } from "@/lib/extract";
import { errorText, useI18n } from "@/lib/i18n";
import { GeminiError, testConnection, useGeminiKey } from "@/lib/gemini";
import { useDocs, useRefresh } from "@/lib/queries";
import type { DocKind, StudyDoc } from "@/lib/types";
import books from "@/assets/books.webp";

export const Route = createFileRoute("/library")({
  head: () => ({
    meta: [
      { title: "Library — The Doctor" },
      { name: "description", content: "All your study files in one place: PDF, Word, PowerPoint, Excel, text and images." },
      { property: "og:title", content: "Library — The Doctor" },
      { property: "og:description", content: "All your study files in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LibraryPage,
});

type Filter = "all" | DocKind;

function GeminiStatus() {
  const { t } = useI18n();
  const { record, test } = useGeminiKey();
  const [busy, setBusy] = useState(false);
  if (!record?.key) return null;
  const run = async () => {
    setBusy(true);
    try {
      await testConnection();
      toast.success(t("testOk"));
    } catch (e) {
      toast.error(errorText(t, e instanceof GeminiError ? e.kind : "unknown"));
    } finally {
      setBusy(false);
    }
  };
  const label = busy ? t("testing") : test ? (test.ok ? t("connected") : t("connectionFailed")) : t("testConnection");
  return (
    <button
      type="button"
      onClick={run}
      disabled={busy}
      className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-glass px-3 py-1.5 text-xs font-bold text-night-foreground"
    >
      {busy ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        <span className={`size-2 rounded-full ${test ? (test.ok ? "bg-success" : "bg-destructive") : "bg-gold"}`} />
      )}
      <Wifi className="size-3.5" /> {label}
    </button>
  );
}

function LibraryPage() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const docsQ = useDocs();
  const docs = docsQ.data ?? [];
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState<string>("");
  const [toDelete, setToDelete] = useState<StudyDoc | null>(null);
  const [toTag, setToTag] = useState<StudyDoc | null>(null);
  const [tag, setTag] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { uploadMany, busy, stepLabel } = useUpload();
  const flash = useFlashcardGeneration();

  const categories = useMemo(
    () => Array.from(new Set(docs.map((d) => d.category).filter(Boolean) as string[])).sort(),
    [docs],
  );

  const shown = docs.filter(
    (d) =>
      (filter === "all" || d.kind === filter) &&
      (!category || (d.category ?? "") === category) &&
      d.name.toLowerCase().includes(q.trim().toLowerCase()),
  );

  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: t("all") },
    { key: "pdf", label: t("filterPdf") },
    { key: "word", label: t("filterWord") },
    { key: "ppt", label: t("filterPpt") },
    { key: "excel", label: t("filterExcel") },
    { key: "image", label: t("filterImage") },
    { key: "text", label: t("filterText") },
  ];

  const onFiles = async (files: File[]) => {
    if (!files.length) return;
    const saved = await uploadMany(files);
    const first = saved[0];
    if (first && saved.length === 1 && files.length === 1)
      navigate({ to: "/doc/$docId", params: { docId: first.id }, search: { q: undefined } });
    else if (saved.length > 1) navigate({ to: "/library" });
  };

  const fmtDate = (n: number) =>
    new Date(n).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US", { month: "short", day: "numeric", year: "numeric" });

  return (
    <main>
      <PageHeader title={t("libraryTitle")} subtitle={t("librarySub")} image={books}>
        <GeminiStatus />
      </PageHeader>
      <Panel>
        <div className="relative">
          <Search className="absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="h-13 rounded-2xl border-border bg-card ps-12 text-base shadow-card"
          />
        </div>
        <div className="no-scrollbar -mx-4 mt-1 flex gap-2 overflow-x-auto px-4 py-2">
          {filters.map((f) => (
            <Chip key={f.key} active={filter === f.key} onClick={() => setFilter(f.key)}>
              {f.label}
            </Chip>
          ))}
        </div>
        {categories.length > 0 && (
          <div className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1">
            <Chip active={!category} onClick={() => setCategory("")} className="h-8 text-xs">
              <Tag className="size-3.5" /> {t("allCategories")}
            </Chip>
            {categories.map((c) => (
              <Chip key={c} active={category === c} onClick={() => setCategory(c)} className="h-8 text-xs">
                {c}
              </Chip>
            ))}
          </div>
        )}

        {busy && (
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-card p-4 font-bold shadow-card">
            <Loader2 className="size-5 animate-spin text-primary" /> {stepLabel}
          </div>
        )}

        <ul className="mt-4 grid gap-3">
          {shown.map((d) => (
            <li key={d.id} className="flex items-center gap-3 rounded-3xl bg-card p-3 pe-1 shadow-card">
              <Link
                to="/doc/$docId"
                params={{ docId: d.id }}
                search={{ q: undefined }}
                className="flex min-w-0 flex-1 items-center gap-3"
              >
                <FileIcon kind={d.kind} />
                <div className="min-w-0 flex-1 text-start">
                  <p className={`whitespace-normal font-extrabold [overflow-wrap:anywhere] ${lang === "ar" ? "text-right" : "text-left"}`} dir="auto">
                    {d.name}
                  </p>
                  <p className="break-words text-xs font-semibold text-muted-foreground">
                    {formatSize(d.size)} · {fmtDate(d.updatedAt)}
                    {d.category ? ` · ${d.category}` : ""}
                  </p>
                </div>
              </Link>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Options" className="rounded-full">
                    <MoreVertical />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem disabled={flash.busy} onClick={() => void flash.generate(d)}><Layers />{t(flash.busy ? 'generatingFlashcards' : 'genFlashcards')}</DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => navigate({ to: "/doc/$docId", params: { docId: d.id }, search: { q: undefined } })}
                  >
                    <FolderOpen /> {t("open")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      setTag(d.category ?? "");
                      setToTag(d);
                    }}
                  >
                    <Tag /> {t("setCategory")}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="text-destructive" onClick={() => setToDelete(d)}>
                    <Trash2 /> {t("delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>

        {docsQ.isSuccess && shown.length === 0 && (
          <div className="mt-6 flex flex-col items-center rounded-3xl border-2 border-dashed border-primary/30 bg-card/60 p-8 text-center">
            <img src={books} alt="" width={96} height={96} className="size-24 object-contain" />
            <p className="mt-2 font-bold text-muted-foreground">{docs.length ? t("noResults") : t("emptyLibrary")}</p>
            {!docs.length && (
              <Button variant="glow" size="pill" className="mt-4" onClick={() => input.current?.click()}>
                <Plus /> {t("chooseFile")}
              </Button>
            )}
            <p className="mt-2 text-xs text-muted-foreground">{t("uploadHint")}</p>
          </div>
        )}
      </Panel>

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
      <button
        type="button"
        aria-label={t("addFile")}
        disabled={busy}
        onClick={() => input.current?.click()}
        className="fixed bottom-28 z-30 grid size-16 place-items-center rounded-full bg-gradient-primary text-primary-foreground shadow-lift transition-transform active:scale-95 ltr:right-[max(1.25rem,calc(50%-14rem+1.25rem))] rtl:left-[max(1.25rem,calc(50%-14rem+1.25rem))]"
      >
        {busy ? <Loader2 className="size-7 animate-spin" /> : <Plus className="size-8" />}
      </button>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent className="rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{toDelete?.name}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteConfirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (toDelete) await repo.deleteDoc(toDelete.id);
                setToDelete(null);
                await refresh();
              }}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!toTag} onOpenChange={(o) => !o && setToTag(null)}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle>{t("setCategory")}</DialogTitle>
          </DialogHeader>
          <Input
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            placeholder={t("categoryPlaceholder")}
            list="doctor-categories"
            className="h-12 rounded-xl"
          />
          <datalist id="doctor-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <DialogFooter>
            <Button
              variant="glow"
              className="rounded-full"
              onClick={async () => {
                if (toTag) {
                  const c = tag.trim();
                  const { category: _old, ...rest } = toTag;
                  await repo.putDoc(c ? { ...rest, category: c } : rest);
                  await refresh();
                }
                setToTag(null);
              }}
            >
              {t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
