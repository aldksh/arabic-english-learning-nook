import { Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";

/** Turns a markdown answer into something that reads well out loud. */
function plainForSpeech(md: string) {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*>\s*\[![^\]]+\]\s*/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*#{1,6}\s*/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "، ")
    .replace(/^\s*\d+[.)]\s+/gm, "، ")
    .replace(/[|*_`~]/g, " ")
    .replace(/==/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Android Chrome stops a single utterance after about 15 seconds, so a long answer is
 * spoken as a queue of sentence-sized utterances instead of one big one.
 */
function chunkForSpeech(text: string, max = 170): string[] {
  const sentences = text.match(/[^.!?؟\n]+[.!?؟]*/g) ?? [text];
  const out: string[] = [];
  for (const raw of sentences) {
    let s = raw.trim();
    if (!s) continue;
    while (s.length > max) {
      let cut = s.lastIndexOf(" ", max);
      if (cut < max * 0.5) cut = max;
      out.push(s.slice(0, cut).trim());
      s = s.slice(cut).trim();
    }
    if (s) out.push(s);
  }
  return out;
}

const isArabic = (s: string) => /[\u0600-\u06FF]/.test(s);

function voices() {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  try {
    return window.speechSynthesis.getVoices() ?? [];
  } catch {
    return [];
  }
}

/**
 * Any voice that can read this chunk: Arabic for Arabic text when one is listed,
 * otherwise whatever the device has. The point is that it reads the answer out loud,
 * not that the voice is the perfect one.
 */
function voiceFor(chunk: string): SpeechSynthesisVoice | null {
  const list = voices();
  if (!list.length) return null;
  const ar = list.filter((v) => /^ar([-_]|$)/i.test(v.lang) || /arabic|عربي/i.test(v.name));
  const en = list.filter((v) => /^en([-_]|$)/i.test(v.lang));
  if (isArabic(chunk)) {
    // Arabic text: use an Arabic voice when the device lists one. Pinning an English
    // voice to Arabic letters makes engines skip them, so otherwise leave the voice
    // unset and ask for ar-EG - the engine's own default still reads the text.
    // Egyptian Arabic first, by locale or by name, so the ar-EG voice is the one that
    // actually speaks when the phone has it.
    const egyptian = (v: SpeechSynthesisVoice) => /^ar[-_]eg/i.test(v.lang) || /egypt|مصر/i.test(v.name);
    return (
      ar.find(egyptian) ??
      ar.find((v) => /^ar[-_]sa/i.test(v.lang)) ??
      ar[0] ??
      null
    );
  }
  return en[0] ?? list.find((v) => !/^ar([-_]|$)/i.test(v.lang)) ?? list[0] ?? null;
}

/** Reads an explanation aloud with the best voice the device has. */
export function SpeakButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [speaking, setSpeaking] = useState(false);
  const [hint, setHint] = useState(false);
  const alive = useRef(true);
  const run = useRef(0);

  useEffect(() => {
    alive.current = true;
    // Chrome fills its voice list asynchronously; warming it up costs nothing.
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        /* the list may not be ready yet */
      }
    }
    return () => {
      alive.current = false;
      run.current += 1;
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  const stop = () => {
    run.current += 1;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(false);
  };

  const start = () => {
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      toast.error(t("voiceUnsupported"));
      return;
    }
    const chunks = chunkForSpeech(plainForSpeech(text));
    if (!chunks.length) return;

    const synth = window.speechSynthesis;
    const id = run.current + 1;
    run.current = id;
    let started = false;
    let failed = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;

    const fail = () => {
      if (failed || run.current !== id) return;
      failed = true;
      if (watchdog) clearTimeout(watchdog);
      synth.cancel();
      setSpeaking(false);
      setHint(true);
    };

    // Speak from inside the tap: a speak() delayed by an await loses the user gesture
    // Android Chrome wants. A short getVoices() list does not mean the device cannot
    // speak, so the language is set and speech starts regardless of what is listed.
    const speakChunk = (index: number) => {
      if (run.current !== id) return;
      if (index >= chunks.length) {
        setSpeaking(false);
        return;
      }
      const chunk = chunks[index]!;
      const u = new SpeechSynthesisUtterance(chunk);
      const voice = voiceFor(chunk);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      } else {
        u.lang = isArabic(chunk) ? "ar-EG" : "en-US";
      }
      u.rate = 0.95;
      u.pitch = 1;
      u.onstart = () => {
        started = true;
        if (watchdog) clearTimeout(watchdog);
        watchdog = null;
        if (run.current === id && alive.current) setSpeaking(true);
      };
      u.onend = () => {
        if (run.current !== id) return;
        speakChunk(index + 1);
      };
      u.onerror = () => {
        if (run.current !== id) return;
        if (!started) {
          fail();
          return;
        }
        speakChunk(index + 1);
      };
      synth.speak(u);
      if (index === 0) {
        // No start after a few seconds means the engine really cannot speak this.
        // A cold Android text-to-speech engine can take a moment to wake up.
        watchdog = setTimeout(() => {
          if (!started) fail();
        }, 3500);
      }
    };

    try {
      // Only clear a queue that is actually there: cancelling a fresh engine can
      // swallow the utterance queued right after it on some Android builds.
      if (synth.speaking || synth.pending) synth.cancel();
      speakChunk(0);
    } catch {
      fail();
    }
  };

  return (
    <>
    <button
      type="button"
      onClick={() => (speaking ? stop() : start())}
      aria-label={t(speaking ? "stopReading" : "listen")}
      title={t(speaking ? "stopReading" : "listen")}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold transition-colors ${
        speaking ? "bg-gradient-gold text-gold-foreground" : "text-primary hover:bg-secondary"
      }`}
    >
      {speaking ? <Square className="size-3.5" /> : <Volume2 className="size-3.5" />}
      {t(speaking ? "stopReading" : "listen")}
    </button>
      <Dialog open={hint} onOpenChange={setHint}>
        <DialogContent className="max-w-[22rem] rounded-3xl">
          <DialogHeader>
            <DialogTitle className="font-display text-lg">{t("voiceHintTitle")}</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed">{t("voiceHintMissing")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="glow" size="pill" className="w-full" onClick={() => setHint(false)}>
              {t("voiceHintOk")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
