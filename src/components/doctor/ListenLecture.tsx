import { Download, Gauge, Headphones, Loader2, Pause, Play, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { VoiceFailureDialog } from "@/components/doctor/VoiceFailure";
import { GeminiError } from "@/lib/gemini";
import { useI18n } from "@/lib/i18n";
import { cachedLecture, lectureScript } from "@/lib/lecture";
import {
  audioFileName,
  downloadSpeech,
  pauseTts,
  quotaWaitText,
  RATES,
  resumeTts,
  setRate,
  speakTts,
  speechId,
  stopTts,
  TtsError,
  ttsStore,
  unlockAudio,
} from "@/lib/tts";
import type { StudyDoc } from "@/lib/types";

/**
 * One tap: the lecture becomes a spoken walkthrough in Egyptian Arabic, played with the
 * Gemini voice. The script is written once per file and the audio is cached, so a second
 * listen needs no connection.
 *
 * The button holds the voice where it is: tapping it again carries on from the same word
 * instead of starting the lecture over. The square button next to it goes back to the start.
 *
 * Under it sit the reading speed, which goes up to 3×, and a download button that puts the
 * whole recording on the phone as one audio file.
 */
export function ListenLecture({ doc }: { doc: StudyDoc }) {
  const { t, lang } = useI18n();
  const [making, setMaking] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<{ at: number; of: number } | null>(null);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<{ kind: string; detail?: string } | null>(null);
  const [downloading, setDownloading] = useState<{ at: number; of: number } | null>(null);
  const run = useRef(0);
  const alive = useRef(true);
  const store = useSyncExternalStore(ttsStore.subscribe, ttsStore.get, () => null);
  const rate = store?.rate ?? 1;

  useEffect(() => {
    alive.current = true;
    let live = true;
    void cachedLecture(doc).then((script) => {
      if (!live) return;
      setSaved(Boolean(script));
      // Still reading when he came back to the page: show that, not "Listen".
      const st = ttsStore.get();
      if (script && st.id === speechId(script)) {
        setPlaying(st.status === "playing");
        setPaused(st.status === "paused");
        setMaking(st.status === "loading");
      }
    });
    return () => {
      live = false;
      alive.current = false;
      run.current += 1;
      // The voice is not stopped here on purpose: leaving the page must not silence it.
    };
  }, [doc]);

  // When the voice finishes (or another one takes over), this card goes back to rest.
  useEffect(
    () =>
      ttsStore.subscribe(() => {
        const st = ttsStore.get();
        if (st.id !== null) return;
        setPlaying(false);
        setPaused(false);
        setMaking(false);
      }),
    [],
  );

  const stop = () => {
    run.current += 1;
    stopTts();
    setPlaying(false);
    setPaused(false);
    setMaking(false);
    setProgress(null);
  };

  const start = async () => {
    // Inside the tap, so the phone allows the audio that arrives a moment later.
    unlockAudio();
    const id = run.current + 1;
    run.current = id;
    setMaking(true);
    setPlaying(false);
    setPaused(false);
    try {
      const script = await lectureScript(doc);
      if (run.current !== id || !alive.current) return;
      setSaved(true);
      await speakTts(script, {
        onStart: () => {
          if (run.current !== id || !alive.current) return;
          setMaking(false);
          setPlaying(true);
        },
        onProgress: (at, of) => {
          if (run.current === id && alive.current) setProgress({ at, of });
        },
      });
      if (run.current === id && alive.current) {
        setMaking(false);
        setPlaying(false);
        setPaused(false);
        setProgress(null);
      }
    } catch (e) {
      if (run.current !== id || !alive.current) return;
      setMaking(false);
      setPlaying(false);
      setPaused(false);
      setProgress(null);
      const kind = e instanceof TtsError || e instanceof GeminiError ? e.kind : "unknown";
      setFailure({ kind, detail: e instanceof TtsError ? quotaWaitText(e.retryAfter, lang) : "" });
    }
  };

  const pause = () => {
    pauseTts();
    setPaused(true);
  };

  const resume = () => {
    resumeTts();
    setPaused(false);
  };

  /** The whole walkthrough as one file, ready to keep or send to someone. */
  const download = async () => {
    if (downloading) return;
    setDownloading({ at: 0, of: 0 });
    try {
      const script = await lectureScript(doc);
      setSaved(true);
      await downloadSpeech(script, audioFileName(doc.name), (at, of) => {
        if (alive.current) setDownloading({ at, of });
      });
      if (alive.current) toast.success(t("ttsDownloadDone"));
    } catch (e) {
      if (!alive.current) return;
      const kind = e instanceof TtsError || e instanceof GeminiError ? e.kind : "unknown";
      setFailure({ kind, detail: e instanceof TtsError ? quotaWaitText(e.retryAfter, lang) : "" });
    } finally {
      if (alive.current) setDownloading(null);
    }
  };

  const nextRate = () =>
    setRate(RATES[(RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length]!);
  const downloadLabel = downloading
    ? downloading.of
      ? `${t("ttsDownloading")} ${downloading.at}/${downloading.of}`
      : t("ttsDownloading")
    : t("ttsDownload");

  const where = progress ? ` · ${progress.at}/${progress.of}` : "";
  const state = making
    ? t("listenMaking")
    : paused
      ? `${t("listenPaused")}${where}`
      : playing
        ? `${t("listenPlaying")}${where}`
        : saved
          ? t("listenReady")
          : t("listenSub");
  const label = making
    ? "stopReading"
    : paused
      ? "listenResume"
      : playing
        ? "listenPause"
        : "listenPlay";

  return (
    <>
      <div className="mb-2 rounded-3xl bg-card p-3.5 shadow-card">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-tile-purple text-primary-foreground">
            <Headphones className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-extrabold">{t("listenTitle")}</p>
            <p className="text-xs font-semibold leading-relaxed text-muted-foreground">{state}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void download()}
                disabled={!!downloading}
                aria-label={downloadLabel}
                title={downloadLabel}
                className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[0.7rem] font-bold text-secondary-foreground disabled:opacity-70"
              >
                {downloading ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Download className="size-3" />
                )}
                {downloadLabel}
              </button>
              <button
                type="button"
                onClick={nextRate}
                aria-label={t("speedLabel")}
                title={t("speedLabel")}
                className="inline-flex items-center gap-0.5 rounded-full bg-secondary px-1.5 py-0.5 text-[0.7rem] font-bold text-secondary-foreground"
              >
                <Gauge className="size-3" />
                {rate}×
              </button>
            </div>
          </div>
          {playing || paused ? (
            <Button
              type="button"
              variant="soft"
              size="icon"
              className="shrink-0 rounded-full"
              onClick={stop}
              aria-label={t("listenRestart")}
              title={t("listenRestart")}
            >
              <Square />
            </Button>
          ) : null}
          <Button
            type="button"
            variant={playing || making ? "soft" : "glow"}
            size="pill"
            className="shrink-0"
            onClick={() => (making ? stop() : paused ? resume() : playing ? pause() : void start())}
            aria-label={t(label)}
          >
            {making ? (
              <Loader2 className="animate-spin" />
            ) : paused ? (
              <Play />
            ) : playing ? (
              <Pause />
            ) : (
              <Play />
            )}
            {t(label)}
          </Button>
        </div>
      </div>
      <VoiceFailureDialog
        kind={failure?.kind ?? null}
        detail={failure?.detail}
        onClose={() => setFailure(null)}
      />
    </>
  );
}
