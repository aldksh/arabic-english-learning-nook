/**
 * Professor's emphasis: text that was coloured, highlighted, bold or underlined in the original file.
 * File readers wrap it in ⟦ ⟧ so the AI knows what the professor stressed; the AI then shows it as !!text!!.
 */
export const OPEN = "⟦";
export const CLOSE = "⟧";
const MARKS = /[⟦⟧]/g;

/** If more than this share of a page is "emphasised", the formatting is just the file's style, not emphasis. */
const MAX_SHARE = 0.45;

export const stripMarks = (s: string) => s.replace(MARKS, "");
export const hasMarks = (s: string) => s.includes(OPEN);

/** A real colour (red, blue, green…), not black, white or grey. */
export function isChromatic(hex: string | undefined | null) {
  if (!hex) return false;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const n = parseInt(m[1]!, 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max - min >= 70 && max >= 90 && min <= 215;
}

export type Seg = { text: string; emph: boolean };

/** Joins segments into text, wrapping emphasised stretches (line by line) in ⟦ ⟧. */
export function joinSegments(segs: Seg[]) {
  // whitespace between two emphasised parts stays inside the emphasis
  const merged: Seg[] = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    let emph = s.emph;
    if (!s.text.trim()) emph = !!(merged.at(-1)?.emph && segs.slice(i + 1).find((x) => x.text.trim())?.emph);
    const last = merged.at(-1);
    if (last && last.emph === emph) last.text += s.text;
    else merged.push({ text: s.text, emph });
  }
  return merged
    .map((s) =>
      s.emph
        ? s.text
            .split("\n")
            .map((line) => {
              const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(line)!;
              return m[2] ? `${m[1]}${OPEN}${m[2]}${CLOSE}${m[3]}` : line;
            })
            .join("\n")
        : s.text,
    )
    .join("");
}

/** Drops the marks when nearly everything is marked (e.g. a slide template that is all blue). */
export function guardDensity(text: string) {
  if (!hasMarks(text)) return text;
  const inside = Array.from(text.matchAll(/⟦([^⟧]*)⟧/g)).reduce((a, m) => a + m[1]!.replace(/\s/g, "").length, 0);
  const total = stripMarks(text).replace(/\s/g, "").length || 1;
  return inside / total > MAX_SHARE ? stripMarks(text) : text;
}

function decodeXml(s: string) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");
}

/* ---------------- Word (.docx) ---------------- */

function wordOn(rPr: string, tag: string) {
  const m = new RegExp(`<w:${tag}(?=[\\s/>])([^>]*)/?>`).exec(rPr);
  if (!m) return false;
  const v = /w:val="([^"]*)"/.exec(m[1] ?? "")?.[1];
  return !v || !/^(0|false|off|none)$/i.test(v);
}

function wordEmph(rPr: string) {
  if (!rPr) return false;
  if (wordOn(rPr, "b") || wordOn(rPr, "u") || wordOn(rPr, "highlight")) return true;
  const fill = /<w:shd[^>]*w:fill="([0-9A-Fa-f]{6})"/.exec(rPr)?.[1];
  if (fill && !/^(FFFFFF|000000)$/i.test(fill)) return true;
  return isChromatic(/<w:color[^>]*w:val="([0-9A-Fa-f]{6})"/.exec(rPr)?.[1]);
}

/** Text of word/document.xml with the professor's bold/colour/highlight/underline marked. */
export function docxXmlToText(xml: string) {
  const body = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, "");
  const paras = body.split(/<\/w:p>/);
  const out: string[] = [];
  for (const p of paras) {
    const segs: Seg[] = [];
    for (const r of p.matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) {
      const inner = r[1] ?? "";
      const rPr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(inner)?.[1] ?? "";
      let text = "";
      for (const t of inner.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br[^>]*\/>/g)) {
        if (t[0].startsWith("<w:tab")) text += "\t";
        else if (t[0].startsWith("<w:br")) text += "\n";
        else text += decodeXml(t[1] ?? "");
      }
      if (text) segs.push({ text, emph: wordEmph(rPr) });
    }
    const line = joinSegments(segs);
    if (line.trim()) out.push(line);
  }
  return guardDensity(out.join("\n"));
}

