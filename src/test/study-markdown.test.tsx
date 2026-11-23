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
