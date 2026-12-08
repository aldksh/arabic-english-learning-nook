import { useEffect, useState } from "react";
import { DRIVE_CHANGED, DriveError, driveConnected, driveIsCurrent, driveUpload } from "@/lib/drive";

export const DRIVE_NEEDS_TAP = "doctor:drive-needs-tap";
export const DRIVE_UPLOADED = "doctor:drive-uploaded";

/**
 * Keeps the Drive copy current on its own: checks once a minute while the app is open and
 * uploads only when the data actually changed. A minute of quiet is the debounce.
 */
export function useDriveAutoBackup() {
  const [connected, setConnected] = useState(() => driveConnected());

  useEffect(() => {
    const sync = () => setConnected(driveConnected());
    window.addEventListener(DRIVE_CHANGED, sync);
    return () => window.removeEventListener(DRIVE_CHANGED, sync);
  }, []);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    let running = false;
    const tick = async () => {
      if (cancelled || running || !navigator.onLine || !driveConnected()) return;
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
  }, [connected]);
}
