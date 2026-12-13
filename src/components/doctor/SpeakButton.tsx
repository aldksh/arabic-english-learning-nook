import { Download, Gauge, Loader2, Pause, Play, Square, Volume2 } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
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
import { VoiceFailureDialog } from "./VoiceFailure";

/**
 * Reads an answer aloud with the Gemini voice. It is real audio, not the phone's speech
 * engine, so it keeps going with the screen off, and it carries on from the word it reached
 * when he pauses or comes back to the page.
 */
export function SpeakButton({ text }: { text: string }) {
  const { t, lang } = useI18n();
  const st = useSyncExternalStore(ttsStore.subscribe, ttsStore.get, () => null);
  const [failure, setFailure] = useState<{ kind: string; detail?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const id = useMemo(() => speechId(text), [text]);

  const mine = !!st && st.id === id;
  const status = mine ? st!.status : "idle";
  const busy = status === "loading";
  const speaking = status === "playing";
  const paused = status === "paused";
  const rate = st?.rate ?? 1;

  const start = () => {
    // Inside the tap, so the phone allows the audio that arrives a moment later.
    unlockAudio();
    speakTts(text).catch((e) =>
      setFailure({
        kind: e instanceof TtsError ? e.kind : "unknown",
        detail: e instanceof TtsError ? quotaWaitText(e.retryAfter, lang) : "",
      }),
    );
  };

  const onClick = () => {
    if (busy) stopTts();
    else if (speaking) pauseTts();
    else if (paused) resumeTts();
    else start();
  };

  const label = busy
    ? t("ttsPreparing")
    : speaking
      ? t("pauseReading")
      : paused
        ? t("resumeReading")
        : t("listen");
  const Icon = busy ? Loader2 : speaking ? Pause : paused ? Play : Volume2;

  const download = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await downloadSpeech(text, audioFileName(t("listen")));
      toast.success(t("ttsDownloadDone"));
    } catch (e) {
      setFailure({
        kind: e instanceof TtsError ? e.kind : "unknown",
        detail: e instanceof TtsError ? quotaWaitText(e.retryAfter, lang) : "",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <span className="inline-flex items-center gap-1">
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          title={label}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold transition-colors ${
            speaking || paused
              ? "bg-gradient-gold text-gold-foreground"
              : "text-primary hover:bg-secondary"
          }`}
        >
          <Icon className={`size-3.5 ${busy ? "animate-spin" : ""}`} />
          {label}
        </button>
        {(busy || speaking || paused) && (
          <>
            <button
              type="button"
              onClick={() => stopTts()}
              aria-label={t("stopReading")}
              title={t("stopReading")}
              className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-secondary"
            >
              <Square className="size-3" />
            </button>
            <button
              type="button"
              onClick={() => void download()}
              disabled={saving}
              aria-label={t("ttsDownload")}
              title={t("ttsDownload")}
              className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-secondary"
            >
              {saving ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Download className="size-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                setRate(RATES[(RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length]!)
              }
              aria-label={t("speedLabel")}
              title={t("speedLabel")}
              className="inline-flex items-center gap-0.5 rounded-full bg-secondary px-1.5 py-0.5 text-[0.7rem] font-bold text-secondary-foreground"
            >
              <Gauge className="size-3" />
              {rate}×
            </button>
          </>
        )}
      </span>
      <VoiceFailureDialog
        kind={failure?.kind ?? null}
        detail={failure?.detail}
        onClose={() => setFailure(null)}
      />
    </>
  );
}
