import { CLOSE, OPEN } from "./emphasis";
import type { Question } from "./types";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A4 sheet styles: the one-page summary as paper. Sizes are in em so the whole sheet can be
 * scaled to fit one page, and the fills stay pale so a printout is not blocks of ink.
 */
const A4_CSS = `
  @page{size:A4;margin:12mm}
  R{width:186mm;margin:0 auto;background:#fff;color:#1a1a2e;font-family:"Nunito","Cairo",system-ui,sans-serif;font-size:13px;line-height:1.5}
  R .sheet-title{font-size:1.5em;font-weight:800;margin:0 0 0.1em;color:#2f1d84}
  R .sheet-sub{font-size:0.8em;color:#5b5b6b;margin:0 0 0.8em;padding-bottom:0.45em;border-bottom:1px solid #cfcfe0}
  R .sheet-body{font-size:1em;line-height:1.5}
  R .sheet-body .prose-doctor{font-size:1em;line-height:1.5;max-width:none;text-wrap:auto}
  R .sheet-body h1,R .sheet-body h2,R .sheet-body h3,R .sheet-body h4{color:#3a1f9e;line-height:1.3;break-after:avoid;page-break-after:avoid;background:none;border:0;border-radius:0;padding:0}
  R .sheet-body h2{font-size:1.22em;font-weight:800;margin:0.65em 0 0.3em;padding-inline-start:0.45em;border-inline-start:3px solid #7c4dff}
  R .sheet-body h3{font-size:1.05em;font-weight:800;margin:0.55em 0 0.15em}
  R .sheet-body h4{font-size:1em;font-weight:800;margin:0.45em 0 0.1em}
  R .sheet-body p{margin:0.25em 0}
  R .sheet-body ul,R .sheet-body ol{margin:0.2em 0 0.35em;padding-inline-start:0.2em;list-style-position:inside}
  R .sheet-body li{margin:0.1em 0;padding:0;break-inside:avoid;page-break-inside:avoid}
  R .sheet-body li::marker{color:#6b4bd6}
  R .sheet-body strong{color:#2f1d84}
  R .sheet-body mark{background:none;color:#8a6300;padding:0;border-radius:0;-webkit-box-decoration-break:clone;box-decoration-break:clone}
  R .sheet-body mark.prof{background:none;color:#a5121e;font-weight:800}
  R .sheet-body .warn{color:#a5121e;font-weight:800;background:none}
  R .sheet-body .def{color:#0f6b45;font-weight:800}
  R .sheet-body .callout{margin:0.4em 0;padding:0.35em 0.55em;border-radius:6px;border-inline-start:3px solid #7c4dff;background:#f8f6ff;break-inside:avoid;page-break-inside:avoid}
  R .sheet-body .callout-definition{border-color:#2f6fe0;background:#f3f7ff}
  R .sheet-body .callout-key{border-color:#d98a00;background:#fffbef}
  R .sheet-body .callout-example,R .sheet-body .callout-tip{border-color:#169a6b;background:#f2fbf6}
  R .sheet-body .callout-warning{border-color:#d93b2b;background:#fff4f2}
  R .sheet-body .callout-exam{border-color:#8a2be2;background:#f8f1ff}
  R .sheet-body .callout-title{font-weight:800;margin:0 0 0.1em}
  R .sheet-body table{border-collapse:collapse;width:100%;font-size:0.94em;margin:0.3em 0}
  R .sheet-body td,R .sheet-body th{border:1px solid #cfcfe0;padding:0.22em 0.4em;text-align:start}
  R .sheet-body th{background:#f1edfd}
  R .sheet-body pre,R .sheet-body code{font-family:inherit;white-space:pre-wrap}
  R .sheet-body img{max-width:100%}
`;

