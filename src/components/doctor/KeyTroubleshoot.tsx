import { CheckCircle2, LifeBuoy, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TestRecord } from "@/lib/gemini";
import { errorText, useI18n } from "@/lib/i18n";
import type { DictKey } from "@/lib/i18n-dict";

const FIX_KINDS = ["invalid_key", "api_disabled", "quota", "billing", "location", "network", "no_models"];

/** Explains the last key check: why it failed, what Google said, and the steps to fix it. */
export function KeyTroubleshoot({
  test,
  checking,
  onCheck,
}: {
  test: TestRecord | null;
  checking: boolean;
  onCheck: () => void;
}) {
  const { t } = useI18n();
  const kind = test?.kind && FIX_KINDS.includes(test.kind) ? test.kind : "unknown";
  const steps = t(`fix_${kind}` as DictKey).split("\n");

  return (
    <div className="rounded-3xl bg-card p-4 shadow-card">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-tile-purple text-primary-foreground">
          <LifeBuoy className="size-5" />
        </span>
        <p className="flex-1 font-extrabold">{t("troubleTitle")}</p>
        <Button size="sm" variant="soft" className="rounded-full" onClick={onCheck} disabled={checking}>
          {checking ? <Loader2 className="animate-spin" /> : <RefreshCw />} {t("troubleRecheck")}
        </Button>
      </div>

      <div className="mt-3 text-sm">
        {checking ? (
          <p className="flex items-center gap-2 font-bold text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" /> {t("troubleChecking")}
          </p>
        ) : !test ? (
          <p className="font-semibold text-muted-foreground">{t("troubleNotChecked")}</p>
        ) : test.ok ? (
          <div className="flex items-start gap-2 rounded-2xl bg-success/10 p-3">
            <CheckCircle2 className="size-5 shrink-0 text-success" />
            <div>
              <p className="font-extrabold text-success">{t("troubleWorking")}</p>
              {test.model && (
                <p className="text-xs font-semibold text-muted-foreground">
                  {t("troubleModel")}: <span dir="ltr">{test.model}</span>
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="grid gap-3">
            <div className="flex items-start gap-2 rounded-2xl bg-destructive/10 p-3">
              <TriangleAlert className="size-5 shrink-0 text-destructive" />
              <p className="font-extrabold text-destructive">{errorText(t, test.kind)}</p>
            </div>
            <div>
              <p className="mb-1.5 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">{t("troubleSteps")}</p>
              <ol className="grid gap-1.5">
                {steps.map((s, i) => (
                  <li key={i} className="flex gap-2 font-semibold">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-gradient-primary text-xs font-black text-primary-foreground">
                      {i + 1}
                    </span>
                    <span className="pt-0.5">{s}</span>
                  </li>
                ))}
              </ol>
            </div>
            {test.detail && (
              <div>
                <p className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">{t("troubleGoogleSaid")}</p>
                <p dir="ltr" className="break-words rounded-xl bg-muted p-2 text-start font-mono text-[11px] text-muted-foreground">
                  {test.detail.slice(0, 400)}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
