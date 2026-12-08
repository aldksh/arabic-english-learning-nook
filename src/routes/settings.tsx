import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarCheck, ChevronRight, Globe, Info, KeyRound, Loader2, Moon, ShieldCheck, Trash2, Volume2, Wifi } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { AboutDialog } from "@/components/doctor/AboutDialog";
import { BackupCard } from "@/components/doctor/BackupCard";
import { KeyTroubleshoot } from "@/components/doctor/KeyTroubleshoot";
import { InstallApp } from "@/components/doctor/InstallApp";
import { PageHeader, Panel } from "@/components/doctor/PageHeader";
import { GeminiError, isPlausibleKey, keyStore, testConnection, useGeminiKey } from "@/lib/gemini";
import { errorText, useI18n } from "@/lib/i18n";
import { speakTts, stopTts, TtsError, unlockAudio } from "@/lib/tts";
import { useTheme } from "@/lib/theme";
import gear from "@/assets/gear.webp";
import crown from "@/assets/crown.webp";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — The Doctor" },
      { name: "description", content: "Dark mode, language and your Gemini API key." },
      { property: "og:title", content: "Settings — The Doctor" },
      { property: "og:description", content: "Manage how The Doctor works on this device." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SettingsPage,
});

function Row({ icon: Icon, tone, children }: { icon: typeof Moon; tone: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-3xl bg-card p-3.5 shadow-card">
      <span className={`grid size-10 shrink-0 place-items-center rounded-2xl text-primary-foreground ${tone}`}>
        <Icon className="size-5" />
      </span>
      {children}
    </div>
  );
}

