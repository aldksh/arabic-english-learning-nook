import { Loader2, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { speakTts, stopTts, TtsError, unlockAudio, type TtsErrorKind } from "@/lib/tts";

const OWN: Partial<Record<TtsErrorKind, "ttsNoKey" | "ttsOffline" | "ttsPlayback" | "ttsUnknown">> = {
  no_key: "ttsNoKey",
  offline: "ttsOffline",
  playback: "ttsPlayback",
  unknown: "ttsUnknown",
};

/**
 * Reads an answer aloud with the Gemini voice. There is no device-voice fallback: if the
 * voice cannot be made, the dialog says why in plain Egyptian Arabic instead of switching
 * to the phone's robotic voice.
 */
export function SpeakButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [speaking, setSpeaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<TtsErrorKind | null>(null);
  const alive = useRef(true);
  const run = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      run.current += 1;
      stopTts();
    };
  }, []);

  const stop = () => {
    run.current += 1;
    stopTts();
    setSpeaking(false);
    setBusy(false);
  };

  const start = () => {
    // Inside the tap, so the phone allows the audio that arrives a moment later.
    unlockAudio();
    const id = run.current + 1;
    run.current = id;
    setBusy(true);
    setSpeaking(false);
    speakTts(text, {
      onStart: () => {
        if (run.current !== id || !alive.current) return;
        setBusy(false);
        setSpeaking(true);
      },
    })
      .then(() => {
        if (run.current !== id || !alive.current) return;
        setBusy(false);
        setSpeaking(false);
      })
      .catch((e) => {
        if (run.current !== id || !alive.current) return;
        setBusy(false);
        setSpeaking(false);
        setFailure(e instanceof TtsError ? e.kind : "unknown");
      });
  };

  const reason = failure
    ? OWN[failure]
      ? t(OWN[failure]!)
      : t(`err_${failure}` as Parameters<typeof t>[0])
    : "";

  return (
    <>
      <button
        type="button"
        onClick={() => (speaking || busy ? stop() : start())}
        aria-label={t(speaking || busy ? "stopReading" : "listen")}
        title={t(speaking || busy ? "stopReading" : "listen")}
        className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold transition-colors ${
          speaking ? "bg-gradient-gold text-gold-foreground" : "text-primary hover:bg-secondary"
        }`}
      >
        {busy ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : speaking ? (
          <Square className="size-3.5" />
        ) : (
          <Volume2 className="size-3.5" />
        )}
        {t(busy ? "ttsPreparing" : speaking ? "stopReading" : "listen")}
      </button>

      <Dialog open={failure !== null} onOpenChange={(open) => !open && setFailure(null)}>
        <DialogContent className="max-w-[22rem] rounded-3xl">
          <DialogHeader>
            <DialogTitle className="font-display text-lg">{t("ttsFailTitle")}</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed">{reason}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="glow" size="pill" className="w-full" onClick={() => setFailure(null)}>
              {t("voiceHintOk")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
