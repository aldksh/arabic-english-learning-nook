import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Pause, Play, Square, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { KeyNotice } from "@/components/doctor/KeyNotice";
import { Markdown } from "@/components/doctor/Markdown";
import { PageHeader, Panel } from "@/components/doctor/PageHeader";
import { errorText, useI18n } from "@/lib/i18n";
import {
  deleteRecording,
  formatDuration,
  LectureRecorder,
  listRecordings,
  newRecordingId,
  recordingTitle,
  saveRecording,
  transcribeRecording,
} from "@/lib/recorder";
import type { Recording } from "@/lib/types";
import mic from "@/assets/clipboard.webp";

export const Route = createFileRoute("/record")({
  head: () => ({
    meta: [
      { title: "Record a lecture — The Doctor" },
      { name: "description", content: "Record the lecture in the hall with no internet, then turn it into text and notes when you are back online." },
      { property: "og:title", content: "Record a lecture — The Doctor" },
      { property: "og:description", content: "Offline lecture recorder with transcription into text and notes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: RecordPage,
});

type Live = { on: boolean; paused: boolean; seconds: number; parts: number };

function RecordPage() {
  const { t, lang } = useI18n();
  const [recs, setRecs] = useState<Recording[]>([]);
  const [live, setLive] = useState<Live>({ on: false, paused: false, seconds: 0, parts: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [open, setOpen] = useState<Recording | null>(null);
  const recorder = useRef<LectureRecorder | null>(null);
  const draft = useRef<Recording | null>(null);
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);

  const refresh = () => void listRecordings().then(setRecs);

  useEffect(() => {
    refresh();
    return () => {
      void recorder.current?.stop();
      void wakeLock.current?.release().catch(() => {});
    };
  }, []);

  const start = async () => {
    const id = newRecordingId();
    const row: Recording = {
      id,
      title: recordingTitle(Date.now(), lang),
      createdAt: Date.now(),
      durationSec: 0,
      mime: "",
      segments: [],
      status: "new",
    };
    draft.current = row;
    const rec = new LectureRecorder({
      onPart: (blob, partIndex) => {
        const d = draft.current;
        if (!d) return;
        d.segments = [...d.segments, blob];
        d.mime = blob.type || d.mime;
        d.durationSec = Math.round(recorder.current?.seconds ?? 0);
        void saveRecording(d);
        setLive((v) => ({ ...v, parts: partIndex }));
        refresh();
      },
      onTick: (seconds, parts) => setLive((v) => ({ ...v, seconds, parts })),
      onError: () => toast.error(t("recordFailed")),
    });
    recorder.current = rec;
    try {
      await rec.start();
    } catch {
      draft.current = null;
      toast.error(t("recordPermission"));
      return;
    }
    // A lecture is long; the screen staying awake is what keeps the recording alive.
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (k: "screen") => Promise<{ release: () => Promise<void> }> } };
      wakeLock.current = (await nav.wakeLock?.request("screen")) ?? null;
    } catch {
      /* the phone may refuse; recording still works while the screen is on */
    }
    setLive({ on: true, paused: false, seconds: 0, parts: 0 });
    void saveRecording(row);
    refresh();
  };

  const stop = async () => {
    const seconds = await recorder.current?.stop();
    const d = draft.current;
    draft.current = null;
    recorder.current = null;
    await wakeLock.current?.release().catch(() => {});
    wakeLock.current = null;
    setLive({ on: false, paused: false, seconds: 0, parts: 0 });
    if (d) {
      const row: Recording = { ...d, durationSec: Math.round(seconds ?? d.durationSec), status: d.segments.length ? "new" : "failed" };
      await saveRecording(row);
      toast.success(t("recordSaved"));
    }
    refresh();
  };

  const pause = () => {
    recorder.current?.pause();
    setLive((v) => ({ ...v, paused: true }));
  };

  const resume = () => {
    recorder.current?.resume();
    setLive((v) => ({ ...v, paused: false }));
  };

  const run = async (row: Recording) => {
    if (busy) return;
    setBusy(row.id);
    setProgress({ done: 0, total: row.segments.length });
    try {
      const done = await transcribeRecording(row, (done, total) => setProgress({ done, total }));
      await saveRecording(done);
      refresh();
      setOpen(done);
    } catch (e) {
      const kind = (e as { kind?: string })?.kind;
      toast.error(errorText(t, kind));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const remove = async (row: Recording) => {
    await deleteRecording(row.id);
    refresh();
  };

  return (
    <main>
      <PageHeader title={t("navRecord")} subtitle={t("recordHint")} image={mic} back />
      <Panel>
        <KeyNotice />
        <div className="grid justify-items-center gap-3 rounded-3xl bg-card p-5 text-center shadow-card">
          <button
            type="button"
            aria-label={live.on ? t("recordStop") : t("recordStart")}
            onClick={() => (live.on ? void stop() : void start())}
            className={`grid size-24 place-items-center rounded-full text-primary-foreground shadow-gold transition-transform active:scale-95 ${
              live.on ? "bg-destructive" : "bg-gradient-gold text-gold-foreground"
            }`}
          >
            {live.on ? <Square className="size-9" /> : <Mic className="size-10" />}
          </button>
          <p className="font-display text-2xl font-black tabular-nums" dir="ltr">
            {formatDuration(live.on ? live.seconds : 0)}
          </p>
          <p className="text-xs font-semibold text-muted-foreground">
            {live.on
              ? `${t("recording")}${live.parts ? ` · ${live.parts} ${t("recordParts")}` : ""}`
              : t("recordStart")}
          </p>
          {live.on && (
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" className="rounded-full" onClick={live.paused ? resume : pause}>
                {live.paused ? <Play /> : <Pause />} {t(live.paused ? "recordResume" : "recordPause")}
              </Button>
              <Button type="button" variant="glow" size="sm" className="rounded-full" onClick={() => void stop()}>
                <Square /> {t("recordStop")}
              </Button>
            </div>
          )}
          <p className="text-[0.72rem] font-semibold leading-relaxed text-muted-foreground">{t("recordOffline")}</p>
        </div>

        <h2 className="mb-2 mt-7 font-display text-lg font-black">{t("myRecordings")}</h2>
        {recs.length === 0 ? (
          <p className="rounded-3xl bg-card p-5 text-center text-sm font-semibold text-muted-foreground shadow-card">{t("noRecordings")}</p>
        ) : (
          <ul className="grid gap-2.5">
            {recs.map((r) => (
              <li key={r.id} className="grid gap-2 rounded-3xl bg-card p-3 shadow-card">
                <div className="flex items-center gap-3">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-tile-purple text-primary-foreground">
                    <Mic className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-extrabold" dir="auto">{r.title}</p>
                    <p className="text-xs font-semibold text-muted-foreground">
                      {formatDuration(r.durationSec)}{r.segments.length > 1 ? ` · ${r.segments.length} ${t("recordParts")}` : ""}
                      {r.status === "done" ? ` · ${t("transcribed")}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 border-t border-border pt-2">
                  {r.status === "done" ? (
                    <Button size="sm" variant="secondary" className="rounded-full" onClick={() => setOpen(r)}>
                      <Sparkles /> {t("openTranscript")}
                    </Button>
                  ) : (
                    <Button size="sm" variant="glow" className="rounded-full" disabled={!!busy || !r.segments.length} onClick={() => void run(r)}>
                      {busy === r.id ? <Loader2 className="animate-spin" /> : <Sparkles />}
                      {busy === r.id ? t("transcribing") : t("transcribe")}
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" className="rounded-full text-destructive" aria-label={t("recordDelete")} onClick={() => void remove(r)}>
                    <Trash2 />
                  </Button>
                </div>
                {busy === r.id && progress && (
                  <p className="text-xs font-semibold text-muted-foreground">
                    {progress.done} / {progress.total}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent className="sheet-dialog max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{open?.title}</DialogTitle>
          </DialogHeader>
          {open?.transcript && (
            <section className="grid gap-2">
              <h3 className="font-display text-base font-black">{t("transcript")}</h3>
              <div className="rounded-2xl bg-card/60 p-3">
                <Markdown>{open.transcript}</Markdown>
              </div>
            </section>
          )}
          {open?.notes && (
            <section className="grid gap-2">
              <h3 className="font-display text-base font-black">{t("notes")}</h3>
              <Markdown>{open.notes}</Markdown>
            </section>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