function SettingsPage() {
  const { t, lang, setLang } = useI18n();
  const { dark, setDark } = useTheme();
  const { record, test } = useGeminiKey();
  const [value, setValue] = useState("");
  const [testing, setTesting] = useState(false);
  const [about, setAbout] = useState(false);
  const [sampling, setSampling] = useState(false);

  useEffect(() => () => stopTts(), []);

  const hearSample = async () => {
    unlockAudio();
    setSampling(true);
    try {
      await speakTts(t("voiceSampleText"));
    } catch (e) {
      const kind = e instanceof TtsError ? e.kind : "unknown";
      toast.error(errorText(t, kind === "no_key" ? "missing_key" : kind === "offline" ? "network" : kind));
    } finally {
      setSampling(false);
    }
  };

  const save = () => {
    const k = value.trim();
    if (!isPlausibleKey(k)) {
      toast.error(t("keyInvalidFormat"));
      return;
    }
    keyStore.set(k);
    setValue("");
    toast.success(t("keySaved"));
    void runTest();
  };

  async function runTest() {
    setTesting(true);
    try {
      await testConnection();
      toast.success(t("testOk"));
    } catch (e) {
      toast.error(errorText(t, e instanceof GeminiError ? e.kind : "unknown"));
    } finally {
      setTesting(false);
    }
  }

  const fmt = (n: number) => new Date(n).toLocaleString(lang === "ar" ? "ar-EG" : "en-US");

  return (
    <main>
      <PageHeader title={t("settingsTitle")} subtitle={t("settingsSub")} image={gear} back />
      <Panel>
        <div className="relative -mt-1 mb-4 flex items-center gap-3 overflow-hidden rounded-3xl bg-night-sky p-4 text-night-foreground shadow-lift">
          <img src={crown} alt="" width={56} height={56} className="size-14 object-contain" />
          <div>
            <p className="font-display text-lg font-black leading-tight">
              {t("proBadge1")} <span className="text-gold-gradient">{t("proBadge2")}</span>
            </p>
            <p className="text-xs font-semibold text-night-muted">{t("tagline")}</p>
          </div>
        </div>

        <div className="grid gap-2.5">
          <InstallApp />
          <Row icon={Moon} tone="bg-gradient-primary">
            <span className="flex-1 font-extrabold">{t("darkMode")}</span>
            <Switch checked={dark} onCheckedChange={setDark} aria-label={t("darkMode")} />
          </Row>

          <Row icon={Globe} tone="bg-tile-blue">
            <span className="flex-1 font-extrabold">{t("language")}</span>
            <div className="flex rounded-full bg-secondary p-1">
              {(["en", "ar"] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLang(l)}
                  className={`rounded-full px-3 py-1.5 text-xs font-extrabold transition-all ${
                    lang === l ? "bg-gradient-primary text-primary-foreground shadow-lift" : "text-secondary-foreground"
                  }`}
                >
                  {l === "en" ? "English" : "العربية"}
                </button>
              ))}
            </div>
          </Row>

          <div className="rounded-3xl bg-card p-3.5 shadow-card">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-tile-purple text-primary-foreground">
                <Volume2 className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-extrabold">{t("voiceRowTitle")}</p>
                <p className="text-xs font-semibold leading-relaxed text-muted-foreground">{t("voiceRowSub")}</p>
              </div>
              <Button type="button" variant="soft" size="pill" onClick={hearSample} disabled={sampling}>
                {sampling ? <Loader2 className="animate-spin" /> : <Volume2 />} {t("voiceSample")}
              </Button>
            </div>
          </div>

          <div className="rounded-3xl bg-card p-4 shadow-card">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-gold text-gold-foreground">
                <KeyRound className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-extrabold">{t("keyTitle")}</p>
                <p
                  className={`flex items-center gap-1.5 text-xs font-bold ${
                    !record ? "text-muted-foreground" : test?.ok === false ? "text-destructive" : "text-success"
                  }`}
                >
                  <span
                    className={`size-2 rounded-full ${
                      !record ? "bg-muted-foreground" : test?.ok === false ? "bg-destructive" : "bg-success"
                    }`}
                  />
                  {!record ? t("keyNotConfigured") : test?.ok === false ? t("keyNotWorking") : t("keyConfigured")}
                </p>
              </div>
            </div>
            <p className="mt-3 text-xs font-semibold text-muted-foreground">
              {t("keyHelp")}{" "}
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="font-extrabold text-primary underline">
                aistudio.google.com
              </a>
            </p>
            {record && (
              <div className="mt-3 grid gap-1 rounded-2xl bg-secondary p-3 text-xs font-semibold text-secondary-foreground">
                <span>
                  {t("keySavedAt")}: {fmt(record.savedAt)} · ••••{record.key.slice(-4)}
                </span>
                <span>
                  {t("lastTest")}: {test ? `${test.ok ? t("testOk") : t("testFailed")} · ${fmt(test.at)}` : t("notTested")}
                </span>
              </div>
            )}
            <form
              className="mt-3 grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
            >
              <Input
                type="password"
                autoComplete="off"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                aria-label={t("keyInputLabel")}
                placeholder={record ? t("keyNewPlaceholder") : t("keyInputPlaceholder")}
                className="h-12 rounded-2xl bg-chip"
              />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="glow" size="pill" disabled={!value.trim()}>
                  {record ? t("keyReplace") : t("keySave")}
                </Button>
                {record && (
                  <>
                    <Button type="button" variant="soft" size="pill" onClick={runTest} disabled={testing}>
                      {testing ? <Loader2 className="animate-spin" /> : <Wifi />} {testing ? t("testing") : t("testConnection")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="pill"
                      className="text-destructive"
                      onClick={() => {
                        if (!window.confirm(t("keyDeleteConfirm"))) return;
                        keyStore.clear();
                        toast.success(t("keyDeleted"));
                      }}
                    >
                      <Trash2 /> {t("keyDelete")}
                    </Button>
                  </>
                )}
              </div>
            </form>
            <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <ShieldCheck className="size-4 text-success" /> {t("keyStoredLocal")}
            </p>
          </div>

          {record && <KeyTroubleshoot test={test} checking={testing} onCheck={runTest} />}

          <BackupCard />

          <Link to="/plan" className="block">
            <Row icon={CalendarCheck} tone="bg-tile-orange">
              <span className="flex-1 font-extrabold">{t("plan")}</span>
              <ChevronRight className="size-5 text-muted-foreground rtl:rotate-180" />
            </Row>
          </Link>
          <button type="button" onClick={() => setAbout(true)} className="block text-start">
            <Row icon={Info} tone="bg-tile-green">
              <span className="flex-1 font-extrabold">{t("navAbout")}</span>
              <ChevronRight className="size-5 text-muted-foreground rtl:rotate-180" />
            </Row>
          </button>
        </div>
      </Panel>
      <AboutDialog open={about} onOpenChange={setAbout} />
    </main>
  );
}
