
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { MenuButton } from "./SideMenu";

type Props = {
  title: string;
  subtitle?: string;
  image?: string;
  back?: boolean;
  onBack?: () => void;
  action?: ReactNode;
  children?: ReactNode;
};

/** Night-sky page header with title on one side and a glossy illustration on the other. */
export function PageHeader({ title, subtitle, image, back, onBack, action, children }: Props) {
  const { t } = useI18n();
  return (
    <header className="stars gold-wave relative px-5 pb-4 pt-3 md:px-8">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {back && (
            <button
              type="button"
              onClick={() => (onBack ? onBack() : window.history.back())}
              className="grid size-10 place-items-center rounded-full bg-glass text-night-foreground"
              aria-label={t("back")}
            >
              <ArrowLeft className="size-5 rtl:rotate-180" />
            </button>
          )}
          <MenuButton />
        </div>
        {action}
      </div>
      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0 flex-1 animate-rise">
          <h1 className="break-words font-display text-lg font-normal leading-tight text-night-foreground md:text-xl" dir="auto">{title}</h1>
          {subtitle && <p className="mt-0.5 text-xs font-normal text-night-muted">{subtitle}</p>}
        </div>
        {image && (
          <img
            src={image}
            alt=""
            width={128}
            height={128}
            className="size-12 shrink-0 animate-float object-contain drop-shadow-[0_10px_25px_oklch(0.6_0.25_290/0.45)] md:size-14"
          />
        )}
      </div>
      {children}
    </header>
  );
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={`relative -mt-4 min-h-[calc(100svh-10rem)] rounded-t-[2rem] bg-gradient-panel px-4 pb-32 pt-5 text-foreground md:px-8 md:pb-10 ${className}`}
    >
      {children}
    </section>
  );
}
