import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY_STORE = "doctor.geminiKey";
const KEY = { key: "test-key-0123456789abcdef", savedAt: 1 };

/** Stands in for the phone's audio element, so a pause can be watched from the outside. */
class FakeAudio {
  static all: FakeAudio[] = [];
  src = "";
  currentTime = 0;
  paused = true;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onplaying: (() => void) | null = null;
  plays = 0;
  pauses = 0;
  constructor() {
    FakeAudio.all.push(this);
  }
  play() {
    this.plays += 1;
    this.paused = false;
    this.onplaying?.();
    return Promise.resolve();
  }
  pause() {
    this.pauses += 1;
    this.paused = true;
  }
  /** The chunk reached its end. */
  end() {
    this.onended?.();
  }
}

const { chunkForTts, pauseTts, plainForSpeech, resumeTts, speakTts, stopTts } = await import("@/lib/tts");

/** The lecture walkthrough the voice reads, long enough to be cut into several chunks. */
const sentence = "في السلايد رقم واحد بنشوف الغشاء الخلوي ووظيفته في نقل المواد جوه الخلية. ";
const script = sentence.repeat(20);
const chunks = chunkForTts(plainForSpeech(script));

const flush = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const audio = () => FakeAudio.all[FakeAudio.all.length - 1]!;

beforeEach(() => {
  stopTts();
  window.localStorage.clear();
  window.localStorage.setItem(KEY_STORE, JSON.stringify(KEY));
  for (const a of FakeAudio.all) {
    a.plays = 0;
    a.pauses = 0;
    a.currentTime = 0;
    a.paused = true;
    a.src = "";
  }
  let urls = 0;
  const url = globalThis.URL as unknown as {
    createObjectURL: (b: Blob) => string;
    revokeObjectURL: (u: string) => void;
  };
  url.createObjectURL = () => `blob:voice-${(urls += 1)}`;
  url.revokeObjectURL = () => undefined;
  vi.stubGlobal("Audio", FakeAudio);
  const pcm = btoa(String.fromCharCode(...new Uint8Array(480)));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: pcm } }] } }],
      }),
    })),
  );
});

describe("pausing the spoken lecture", () => {
  it("holds the word it reached and carries on from there", async () => {
    expect(chunks.length).toBeGreaterThan(1);
    const heard: number[] = [];
    void speakTts(script, { onProgress: (at) => heard.push(at) });

    await flush();
    const a = audio();
    expect(a.plays).toBe(1);
    const firstChunk = a.src;
    expect(firstChunk).toBe("blob:voice-1");

    a.currentTime = 4.2;
    pauseTts();
    expect(a.paused).toBe(true);
    await flush();
    // Nothing moved on while it was paused: no new chunk, no restart from zero.
    expect(a.plays).toBe(1);
    expect(a.currentTime).toBe(4.2);
    expect(heard.at(-1)).toBe(1);

    resumeTts();
    expect(a.paused).toBe(false);
    expect(a.plays).toBe(2);
    expect(a.src).toBe(firstChunk);
    expect(a.currentTime).toBe(4.2);

    a.end();
    await flush();
    expect(a.src).toBe("blob:voice-2");
    expect(heard.at(-1)).toBe(2);
  });

  it("holds the next chunk back when the pause lands between two of them", async () => {
    void speakTts(script, {});
    await flush();
    const a = audio();
    expect(a.plays).toBe(1);

    a.end();
    // The pause lands before the following chunk has started.
    pauseTts();
    await flush();
    expect(a.plays).toBe(1);
    expect(a.src).toBe("blob:voice-1");

    resumeTts();
    await flush();
    expect(a.plays).toBe(2);
    expect(a.src).toBe("blob:voice-2");
  });

  it("still stops for good when the lecture is stopped while paused", async () => {
    void speakTts(script, {});
    await flush();
    const a = audio();
    pauseTts();
    await flush();
    stopTts();
    await flush();
    resumeTts();
    await flush();
    expect(a.plays).toBe(1);
    expect(a.src).toBe("blob:voice-1");
  });
});

describe("the reading speed and the voice's state", () => {
  it("remembers the speed he picked and ignores a nonsense one", async () => {
    const { setRate, ttsStore } = await import("@/lib/tts");
    setRate(1.5);
    expect(ttsStore.get().rate).toBe(1.5);
    expect(window.localStorage.getItem("doctor.ttsRate")).toBe("1.5");
    setRate(9);
    expect(ttsStore.get().rate).toBe(1);
  });

  it("tells every button which answer is speaking and whether it is paused", async () => {
    const { speechId, ttsStore } = await import("@/lib/tts");
    const a = speechId("## الحصوات البولية\nنص الشرح");
    const b = speechId("نص تاني خالص");
    expect(a).not.toBe(b);
    expect(ttsStore.get().id).toBeNull();
  });
});
