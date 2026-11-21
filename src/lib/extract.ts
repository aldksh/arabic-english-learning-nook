/** Client-side text extraction for study files. All heavy libraries load lazily, in the browser only. */
import { ocr } from "./gemini";
import type { DocKind } from "./types";

export const MAX_BYTES = 20 * 1024 * 1024;
export const ACCEPT =
  ".pdf,.docx,.pptx,.xlsx,.xls,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,application/pdf,image/*";

export class ExtractError extends Error {
  constructor(public kind: "unsupported" | "legacy_office" | "too_large" | "empty" | "read") {
    super(kind);
  }
}

export function detectKind(file: File): { kind: DocKind; sub: string } {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "doc" || ext === "ppt") throw new ExtractError("legacy_office");
  if (ext === "pdf" || file.type === "application/pdf") return { kind: "pdf", sub: "pdf" };
  if (ext === "docx") return { kind: "word", sub: "docx" };
  if (ext === "pptx") return { kind: "ppt", sub: "pptx" };
  if (["xlsx", "xls", "csv"].includes(ext)) return { kind: "excel", sub: ext };
  if (["txt", "md"].includes(ext) || file.type.startsWith("text/")) return { kind: "text", sub: "txt" };
  if (["png", "jpg", "jpeg", "webp"].includes(ext) || file.type.startsWith("image/"))
    return { kind: "image", sub: "image" };
  throw new ExtractError("unsupported");
}

async function pdfText(buf: ArrayBuffer) {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const text = content.items
      .map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : ""))
      .join("")
      .replace(/[ \t]+/g, " ")
      .trim();
    pages.push(`[Page ${i}]\n${text}`);
  }
  return { text: pages.join("\n\n"), pages: doc.numPages };
}

async function docxText(buf: ArrayBuffer) {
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
    const paras = xml.split(/<\/a:p>/).map((p) =>
      Array.from(p.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g))
        .map((m) => decodeXml(m[1] ?? ""))
        .join(""),
    );
    out.push(`[Slide ${i + 1}]\n${paras.filter(Boolean).join("\n")}`);
  }
  return out.join("\n\n");
}

function decodeXml(s: string) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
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
      const letters = text.replace(/\[Page \d+\]|\s/g, "").length;
      if (letters < r.pages * 40) {
        onStep?.("ocr");
        text = await ocr(file, "application/pdf");
      }
    } else if (sub === "docx") text = await docxText(buf);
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
