import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import logo from "@/assets/logo.webp";

export function AboutDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t, dir } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent dir={dir} className="max-w-sm rounded-3xl border-0 bg-gradient-panel text-foreground">
        <DialogHeader className="items-center text-center">
          <img src={logo} alt="" width={96} height={96} className="size-24 object-contain" />
          <DialogTitle className="font-display text-xl font-black">{t("aboutTitle")}</DialogTitle>
          <DialogDescription className="text-center text-sm text-muted-foreground">{t("aboutBody")}</DialogDescription>
        </DialogHeader>
        <div className="rounded-2xl bg-card p-3 text-sm shadow-card">
          <p className="font-extrabold">{t("privacyTitle")}</p>
          <p className="mt-1 text-muted-foreground">{t("privacyBody")}</p>
        </div>
        <p className="text-center text-xs text-muted-foreground">
          {t("version")} 1.0
        </p>
      </DialogContent>
    </Dialog>
  );
}
