import { FileText, Image as ImageIcon, Presentation, Sheet, FileType2, NotebookText } from "lucide-react";
import type { DocKind } from "@/lib/types";

const MAP: Record<DocKind, { cls: string; label: string; Icon: typeof FileText }> = {
  pdf: { cls: "bg-file-pdf", label: "PDF", Icon: FileText },
  word: { cls: "bg-file-word", label: "W", Icon: FileType2 },
  ppt: { cls: "bg-file-ppt", label: "P", Icon: Presentation },
  excel: { cls: "bg-file-excel", label: "X", Icon: Sheet },
  image: { cls: "bg-file-image", label: "IMG", Icon: ImageIcon },
  text: { cls: "bg-file-text", label: "TXT", Icon: NotebookText },
};

export function FileIcon({ kind, size = "md" }: { kind: DocKind; size?: "sm" | "md" }) {
  const m = MAP[kind];
  const box = size === "sm" ? "size-9 rounded-xl" : "size-12 rounded-2xl";
  return (
    <span
      className={`relative grid ${box} shrink-0 place-items-center text-primary-foreground shadow-card ${m.cls}`}
      aria-hidden
    >
      <m.Icon className={size === "sm" ? "size-4" : "size-5"} />
      {size === "md" && (
        <span className="absolute -bottom-1 rounded-md bg-card px-1 text-[9px] font-black leading-4 text-foreground shadow-sm">
          {m.label}
        </span>
      )}
    </span>
  );
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
