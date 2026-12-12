/** Client-side text extraction for study files. All heavy libraries load lazily, in the browser only. */
import { legacyOfficeText } from "./legacy-office";
import { docxXmlToText, isChromatic, markPdfPage, slideXmlToText, type Box, type PdfItem, type PdfRun } from "./emphasis";
import { ocr } from "./gemini";
import type { DocKind } from "./types";

export const MAX_BYTES = 20 * 1024 * 1024;
export const ACCEPT =
  ".pdf,.doc,.docx,.ppt,.pptx,.xlsx,.xls,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,application/pdf,image/*";

export class ExtractError extends Error {
  constructor(public kind: "unsupported" | "legacy_office" | "too_large" | "empty" | "read") {
    super(kind);
  }
}

export function detectKind(file: File): { kind: DocKind; sub: string } {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  // Old binary Office files are read by our own reader; they are not rejected any more.
  if (ext === "doc") return { kind: "word", sub: "doc" };
  if (ext === "ppt") return { kind: "ppt", sub: "ppt" };
  if (ext === "pdf" || file.type === "application/pdf") return { kind: "pdf", sub: "pdf" };
  if (ext === "docx") return { kind: "word", sub: "docx" };
  if (ext === "pptx") return { kind: "ppt", sub: "pptx" };
  if (["xlsx", "xls", "csv"].includes(ext)) return { kind: "excel", sub: ext };
  if (["txt", "md"].includes(ext) || file.type.startsWith("text/")) return { kind: "text", sub: "txt" };
  if (["png", "jpg", "jpeg", "webp"].includes(ext) || file.type.startsWith("image/"))
    return { kind: "image", sub: "image" };
  throw new ExtractError("unsupported");
}

type PdfPage = {
  getTextContent: () => Promise<{ items: unknown[] }>;
  getOperatorList: () => Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  getAnnotations: () => Promise<{ subtype?: string; quadPoints?: ArrayLike<number>; rect?: number[] }[]>;
  commonObjs: { has: (n: string) => boolean; get: (n: string) => { bold?: boolean; black?: boolean } | null };
  cleanup?: () => void;
};

/** Reads which text the page draws in colour or in a bold font, in drawing order. */
async function pdfRuns(page: PdfPage, OPS: Record<string, number>): Promise<PdfRun[]> {
  const ops = await page.getOperatorList();
  const runs: PdfRun[] = [];
  let fill = "#000000";
  let font = "";
  const stack: { fill: string; font: string }[] = [];
  const boldCache = new Map<string, boolean>();
  const isBold = (name: string) => {
    if (!boldCache.has(name)) {
      let b = false;
      try {
        const f = page.commonObjs.has(name) ? page.commonObjs.get(name) : null;
        b = !!(f?.bold || f?.black);
      } catch {
        /* font not loaded */
      }
      boldCache.set(name, b);
    }
    return boldCache.get(name)!;
  };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i] ?? [];
    if (fn === OPS["save"]) stack.push({ fill, font });
    else if (fn === OPS["restore"]) ({ fill, font } = stack.pop() ?? { fill, font });
    else if (fn === OPS["setFont"]) font = String(args[0] ?? "");
    else if (fn === OPS["setFillRGBColor"]) fill = String(args[0] ?? "#000000");
    else if (fn === OPS["showText"] || fn === OPS["showSpacedText"]) {
      const glyphs = (Array.isArray(args[0]) ? args[0] : []) as unknown[];
      const s = glyphs
        .map((g) => (g && typeof g === "object" && "unicode" in g ? String((g as { unicode: string }).unicode) : ""))
        .join("");
      if (s.trim()) runs.push({ s, emph: isChromatic(fill) || isBold(font) });
    }
  }
  return runs;
}

/** Boxes of highlighter / underline marks the professor drew on the PDF. */
async function pdfHighlights(page: PdfPage): Promise<Box[]> {
  const boxes: Box[] = [];
  for (const a of await page.getAnnotations()) {
    if (!a.subtype || !["Highlight", "Underline", "Squiggly"].includes(a.subtype)) continue;
    const q = a.quadPoints;
    if (q && q.length >= 8) {
      for (let i = 0; i + 7 < q.length; i += 8) {
        const xs = [q[i]!, q[i + 2]!, q[i + 4]!, q[i + 6]!];
        const ys = [q[i + 1]!, q[i + 3]!, q[i + 5]!, q[i + 7]!];
        boxes.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
      }
    } else if (a.rect?.length === 4) boxes.push(a.rect as Box);
  }
  return boxes;
}

