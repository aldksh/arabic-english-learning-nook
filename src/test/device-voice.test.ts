import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEVICE_RATES,
  DeviceError,
  devicePause,
  deviceResume,
  deviceScript,
  deviceSetRate,
  deviceStart,
  deviceStore,
  deviceStop,
  pickVoices,
} from "@/lib/device-voice";

const voice = (lang: string, name = lang) =>
  ({ lang, name, default: false, localService: true, voiceURI: name }) as SpeechSynthesisVoice;

/** A stand-in for the phone's speech engine: it speaks one utterance at a time, when told to. */
class FakeSpeech extends EventTarget {
  static spoken: { text: string; lang: string; voice: string; rate: number }[] = [];
  current: SpeechSynthesisUtterance | null = null;
  cancelled = 0;
  speak(u: SpeechSynthesisUtterance) {
    FakeSpeech.spoken.push({
      text: u.text,
      lang: u.lang,
      voice: (u.voice as SpeechSynthesisVoice | null)?.name ?? "",
      rate: u.rate,
    });
    this.current = u;
  }
  cancel() {
    this.cancelled += 1;
    this.current = null;
  }
  getVoices() {
    return voices;
  }
  override addEventListener(type: string, fn: EventListener) {
    return super.addEventListener(type, fn);
  }
  override removeEventListener(type: string, fn: EventListener) {
    return super.removeEventListener(type, fn);
  }
  /** The utterance reached its end. */
  finish() {
    const u = this.current;
    this.current = null;
    u?.onend?.(new Event("end") as SpeechSynthesisEvent);
  }
}

let voices: SpeechSynthesisVoice[] = [];
let speech: FakeSpeech;

const flush = () => new Promise((r) => setTimeout(r, 10));

beforeEach(() => {
  FakeSpeech.spoken = [];
  speech = new FakeSpeech();
  voices = [
    voice("en-US", "US"),
    voice("en-GB", "British"),
    voice("ar", "Arabic"),
    voice("ar-EG", "Egyptian"),
  ];
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      text: string;
      lang = "";
      rate = 1;
      voice: SpeechSynthesisVoice | null = null;
      onend: ((e: Event) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    },
  );
  vi.stubGlobal("speechSynthesis", speech);
  (window as unknown as { speechSynthesis: FakeSpeech }).speechSynthesis = speech;
  deviceStop();
  window.localStorage.clear();
});

describe("the voices the phone offers", () => {
  it("takes the Egyptian Arabic and the British English when both are there", () => {
    const picked = pickVoices(voices);
    expect(picked.arabic?.name).toBe("Egyptian");
    expect(picked.english?.name).toBe("British");
  });

  it("falls back to any Arabic and any English", () => {
    const picked = pickVoices([voice("en-US", "US"), voice("ar", "Arabic")]);
    expect(picked.arabic?.name).toBe("Arabic");
    expect(picked.english?.name).toBe("US");
  });

  it("says there is no Arabic voice when there is none", () => {
    expect(pickVoices([voice("en-GB", "British")]).arabic).toBeNull();
  });
});

describe("the lecture read on the phone", () => {
  const text =
    "الغشاء الخلوي بيتحكم في الدخول. The cell membrane is selective. وبعدين الـ cytoplasm.";

  it("cuts the file into sentences, each with its Arabic and English runs", () => {
    const parts = deviceScript(text);
    expect(parts).toHaveLength(3);
    expect(parts[1]!.runs.every((r) => r.lang === "en")).toBe(true);
    expect(parts[0]!.runs.every((r) => r.lang === "ar")).toBe(true);
  });

  it("reads Arabic with the Egyptian voice and English with the British one", async () => {
    const parts = deviceScript(text);
    void deviceStart(parts);
    await flush();
    expect(FakeSpeech.spoken[0]).toMatchObject({ lang: "ar-EG", voice: "Egyptian" });

    speech.finish();
    await flush();
    const english = FakeSpeech.spoken.find((s) => s.voice === "British");
    expect(english).toBeTruthy();
    expect(english!.lang).toBe("en-GB");
  });

  it("holds the place when paused and carries on at that sentence", async () => {
    const parts = deviceScript(text);
    void deviceStart(parts);
    await flush();
    expect(deviceStore.get().status).toBe("speaking");

    speech.finish();
    await flush();
    const at = deviceStore.get().index;
    expect(at).toBe(1);

    devicePause();
    expect(deviceStore.get().status).toBe("paused");
    const before = FakeSpeech.spoken.length;

    deviceResume();
    await flush();
    expect(deviceStore.get().status).toBe("speaking");
    expect(deviceStore.get().index).toBe(at);
    expect(FakeSpeech.spoken.length).toBe(before + 1);
  });

  it("stops for good and goes back to the start", async () => {
    void deviceStart(deviceScript(text));
    await flush();
    deviceStop();
    await flush();
    expect(deviceStore.get().status).toBe("idle");
    expect(deviceStore.get().index).toBe(0);
  });

  it("refuses to read Arabic in an English voice", async () => {
    voices = [voice("en-GB", "British")];
    const failure = await deviceStart(deviceScript(text)).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(DeviceError);
    expect((failure as DeviceError).kind).toBe("no_arabic");
    expect(FakeSpeech.spoken).toHaveLength(0);
  });

  it("remembers the speed and reaches 2×", () => {
    expect(Math.max(...DEVICE_RATES)).toBe(2);
    deviceSetRate(2);
    expect(deviceStore.get().rate).toBe(2);
    expect(window.localStorage.getItem("doctor.deviceRate")).toBe("2");
  });
});

describe("a browser that fills its voice list late", () => {
  it("waits for the voices instead of saying there are none", async () => {
    const { waitForVoices } = await import("@/lib/device-voice");
    const all = voices;
    voices = [];
    const pending = waitForVoices(500);
    setTimeout(() => {
      voices = all;
      (speech as unknown as EventTarget).dispatchEvent?.(new Event("voiceschanged"));
    }, 20);
    const picked = await pending;
    expect(picked.arabic?.name).toBe("Egyptian");
  });
});
