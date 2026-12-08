import { useEffect, useState } from "react";
import { DRIVE_CHANGED, DriveError, driveAutoOn, driveIsCurrent, driveUpload } from "@/lib/drive";

export const DRIVE_NEEDS_TAP = "doctor:drive-needs-tap";
export const DRIVE_UPLOADED = "doctor:drive-uploaded";

/**
 * Keeps the Drive copy current on its own, but only when the person turned the automatic
 * upload on for a chosen account. It never starts by itself: no account is picked for them,
 * and nothing is uploaded to an account they did not confirm.
 */
export function useDriveAutoBackup() {
  const [on, setOn] = useState(() => driveAutoOn());

  useEffect(() => {
    const sync = () => setOn(driveAutoOn());
    window.addEventListener(DRIVE_CHANGED, sync);
    return () => window.removeEventListener(DRIVE_CHANGED, sync);
  }, []);

  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    let running = false;
    const tick = async () => {
      if (cancelled || running || !navigator.onLine || !driveAutoOn()) return;
      running = true;
      try {
        if (await driveIsCurrent()) return;
        await driveUpload();
        window.dispatchEvent(new Event(DRIVE_UPLOADED));
      } catch (e) {
        // Expired permission: say so once, through one obvious button, instead of failing silently.
        if (e instanceof DriveError && e.kind === "auth") window.dispatchEvent(new Event(DRIVE_NEEDS_TAP));
      } finally {
        running = false;
      }
    };
    const warm = window.setTimeout(tick, 20_000);
    const timer = window.setInterval(tick, 60_000);
    return () => {
      cancelled = true;
      window.clearTimeout(warm);
      window.clearInterval(timer);
    };
  }, [on]);
}
