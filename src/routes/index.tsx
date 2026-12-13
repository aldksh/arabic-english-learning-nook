import { createFileRoute, Link } from "@tanstack/react-router";
import { Bell, CalendarCheck, ChevronRight, CircleHelp, FileText, Sparkles, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { MenuButton } from "@/components/doctor/SideMenu";
import { useI18n } from "@/lib/i18n";
import { useDecks, useDocs, useExams, useSets } from "@/lib/queries";
import { countDue } from "@/lib/srs";
import logo from "@/assets/logo.webp";
import robot from "@/assets/robot.webp";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "The Doctor — Study smarter with AI" },
      {
        name: "description",
        content: "Upload your lecture files and get explanations, practice questions, similar exam questions and study plans.",
      },
      { property: "og:title", content: "The Doctor — Study smarter with AI" },
      {
        property: "og:description",
        content: "Turn any study file into a smart study tool: explanations, quizzes and revision plans.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Home,
});

function ProgressRing({ value }: { value: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 80 80" className="size-20 -rotate-90" aria-hidden>
      <defs>
        <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--gold)" />
          <stop offset="100%" stopColor="var(--gold-deep)" />
        </linearGradient>
      </defs>
      <circle cx="40" cy="40" r={r} fill="none" stroke="var(--night-foreground)" strokeOpacity="0.12" strokeWidth="8" />
      <circle
        cx="40"
        cy="40"
        r={r}
        fill="none"
        stroke="url(#ring)"
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value / 100)}
        className="transition-[stroke-dashoffset] duration-1000"
      />
    </svg>
  );
}