/** Print styles; `R` is the root (body in a Word file, #print-root when printing from the app). */
const PRINT_CSS = `
  R{font-family:"Nunito","Cairo",system-ui,sans-serif;color:#1d1b4b;max-width:800px;margin:0 auto;padding:12px 8px;line-height:1.6;background:#fff}
  R h1{font-size:22px;margin:0 0 4px} R .sub{color:#666;font-size:13px;margin-bottom:18px}
  R .meta{display:flex;gap:24px;margin:0 0 18px;font-size:14px} R .meta span{flex:1;border-bottom:1px solid #999;padding-bottom:2px}
  R ol{padding-inline-start:22px} R li.q{margin:0 0 18px;page-break-inside:avoid;break-inside:avoid}
  R .opts{list-style:upper-alpha;margin:6px 0 0;padding-inline-start:22px}
  R .opts li.right{color:#127a4e;font-weight:800}
  R .ans{margin-top:6px;padding:6px 10px;border-radius:8px;background:#e9f9f0;border-inline-start:4px solid #169a6b;font-size:14px}
  R .exp{color:#555;font-size:13px}
  R .line{border-bottom:1px solid #bbb;height:30px}
  R table{border-collapse:collapse} R td,R th{border:1px solid #ccc;padding:4px 8px}
  R th{background:#efeafd} R h2{color:#4b2bb8;border-inline-start:4px solid #7c4dff;padding-inline-start:8px} R h3{color:#4b2bb8}
  R strong{color:#3a1f9e} R mark{background:#ffe28a;padding:0 3px;border-radius:3px}
  R mark.prof{background:#ffe1df;color:#b3121f;font-weight:800;border-bottom:2px solid #d92332}
  R .callout{margin:10px 0;padding:8px 12px;border-radius:10px;border-inline-start:4px solid #7c4dff;background:#f4f0ff;page-break-inside:avoid;break-inside:avoid}
  R .callout-title{font-weight:800;margin:0 0 4px}
  R .callout-definition{border-color:#2f6fe0;background:#eef4ff} R .callout-key{border-color:#d98a00;background:#fff6e0}
  R .callout-example{border-color:#169a6b;background:#eafaf3} R .callout-tip{border-color:#1f9d55;background:#ecfbf1}
  R .callout-warning{border-color:#d93b2b;background:#fff0ee} R .callout-exam{border-color:#8a2be2;background:#f6eefe}
  R .callout-prof{border-color:#d92332;background:#fff0ef}
  R pre{white-space:pre-wrap;font-family:inherit}
`;
const printCss = (root: string) => PRINT_CSS.replace(/\bR\b/g, root);

const stamp = () => `<div class="sub">The Doctor · ${new Date().toLocaleDateString()}</div>`;
const page = (title: string, dir: "ltr" | "rtl", inner: string) =>
  `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${printCss("body")}</style></head><body><h1>${esc(title)}</h1>${stamp()}${inner}</body></html>`;

export type PrintLabels = { name: string; score: string; answer: string };
const DEFAULT_LABELS: PrintLabels = { name: "Name", score: "Score", answer: "Answer" };

/** A printable question sheet: with answers (correct option marked + explanation) or a blank exam sheet. */
export function questionsHtml(
  title: string,
  questions: Question[],
  withAnswers: boolean,
  dir: "ltr" | "rtl",
  labels: PrintLabels = DEFAULT_LABELS,
) {
  const items = questions
    .map((q) => {
      const opts =
        q.options && q.options.length
          ? `<ol class="opts">${q.options
              .map((o) => (withAnswers && o === q.answer ? `<li class="right">${esc(o)} ✔</li>` : `<li>${esc(o)}</li>`))
              .join("")}</ol>`
          : !withAnswers
            ? `<div class="line"></div>`.repeat(q.type === "essay" ? 8 : q.type === "short" ? 2 : 1)
            : "";
      const ans = withAnswers
        ? `<div class="ans"><b>${esc(labels.answer)}: ${esc(q.answer)}</b>${q.explanation ? `<div class="exp">${esc(q.explanation)}</div>` : ""}</div>`
        : "";
      return `<li class="q">${esc(q.question)}${opts}${ans}</li>`;
    })
    .join("");
  const meta = withAnswers
    ? ""
    : `<div class="meta"><span>${esc(labels.name)}:</span><span>${esc(labels.score)}: &nbsp; / ${questions.length}</span></div>`;
  return page(title, dir, `${meta}<ol>${items}</ol>`);
}

