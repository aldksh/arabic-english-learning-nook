import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** Glossy content card with a coloured icon badge and a title. */
export function FieldCard({
  icon: Icon,
  title,
  tone = "primary",
  children,
  className = "",
}: {
  icon?: LucideIcon;
  title?: string;
  tone?: "primary" | "gold" | "blue" | "green" | "orange";
  children: ReactNode;
  className?: string;
}) {
  const toneCls = {
    primary: "bg-gradient-primary text-primary-foreground",
    gold: "bg-gradient-gold text-gold-foreground",
    blue: "bg-tile-blue text-primary-foreground",
    green: "bg-tile-green text-primary-foreground",
    orange: "bg-tile-orange text-primary-foreground",
  }[tone];
  return (
    <div className={`rounded-3xl bg-card p-4 text-card-foreground shadow-card ${className}`}>
      {title && (
        <div className="mb-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5">
          {Icon && (
            <span className={`grid size-8 shrink-0 place-items-center rounded-xl ${toneCls}`}>
              <Icon className="size-4" />
            </span>
          )}
          <h2 className="min-w-0 break-words font-display text-base font-normal">{title}</h2>
        </div>
      )}
      {children}
    </div>
  );
}

/** Selectable pill chip used for filters, counts, difficulty and question types. */
export function Chip({
  active,
  onClick,
  children,
  className = "",
}: {
  active?: boolean;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold transition-all active:scale-95 ${
        active
          ? "bg-gradient-primary text-primary-foreground shadow-lift"
          : "border border-border bg-chip text-chip-foreground hover:border-primary/40"
      } ${className}`}
    >
      {children}
    </Button>
  );
}
