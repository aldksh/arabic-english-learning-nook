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
