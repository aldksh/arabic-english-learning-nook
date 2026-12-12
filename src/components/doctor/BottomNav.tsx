import { Link, useRouterState } from "@tanstack/react-router";
import { BookOpenText, CircleHelp, House, Library } from "lucide-react";
import { lastDocId } from "@/lib/explain-session";
import { useI18n } from "@/lib/i18n";

type Tab = "home" | "library" | "explain" | "questions" | "other";

function activeTab(path: string): Tab {
  if (path === "/") return "home";
  if (path.startsWith("/library")) return "library";
  if (path.startsWith("/explain") || path.startsWith("/doc")) return "explain";
  if (path.startsWith("/questions") || path.startsWith("/quiz") || path.startsWith('/exam') || path.startsWith('/results')) return "questions";
  return "other";
}

export function BottomNav() {
  const { t } = useI18n();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const tab = activeTab(path);
  // Tapping الشرح returns to the explanation he was reading, not to an empty upload screen.
  const last = lastDocId();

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
        <span className={`text-xs font-normal md:whitespace-nowrap md:text-[0.65rem] ${active ? "text-gold" : "text-night-muted"}`}>{label}</span>
      </span>
    );
  };

  return (
    <nav className="no-print fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))] md:absolute md:inset-y-0 md:left-0 md:right-auto md:mx-0 md:w-24 md:max-w-none md:px-2 md:pb-0 md:pt-4">
      <div className="grid grid-cols-4 rounded-[1.75rem] border border-night-foreground/10 bg-night/95 px-1 py-2 shadow-glow backdrop-blur-md md:h-full md:grid-cols-1 md:grid-rows-none md:content-start md:gap-1.5 md:rounded-none md:border-0 md:border-e md:border-night-foreground/10 md:px-1.5 md:py-3">
        <Link to="/" aria-label={t("navHome")}>{item("home", t("navHome"), House)}</Link>
        <Link to="/library" aria-label={t("navLibrary")}>{item("library", t("navLibrary"), Library)}</Link>
        {last ? (
          <Link to="/doc/$docId" params={{ docId: last }} search={{ q: undefined }} aria-label={t("navExplain")}>{item("explain", t("navExplain"), BookOpenText)}</Link>
        ) : (
          <Link to="/explain" aria-label={t("navExplain")}>{item("explain", t("navExplain"), BookOpenText)}</Link>
        )}
        <Link to="/questions" aria-label={t("navQuestions")}>{item("questions", t("navQuestions"), CircleHelp)}</Link>
      </div>
    </nav>
  );
}
