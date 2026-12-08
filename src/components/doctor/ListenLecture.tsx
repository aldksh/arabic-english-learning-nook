import { Headphones, Loader2, Play, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { VoiceFailureDialog } from "@/components/doctor/VoiceFailure";
import { GeminiError } from "@/lib/gemini";
import { useI18n } from "@/lib/i18n";
import { cachedLecture, lectureScript } from "@/lib/lecture";
import { speakTts, stopTts, TtsError, unlockAudio } from "@/lib/tts";
import type { StudyDoc } from "@/lib/types";

/**
 * One tap: the lecture becomes a spoken walkthrough in Egyptian Arabic, played with the
 * Gemini voice. The script is written once per file and the audio is cached, so a second
 * listen needs no connection.
 */
export function ListenLecture({ doc }: { doc: StudyDoc }) {
  const { t } = useI18n();
  const [making, setMaking] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState<{ at: number; of: number } | null>(null);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const run = useRef(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    let live = true;
    void cachedLecture(doc).then((script) => {
      if (live) setSaved(Boolean(script));
    });
    return () => {
      live = false;
      alive.current = false;
      run.current += 1;
      stopTts();
    };
  }, [doc]);

  const stop = () => {
    run.current += 1;
    stopTts();
    setPlaying(false);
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
        setProgress(null);
      }
    } catch (e) {
      if (run.current !== id || !alive.current) return;
      setMaking(false);
      setPlaying(false);
      setProgress(null);
      setFailure(e instanceof TtsError || e instanceof GeminiError ? e.kind : "unknown");
    }
  };

  const state = making ? t("listenMaking") : playing ? `${t("listenPlaying")}${progress ? ` · ${progress.at}/${progress.of}` : ""}` : saved ? t("listenReady") : t("listenSub");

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
          </div>
          <Button
            type="button"
            variant={playing || making ? "soft" : "glow"}
            size="pill"
            onClick={() => (playing || making ? stop() : void start())}
            aria-label={t(playing || making ? "stopReading" : "listenPlay")}
          >
            {making ? <Loader2 className="animate-spin" /> : playing ? <Square /> : <Play />}
            {t(playing || making ? "stopReading" : "listenPlay")}
          </Button>
        </div>
      </div>
      <VoiceFailureDialog kind={failure} onClose={() => setFailure(null)} />
    </>
  );
}
