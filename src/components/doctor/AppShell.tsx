import { WifiOff } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";
import { BottomNav } from "./BottomNav";
import { SideMenuProvider } from "./SideMenu";
import { useDriveAutoBackup } from "./useDriveAutoBackup";

function OfflineBanner() {
  const { t } = useI18n();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (!offline) return null;
  return (
    <div className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-destructive px-3 py-2 text-xs font-bold text-destructive-foreground">
      <WifiOff className="size-4" /> {t("err_network")}
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { dir } = useI18n();
  useDriveAutoBackup();
  useEffect(() => {
    // Registers the offline worker, and makes a new deploy show up by itself: the worker
    // takes over immediately, and this page reloads once when it does, so he never has to
    // refresh by hand or open the app twice.
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    const base = import.meta.env.BASE_URL;
    const hadController = Boolean(navigator.serviceWorker.controller);
    const RELOADED = "doctor.swReload";
    const onController = () => {
      // Nothing to refresh on the very first install, and never twice in a row.
      if (!hadController) return;
      const last = Number(window.sessionStorage.getItem(RELOADED) ?? 0);
      if (Date.now() - last < 10_000) return;
      window.sessionStorage.setItem(RELOADED, String(Date.now()));
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onController);
    const registration = navigator.serviceWorker.register(`${base}sw.js`, {
      scope: base,
      // Never let the browser answer the update check from its own HTTP cache.
      updateViaCache: "none",
    });
    let detach: (() => void) | null = null;
    registration
      .then((reg) => {
        void reg.update().catch(() => {});
        const onVisible = () => {
          if (document.visibilityState === "visible") void reg.update().catch(() => {});
        };
        document.addEventListener("visibilitychange", onVisible);
        detach = () => document.removeEventListener("visibilitychange", onVisible);
      })
      .catch(() => {});
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onController);
      detach?.();
    };
  }, []);
  return (
    <div dir={dir} className="min-h-screen bg-night">
      <div className="relative mx-auto min-h-screen w-full max-w-md overflow-x-hidden bg-night-sky shadow-glow md:max-w-3xl md:ps-24">
        <OfflineBanner />
        {children}
        <BottomNav />
      </div>
      <Toaster position="top-center" richColors />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <I18nProvider>
        <SideMenuProvider>
          <Frame>{children}</Frame>
        </SideMenuProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
