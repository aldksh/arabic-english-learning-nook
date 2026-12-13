import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpeakButton } from "@/components/doctor/SpeakButton";
import { I18nProvider } from "@/lib/i18n";
import { ar, en } from "@/lib/i18n-dict";
import { ttsBlob } from "@/lib/tts";

const KEY_STORE = "doctor.geminiKey";
const KEY = { key: "test-key-0123456789abcdef", savedAt: 1 };

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value });
}

async function renderButton(text: string) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nProvider>
        <SpeakButton text={text} />
      </I18nProvider>,
    );
  });
  return { host, root };
}

async function tap(host: HTMLElement) {
  const button = host.querySelector("button");
  expect(button).toBeTruthy();
  await act(async () => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    // The voice is prepared a couple of awaits before it can report a problem.
    await new Promise((r) => setTimeout(r, 300));
  });
}

describe("read aloud uses the Gemini voice only", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setOnline(true);
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    document.body.innerHTML = "";
  });

  it("asks for the Gemini key instead of falling back to the phone voice", async () => {
    const speak = vi.fn();
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: { speak, cancel: vi.fn(), getVoices: () => [], speaking: false, pending: false },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { host, root } = await renderButton("الغشاء الخلوي ينظم الدخول");
    await tap(host);

    expect(document.body.textContent).toContain(en.ttsFailTitle);
    expect(document.body.textContent).toContain(en.ttsNoKey);
    expect(speak).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ar.ttsNoKey).toContain("مفتاح Gemini");
    await act(async () => root.unmount());
  });

  it("says the voice needs a connection when the phone is offline", async () => {
    window.localStorage.setItem(KEY_STORE, JSON.stringify(KEY));
    setOnline(false);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { host, root } = await renderButton("الخلية هي وحدة بناء الجسم");
    await tap(host);

    expect(document.body.textContent).toContain(en.ttsOffline);
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });

  it("keeps generated audio so a second listen costs nothing", async () => {
    window.localStorage.setItem(KEY_STORE, JSON.stringify(KEY));
    const pcm = btoa(String.fromCharCode(...new Uint8Array(240)));
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          { content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: pcm } }] } },
        ],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await ttsBlob("المحاضرة دي بتتكلم عن الغشاء الخلوي.");
    const second = await ttsBlob("المحاضرة دي بتتكلم عن الغشاء الخلوي.");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.type).toBe("audio/wav");
    expect(first.size).toBe(240 + 44);
    expect(second).toBeTruthy();
  });
});
