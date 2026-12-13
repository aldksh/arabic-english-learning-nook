import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY_STORE = "doctor.geminiKey";
const KEY = { key: "test-key-0123456789abcdef", savedAt: 1 };

const {
  RATES,
  chunkAudio,
  downloadSpeech,
  mergeAudio,
  resetSpeechPlan,
  speechChunks,
  stopTts,
  TtsError,
  ttsAudio,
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

type SpeechConfig = {
  voiceConfig?: { prebuiltVoiceConfig?: { voiceName?: string } };
  multiSpeakerVoiceConfig?: {
    speakerVoiceConfigs: { speaker: string; voiceConfig: { voice: string } }[];
  };
  languageCode?: string;
};
type Body = {
  contents: { parts: { text: string; speechMetadata?: { speaker: string } }[] }[];
  generationConfig: { speechConfig: SpeechConfig };
};

const bodies: Body[] = [];
const PCM = btoa(String.fromCharCode(...new Uint8Array(240)));

/** Answers like Gemini: audio for a good request, and whatever the test wants for a bad one. */
function stubFetch(
  reply?: (
    body: Body,
  ) => { status: number; headers?: Record<string, string>; error?: string } | undefined,
) {
  const mock = vi.fn(async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as Body;
    bodies.push(body);
    const bad = reply?.(body);
    if (bad) {
      return {
        ok: false,
        status: bad.status,
        headers: { get: (k: string) => bad.headers?.[k.toLowerCase()] ?? null },
        json: async () => ({ error: { status: "RESOURCE_EXHAUSTED", message: bad.error ?? "" } }),
      };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({
        candidates: [
          { content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: PCM } }] } },
        ],
      }),
    };
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

const lecture =
  "في السلايد الأول بنشوف الـ cell membrane ووظيفته في نقل المواد. " +
  "وبعدين الـ phospholipid bilayer وهو الأساس اللي بيبني الغشاء، والـ proteins بتنظم المرور. " +
  "افتكر إن الـ permeability بتتأثر بالحرارة وبالـ cholesterol اللي جوه الغشاء.";

beforeEach(async () => {
  stopTts();
  resetSpeechPlan();
  // Each test starts with an empty audio cache, so a request count means what it says.
  const { db } = await import("@/lib/db");
  const database = await db();
  for (const store of database.objectStoreNames) await database.clear(store);
  window.localStorage.clear();
  window.localStorage.setItem(KEY_STORE, JSON.stringify(KEY));
  bodies.length = 0;
  vi.stubGlobal("Audio", FakeAudio);
  const url = globalThis.URL as unknown as {
    createObjectURL: (b: Blob) => string;
    revokeObjectURL: (u: string) => void;
  };
  url.createObjectURL = () => "blob:voice";
  url.revokeObjectURL = () => undefined;
});

describe("one lecture costs one request", () => {
  it("sends the whole lecture as a single chunk", () => {
    const chunks = speechChunks(lecture);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.text).toContain("phospholipid bilayer");
  });

  it("asks for the Arabic and the British English in that one request", async () => {
    stubFetch();
    await chunkAudio(speechChunks(lecture)[0]!);

    expect(bodies).toHaveLength(1);
    const config = bodies[0]!.generationConfig.speechConfig;
    expect(config.languageCode).toBe("en-GB");
    const speakers = config.multiSpeakerVoiceConfig?.speakerVoiceConfigs ?? [];
    expect(speakers).toHaveLength(2);
    expect(speakers.map((s) => s.voiceConfig.voice)).toContain("Kore");
    // Every part carries a speaker, so the two voices stay in the right places.
    const parts = bodies[0]!.contents[0]!.parts;
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.every((p) => p.speechMetadata?.speaker)).toBe(true);
  });

  it("falls back to one voice when the model refuses two speakers, and stops paying for it", async () => {
    const mock = stubFetch((body) =>
      body.generationConfig.speechConfig.multiSpeakerVoiceConfig
        ? { status: 400, error: "two speakers not supported" }
        : undefined,
    );

    await chunkAudio(speechChunks(lecture)[0]!);
    expect(mock).toHaveBeenCalledTimes(2);

    // The next lecture is read in one voice straight away.
    bodies.length = 0;
    mock.mockClear();
    await chunkAudio(speechChunks("محاضرة تانية عن الـ kidney والـ nephron بالتفصيل.")[0]!);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(bodies[0]!.generationConfig.speechConfig.multiSpeakerVoiceConfig).toBeUndefined();
  });
});

describe("the quota answer", () => {
  it("stops at once and says how long to wait", async () => {
    const mock = stubFetch(() => ({
      status: 429,
      headers: { "retry-after": "150" },
      error: "quota",
    }));

    const failure = await chunkAudio(speechChunks(lecture)[0]!).catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(TtsError);
    expect((failure as InstanceType<typeof TtsError>).kind).toBe("quota");
    expect((failure as InstanceType<typeof TtsError>).retryAfter).toBe(150);
    // One request, not one per model.
    expect(mock).toHaveBeenCalledTimes(1);
  });
});

describe("the recording he can keep", () => {
  it("saves one file from one cached answer, asking Gemini for nothing", async () => {
    const mock = stubFetch();
    await chunkAudio(speechChunks(lecture)[0]!);
    expect(mock).toHaveBeenCalledTimes(1);

    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });

    mock.mockClear();
    await downloadSpeech(lecture, "Anatomy - The Doctor.wav");
    expect(mock).toHaveBeenCalledTimes(0);
    expect(clicked).toEqual(["Anatomy - The Doctor.wav"]);
    click.mockRestore();
  });

  it("never saves a half-made file when a piece cannot be made", async () => {
    stubFetch(() => ({ status: 429, headers: { "retry-after": "60" }, error: "quota" }));
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    await expect(downloadSpeech(lecture, "x.wav")).rejects.toBeInstanceOf(TtsError);
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
  });

  it("keeps one piece as it is and joins more than one", async () => {
    stubFetch();
    const a = await ttsAudio("الغشاء الخلوي", "ar");
    const one = await mergeAudio([a]);
    expect(one).toBe(a);
    const two = await mergeAudio([a, a]);
    expect(two.type).toBe("audio/wav");
    expect(two.data.length).toBe(44 + 240 + 240);
  });

  it("goes all the way up to the fastest speed", () => {
    expect(Math.max(...RATES)).toBe(3);
  });
});
