/**
 * remark plugin that turns the tutor's study markup into styled blocks:
 *  - "> [!KEY] Title" blockquotes become coloured callout boxes (definition, key, example, tip, warning, exam, summary)
 *  - "==text==" becomes a highlighted <mark>
 *  - "!!text!!" (and any stray ⟦text⟧ from the file reader) becomes <mark class="prof"> — the professor's emphasis
 *  - "((Core / Nucleus of stone))" becomes the English term: blue bold inside its own parentheses
 *  - "++text++" becomes a definition or key term (green), "%%text%%" a warning or danger sign (red)
 *  - "(ص 14، 15)" / "(p. 14)" becomes a quiet page reference
 *  - "### 1. Nidus formation" becomes a stage heading with the number picked out
 */
type MdNode = { type: string; value?: string; children?: MdNode[]; data?: Record<string, unknown>; depth?: number };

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
/** Everything the tutor writes inline that gets its own styling. Order matters: a term is matched before a page reference. */
const INLINE = /==([^=\n][^\n]*?)==|!!(?=\S)([^!\n]+?)(?<=\S)!!|⟦([^⟧\n]+)⟧|\(\(([^()\n]{1,200})\)\)|\+\+([^+\n]{1,200})\+\+|%%([^%\n]{1,200})%%|(\((?:ص|ص\.|p\.|pp\.)\s*[0-9٠-٩][^()\n]{0,24}\))/g;
const MAYBE_INLINE = /==|!!|⟦|\(\(|\+\+|%%|\((?:ص|p\.|pp\.)/;
/** "### 1. Nidus formation" — the number in front of a stage title. */
const STAGE = /^(\d{1,2})\s*[.):-]\s+/;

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

function span(className: string, text: string): MdNode {
  return { type: "emphasis", data: { hName: "span", hProperties: { className: [className] } }, children: [{ type: "text", value: text }] };
}

function splitInline(value: string): MdNode[] | null {
  if (!MAYBE_INLINE.test(value)) return null;
  const out: MdNode[] = [];
  let last = 0;
  INLINE.lastIndex = 0;
  for (let m = INLINE.exec(value); m; m = INLINE.exec(value)) {
    if (m.index > last) out.push({ type: "text", value: value.slice(last, m.index) });
    if (m[4] !== undefined) out.push(span("en-term", `(${m[4]})`));
    else if (m[5] !== undefined) out.push(span("def", m[5]));
    else if (m[6] !== undefined) out.push(span("warn", m[6]));
    else if (m[7] !== undefined) out.push(span("pgref", m[7]));
    else {
      const prof = m[1] === undefined;
      out.push({
        type: "emphasis",
        data: prof ? { hName: "mark", hProperties: { className: ["prof"] } } : { hName: "mark" },
        children: [{ type: "text", value: (m[1] ?? m[2] ?? m[3])! }],
      });
    }
    last = m.index + m[0].length;
  }
  if (!out.length) return null;
  if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  return out;
}

/** The direction of the first letter in a block: an English-only bullet should read left to right. */
const FIRST_STRONG = /[A-Za-z\u0600-\u06FF]/;

function plainText(node: MdNode): string {
  if (node.value) return node.value;
  return (node.children ?? []).map(plainText).join(" ");
}

function blockDir(node: MdNode) {
  if (node.type !== "listItem") return;
  // English terms written ((…)) are inline; they must not decide the direction of the bullet.
  const hit = FIRST_STRONG.exec(plainText(node).replace(/\(\([^()]*\)\)/g, " "));
  if (!hit || !/[A-Za-z]/.test(hit[0])) return;
  const props = (node.data?.["hProperties"] as Record<string, unknown> | undefined) ?? {};
  node.data = { ...node.data, hProperties: { ...props, dir: "ltr" } };
}

/** Picks the number out of a stage heading so it can be coloured on its own. */
function markStage(node: MdNode) {
  if (node.type !== "heading" || node.depth !== 3) return;
  const first = node.children?.[0];
  if (!first || first.type !== "text" || !first.value) return;
  const m = STAGE.exec(first.value);
  if (!m) return;
  const rest = first.value.slice(m[0].length);
  node.children = [
    span("stage-num", m[1]!),
    ...(rest ? [{ type: "text" as const, value: ` ${rest}` }] : []),
    ...(node.children ?? []).slice(1),
  ];
}

function walk(node: MdNode) {
  if (node.type === "blockquote") toCallout(node);
  if (node.type === "heading") markStage(node);
  blockDir(node);
  if (!node.children) return;
  const next: MdNode[] = [];
  for (const child of node.children) {
    const parts = child.type === "text" && child.value ? splitInline(child.value) : null;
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