/** Study-file text as HTML, with the professor's emphasis shown in red. */
export function fileTextHtml(text: string) {
  const html = esc(text).replace(new RegExp(`${OPEN}([^${CLOSE}]*)${CLOSE}`, "g"), '<mark class="prof">$1</mark>');
  return `<pre>${html}</pre>`;
}

/**
 * Prints inside the current page: pop-up windows don't work in an installed phone app,
 * so the sheet is put in a hidden #print-root that only shows when printing.
 */
export function printHtml(html: string, css: string = PRINT_CSS, opts: { fit?: boolean } = {}) {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  document.getElementById("print-root")?.remove();
  const root = document.createElement("div");
  root.id = "print-root";
  root.dir = parsed.documentElement.getAttribute("dir") || "ltr";
  root.innerHTML = `<style>${css.replace(/\bR\b/g, "#print-root")}</style>${parsed.body.innerHTML}`;
  document.body.appendChild(root);
  if (opts.fit) fitA4(root);
  const oldTitle = document.title;
  if (parsed.title) document.title = parsed.title; // becomes the PDF file name
  const restore = () => {
    document.title = oldTitle;
    window.removeEventListener("afterprint", restore);
  };
  window.addEventListener("afterprint", restore);
  setTimeout(() => window.print(), 60);
}

const MM = 96 / 25.4;

/**
 * Sizes the sheet to fill one A4 page: it starts generous and shrinks in half-pixel steps until
 * it fits. A very long lecture stops at a readable minimum rather than turning into micro-text.
 */
function fitA4(root: HTMLElement) {
  const avail = (297 - 24) * MM; // A4 height minus the 12mm margins top and bottom
  root.style.display = "block";
  root.style.position = "absolute";
  root.style.left = "-10000px";
  root.style.top = "0";
  root.style.width = `${186 * MM}px`;
  const limit = avail - 12; // a little headroom, so a kept-together block never tips onto page two
  let size = 17;
  root.style.fontSize = `${size}px`;
  while (size > 10 && root.scrollHeight > limit) {
    size -= 0.5;
    root.style.fontSize = `${size}px`;
  }
  root.style.display = "";
  root.style.position = "";
  root.style.left = "";
  root.style.top = "";
  root.style.width = "";
}

const sheetPage = (title: string, dir: "ltr" | "rtl", inner: string) =>
  `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body><div class="sheet-title">${esc(title)}</div><div class="sheet-sub">The Doctor · ${esc(new Date().toLocaleDateString())}</div><div class="sheet-body">${inner}</div></body></html>`;

/** The one-page summary as an A4 sheet he can print or save as a PDF. */
export function printSheet(title: string, innerHtml: string, dir: "ltr" | "rtl") {
  printHtml(sheetPage(title, dir, innerHtml), A4_CSS, { fit: true });
}

export function printSection(title: string, innerHtml: string, dir: "ltr" | "rtl") {
  printHtml(page(title, dir, innerHtml));
}

export function downloadWord(title: string, html: string) {
  const blob = new Blob(["\ufeff", html], { type: "application/msword" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "questions"}.doc`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

export function questionsPlainText(questions: Question[]) {
  return questions
    .map((q, i) => {
      const opts = q.options?.map((o, j) => `   ${String.fromCharCode(65 + j)}) ${o}`).join("\n") ?? "";
      return `${i + 1}. ${q.question}\n${opts}${opts ? "\n" : ""}   Answer: ${q.answer}${q.explanation ? `\n   ${q.explanation}` : ""}`;
    })
    .join("\n\n");
}
