import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CalendarCheck, Clock, Info, Layers, Menu, Mic, RotateCcw, Settings, WandSparkles } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useI18n } from "@/lib/i18n";
import { AboutDialog } from "./AboutDialog";

type MenuApi = { open: () => void };

const SideMenuContext = createContext<MenuApi>({ open: () => {} });

export function useSideMenu() {
  return useContext(SideMenuContext);
}

/** Right-side drawer holding the pages that do not fit in the bottom bar. */
function SideMenuDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t, dir } = useI18n();
  const [about, setAbout] = useState(false);
  const items = [
    { to: "/exam" as const, label: t("navExam"), Icon: Clock, cls: "bg-tile-orange" },
    { to: "/record" as const, label: t("navRecord"), Icon: Mic, cls: "bg-tile-purple" },
    { to: "/flashcards" as const, label: t("navFlashcards"), Icon: Layers, cls: "bg-tile-blue" },
    { to: "/mistakes" as const, label: t("navMistakes"), Icon: RotateCcw, cls: "bg-tile-green" },
    { to: "/similar" as const, label: t("navSimilar"), Icon: WandSparkles, cls: "bg-tile-purple" },
    { to: "/plan" as const, label: t("navPlan"), Icon: CalendarCheck, cls: "bg-tile-orange" },
    { to: "/settings" as const, label: t("navSettings"), Icon: Settings, cls: "bg-tile-blue" },
  ];
  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" dir={dir} className="w-[82%] max-w-xs border-0 bg-gradient-panel p-0 text-foreground md:right-[max(0px,calc(50%-24rem))] md:w-80">
          <SheetHeader className="pb-3 ps-12 pe-5 pt-6 text-start">
            <SheetTitle className="font-display text-2xl font-black text-gold-gradient">{t("menu")}</SheetTitle>
          </SheetHeader>
          <div className="grid gap-2.5 overflow-y-auto px-4 pb-8">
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

/** Wraps the app so the drawer is mounted once and reachable from every page. */
export function SideMenuProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const api = useMemo<MenuApi>(() => ({ open: () => setOpen(true) }), []);
  return (
    <SideMenuContext.Provider value={api}>
      {children}
      <SideMenuDrawer open={open} onOpenChange={setOpen} />
    </SideMenuContext.Provider>
  );
}

export function MenuButton({ className }: { className?: string }) {
  const { open } = useSideMenu();
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={open}
      aria-label={t("menu")}
      className={className ?? "grid size-10 place-items-center rounded-full bg-glass text-night-foreground"}
    >
      <Menu className="size-5" />
    </button>
  );
}