function Home() {
  const { t } = useI18n();
  const docs = useDocs().data ?? [];
  const sets = useSets().data ?? [];
  const decks = useDecks().data ?? [];
  const exams = useExams().data ?? [];
  const due = countDue(decks, Date.now());
  const latest = exams[0];
  const taken = sets.filter((s) => typeof s.lastScore === "number");
  const pct = taken.length
    ? Math.round((taken.reduce((a, s) => a + (s.lastScore ?? 0), 0) / taken.length) * 100)
    : 0;

  const tiles = [
    { to: "/questions" as const, label: t("tileGenerate"), Icon: CircleHelp, cls: "bg-tile-blue" },
    { to: "/explain" as const, label: t("tileExplain"), Icon: FileText, cls: "bg-tile-purple" },
    { to: "/similar" as const, label: t("tileSimilar"), Icon: WandSparkles, cls: "bg-tile-green" },
    { to: "/plan" as const, label: t("tilePlan"), Icon: CalendarCheck, cls: "bg-tile-orange" },
  ];

  return (
    <main className="stars relative px-5 pb-32 pt-5 text-night-foreground md:px-8 md:pb-10">
      <div className="flex items-center justify-between">
        <MenuButton className="grid size-11 place-items-center rounded-2xl bg-glass" />
        <button
          type="button"
          onClick={() => toast(t("notifications"), { description: t("noNotifications") })}
          aria-label={t("notifications")}
          className="relative grid size-11 place-items-center rounded-2xl bg-glass"
        >
          <Bell className="size-5" />
          <span className="absolute end-2.5 top-2.5 size-2 rounded-full bg-gold" />
        </button>
      </div>

      <div className="-mt-4 flex flex-col items-center text-center">
        <img src={logo} alt="" width={120} height={120} className="size-28 object-contain drop-shadow-[0_8px_20px_oklch(0.84_0.16_82/0.35)] md:size-20" />
        <h1 className="-mt-1 font-display text-4xl font-black text-gold-gradient md:text-3xl">{t("appName")}</h1>
        <p className="mt-1 text-sm font-bold text-night-muted">{t("slogan")}</p>
      </div>

      <div className="md:mt-4 md:grid md:grid-cols-3 md:items-start md:gap-4">
      <section className="relative mt-5 overflow-hidden rounded-[2rem] border border-night-foreground/10 bg-glass p-5 md:col-span-2 md:mt-0">
        <div className="pointer-events-none absolute -end-10 -top-10 size-48 rounded-full bg-primary-glow/40 blur-3xl" />
        <div className="relative grid grid-cols-1 items-end gap-2 min-[360px]:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 flex-1 pb-2">
            <h2 className="font-display text-[1.6rem] font-black leading-[1.15] md:text-[1.4rem]">
              {t("heroLine1")}
              <br />
              {t("heroLine2")}
              <br />
              <span className="text-gold-gradient">{t("heroLine3")}</span>
            </h2>
            <p className="mt-2 text-sm font-normal text-night-muted">{t("heroSub")}</p>
          </div>
          <img
            src={robot}
            alt=""
            width={160}
            height={160}
            className="-mb-2 size-28 shrink-0 justify-self-end animate-float object-contain min-[360px]:size-32 md:size-24 drop-shadow-[0_12px_30px_oklch(0.6_0.25_290/0.6)]"
          />
        </div>
        <Button asChild variant="hero" size="xl" className="relative mt-4 w-full md:mt-3">
          <Link to="/library">
            <Sparkles /> {t("startStudying")}
          </Link>
        </Button>
      </section>

      <div className="mt-5 grid grid-cols-4 gap-2.5 md:col-span-1 md:mt-0 md:grid-cols-2 md:gap-2.5">
        {tiles.map(({ to, label, Icon, cls }, i) => (
          <Link
            key={to}
            to={to}
            style={{ animationDelay: `${i * 70}ms` }}
            className={`flex animate-rise flex-col items-center gap-2 rounded-3xl p-3 pb-3.5 text-center shadow-lift transition-transform active:scale-95 md:p-2.5 md:pb-3 ${cls}`}
          >
            <span className="grid size-11 place-items-center rounded-2xl bg-night-foreground/20 text-night-foreground md:size-10">
              <Icon className="size-6" />
            </span>
            <span className="min-w-0 break-words text-xs font-normal leading-snug text-night-foreground">{label}</span>
          </Link>
        ))}
      </div>

      <section className="mt-5 rounded-[2rem] border border-night-foreground/10 bg-glass p-4 md:col-span-2 md:mt-0">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h2 className="min-w-0 font-display text-lg font-normal">{t("yourProgress")}</h2>
          <Link to="/questions" className="flex shrink-0 items-center gap-0.5 text-xs font-normal text-gold">
            {t("viewDetails")} <ChevronRight className="size-4 rtl:rotate-180" />
          </Link>
        </div>
        <div className="mt-3 flex items-center gap-4">
          <div className="relative">
            <ProgressRing value={pct} />
            <span className="absolute inset-0 grid place-items-center font-display text-lg font-black">{pct}%</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-extrabold">{t("studyGoal")}</p>
            <p className="text-sm text-night-muted">{taken.length ? t("progressGreat") : t("progressStart")}</p>
            <div className="mt-2 flex gap-3 text-xs font-bold text-night-muted">
              <span>
                <b className="text-gold">{docs.length}</b> {t("progressFiles")}
              </span>
              <span>
                <b className="text-gold">{taken.length}</b> {t("progressQuizzes")}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="mt-4 grid gap-3 border-t border-night-foreground/15 pt-4 md:col-span-1 md:mt-0 md:rounded-[2rem] md:border md:border-night-foreground/10 md:bg-glass md:p-4">
        <Link to="/flashcards" className="flex items-center justify-between gap-3 py-2 font-bold"><span>{t('progressDue')}</span><span className="text-gold">{due} <ChevronRight className="inline size-4 rtl:rotate-180" /></span></Link>
        {latest ? <Link to="/results/$examId" params={{ examId: latest.id }} className="flex items-center justify-between gap-3 py-2 font-bold"><span>{t('latestExam')}</span><span className="text-gold">{Math.round(latest.score * 100)}% <ChevronRight className="inline size-4 rtl:rotate-180" /></span></Link> : <p className="text-sm text-night-muted">{t('noExamYet')}</p>}
      </section>
      </div>
    </main>
  );
}
