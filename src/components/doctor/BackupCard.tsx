import { ArchiveRestore, CloudDownload, HardDriveDownload, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BackupError,
  buildBackup,
  readBackup,
  restoreBackup,
  shareBackup,
  type BackupCounts,
  type ParsedBackup,
  type RestoreMode,
} from "@/lib/backup";
import { useI18n } from "@/lib/i18n";
import type { DictKey } from "@/lib/i18n-dict";
import { useDocs, useRefresh } from "@/lib/queries";

const LAST_KEY = "doctor.lastBackup";

function problemText(t: (k: DictKey) => string, error: unknown) {
  if (error instanceof BackupError) {
    if (error.kind === "too_new") return t("backupTooNew");
    if (error.kind === "broken") return t("backupBroken");
    if (error.kind === "not_zip") return t("backupBadZip");
    return t("backupBadFile");
  }
  return t("backupBadFile");
}

/** One card in Settings: back everything up into a single file, or put a backup back. */
export function BackupCard() {
  const { t, lang } = useI18n();
  const refresh = useRefresh();
  const { data: docs } = useDocs();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "read" | "restore" | null>(null);
  const [pending, setPending] = useState<ParsedBackup | null>(null);
  const [last, setLast] = useState<number | null>(() => {
    const saved = Number(window.localStorage.getItem(LAST_KEY));
    return Number.isFinite(saved) && saved > 0 ? saved : null;
  });

  const fmt = (n: number) =>
    new Date(n).toLocaleString(lang === "ar" ? "ar-EG" : "en-US", { dateStyle: "medium", timeStyle: "short" });

  const summary = (c: BackupCounts) =>
    t("restoreSummary")
      .replace("{files}", String(c.docs))
      .replace("{notes}", String(c.notes))
      .replace("{subjects}", String(c.subjects));

  async function backup() {
    setBusy("export");
    try {
      const file = await buildBackup();
      const result = await shareBackup(file);
      if (result === "cancelled") {
        toast(t("backupCancelled"));
        return;
      }
      const now = Date.now();
      window.localStorage.setItem(LAST_KEY, String(now));
      setLast(now);
      toast.success(result === "shared" ? t("backupShared") : t("backupDownloaded"));
    } catch {
      toast.error(t("backupFailed"));
    } finally {
      setBusy(null);
    }
  }

  async function picked(file: File | undefined) {
    if (!file) return;
    setBusy("read");
    try {
      setPending(await readBackup(file));
    } catch (e) {
      toast.error(problemText(t, e));
    } finally {
      setBusy(null);
    }
  }

  async function restore(mode: RestoreMode) {
    if (!pending) return;
    const before = { lang: window.localStorage.getItem("doctor.lang"), dark: window.localStorage.getItem("doctor.dark") };
    setBusy("restore");
    try {
      const counts = await restoreBackup(pending, mode);
      await refresh();
      setPending(null);
      toast.success(t("restoreDone").replace("{files}", String(counts.docs)).replace("{notes}", String(counts.notes)));
      const after = { lang: window.localStorage.getItem("doctor.lang"), dark: window.localStorage.getItem("doctor.dark") };
      if (before.lang !== after.lang || before.dark !== after.dark) window.setTimeout(() => window.location.reload(), 1400);
    } catch {
      toast.error(t("restoreFailed"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-3xl bg-card p-4 shadow-card">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-tile-blue text-primary-foreground">
          <HardDriveDownload className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-extrabold">{t("backupTitle")}</p>
          <p className="text-xs font-bold text-muted-foreground">
            {last ? t("backupLast").replace("{when}", fmt(last)) : t("backupNever")}
          </p>
        </div>
      </div>

      <p className="mt-3 text-xs font-semibold text-muted-foreground">{t("backupSub")}</p>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="glow" size="pill" onClick={backup} disabled={busy !== null}>
          {busy === "export" ? <Loader2 className="animate-spin" /> : <CloudDownload />}
          {busy === "export" ? t("backupBusy") : t("backupNow")}
        </Button>
        <Button
          type="button"
          variant="soft"
          size="pill"
          onClick={() => inputRef.current?.click()}
          disabled={busy !== null}
        >
          {busy === "read" ? <Loader2 className="animate-spin" /> : <ArchiveRestore />}
          {t("restoreNow")}
        </Button>
      </div>

      <p className="mt-3 text-[11px] font-semibold text-muted-foreground">{t("backupNoKey")}</p>

      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        className="hidden"
        aria-label={t("restoreNow")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          void picked(file);
        }}
      />

      <Dialog open={pending !== null} onOpenChange={(open) => !open && busy !== "restore" && setPending(null)}>
        <DialogContent className="max-w-[22rem] rounded-3xl">
          <DialogHeader>
            <DialogTitle className="font-display text-lg">{t("restoreTitle")}</DialogTitle>
            <DialogDescription className="text-xs font-semibold">
              {pending && `${fmt(pending.manifest.createdAt)} · ${summary(pending.manifest.counts)}`}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2 text-xs font-semibold text-muted-foreground">
            <p>{t("restoreOnDevice").replace("{files}", String(docs?.length ?? 0))}</p>
            <p className="rounded-2xl bg-secondary p-3 text-secondary-foreground">
              <b>{t("restoreMerge")}:</b> {t("restoreMergeHint")}
            </p>
            <p className="rounded-2xl bg-destructive/10 p-3 text-destructive">
              <b>{t("restoreReplace")}:</b> {t("restoreReplaceHint")}
            </p>
          </div>

          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <Button
              type="button"
              variant="glow"
              size="pill"
              className="w-full"
              onClick={() => void restore("merge")}
              disabled={busy === "restore"}
            >
              {busy === "restore" && <Loader2 className="animate-spin" />}
              {busy === "restore" ? t("restoreWorking") : t("restoreMerge")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="pill"
              className="w-full"
              onClick={() => void restore("replace")}
              disabled={busy === "restore"}
            >
              {t("restoreReplace")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="pill"
              className="w-full"
              onClick={() => setPending(null)}
              disabled={busy === "restore"}
            >
              {t("restoreCancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
