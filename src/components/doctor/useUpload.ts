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
  const [batch, setBatch] = useState<{ i: number; n: number } | null>(null);

  const upload = useCallback(
    async (file: File, quiet = false, meta: Pick<StudyDoc, "category" | "folder"> = {}): Promise<StudyDoc | null> => {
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
          ...meta,
        };
        await repo.putDoc(doc);
        await refresh();
        if (!quiet) toast.success(t("uploaded"));
        return doc;
      } catch (e) {
        const kind = e instanceof ExtractError || e instanceof GeminiError ? e.kind : "storage";
        // Always name the file: with a folder of lectures, "which one failed" is the whole message.
        toast.error(`${file.name}: ${errorText(t, kind)}`);
        return null;
      } finally {
        setStep(null);
      }
    },
    [refresh, t],
  );

  /** Uploads several files one after another; returns the ones that saved. */
  const uploadMany = useCallback(
    async (files: File[], meta: Pick<StudyDoc, "category" | "folder"> = {}): Promise<StudyDoc[]> => {
      if (files.length <= 1) {
        const d = files[0] ? await upload(files[0], false, meta) : null;
        return d ? [d] : [];
      }
      const saved: StudyDoc[] = [];
      for (let i = 0; i < files.length; i++) {
        setBatch({ i: i + 1, n: files.length });
        const d = await upload(files[i]!, true, meta);
        if (d) saved.push(d);
      }
      setBatch(null);
      if (saved.length) toast.success(t("uploadedMany").replace("{n}", String(saved.length)).replace("{total}", String(files.length)));
      return saved;
    },
    [upload, t],
  );

  const base =
    step === "reading" ? t("stepReading") : step === "ocr" ? t("stepOcr") : step === "saving" ? t("stepSaving") : "";
  const stepLabel = batch ? `(${batch.i}/${batch.n}) ${base}` : base;

  return { upload, uploadMany, step, busy: step !== null || batch !== null, stepLabel };
}
