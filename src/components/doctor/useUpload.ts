import { useCallback, useState } from "react";
import { toast } from "sonner";
import { repo, uid } from "@/lib/db";
import { ExtractError, extractFile, type ExtractStep } from "@/lib/extract";
import { GeminiError } from "@/lib/gemini";
import { errorText, useI18n } from "@/lib/i18n";
import { useRefresh } from "@/lib/queries";
import type { StudyDoc } from "@/lib/types";

export type UploadStep = ExtractStep | "saving" | null;

/** Reads a file on-device, stores it in the library and returns the saved document. */
export function useUpload() {
  const { t } = useI18n();
  const refresh = useRefresh();
  const [step, setStep] = useState<UploadStep>(null);

  const upload = useCallback(
    async (file: File): Promise<StudyDoc | null> => {
      try {
        const { kind, text } = await extractFile(file, setStep);
        setStep("saving");
        const now = Date.now();
        const doc: StudyDoc = {
          id: uid(),
          name: file.name,
          kind,
          mime: file.type,
          size: file.size,
          text,
          createdAt: now,
          updatedAt: now,
          blob: file,
        };
        await repo.putDoc(doc);
        await refresh();
        toast.success(t("uploaded"));
        return doc;
      } catch (e) {
        const kind = e instanceof ExtractError || e instanceof GeminiError ? e.kind : "storage";
        toast.error(errorText(t, kind));
        return null;
      } finally {
        setStep(null);
      }
    },
    [refresh, t],
  );

  const stepLabel =
    step === "reading" ? t("stepReading") : step === "ocr" ? t("stepOcr") : step === "saving" ? t("stepSaving") : "";

  return { upload, step, busy: step !== null, stepLabel };
}
