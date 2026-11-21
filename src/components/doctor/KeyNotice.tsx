import { Link } from "@tanstack/react-router";
import { KeyRound } from "lucide-react";
import { useGeminiKey } from "@/lib/gemini";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";

/** Shown wherever AI is needed but no Gemini key is saved yet. */
export function KeyNotice() {
  const { record } = useGeminiKey();
  const { t } = useI18n();
  if (record?.key) return null;
  return (
    <div className="mb-4 flex items-center gap-3 rounded-3xl border border-gold/50 bg-card p-4 shadow-card">
      <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-gold text-gold-foreground">
        <KeyRound className="size-5" />
      </span>
      <p className="flex-1 text-sm font-semibold">{t("err_missing_key")}</p>
      <Button asChild variant="glow" size="sm" className="rounded-full">
        <Link to="/settings">{t("openSettings")}</Link>
      </Button>
    </div>
  );
}
