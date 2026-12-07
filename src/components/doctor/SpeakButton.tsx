import { Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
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

function arabicVoice() {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices().filter((v) => /^ar\b|^ar[-_]/i.test(v.lang));
  return (
    voices.find((v) => /^ar[-_]eg/i.test(v.lang)) ??
    voices.find((v) => /^ar[-_]sa/i.test(v.lang)) ??
    voices[0] ??
    null
  );
}

/** Reads an explanation aloud with the browser's Arabic voice. */
export function SpeakButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [speaking, setSpeaking] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    // Warm the voice list: Chrome fills it asynchronously.
    if ("speechSynthesis" in window) window.speechSynthesis.getVoices();
    return () => {
      alive.current = false;
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  const stop = () => {
    window.speechSynthesis.cancel();
    setSpeaking(false);
  };

  const start = () => {
    if (!("speechSynthesis" in window)) {
      toast.error(t("voiceUnsupported"));
      return;
    }
    const plain = plainForSpeech(text);
    if (!plain) return;

    const speak = (voice: SpeechSynthesisVoice) => {
      const u = new SpeechSynthesisUtterance(plain);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 0.95;
      u.pitch = 1;
      u.onend = () => alive.current && setSpeaking(false);
      u.onerror = () => alive.current && setSpeaking(false);
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
      setSpeaking(true);
    };

    const voice = arabicVoice();
    if (voice) {
      speak(voice);
      return;
    }
    // No voice yet: wait briefly for the engine to publish its list.
    const settled = (done: (v: SpeechSynthesisVoice | null) => void) => {
      let fired = false;
      const finish = () => {
        if (fired) return;
        fired = true;
        done(arabicVoice());
      };
      window.speechSynthesis.addEventListener("voiceschanged", finish, { once: true });
      setTimeout(finish, 1200);
    };
    settled((v) => {
      if (!alive.current) return;
      if (v) speak(v);
      else toast.error(t("voiceMissingAr"), { duration: 6000 });
    });
  };

  return (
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
  );
}
