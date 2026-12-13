import { Download, Gauge, Headphones, Loader2, Pause, Play, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { VoiceFailureDialog } from "@/components/doctor/VoiceFailure";
import {
  DEVICE_RATES,
  devicePause,
  deviceResume,
  deviceScript,
  deviceSetRate,
  deviceStart,
  deviceStore,
  deviceStop,
  deviceSupported,
  deviceVoices,
  waitForVoices,
  type DeviceSentence,
} from "@/lib/device-voice";
import { cachedExplain, explainPairs, pairsSpeech, pairsText, type Pair } from "@/lib/bilingual";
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
 * The lecture, read out loud on the phone itself by default: the browser's own voice, no Gemini
 * key, no quota and no connection, sentence by sentence with the sentence shown while it is read.
 *
 * The Gemini voice is the second choice in the same card, for the richer read and the download.
 */
export function ListenLecture({ doc }: { doc: StudyDoc }) {
  const { t, lang } = useI18n();
  const [mode, setMode] = useState<"device" | "gemini">("device");
  const [making, setMaking] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<{ at: number; of: number } | null>(null);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<{ kind: string; detail?: string } | null>(null);
  const [downloading, setDownloading] = useState<{ at: number; of: number } | null>(null);
  const [sentences, setSentences] = useState<DeviceSentence[]>([]);
  const [deviceProblem, setDeviceProblem] = useState<string | null>(null);
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [explaining, setExplaining] = useState(false);
  const run = useRef(0);
  const alive = useRef(true);
  const gem = useSyncExternalStore(ttsStore.subscribe, ttsStore.get, () => null);
  const dev = useSyncExternalStore(deviceStore.subscribe, deviceStore.get, () => null);
  const geminiRate = gem?.rate ?? 1;
  const deviceRate = dev?.rate ?? 1;
  const [deviceVoice, setDeviceVoice] = useState(() => deviceVoices());
  useEffect(() => {
    let live = true;
    void waitForVoices(2000).then((v) => {
      if (live) setDeviceVoice(v);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    alive.current = true;
    let live = true;
    void cachedExplain(doc).then((saved) => {
      if (live && saved?.length) setPairs(saved);
    });
    void cachedLecture(doc).then((script) => {
      if (!live) return;
      setSaved(Boolean(script));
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
      // Neither voice is stopped here on purpose: leaving the page must not silence it.
    };
  }, [doc]);

  // When the Gemini voice finishes (or another one takes over), this card goes back to rest.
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
    deviceStop();
    setPlaying(false);
    setPaused(false);
    setMaking(false);
    setProgress(null);
  };

  const startGemini = async () => {
    unlockAudio();
    const id = run.current + 1;
    run.current = id;
    setMaking(true);
    setPlaying(false);
    setPaused(false);
    try {
      const script = pairs ? pairsText(pairs) : await lectureScript(doc);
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

  /** The phone's own voice: instant, free, and it works with no key and no internet. */
  const startDevice = async () => {
    setDeviceProblem(null);
    const parts = pairs?.length ? pairsSpeech(pairs) : deviceScript((doc.text || "").trim());
    if (!parts.length) {
      setDeviceProblem(t("listenDeviceNoText"));
      return;
    }
    const voices = await waitForVoices();
    if (!voices.arabic) {
      setDeviceProblem(t("voiceHintMissing"));
      return;
    }
    setSentences(parts);
    try {
      await deviceStart(parts);
    } catch {
      setDeviceProblem(t("voiceHintMissing"));
    }
  };

  const pause = () => {
    if (mode === "device") {
      devicePause();
      return;
    }
    pauseTts();
    setPaused(true);
  };

  const resume = () => {
    if (mode === "device") {
      deviceResume();
      return;
    }
    resumeTts();
    setPaused(false);
  };

  /** The whole walkthrough as one Gemini file, ready to keep or send to someone. */
  const download = async () => {
    if (downloading) return;
    setDownloading({ at: 0, of: 0 });
    try {
      const script = pairs?.length ? pairsText(pairs) : await lectureScript(doc);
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

  /** «اشرح»: the whole lecture as Arabic and English pairs, then read out loud. */
  const explain = async () => {
    if (explaining) return;
    setExplaining(true);
    setDeviceProblem(null);
    try {
      const made = pairs ?? (await explainPairs(doc));
      setPairs(made);
      if (mode === "device") {
        stop();
        const voices = await waitForVoices();
        if (!voices.arabic) {
          setDeviceProblem(t("voiceHintMissing"));
          return;
        }
        await deviceStart(pairsSpeech(made));
      }
    } catch (e) {
      const kind = e instanceof TtsError || e instanceof GeminiError ? e.kind : "unknown";
      setFailure({ kind, detail: e instanceof TtsError ? quotaWaitText(e.retryAfter, lang) : "" });
    } finally {
      setExplaining(false);
    }
  };

  const nextGeminiRate = () =>
    setRate(RATES[(RATES.indexOf(geminiRate as (typeof RATES)[number]) + 1) % RATES.length]!);
  const nextDeviceRate = () =>
    deviceSetRate(
      DEVICE_RATES[
        (DEVICE_RATES.indexOf(deviceRate as (typeof DEVICE_RATES)[number]) + 1) %
          DEVICE_RATES.length
      ]!,
    );

  const downloadLabel = downloading
    ? downloading.of
      ? `${t("ttsDownloading")} ${downloading.at}/${downloading.of}`
      : t("ttsDownloading")
    : t("ttsDownload");

  const deviceBusy = dev?.status === "speaking";
  const devicePaused = dev?.status === "paused";
  const current = sentences[dev?.index ?? 0];

  const where = progress ? ` · ${progress.at}/${progress.of}` : "";
  const state =
    mode === "device"
      ? deviceBusy
        ? t("listenDeviceReading")
        : devicePaused
          ? t("listenPaused")
          : t("listenDeviceReady")
      : making
        ? t("listenMaking")
        : paused
          ? `${t("listenPaused")}${where}`
          : playing
            ? `${t("listenPlaying")}${where}`
            : saved
              ? t("listenReady")
              : t("listenSub");

  const label =
    mode === "device"
      ? deviceBusy
        ? "listenPause"
        : devicePaused
          ? "listenResume"
          : "listenPlay"
      : making
        ? "stopReading"
        : paused
          ? "listenResume"
          : playing
            ? "listenPause"
            : "listenPlay";

  const onMain = () => {
    if (mode === "device") {
      if (deviceBusy) pause();
      else if (devicePaused) resume();
      else void startDevice();
      return;
    }
    if (making) stop();
    else if (paused) resume();
    else if (playing) pause();
    else void startGemini();
  };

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
          {(mode === "device" ? deviceBusy || devicePaused : playing || paused) ? (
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
            variant={(mode === "device" ? deviceBusy : playing || making) ? "soft" : "glow"}
            size="pill"
            className="shrink-0"
            onClick={onMain}
            aria-label={t(label)}
          >
            {mode === "gemini" && making ? (
              <Loader2 className="animate-spin" />
            ) : (mode === "device" ? deviceBusy : playing) ? (
              <Pause />
            ) : (
              <Play />
            )}
            {t(label)}
          </Button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void explain()}
            disabled={explaining}
            className="inline-flex items-center gap-1 rounded-full bg-gradient-gold px-2.5 py-1 text-[0.7rem] font-extrabold text-gold-foreground shadow-gold disabled:opacity-70"
          >
            {explaining ? <Loader2 className="size-3 animate-spin" /> : null}
            {t("explainShortcut")}
            <span className="rounded-full bg-black/10 px-1 text-[0.6rem] font-bold">AR · EN</span>
          </button>
          <div className="flex rounded-full bg-secondary p-0.5">
            {(["device", "gemini"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  if (m === mode) return;
                  stop();
                  setMode(m);
                }}
                className={`rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${
                  mode === m ? "bg-card text-foreground shadow-card" : "text-secondary-foreground"
                }`}
              >
                {t(m === "device" ? "listenModeDevice" : "listenModeGemini")}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={mode === "device" ? nextDeviceRate : nextGeminiRate}
            aria-label={t("speedLabel")}
            title={t("speedLabel")}
            className="inline-flex items-center gap-0.5 rounded-full bg-secondary px-1.5 py-0.5 text-[0.7rem] font-bold text-secondary-foreground"
          >
            <Gauge className="size-3" />
            {mode === "device" ? deviceRate : geminiRate}×
          </button>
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
        </div>

        {pairs?.length ? (
          <div className="mt-2 max-h-64 overflow-auto rounded-2xl bg-secondary p-2">
            {pairs.map((pair, i) => {
              const live = dev?.status !== "idle" && dev?.index === i;
              return (
                <div
                  key={i}
                  className={`mb-1.5 rounded-xl px-2 py-1.5 ${live ? "bg-card shadow-card" : ""}`}
                >
                  <p
                    dir="rtl"
                    className={`text-sm leading-relaxed ${live ? "font-extrabold" : "font-semibold"}`}
                  >
                    {pair.ar}
                  </p>
                  <p
                    dir="ltr"
                    className="text-xs font-semibold leading-relaxed text-muted-foreground"
                  >
                    {pair.en}
                  </p>
                </div>
              );
            })}
          </div>
        ) : null}

        {mode === "device" && !pairs?.length && (deviceBusy || devicePaused) && current ? (
          <div className="mt-2 rounded-2xl bg-secondary p-2.5">
            <p className="mb-1 text-[0.65rem] font-bold text-muted-foreground">
              {t("listenDeviceNow")} · {(dev?.index ?? 0) + 1}/{dev?.total ?? sentences.length}
            </p>
            <p
              dir="auto"
              className="rounded-xl bg-card px-2 py-1.5 text-sm font-semibold leading-relaxed text-foreground"
            >
              {current.text}
            </p>
          </div>
        ) : null}

        {mode === "device" && deviceProblem ? (
          <p className="mt-2 rounded-2xl bg-secondary p-2.5 text-xs font-semibold leading-relaxed text-muted-foreground">
            {deviceProblem}
          </p>
        ) : null}

        {mode === "device" ? (
          <p className="mt-2 text-[0.65rem] font-semibold leading-relaxed text-muted-foreground">
            {t("listenDeviceHint")}
            {deviceSupported() && deviceVoice.arabic ? ` · ${deviceVoice.arabic.name}` : ""}
          </p>
        ) : null}
      </div>
      <VoiceFailureDialog
        kind={failure?.kind ?? null}
        detail={failure?.detail}
        onClose={() => setFailure(null)}
      />
    </>
  );
}
