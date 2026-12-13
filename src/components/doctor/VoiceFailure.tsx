import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import type { DictKey } from "@/lib/i18n-dict";
import { voiceMessageKey } from "@/lib/tts";

/** Says why the Gemini voice could not speak, in plain Egyptian Arabic. */
export function VoiceFailureDialog({
  kind,
  detail,
  onClose,
}: {
  kind: string | null;
  detail?: string | undefined;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open={kind !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[22rem] rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{t("ttsFailTitle")}</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            {t(voiceMessageKey(kind ?? "unknown") as DictKey)}
            {detail ? ` ${detail}` : ""}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="glow" size="pill" className="w-full" onClick={onClose}>
            {t("voiceHintOk")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
