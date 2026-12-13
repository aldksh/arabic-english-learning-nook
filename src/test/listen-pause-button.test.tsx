import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListenLecture } from "@/components/doctor/ListenLecture";
import { I18nProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n-dict";
import type { StudyDoc } from "@/lib/types";

const speakMock = vi.fn();
const pauseMock = vi.fn();
const resumeMock = vi.fn();
const stopMock = vi.fn();

vi.mock("@/lib/lecture", () => ({
  cachedLecture: async () => "شرح محفوظ",
  lectureScript: async () => "شرح محفوظ",
}));

vi.mock("@/lib/tts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/tts")>();
  return {
    ...actual,
    speakTts: (...args: unknown[]) => speakMock(...args),
    pauseTts: () => pauseMock(),
    resumeTts: () => resumeMock(),
    stopTts: () => stopMock(),
    unlockAudio: () => undefined,
  };
});

const doc = {
  id: "lecture-1",
  name: "Anatomy.pdf",
  kind: "pdf",
  mime: "application/pdf",
  size: 1000,
  text: "[Page 1]\nالغشاء الخلوي",
  createdAt: 1,
  updatedAt: 2,
} as StudyDoc;

const flush = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

function button(label: string) {
  return document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
}

async function tapText(label: string) {
  const el = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => (b.textContent ?? "").trim() === label,
  );
  expect(el, `no chip labelled ${label}`).toBeTruthy();
  await act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();
  });
}

async function tap(label: string) {
  const el = button(label);
  expect(el, `no button labelled ${label}`).toBeTruthy();
  await act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();
  });
}

describe("the listen card pauses instead of starting over", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.body.innerHTML = "";
    speakMock.mockReset();
    pauseMock.mockReset();
    resumeMock.mockReset();
    stopMock.mockReset();
    speakMock.mockImplementation(
      (
        _text: string,
        handlers: { onStart?: () => void; onProgress?: (at: number, of: number) => void },
      ) => {
        handlers.onStart?.();
        handlers.onProgress?.(1, 4);
        return new Promise(() => undefined);
      },
    );
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("holds the voice on pause and carries on from the same place", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nProvider>
          <ListenLecture doc={doc} />
        </I18nProvider>,
      );
    });

    // The card opens on the phone's own voice; the Gemini voice is the second choice in it.
    await tapText(en.listenModeGemini);
    stopMock.mockReset();
    await tap(en.listenPlay);
    expect(speakMock).toHaveBeenCalledTimes(1);
    expect(button(en.listenPause)).toBeTruthy();
    expect(host.textContent).toContain("1/4");

    await tap(en.listenPause);
    expect(pauseMock).toHaveBeenCalledTimes(1);
    // A pause is not a stop: the run stays alive so it can carry on.
    expect(stopMock).not.toHaveBeenCalled();
    expect(button(en.listenResume)).toBeTruthy();
    expect(host.textContent).toContain(en.listenPaused);
    expect(host.textContent).toContain("1/4");

    await tap(en.listenResume);
    expect(resumeMock).toHaveBeenCalledTimes(1);
    expect(button(en.listenPause)).toBeTruthy();
    expect(speakMock).toHaveBeenCalledTimes(1);

    await tap(en.listenRestart);
    expect(stopMock).toHaveBeenCalled();
    expect(button(en.listenPlay)).toBeTruthy();

    await act(async () => root.unmount());
  });
});
