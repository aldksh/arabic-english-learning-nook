import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpeakButton } from "@/components/doctor/SpeakButton";
import { I18nProvider } from "@/lib/i18n";
import { ar, en } from "@/lib/i18n-dict";

class Utterance {
  text: string;
  lang = "";
  rate = 1;
  pitch = 1;
  voice: unknown = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

describe("read aloud on a phone with no voice", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [], speaking: false, pending: false },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, value: Utterance });
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("tells him the phone needs an Arabic voice, with the Android steps", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nProvider>
          <SpeakButton text="الغشاء الخلوي ينظم الدخول" />
        </I18nProvider>,
      );
    });
    const button = host.querySelector("button");
    expect(button).toBeTruthy();
    await act(async () => {
      button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      vi.advanceTimersByTime(4000);
    });
    expect(document.body.textContent).toContain(en.voiceHintTitle);
    expect(document.body.textContent).toContain(en.voiceHintMissing);
    expect(ar.voiceHintMissing).toContain("Text-to-speech");
    expect(ar.voiceHintMissing).toContain("صوت عربي");
    await act(async () => {
      root.unmount();
    });
  });
});
