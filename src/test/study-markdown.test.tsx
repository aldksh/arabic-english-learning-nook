import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "@/components/doctor/Markdown";

const html = (md: string) => renderToStaticMarkup(<Markdown>{md}</Markdown>);

describe("study explanation formatting", () => {
  it("turns a tagged blockquote into a coloured callout with its title", () => {
    const out = html("> [!DEFINITION] Osmosis\n> Water moves across a membrane.");
    expect(out).toContain('class="callout callout-definition"');
    expect(out).toContain('<p class="callout-title">📘 Osmosis</p>');
    expect(out).toContain("<p>Water moves across a membrane.</p>");
    expect(out).not.toContain("[!DEFINITION]");
  });

  it("supports every callout tag, including lowercase and aliases", () => {
    expect(html("> [!warning] Common mistake\n> text")).toContain("callout-warning");
    expect(html("> [!IMPORTANT] Remember\n> text")).toContain("callout-key");
    expect(html("> [!SUMMARY] Summary\n> - one\n> - two")).toContain("callout-summary");
  });

  it("leaves ordinary quotes and unknown tags alone", () => {
    expect(html("> just a quote")).toContain("<blockquote>");
    expect(html("> [!FOO] x")).not.toContain("callout");
  });

  it("highlights ==text== as a mark, in Arabic too", () => {
    expect(html("The ==cell membrane== controls entry.")).toContain("<mark>cell membrane</mark>");
    expect(html("الغشاء ==ينظم الدخول== للخلية")).toContain("<mark>ينظم الدخول</mark>");
    expect(html("a == b")).not.toContain("<mark>");
  });
});

describe("doctor's note layout", () => {
  it("shows an English term blue bold inside its own parentheses", () => {
    const out = html("النواة الأساسية للحصوة ((Core / Nucleus of stone)) في الكلية.");
    expect(out).toContain('<span class="en-term">(Core / Nucleus of stone)</span>');
    expect(out).not.toContain("((");
  });

  it("leaves ordinary Arabic parentheses alone", () => {
    expect(html("النواة (الجزء الأساسي) موجودة")).not.toContain("en-term");
  });

  it("quietly marks the page a point came from, in Arabic and in English", () => {
    expect(html("ترسيب المذابات (ص 14، 15).")).toContain('<span class="pgref">(ص 14، 15)</span>');
    expect(html("Precipitation of solutes (p. 14, 15).")).toContain('<span class="pgref">(p. 14, 15)</span>');
  });

  it("shows a definition or key term in green and a warning in red", () => {
    expect(html("النواة ++Nucleus of stone++ بتتكون الأول")).toContain('<span class="def">Nucleus of stone</span>');
    expect(html("خطر %%Rupture of the bladder%% لو الاحتباس كمل")).toContain('<span class="warn">Rupture of the bladder</span>');
  });

  it("leaves plain plus and percent signs alone", () => {
    expect(html("النتيجة 50% من الدرجة")).not.toContain("warn");
    expect(html("a + b")).not.toContain("def");
  });

  it("lays an English-only bullet out left to right, and leaves Arabic bullets alone", () => {
    expect(html("- Upper and Lower urinary tract divisions.")).toContain('<li dir="ltr">');
    expect(html("- ((Nucleus of stone)) هو النواة")).not.toContain('dir="ltr"');
    expect(html("- النواة الأساسية للحصوة")).not.toContain('dir="ltr"');
  });

  it("turns a numbered heading into a stage title with its number picked out", () => {
    const out = html("### 1. Nidus formation");
    expect(out).toContain('<h3><span class="stage-num">1</span> Nidus formation</h3>');
    expect(html("### مراحل تكوين الحصوات")).not.toContain("stage-num");
  });
});

describe("professor's emphasis", () => {
  it("shows !!text!! as the red professor highlight", () => {
    expect(html("Remember: !!ATP is made in the mitochondria!!")).toContain('<mark class="prof">ATP is made in the mitochondria</mark>');
    expect(html("Wow!! Great!!")).not.toContain("prof");
  });

  it("turns stray file marks ⟦text⟧ into the professor highlight instead of showing the brackets", () => {
    const out = html("The ⟦Krebs cycle⟧ runs twice.");
    expect(out).toContain('<mark class="prof">Krebs cycle</mark>');
    expect(out).not.toContain("⟦");
  });

  it("has a professor callout box", () => {
    const out = html("> [!PROF] What the professor stressed\n> - point");
    expect(out).toContain("callout callout-prof");
    expect(out).toContain("🎓 What the professor stressed");
  });
});
