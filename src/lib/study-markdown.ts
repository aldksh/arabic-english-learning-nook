/**
 * remark plugin that turns the tutor's study markup into styled blocks:
 *  - "> [!KEY] Title" blockquotes become coloured callout boxes (definition, key, example, tip, warning, exam, summary)
 *  - "==text==" becomes a highlighted <mark>
 *  - "!!text!!" (and any stray ⟦text⟧ from the file reader) becomes <mark class="prof"> — the professor's emphasis
 */
type MdNode = { type: string; value?: string; children?: MdNode[]; data?: Record<string, unknown> };

export const CALLOUTS = {
  definition: "📘",
  key: "💡",
  example: "🧪",
  tip: "✅",
  warning: "⚠️",
  exam: "🎯",
  summary: "📌",
  prof: "🎓",
} as const;
export type CalloutKind = keyof typeof CALLOUTS;

const ALIASES: Record<string, CalloutKind> = {
  def: "definition",
  definition: "definition",
  key: "key",
  important: "key",
  note: "key",
  example: "example",
  tip: "tip",
  remember: "tip",
  warning: "warning",
  caution: "warning",
  mistake: "warning",
  exam: "exam",
  summary: "summary",
  prof: "prof",
  professor: "prof",
  doctor: "prof",
};

const MARKER = /^\s*\[!([A-Za-z_]+)\][ \t]*/;
const HIGHLIGHT = /==([^=\n][^\n]*?)==|!!(?=\S)([^!\n]+?)(?<=\S)!!|⟦([^⟧\n]+)⟧/g;

function toCallout(bq: MdNode) {
  const first = bq.children?.[0];
  const lead = first?.type === "paragraph" ? first.children?.[0] : undefined;
  if (!first || !lead || lead.type !== "text" || !lead.value) return;
  const m = MARKER.exec(lead.value);
  if (!m) return;
  const kind = ALIASES[m[1]!.toLowerCase()];
  if (!kind) return;
  lead.value = lead.value.slice(m[0].length);

  // The title is everything on the marker's line; the rest of the paragraph is the body.
  const inline = first.children ?? [];
  const title: MdNode[] = [];
  let rest: MdNode[] = [];
  for (let i = 0; i < inline.length; i++) {
    const n = inline[i]!;
    const nl = n.type === "text" ? (n.value ?? "").indexOf("\n") : n.type === "break" ? 0 : -1;
    if (nl < 0) {
      title.push(n);
      continue;
    }
    if (n.type === "text") {
      const before = n.value!.slice(0, nl);
      const after = n.value!.slice(nl + 1);
      if (before) title.push({ type: "text", value: before });
      rest = [...(after ? [{ type: "text", value: after }] : []), ...inline.slice(i + 1)];
    } else {
      rest = inline.slice(i + 1);
    }
    break;
  }
  const hasTitle = title.some((n) => n.type !== "text" || (n.value ?? "").trim());
  const icon = { type: "text", value: `${CALLOUTS[kind]} ` };
  const head: MdNode = {
    type: "paragraph",
    data: { hProperties: { className: ["callout-title"] } },
    children: [icon, ...(hasTitle ? title : [])],
  };
  const body = bq.children!.slice(1);
  if (rest.length) body.unshift({ ...first, children: rest });
  if (!hasTitle && body[0]?.type === "paragraph") {
    body[0] = { ...body[0], children: [icon, ...(body[0].children ?? [])] };
    bq.children = body;
  } else {
    bq.children = [head, ...body];
  }
  bq.data = { hName: "div", hProperties: { className: ["callout", `callout-${kind}`] } };
}

function splitHighlights(value: string): MdNode[] | null {
  if (!value.includes("==") && !value.includes("!!") && !value.includes("⟦")) return null;
  const out: MdNode[] = [];
  let last = 0;
  HIGHLIGHT.lastIndex = 0;
  for (let m = HIGHLIGHT.exec(value); m; m = HIGHLIGHT.exec(value)) {
    if (m.index > last) out.push({ type: "text", value: value.slice(last, m.index) });
    const prof = m[1] === undefined;
    out.push({
      type: "emphasis",
      data: prof ? { hName: "mark", hProperties: { className: ["prof"] } } : { hName: "mark" },
      children: [{ type: "text", value: (m[1] ?? m[2] ?? m[3])! }],
    });
    last = m.index + m[0].length;
  }
  if (!out.length) return null;
  if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  return out;
}

function walk(node: MdNode) {
  if (node.type === "blockquote") toCallout(node);
  if (!node.children) return;
  const next: MdNode[] = [];
  for (const child of node.children) {
    const parts = child.type === "text" && child.value ? splitHighlights(child.value) : null;
    if (parts) next.push(...parts);
    else {
      walk(child);
      next.push(child);
    }
  }
  node.children = next;
}

export function remarkStudy() {
  return (tree: MdNode) => walk(tree);
}
