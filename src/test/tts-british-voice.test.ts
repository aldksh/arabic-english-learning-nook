import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY_STORE = "doctor.geminiKey";
const KEY = { key: "test-key-0123456789abcdef", savedAt: 1 };

const {
  RATES,
  mergeWav,
  speakTts,
  speechParts,
  splitLanguages,
  stopTts,
  ttsAudio,
  ttsBlob,
  TTS_LANGUAGE_EN,
  TTS_VOICE,
  TTS_VOICE_EN,
} = await import("@/lib/tts");

/** Stands in for the phone's audio element. */
class FakeAudio {
  src = "";
  currentTime = 0;
  paused = true;
  playbackRate = 1;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onplaying: (() => void) | null = null;
  play() {
    this.paused = false;
    this.onplaying?.();
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}

type Body = {
  contents: { parts: { text: string }[] }[];
  generationConfig: {
    speechConfig: {
      voiceConfig?: { prebuiltVoiceConfig?: { voiceName?: string } };
      languageCode?: string;
    };
  };
};

const bodies: Body[] = [];

beforeEach(() => {
  stopTts();
  window.localStorage.clear();
  window.localStorage.setItem(KEY_STORE, JSON.stringify(KEY));
  bodies.length = 0;
  vi.stubGlobal("Audio", FakeAudio);
  const pcm = btoa(String.fromCharCode(...new Uint8Array(240)));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body) as Body);
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: pcm } }] },
            },
          ],
        }),
      };
    }),
  );
  const url = globalThis.URL as unknown as {
    createObjectURL: (b: Blob) => string;
    revokeObjectURL: (u: string) => void;
  };
  url.createObjectURL = () => "blob:voice";
  url.revokeObjectURL = () => undefined;
});

describe("the English terms get their own voice", () => {
  it("cuts a mixed sentence into the Arabic run and the English run", () => {
    const parts = splitLanguages("الغشاء الخلوي هو الـ cell membrane واللي بيسمح بالدخول");
    expect(parts.map((p) => p.lang)).toEqual(["ar", "en", "ar"]);
    expect(parts[1]!.text).toContain("cell membrane");
    expect(parts[0]!.text).toContain("الغشاء");
  });

  it("keeps a scrap too small to stand alone inside the Arabic sentence", () => {
    const parts = splitLanguages("ودي حاجة اسمها a test بسيطة");
    // "a" on its own is not worth a second voice, "test" is not either on its own line.
    expect(parts.every((p) => p.lang === "ar" || p.text.trim().length > 1)).toBe(true);
    const spoken = speechParts("الـ DNA مهم، والـ phospholipid bilayer هو الأساس");
    expect(spoken.some((p) => p.lang === "en" && p.text.includes("phospholipid bilayer"))).toBe(
      true,
    );
  });

  it("asks Gemini for British English on the English piece only", async () => {
    await ttsBlob("cell membrane", "en");
    await ttsBlob("الغشاء الخلوي", "ar");

    expect(bodies).toHaveLength(2);
    const english = bodies[0]!.generationConfig.speechConfig;
    expect(english.languageCode).toBe(TTS_LANGUAGE_EN);
    expect(english.voiceConfig?.prebuiltVoiceConfig?.voiceName).toBe(TTS_VOICE_EN);

    const arabic = bodies[1]!.generationConfig.speechConfig;
    expect(arabic.languageCode).toBeUndefined();
    expect(arabic.voiceConfig?.prebuiltVoiceConfig?.voiceName).toBe(TTS_VOICE);
  });

  it("speaks the English part with the English voice while the lecture runs", async () => {
    void speakTts("في السلايد الأول بنشوف الـ phospholipid bilayer وهو أساس الغشاء");
    await new Promise((r) => setTimeout(r, 80));
    const voices = bodies.map(
      (b) => b.generationConfig.speechConfig.voiceConfig?.prebuiltVoiceConfig?.voiceName,
    );
    expect(voices).toContain(TTS_VOICE_EN);
    expect(voices).toContain(TTS_VOICE);
  });
});

describe("the recording he can keep", () => {
  it("joins the pieces into one playable WAV file", async () => {
    const a = await ttsAudio("الغشاء الخلوي", "ar");
    const b = await ttsAudio("cell membrane", "en");
    const whole = await mergeWav([a, b]);
    expect(whole.type).toBe("audio/wav");
    // Two 240-byte payloads behind one 44-byte header.
    expect(whole.size).toBe(44 + 240 + 240);
    expect((whole as unknown as { type: string }).type).toBe("audio/wav");
  });

  it("goes all the way up to the fastest speed", () => {
    expect(Math.max(...RATES)).toBe(3);
    expect(RATES).toContain(2);
  });
});