/* ---------------- PowerPoint (.pptx) ---------------- */

const ACCENT = /<a:schemeClr val="(accent[1-6]|hlink)"/;

function slideRunEmph(rPrAttrs: string, rPrBody: string, isTitle: boolean) {
  if (/<a:highlight>/.test(rPrBody)) return true;
  if (isTitle) return false;
  if (/\bb="1"/.test(rPrAttrs)) return true;
  const u = /\bu="([^"]+)"/.exec(rPrAttrs)?.[1];
  if (u && u !== "none") return true;
  const fill = /<a:solidFill>([\s\S]*?)<\/a:solidFill>/.exec(rPrBody)?.[1] ?? "";
  return isChromatic(/<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(fill)?.[1]) || ACCENT.test(fill);
}

/** Text of one slide's XML with emphasised runs marked; titles are never marked as emphasis. */
export function slideXmlToText(xml: string) {
  const shapes = xml.split(/<p:sp>|<p:sp\s/);
  const lines: string[] = [];
  for (const shape of shapes) {
    const isTitle = /<p:ph[^>]*type="(title|ctrTitle|subTitle)"/.test(shape);
    for (const p of shape.split(/<\/a:p>/)) {
      const segs: Seg[] = [];
      for (const r of p.matchAll(/<a:r>([\s\S]*?)<\/a:r>|<a:br\/>|<a:br>[\s\S]*?<\/a:br>/g)) {
        if (r[0].startsWith("<a:br")) {
          segs.push({ text: "\n", emph: false });
          continue;
        }
        const inner = r[1] ?? "";
        const rPr = /<a:rPr([^>]*?)(?:\/>|>([\s\S]*?)<\/a:rPr>)/.exec(inner);
        const text = Array.from(inner.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g))
          .map((m) => decodeXml(m[1] ?? ""))
          .join("");
        if (text) segs.push({ text, emph: slideRunEmph(rPr?.[1] ?? "", rPr?.[2] ?? "", isTitle) });
      }
      const line = joinSegments(segs);
      if (line.trim()) lines.push(line);
    }
  }
  return guardDensity(lines.join("\n"));
}

/* ---------------- PDF ---------------- */

export type PdfRun = { s: string; emph: boolean };
export type PdfItem = { str: string; hasEOL?: boolean; x?: number; y?: number; w?: number; h?: number };
export type Box = [number, number, number, number]; // x1, y1, x2, y2

const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");

/**
 * Lines up the page's text items with the drawing commands (which know colour and font weight),
 * plus highlighter boxes, and returns the page text with emphasis marked.
 */
export function markPdfPage(items: PdfItem[], runs: PdfRun[], boxes: Box[] = []) {
  let stream = "";
  const flags: boolean[] = [];
  for (const r of runs) {
    const s = norm(r.s);
    stream += s;
    for (let i = 0; i < s.length; i++) flags.push(r.emph);
  }
  let cursor = 0;
  const share = (at: number, len: number) => {
    let n = 0;
    for (let i = at; i < at + len; i++) if (flags[i]) n++;
    return n / len >= 0.6;
  };
  const segs: Seg[] = items.map((it) => {
    const text = it.str + (it.hasEOL ? "\n" : " ");
    const key = norm(it.str);
    if (!key) return { text, emph: false };
    let emph = false;
    let at = stream.indexOf(key, cursor);
    if (at >= 0 && at - cursor < 3000) {
      emph = share(at, key.length);
      cursor = at + key.length;
    } else {
      const rev = Array.from(key).reverse().join(""); // right-to-left text is drawn in visual order
      at = stream.indexOf(rev, cursor);
      if (at >= 0 && at - cursor < 3000) {
        emph = share(at, rev.length);
        cursor = at + rev.length;
      }
    }
    if (!emph && boxes.length && it.x !== undefined && it.y !== undefined) {
      const cx = it.x + (it.w ?? 0) / 2;
      const cy = it.y + (it.h ?? 0) / 2;
      emph = boxes.some(([x1, y1, x2, y2]) => cx >= x1 && cx <= x2 && cy >= y1 - 2 && cy <= y2 + 2);
    }
    return { text, emph };
  });
  return guardDensity(joinSegments(segs).replace(/[ \t]+/g, " ").trim());
}
