import type { Question } from "./types";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const PRINT_CSS = `
  body{font-family:"Nunito","Cairo",system-ui,sans-serif;color:#1d1b4b;max-width:800px;margin:32px auto;padding:0 24px;line-height:1.6}
  h1{font-size:22px;margin:0 0 4px} .sub{color:#666;font-size:13px;margin-bottom:24px}
  ol{padding-inline-start:22px} li.q{margin:0 0 18px;page-break-inside:avoid}
  .opts{list-style:upper-alpha;margin:6px 0 0;padding-inline-start:22px}
  .ans{margin-top:6px;padding:6px 10px;border-radius:8px;background:#f1eefc;font-size:14px}
  .exp{color:#555;font-size:13px}
  table{border-collapse:collapse} td,th{border:1px solid #ccc;padding:4px 8px}
  th{background:#efeafd} h2{color:#4b2bb8;border-inline-start:4px solid #7c4dff;padding-inline-start:8px} h3{color:#4b2bb8}
  strong{color:#3a1f9e} mark{background:#ffe28a;padding:0 3px;border-radius:3px}
  .callout{margin:10px 0;padding:8px 12px;border-radius:10px;border-inline-start:4px solid #7c4dff;background:#f4f0ff;page-break-inside:avoid}
  .callout-title{font-weight:800;margin:0 0 4px}
  .callout-definition{border-color:#2f6fe0;background:#eef4ff} .callout-key{border-color:#d98a00;background:#fff6e0}
  .callout-example{border-color:#169a6b;background:#eafaf3} .callout-tip{border-color:#1f9d55;background:#ecfbf1}
  .callout-warning{border-color:#d93b2b;background:#fff0ee} .callout-exam{border-color:#8a2be2;background:#f6eefe}
`;

export function questionsHtml(title: string, questions: Question[], withAnswers: boolean, dir: "ltr" | "rtl") {
  const items = questions
    .map((q) => {
      const opts =
        q.options && q.options.length
          ? `<ol class="opts">${q.options.map((o) => `<li>${esc(o)}</li>`).join("")}</ol>`
          : q.type === "short"
            ? `<div style="border-bottom:1px solid #ccc;height:48px"></div>`
            : "";
      const ans = withAnswers
        ? `<div class="ans"><b>✔ ${esc(q.answer)}</b>${q.explanation ? `<div class="exp">${esc(q.explanation)}</div>` : ""}</div>`
        : "";
      return `<li class="q">${esc(q.question)}${opts}${ans}</li>`;
    })
    .join("");
  return `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body><h1>${esc(title)}</h1><div class="sub">The Doctor · ${new Date().toLocaleDateString()}</div><ol>${items}</ol></body></html>`;
}

export function printHtml(html: string) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.onload = () => {
    w.focus();
    w.print();
  };
  setTimeout(() => {
    try {
      w.focus();
      w.print();
    } catch {
      /* ignore */
    }
  }, 600);
}

export function printSection(title: string, innerHtml: string, dir: "ltr" | "rtl") {
  printHtml(
    `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body><h1>${esc(title)}</h1><div class="sub">The Doctor · ${new Date().toLocaleDateString()}</div>${innerHtml}</body></html>`,
  );
}

export function downloadWord(title: string, html: string) {
  const blob = new Blob(["\ufeff", html], { type: "application/msword" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "questions"}.doc`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function questionsPlainText(questions: Question[]) {
  return questions
    .map((q, i) => {
      const opts = q.options?.map((o, j) => `   ${String.fromCharCode(65 + j)}) ${o}`).join("\n") ?? "";
      return `${i + 1}. ${q.question}\n${opts}${opts ? "\n" : ""}   Answer: ${q.answer}${q.explanation ? `\n   ${q.explanation}` : ""}`;
    })
    .join("\n\n");
}
