import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

// The rail used to be absolutely positioned inside the app frame, so a long explanation
// carried it off the top of the screen. It has to be pinned to the viewport instead.
describe("side rail stays put while the page scrolls", () => {
  it("pins the rail to the frame's inline-start edge on a tablet", () => {
    const rule = read("../styles.css").match(/@media \(min-width: 768px\) \{\s*\.side-rail \{([^}]*)\}/);
    expect(rule).toBeTruthy();
    const body = rule![1];
    expect(body).toContain("position: fixed");
    expect(body).toContain("inset-inline-start: max(0px, calc(50% - var(--shell-max) / 2))");
    expect(body).toContain("width: 6rem");
  });

  it("puts the class on the rail and leaves the phone bar alone", () => {
    const nav = read("../components/doctor/BottomNav.tsx");
    expect(nav).toMatch(/<nav className="[^"]*\bside-rail\b/);
    // The phone bar is fixed to the bottom edge of the screen; no tablet rule may move it.
    expect(nav).toMatch(/<nav className="[^"]*\bfixed\b[^"]*\bbottom-0\b/);
    expect(nav).not.toContain("md:absolute");
  });
});
