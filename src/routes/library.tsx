import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Folder, FolderInput, FolderOpen, FolderPlus, Layers, Loader2, MoreVertical, Pencil, Plus, Search, Trash2, Wifi } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { searchInside } from "@/lib/search";
import { useDocs, useRefresh } from "@/lib/queries";
import type { StudyDoc, SubjectFolder } from "@/lib/types";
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

const SUBJECTS_KEY = "doctor.subjects";
const FOLDERS: SubjectFolder[] = ["lectures", "sections", "questions"];
const UNSORTED = "\u0000other";

function loadSubjects(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(SUBJECTS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function LibraryPage() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const docsQ = useDocs();
  const docs = docsQ.data ?? [];
  const [q, setQ] = useState("");
  const [subject, setSubject] = useState<string | null>(null);
  const [folder, setFolder] = useState<SubjectFolder>("lectures");
  const [saved, setSaved] = useState<string[]>([]);
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [subjectToDelete, setSubjectToDelete] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<StudyDoc | null>(null);
  const [toTag, setToTag] = useState<StudyDoc | null>(null);
  const [tag, setTag] = useState("");
  const [tagFolder, setTagFolder] = useState<SubjectFolder>("lectures");
  const [toRename, setToRename] = useState<{ kind: "file"; id: string; name: string } | { kind: "subject"; name: string } | null>(null);
  const [renameName, setRenameName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { uploadMany, busy, stepLabel } = useUpload();
  const flash = useFlashcardGeneration();

  useEffect(() => setSaved(loadSubjects()), []);
  const storeSubjects = (list: string[]) => {
    setSaved(list);
    window.localStorage.setItem(SUBJECTS_KEY, JSON.stringify(list));
  };

  const categories = useMemo(
    () => Array.from(new Set([...saved, ...(docs.map((d) => d.category).filter(Boolean) as string[])])).sort(),
    [docs, saved],
  );
  const unsortedCount = docs.filter((d) => !d.category).length;
  const query = q.trim().toLowerCase();
  const hits = useMemo(() => (query.length >= 2 ? searchInside(docs, q) : []), [docs, q, query.length]);

  const shown = docs.filter((d) => {
    if (query) return d.name.toLowerCase().includes(query);
    if (subject === null) return false;
    if (subject === UNSORTED) return !d.category;
    return d.category === subject && (d.folder ?? "lectures") === folder;
  });

  const folderLabel = (f: SubjectFolder) =>
    t(f === "lectures" ? "folderLectures" : f === "sections" ? "folderSections" : "folderQuestions");

  const onFiles = async (files: File[]) => {
    if (!files.length) return;
    const meta = subject && subject !== UNSORTED ? { category: subject, folder } : {};
    const savedDocs = await uploadMany(files, meta);
    const first = savedDocs[0];
    if (first && savedDocs.length === 1 && files.length === 1 && !subject)
      navigate({ to: "/doc/$docId", params: { docId: first.id }, search: { q: undefined } });
  };

  const createSubject = () => {
    const n = newName.trim();
    if (!n) return;
    if (!categories.includes(n)) storeSubjects([...saved, n]);
    setNewOpen(false);
    setNewName("");
    setSubject(n);
    setFolder("lectures");
  };

  const beginRename = (target: NonNullable<typeof toRename>) => {
    setRenameName(target.name);
    setToRename(target);
  };
  const saveRename = async () => {
    const name = renameName.trim();
    if (!toRename || !name || renaming) return;
    if (toRename.kind === "subject" && name !== toRename.name && categories.includes(name)) {
      toast.error(t("subjectNameExists"));
      return;
    }
    setRenaming(true);
    try {
      if (toRename.kind === "file") await repo.renameDoc(toRename.id, name);
      else {
        await repo.renameSubject(toRename.name, name);
        storeSubjects(Array.from(new Set([...saved.filter(n => n !== toRename.name), name])));
        if (subject === toRename.name) setSubject(name);
      }
      await refresh();
      setToRename(null);
    } catch {
      toast.error(t("err_storage"));
    } finally {
      setRenaming(false);
    }
  };

  const fmtDate = (n: number) =>
    new Date(n).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US", { month: "short", day: "numeric", year: "numeric" });
  const align = lang === "ar" ? "text-right" : "text-left";
  const inSubject = subject !== null && !query;

  return (
    <main>
      <PageHeader title={inSubject ? (subject === UNSORTED ? t("unsorted") : subject!) : t("libraryTitle")} {...(inSubject ? {} : { subtitle: t("librarySub") })} image={books}>
        <GeminiStatus />
      </PageHeader>
      <Panel>
        <div className="relative">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="h-10 rounded-xl border-border bg-card ps-9 text-sm shadow-card"
          />
        </div>

        {inSubject && (
          <div className="mt-3 flex items-center gap-2">
            <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setSubject(null)}>
              <ArrowLeft className="rtl:rotate-180" /> {t("subjects")}
            </Button>
            {subject !== UNSORTED && (
              <Button variant="ghost" size="icon" aria-label={t("renameSubject")} title={t("renameSubject")} onClick={() => { if (subject) beginRename({ kind: "subject", name: subject }); }}>
                <Pencil />
              </Button>
            )}
            {subject !== UNSORTED && (
              <Button variant="ghost" size="sm" className="ms-auto rounded-full text-destructive" onClick={() => setSubjectToDelete(subject)}>
                <Trash2 /> {t("deleteSubject")}
              </Button>
            )}
          </div>
        )}

        {inSubject && subject !== UNSORTED && (
          <div className="mt-2 grid grid-cols-3 gap-2">
            {FOLDERS.map((f) => (
              <Chip key={f} active={folder === f} onClick={() => setFolder(f)} className="w-full justify-center">
                {folderLabel(f)}
              </Chip>
            ))}
          </div>
        )}

        {subject === null && !query && (
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {categories.map((c) => {
              const n = docs.filter((d) => d.category === c).length;
              return (
                <div key={c} className="relative min-w-0">
                <button type="button" onClick={() => { setSubject(c); setFolder("lectures"); }}
                  className="flex w-full min-w-0 items-center gap-2.5 rounded-2xl bg-card p-2 pe-10 text-start shadow-card">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-primary text-primary-foreground"><Folder className="size-5" /></span>
                  <span className={`min-w-0 flex-1 truncate text-sm font-bold ${align}`}>{c}</span>
                  <span className="shrink-0 text-[0.7rem] text-muted-foreground">{t("filesCount").replace("{n}", String(n))}</span>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="absolute end-2 top-1/2 -translate-y-1/2 rounded-full" aria-label={`${t("menu")}: ${c}`}><MoreVertical /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end"><DropdownMenuItem onClick={() => beginRename({ kind: "subject", name: c })}><Pencil />{t("rename")}</DropdownMenuItem></DropdownMenuContent>
                </DropdownMenu>
                </div>
              );
            })}
            {unsortedCount > 0 && (
              <button type="button" onClick={() => setSubject(UNSORTED)}
                className="flex min-w-0 items-center gap-2.5 rounded-2xl bg-card p-2 text-start shadow-card">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-secondary-foreground"><Folder className="size-5" /></span>
                <span className={`min-w-0 flex-1 truncate text-sm font-bold ${align}`}>{t("unsorted")}</span>
                <span className="shrink-0 text-[0.7rem] text-muted-foreground">{t("filesCount").replace("{n}", String(unsortedCount))}</span>
              </button>
            )}
            <button type="button" onClick={() => setNewOpen(true)}
              className="flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary/40 bg-card/60 p-2.5 text-sm font-bold text-primary">
              <FolderPlus className="size-5" /> {t("newSubject")}
            </button>
          </div>
        )}

        {busy && (
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-card p-4 font-bold shadow-card">
            <Loader2 className="size-5 animate-spin text-primary" /> {stepLabel}
          </div>
        )}

        {query.length >= 2 && hits.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-sm font-extrabold">{t("insideFiles")}</p>
            <ul className="grid gap-2">
              {hits.map((h, i) => (
                <li key={`${h.docId}-${i}`}>
                  <Link
                    to="/doc/$docId"
                    params={{ docId: h.docId }}
                    search={{ q: undefined }}
                    className="block rounded-2xl bg-card p-2.5 shadow-card"
                  >
                    <p className="text-[0.7rem] font-bold text-primary" dir="auto">
                      {h.docName}
                      {h.where ? ` · ${h.where}` : ""}
                    </p>
                    <p className="mt-1 break-words text-sm leading-relaxed text-muted-foreground" dir="auto">
                      {h.before}
                      <mark className="rounded bg-gold/40 px-0.5 text-foreground">{h.match}</mark>
                      {h.after}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        <ul className="mt-3 grid gap-2">
          {shown.map((d) => (
            <li key={d.id} className="flex items-center gap-2 rounded-2xl bg-card p-2 pe-1 shadow-card">
              <Link
                to="/doc/$docId"
                params={{ docId: d.id }}
                search={{ q: undefined }}
                className="flex min-w-0 flex-1 items-center gap-2.5"
              >
                <FileIcon kind={d.kind} size="sm" />
                <div className="min-w-0 flex-1 text-start">
                  <p className={`whitespace-normal text-sm font-bold leading-snug [overflow-wrap:anywhere] ${lang === "ar" ? "text-right" : "text-left"}`} dir="auto">
                    {d.name}
                  </p>
                  <p className="break-words text-[0.7rem] font-semibold text-muted-foreground">
                    {formatSize(d.size)} · {fmtDate(d.updatedAt)}
                    {query && d.category ? ` · ${d.category} / ${folderLabel(d.folder ?? "lectures")}` : ""}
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
                  <DropdownMenuItem onClick={() => beginRename({ kind: "file", id: d.id, name: d.name })}><Pencil />{t("rename")}</DropdownMenuItem>
                  <DropdownMenuItem disabled={flash.busy} onClick={() => void flash.generate(d)}><Layers />{t(flash.busy ? 'generatingFlashcards' : 'genFlashcards')}</DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => navigate({ to: "/doc/$docId", params: { docId: d.id }, search: { q: undefined } })}
                  >
                    <FolderOpen /> {t("open")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      setTag(d.category ?? "");
                      setTagFolder(d.folder ?? "lectures");
                      setToTag(d);
                    }}
                  >
                    <FolderInput /> {t("moveTo")}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="text-destructive" onClick={() => setToDelete(d)}>
                    <Trash2 /> {t("delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>

        {docsQ.isSuccess && (inSubject || query) && shown.length === 0 && hits.length === 0 && (
          <div className="mt-6 flex flex-col items-center rounded-3xl border-2 border-dashed border-primary/30 bg-card/60 p-8 text-center">
            <img src={books} alt="" width={96} height={96} className="size-24 object-contain" />
            <p className="mt-2 font-bold text-muted-foreground">{query ? t("noResults") : t("emptyFolder")}</p>
            {!query && (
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

      <Dialog open={!!toRename} onOpenChange={(open) => { if (!open && !renaming) setToRename(null); }}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader><DialogTitle>{t(toRename?.kind === "subject" ? "renameSubject" : "renameFile")}</DialogTitle></DialogHeader>
          <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void saveRename(); }}>
            <Input autoFocus dir="auto" aria-label={t(toRename?.kind === "subject" ? "subjectName" : "fileName")} value={renameName} onChange={e => setRenameName(e.target.value)} disabled={renaming} className="h-12 rounded-xl" />
            <DialogFooter>
              <Button type="button" variant="ghost" disabled={renaming} onClick={() => setToRename(null)}>{t("cancel")}</Button>
              <Button type="submit" variant="glow" className="rounded-full" disabled={renaming || !renameName.trim()}>{renaming && <Loader2 className="animate-spin" />}{t("save")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!toTag} onOpenChange={(o) => !o && setToTag(null)}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle>{t("moveTo")}</DialogTitle>
          </DialogHeader>
          <Input
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            placeholder={t("subjectName")}
            list="doctor-categories"
            className="h-12 rounded-xl"
          />
          <datalist id="doctor-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <div className="grid grid-cols-3 gap-2">
            {FOLDERS.map((f) => (
              <Chip key={f} active={tagFolder === f} onClick={() => setTagFolder(f)} className="w-full justify-center">
                {folderLabel(f)}
              </Chip>
            ))}
          </div>
          <DialogFooter>
            <Button
              variant="glow"
              className="rounded-full"
              onClick={async () => {
                if (toTag) {
                  const c = tag.trim();
                  const { category: _old, folder: _f, ...rest } = toTag;
                  if (c && !categories.includes(c)) storeSubjects([...saved, c]);
                  await repo.putDoc(c ? { ...rest, category: c, folder: tagFolder } : rest);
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
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle>{t("newSubject")}</DialogTitle>
          </DialogHeader>
          <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={t("subjectPlaceholder")}
            aria-label={t("subjectName")} className="h-12 rounded-xl" onKeyDown={(e) => e.key === "Enter" && createSubject()} />
          <DialogFooter>
            <Button variant="glow" className="rounded-full" onClick={createSubject}>{t("save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!subjectToDelete} onOpenChange={(o) => !o && setSubjectToDelete(null)}>
        <AlertDialogContent className="rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{subjectToDelete}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteSubjectConfirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                const name = subjectToDelete;
                if (name) {
                  for (const d of docs.filter((x) => x.category === name)) {
                    const { category: _c, folder: _f, ...rest } = d;
                    await repo.putDoc(rest);
                  }
                  storeSubjects(saved.filter((x) => x !== name));
                  await refresh();
                }
                setSubjectToDelete(null);
                setSubject(null);
              }}>
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
