import { createFileRoute } from "@tanstack/react-router";
import { CalendarDays, CalendarCheck, ChevronDown, Loader2, Printer, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Slider } from "@/components/ui/slider";
import { FieldCard } from "@/components/doctor/FieldCard";
import { FileIcon } from "@/components/doctor/FileIcon";
import { KeyNotice } from "@/components/doctor/KeyNotice";
import { Markdown } from "@/components/doctor/Markdown";
import { PageHeader, Panel } from "@/components/doctor/PageHeader";
import { generatePlan } from "@/lib/ai";
import { repo, uid } from "@/lib/db";
import { printSection } from "@/lib/export";
import { GeminiError } from "@/lib/gemini";
import { errorText, useI18n } from "@/lib/i18n";
import { useDocs, usePlans, useRefresh } from "@/lib/queries";
import clipboard from "@/assets/clipboard.webp";

export const Route = createFileRoute("/plan")({
  head: () => ({
    meta: [
      { title: "Study Plan — The Doctor" },
      { name: "description", content: "Choose your lectures and the days you have left to get a day-by-day revision plan." },
      { property: "og:title", content: "Study Plan — The Doctor" },
      { property: "og:description", content: "A day-by-day revision plan built from your lectures." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PlanPage,
});

function PlanPage() {
  const { t, lang, dir } = useI18n();
  const refresh = useRefresh();
  const docs = useDocs().data ?? [];
  const plans = usePlans().data ?? [];
  const [picked, setPicked] = useState<string[]>([]);
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const toggle = (id: string) => setPicked((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const run = async () => {
    const chosen = docs.filter((d) => picked.includes(d.id));
    if (!chosen.length) {
      toast.error(t("planPick"));
      return;
    }
    setBusy(true);
    try {
      const content = await generatePlan(chosen, days, lang);
      const id = uid();
      await repo.putPlan({
        id,
        title: chosen.map((d) => d.name.replace(/\.[^.]+$/, "")).join(" · "),
        docIds: chosen.map((d) => d.id),
        days,
        content,
        createdAt: Date.now(),
      });
      await refresh();
      setOpenId(id);
    } catch (e) {
      toast.error(errorText(t, e instanceof GeminiError ? e.kind : "unknown"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <PageHeader title={t("planTitle")} subtitle={t("planSub")} image={clipboard} back />
      <Panel>
        <KeyNotice />
        <div className="grid gap-3">
          <FieldCard icon={CalendarCheck} title={t("planDocs")}>
            {docs.length === 0 ? (
              <p className="text-sm font-semibold text-muted-foreground">{t("noDocsForQuiz")}</p>
            ) : (
              <div className="grid max-h-72 gap-2 overflow-y-auto">
                {docs.map((d) => (
                  <label
                    key={d.id}
                    className={`flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-2.5 transition-colors ${
                      picked.includes(d.id) ? "border-primary bg-secondary" : "border-border bg-chip"
                    }`}
                  >
                    <Checkbox checked={picked.includes(d.id)} onCheckedChange={() => toggle(d.id)} />
                    <FileIcon kind={d.kind} size="sm" />
                    <span className="min-w-0 flex-1 whitespace-normal text-start text-sm [overflow-wrap:anywhere]" >
                      {d.name}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </FieldCard>

          <FieldCard icon={CalendarDays} title={t("planDays")} tone="orange">
            <div className="flex items-center gap-4">
              <Slider value={[days]} min={1} max={30} step={1} onValueChange={(v) => setDays(v[0] ?? 7)} className="flex-1" />
              <span className="grid h-11 min-w-14 place-items-center rounded-2xl bg-gradient-gold px-2 font-display text-lg font-black text-gold-foreground">
                {days}
              </span>
            </div>
          </FieldCard>

          <Button variant="hero" size="xl" className="w-full" disabled={busy || !picked.length} onClick={run}>
            {busy ? <Loader2 className="animate-spin" /> : <CalendarCheck />} {busy ? t("planBuilding") : t("planButton")}
          </Button>
        </div>

        <h2 className="mb-2 mt-7 font-display text-lg font-black">{t("savedPlans")}</h2>
        {plans.length === 0 ? (
          <p className="rounded-3xl bg-card p-5 text-center text-sm font-semibold text-muted-foreground shadow-card">{t("noPlans")}</p>
        ) : (
          <div className="grid gap-2.5">
            {plans.map((p) => (
              <Collapsible key={p.id} open={openId === p.id} onOpenChange={(o) => setOpenId(o ? p.id : null)}>
                <div className="rounded-3xl bg-card shadow-card">
                  <CollapsibleTrigger className="flex w-full items-center gap-3 p-3 text-start">
                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-tile-orange font-display font-black text-primary-foreground">
                      {p.days}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="min-w-0 whitespace-normal text-start [overflow-wrap:anywhere]" >
                        {p.title}
                      </p>
                      <p className="text-xs font-semibold text-muted-foreground">
                        {p.days} {t("days")} · {new Date(p.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <ChevronDown className={`size-5 transition-transform ${openId === p.id ? "rotate-180" : ""}`} />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="px-4 pb-4">
                    <div id={`plan-${p.id}`}>
                      <Markdown>{p.content}</Markdown>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Button
                        size="sm"
                        variant="soft"
                        className="rounded-full"
                        onClick={() => printSection(p.title, document.getElementById(`plan-${p.id}`)?.innerHTML ?? "", dir)}
                      >
                        <Printer /> {t("print")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="rounded-full text-destructive"
                        onClick={async () => {
                          await repo.deletePlan(p.id);
                          await refresh();
                        }}
                      >
                        <Trash2 /> {t("delete")}
                      </Button>
                    </div>
                  </CollapsibleContent>
                </div>
              </Collapsible>
            ))}
          </div>
        )}
      </Panel>
    </main>
  );
}