async function pdfText(buf: ArrayBuffer) {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  const OPS = pdfjs.OPS as unknown as Record<string, number>;
  const pages: string[] = [];
  const started = Date.now();
  for (let i = 1; i <= doc.numPages; i++) {
    const page = (await doc.getPage(i)) as unknown as PdfPage;
    const content = await page.getTextContent();
    const items: PdfItem[] = content.items
      .filter((it): it is { str: string; hasEOL: boolean; transform: number[]; width: number; height: number } =>
        !!it && typeof it === "object" && "str" in it,
      )
      .map((it) => ({ str: it.str, hasEOL: it.hasEOL, x: it.transform[4] ?? 0, y: it.transform[5] ?? 0, w: it.width, h: it.height }));
    let text = "";
    // Colour/bold detection reads the whole page drawing; skip it on very long files to stay quick.
    if (Date.now() - started < 40_000) {
      try {
        const [runs, boxes] = await Promise.all([pdfRuns(page, OPS), pdfHighlights(page)]);
        text = markPdfPage(items, runs, boxes);
      } catch {
        text = "";
      }
    }
    if (!text) text = items.map((it) => it.str + (it.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+/g, " ").trim();
    page.cleanup?.();
    pages.push(`[Page ${i}]\n${text}`);
  }
  return { text: pages.join("\n\n"), pages: doc.numPages };
}

async function docxText(buf: ArrayBuffer) {
  // Our own reader keeps the professor's colours/bold; mammoth is the fallback.
  try {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(buf);
    const xml = await zip.file("word/document.xml")?.async("string");
    const text = xml ? docxXmlToText(xml) : "";
    if (text.trim()) return text;
  } catch {
    /* fall back */
  }
  const mod = (await import("mammoth/mammoth.browser")) as unknown as {
    default?: { extractRawText: (o: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> };
    extractRawText?: (o: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
  };
  const fn = mod.extractRawText ?? mod.default?.extractRawText;
  if (!fn) throw new ExtractError("read");
  return (await fn({ arrayBuffer: buf })).value;
}

async function pptxText(buf: ArrayBuffer) {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf);
  const slides = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/\d+/g)?.pop()) - Number(b.match(/\d+/g)?.pop()));
  const out: string[] = [];
  for (const [i, name] of slides.entries()) {
    const xml = await zip.files[name]!.async("string");
    out.push(`[Slide ${i + 1}]\n${slideXmlToText(xml)}`);
  }
  return out.join("\n\n");
}

async function sheetText(buf: ArrayBuffer) {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(buf, { type: "array" });
  return wb.SheetNames.map((n) => `[Sheet: ${n}]\n${XLSX.utils.sheet_to_csv(wb.Sheets[n]!)}`).join("\n\n");
}

export type ExtractStep = "reading" | "ocr";

export async function extractFile(file: File, onStep?: (s: ExtractStep) => void) {
  if (file.size > MAX_BYTES) throw new ExtractError("too_large");
  const { kind, sub } = detectKind(file);
  onStep?.("reading");
  let text = "";
  try {
    const buf = await file.arrayBuffer();
    if (sub === "pdf") {
      const r = await pdfText(buf);
      text = r.text;
      // scanned PDF: too little text per page → let Gemini read it
      const letters = text.replace(/\[Page \d+\]|[\s⟦⟧]/g, "").length;
      if (letters < r.pages * 40) {
        onStep?.("ocr");
        text = await ocr(file, "application/pdf");
      }
    } else if (sub === "doc" || sub === "ppt") text = legacyOfficeText(buf, sub);
    else if (sub === "docx") text = await docxText(buf);
    else if (sub === "pptx") text = await pptxText(buf);
    else if (kind === "excel") text = await sheetText(buf);
    else if (kind === "text") text = new TextDecoder().decode(buf);
    else if (kind === "image") {
      onStep?.("ocr");
      text = await ocr(file, file.type || "image/png");
    }
  } catch (e) {
    if (e instanceof ExtractError) throw e;
    if (e && typeof e === "object" && "kind" in e) throw e; // GeminiError
    throw new ExtractError("read");
  }
  text = text.trim();
  if (!text) throw new ExtractError("empty");
  return { kind, text };
}
