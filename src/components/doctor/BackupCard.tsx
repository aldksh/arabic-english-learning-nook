import { ArchiveRestore, CloudDownload, CloudUpload, HardDriveDownload, Loader2, RefreshCw, Unplug } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
import { Switch } from "@/components/ui/switch";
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
import {
  DRIVE_CHANGED,
  DRIVE_FOLDER,
  DriveError,
  driveAccount,
  driveAutoOn,
  driveChoose,
  driveDisconnect,
  driveDownload,
  driveLastAt,
  driveList,
  driveSetAuto,
  driveUpload,
  type DriveBackup,
} from "@/lib/drive";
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
  if (error instanceof DriveError) {
    if (error.kind === "auth") return t("driveErrAuth");
    if (error.kind === "denied") return t("driveErrDenied");
    if (error.kind === "network") return t("driveErrNetwork");
    return t("driveErrApi");
  }
  return t("backupBadFile");
}

/** Settings card: local backup and restore, plus the automatic Google Drive copy. */
export function BackupCard() {
  const { t, lang } = useI18n();
  const refresh = useRefresh();
  const { data: docs } = useDocs();
  const inputRef = useRef<HTMLInputElement>(null);

  const [busy, setBusy] = useState<"export" | "read" | "restore" | "connect" | "upload" | "list" | "download" | null>(null);
  const [pending, setPending] = useState<ParsedBackup | null>(null);
  const [last, setLast] = useState<number | null>(() => {
    const saved = Number(window.localStorage.getItem(LAST_KEY));
    return Number.isFinite(saved) && saved > 0 ? saved : null;
  });

  const [account, setAccount] = useState<string | null>(() => driveAccount());
  const [auto, setAuto] = useState(() => driveAutoOn());
  const [driveAt, setDriveAt] = useState<number | null>(() => driveLastAt());
  const [needsTap, setNeedsTap] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveBackup[] | null>(null);
  /** The account just picked in Google's chooser, waiting for the person to confirm the upload. */
  const [confirming, setConfirming] = useState<string | null>(null);

  useEffect(() => {
    const onTap = () => setNeedsTap(true);
    const onUp = () => {
      setNeedsTap(false);
      setDriveAt(driveLastAt());
    };
    const sync = () => {
      setAccount(driveAccount());
      setAuto(driveAutoOn());
      setDriveAt(driveLastAt());
    };
    window.addEventListener("doctor:drive-needs-tap", onTap);
    window.addEventListener("doctor:drive-uploaded", onUp);
    window.addEventListener(DRIVE_CHANGED, sync);
    return () => {
      window.removeEventListener("doctor:drive-needs-tap", onTap);
      window.removeEventListener("doctor:drive-uploaded", onUp);
      window.removeEventListener(DRIVE_CHANGED, sync);
    };
  }, []);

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

  /** Opens Google's account chooser. Nothing is uploaded until the person confirms below. */
  async function startBackup(force = false) {
    setBusy("connect");
    try {
      const email = await driveChoose(force);
      setNeedsTap(false);
      setConfirming(email);
    } catch (e) {
      toast.error(problemText(t, e));
    } finally {
      setBusy(null);
    }
  }

  async function confirmUpload() {
    setBusy("upload");
    try {
      await driveUpload();
      setConfirming(null);
      setDriveAt(driveLastAt());
      setNeedsTap(false);
      toast.success(t("driveUploaded"));
    } catch (e) {
      if (e instanceof DriveError && e.kind === "auth") setNeedsTap(true);
      toast.error(problemText(t, e));
    } finally {
      setBusy(null);
    }
  }

  async function toggleAuto(next: boolean) {
    if (next && !account) {
      setBusy("connect");
      try {
        await driveChoose();
      } catch (e) {
        toast.error(problemText(t, e));
        return;
      } finally {
        setBusy(null);
      }
    }
    driveSetAuto(next);
    setAuto(driveAutoOn());
    toast.success(next ? t("driveAutoEnabled") : t("driveAutoOff"));
  }

  async function openDrive() {
    setBusy("list");
    try {
      if (!driveAccount()) await driveChoose();
      setDriveFiles(await driveList());
      setNeedsTap(false);
      setDriveAt(driveLastAt());
    } catch (e) {
      if (e instanceof DriveError && e.kind === "auth") setNeedsTap(true);
      toast.error(problemText(t, e));
    } finally {
      setBusy(null);
    }
  }

  function forget() {
    if (!window.confirm(t("driveDisconnectConfirm"))) return;
    driveDisconnect();
    setAccount(null);
    setAuto(false);
    setDriveAt(null);
    setConfirming(null);
    toast.success(t("driveDisconnected"));
  }

  async function restoreFromDrive(file: DriveBackup) {
    setBusy("download");
    try {
      const blob = await driveDownload(file.id, file.name);
      const parsed = await readBackup(blob);
      setDriveFiles(null);
      setPending(parsed);
    } catch (e) {
      toast.error(problemText(t, e));
    } finally {
      setBusy(null);
    }
  }

  const bytes = (n?: string) => {
    const v = Number(n ?? 0);
    if (!v) return "";
    return v > 1024 * 1024 ? `${(v / 1024 / 1024).toFixed(1)} MB` : `${Math.round(v / 1024)} KB`;
  };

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
        <Button type="button" variant="soft" size="pill" onClick={() => inputRef.current?.click()} disabled={busy !== null}>
          {busy === "read" ? <Loader2 className="animate-spin" /> : <ArchiveRestore />}
          {t("restoreNow")}
        </Button>
      </div>

      <p className="mt-3 text-[11px] font-semibold text-muted-foreground">{t("backupNoKey")}</p>

      <div className="mt-4 rounded-2xl bg-secondary p-3">
        <p className="flex items-center gap-2 text-sm font-extrabold">
          <CloudUpload className="size-4" /> {t("driveTitle")}
        </p>
        <p className="mt-1 text-[11px] font-semibold text-muted-foreground">{t("driveSub")}</p>

        <p className="mt-2 text-[11px] font-bold text-foreground">
          {account ? t("driveAccountLine").replace("{email}", account) : t("driveNoAccount")}
        </p>
        <p className="mt-1 text-[11px] font-semibold text-muted-foreground">
          {driveAt ? t("driveLast").replace("{when}", fmt(driveAt)) : t("driveNever")}
        </p>

        {needsTap && (
          <p className="mt-2 rounded-xl bg-destructive/10 p-2 text-[11px] font-bold text-destructive">
            {t("driveNeedsTap")}
          </p>
        )}

        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" variant="glow" size="pill" onClick={() => void startBackup()} disabled={busy !== null}>
            {busy === "connect" ? <Loader2 className="animate-spin" /> : <CloudUpload />}
            {busy === "connect" ? t("driveWorking") : t("driveBackupNow")}
          </Button>
          <Button type="button" variant="soft" size="pill" onClick={() => void openDrive()} disabled={busy !== null}>
            {busy === "list" ? <Loader2 className="animate-spin" /> : <ArchiveRestore />}
            {t("driveRestore")}
          </Button>
          {account && (
            <Button type="button" variant="soft" size="pill" onClick={() => void startBackup(true)} disabled={busy !== null}>
              {busy === "connect" ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              {t("driveChangeAccount")}
            </Button>
          )}
          {account && (
            <Button
              type="button"
              variant="ghost"
              size="pill"
              className="text-destructive"
              onClick={forget}
              disabled={busy !== null}
            >
              <Unplug /> {t("driveDisconnect")}
            </Button>
          )}
        </div>

        <div className="mt-3 flex items-start justify-between gap-3 rounded-xl bg-card/60 p-2">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold">{t("driveAutoToggle")}</p>
            <p className="text-[10px] font-semibold text-muted-foreground">{t("driveAutoHint")}</p>
          </div>
          <Switch
            checked={auto}
            onCheckedChange={(v) => void toggleAuto(v)}
            disabled={busy !== null}
            aria-label={t("driveAutoToggle")}
          />
        </div>
      </div>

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

      {/* The account just picked: show it, then upload only after the person confirms */}
      <Dialog open={confirming !== null} onOpenChange={(open) => !open && busy !== "upload" && setConfirming(null)}>
        <DialogContent className="max-w-[22rem] rounded-3xl">
          <DialogHeader>
            <DialogTitle className="font-display text-lg">{t("driveConfirmTitle")}</DialogTitle>
            <DialogDescription className="text-xs font-semibold">{t("driveConfirmSub")}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-2 text-xs font-semibold">
            <p className="rounded-2xl bg-secondary p-3">
              <span className="block text-[10px] font-bold text-muted-foreground">{t("driveConfirmAccount")}</span>
              <span className="block break-all text-secondary-foreground">{confirming}</span>
            </p>
            <p className="rounded-2xl bg-secondary p-3">
              <span className="block text-[10px] font-bold text-muted-foreground">{t("driveConfirmFolder")}</span>
              <span className="block text-secondary-foreground">{DRIVE_FOLDER}</span>
            </p>
          </div>

          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <Button
              type="button"
              variant="glow"
              size="pill"
              className="w-full"
              onClick={() => void confirmUpload()}
              disabled={busy === "upload"}
            >
              {busy === "upload" ? <Loader2 className="animate-spin" /> : <CloudUpload />}
              {busy === "upload" ? t("driveWorking") : t("driveConfirmGo")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="pill"
              className="w-full"
              onClick={() => setConfirming(null)}
              disabled={busy === "upload"}
            >
              {t("restoreCancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Backups already in Drive, newest first */}
      <Dialog open={driveFiles !== null} onOpenChange={(open) => !open && busy !== "download" && setDriveFiles(null)}>
        <DialogContent className="max-w-[22rem] rounded-3xl">
          <DialogHeader>
            <DialogTitle className="font-display text-lg">{t("driveListTitle")}</DialogTitle>
            <DialogDescription className="text-xs font-semibold">{t("driveKeepNote")}</DialogDescription>
          </DialogHeader>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {driveFiles?.length ? (
              driveFiles.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  className="flex w-full items-center justify-between gap-2 rounded-2xl bg-secondary p-3 text-start text-secondary-foreground"
                  onClick={() => void restoreFromDrive(file)}
                  disabled={busy !== null}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-extrabold text-secondary-foreground">{fmt(Date.parse(file.createdTime))}</span>
                    <span className="block truncate text-[11px] font-semibold text-muted-foreground">
                      {file.name} {bytes(file.size) && `· ${bytes(file.size)}`}
                    </span>
                  </span>
                  {busy === "download" ? <Loader2 className="size-4 animate-spin" /> : <ArchiveRestore className="size-4" />}
                </button>
              ))
            ) : (
              <p className="rounded-2xl bg-secondary p-3 text-xs font-semibold text-muted-foreground">{t("driveEmpty")}</p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" size="pill" className="w-full" onClick={() => setDriveFiles(null)}>
              {t("restoreCancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
