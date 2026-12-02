import { Link, useRouterState } from "@tanstack/react-router";
import { BookOpenText, CalendarCheck, CircleHelp, Grid2x2, House, Info, Layers, Library, RotateCcw, Settings, WandSparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useI18n } from "@/lib/i18n";
import { AboutDialog } from "./AboutDialog";

type Tab = "home" | "library" | "explain" | "questions" | "more";

function activeTab(path: string): Tab {
  if (path === "/") return "home";
  if (path.startsWith("/library")) return "library";
  if (path.startsWith("/explain") || path.startsWith("/doc")) return "explain";
  if (path.startsWith("/questions") || path.startsWith("/quiz") || path.startsWith('/exam') || path.startsWith('/results')) return "questions";
  return "more";
}

export function MoreSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t, dir } = useI18n();
  const [about, setAbout] = useState(false);
  const items = [
    { to: "/flashcards" as const, label: t("navFlashcards"), Icon: Layers, cls: "bg-tile-blue" },
    { to: "/mistakes" as const, label: t("navMistakes"), Icon: RotateCcw, cls: "bg-tile-green" },
    { to: "/similar" as const, label: t("navSimilar"), Icon: WandSparkles, cls: "bg-tile-purple" },
    { to: "/plan" as const, label: t("navPlan"), Icon: CalendarCheck, cls: "bg-tile-orange" },
    { to: "/settings" as const, label: t("navSettings"), Icon: Settings, cls: "bg-tile-blue" },
  ];
  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          dir={dir}
          className="mx-auto max-w-md rounded-t-[2rem] border-0 bg-gradient-panel pb-10 text-foreground"
        >
          <SheetHeader>
            <SheetTitle className="font-display text-xl font-black">{t("navMore")}</SheetTitle>
          </SheetHeader>
          <div className="grid gap-2.5 px-4">
            {items.map(({ to, label, Icon, cls }) => (
              <Link
                key={to}
                to={to}
                onClick={() => onOpenChange(false)}
                className="flex items-center gap-3 rounded-2xl bg-card p-3 font-bold shadow-card"
              >
                <span className={`grid size-10 place-items-center rounded-xl text-primary-foreground ${cls}`}>
                  <Icon className="size-5" />
                </span>
                {label}
              </Link>
            ))}
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                setAbout(true);
              }}
              className="flex items-center gap-3 rounded-2xl bg-card p-3 text-start font-bold shadow-card"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-tile-green text-primary-foreground">
                <Info className="size-5" />
              </span>
              {t("navAbout")}
            </button>
          </div>
        </SheetContent>
      </Sheet>
      <AboutDialog open={about} onOpenChange={setAbout} />
    </>
  );
}

export function BottomNav() {
  const { t } = useI18n();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const tab = activeTab(path);
  const [more, setMore] = useState(false);

  const item = (key: Tab, label: string, Icon: typeof House) => {
    const active = tab === key;
    return (
      <span className="flex flex-col items-center gap-1">
        <span
          className={`grid h-9 w-12 place-items-center rounded-2xl transition-all ${
            active ? "bg-gradient-gold text-gold-foreground shadow-gold" : "text-night-muted"
          }`}
        >
          <Icon className="size-5" strokeWidth={active ? 2.5 : 2} />
        </span>
        <span className={`text-xs font-normal ${active ? "text-gold" : "text-night-muted"}`}>{label}</span>
      </span>
    );
  };

  return (
    <>
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-5 rounded-[1.75rem] border border-night-foreground/10 bg-night/95 px-1 py-2 shadow-glow backdrop-blur-md">
          <Link to="/" aria-label={t("navHome")}>{item("home", t("navHome"), House)}</Link>
          <Link to="/library" aria-label={t("navLibrary")}>{item("library", t("navLibrary"), Library)}</Link>
          <Link to="/explain" aria-label={t("navExplain")}>{item("explain", t("navExplain"), BookOpenText)}</Link>
          <Link to="/questions" aria-label={t("navQuestions")}>{item("questions", t("navQuestions"), CircleHelp)}</Link>
          <Button variant="ghost" className="h-auto min-h-0 p-0 hover:bg-transparent" type="button" onClick={() => setMore(true)} aria-label={t("navMore")}>
            {item("more", t("navMore"), Grid2x2)}
          </Button>
        </div>
      </nav>
      <MoreSheet open={more} onOpenChange={setMore} />
    </>
  );
}
