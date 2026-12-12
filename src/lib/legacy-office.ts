/**
 * Old binary Office files: .ppt (PowerPoint 97-2003) and .doc (Word 97-2003).
 *
 * They are OLE compound files: a little filesystem inside one file. PowerPoint keeps the words
 * in "TextCharsAtom"/"TextBytesAtom" records inside the "PowerPoint Document" stream; Word keeps
 * them in the "WordDocument" stream, sliced by a piece table in the table stream. Both are read
 * here with no library, because the browser has none that opens these formats.
 */
const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

type Entry = { name: string; type: number; start: number; size: number };

export class CompoundFile {
  private bytes: Uint8Array;
  private view: DataView;
  private sectorSize = 512;
  private miniSize = 64;
  private miniCutoff = 4096;
  private fat: number[] = [];
  private miniFat: number[] = [];
  private entries: Entry[] = [];
  private miniStream: Uint8Array | null = null;

  constructor(buffer: ArrayBuffer) {
    this.bytes = new Uint8Array(buffer);
    this.view = new DataView(buffer);
    for (let i = 0; i < 8; i += 1) {
      if (this.bytes[i] !== SIGNATURE[i]) throw new Error("not-cfb");
    }
    this.sectorSize = 1 << this.view.getUint16(0x1e, true);
    this.miniSize = 1 << this.view.getUint16(0x20, true);
    this.miniCutoff = this.view.getUint32(0x38, true) || 4096;
    this.readFat();
    this.readDirectory();
  }

  private sector(n: number): Uint8Array {
    const at = (n + 1) * this.sectorSize;
    return this.bytes.subarray(at, at + this.sectorSize);
  }

  private readFat() {
    const perSector = this.sectorSize / 4;
    const fatSectors: number[] = [];
    for (let i = 0; i < 109; i += 1) {
      const id = this.view.getUint32(0x4c + i * 4, true);
      if (id === 0xffffffff) break;
      fatSectors.push(id);
    }
    // A large file keeps the rest of the list in DIFAT sectors; follow them when present.
    let difat = this.view.getUint32(0x44, true);
    for (let guard = 0; difat !== 0xffffffff && difat !== 0xfffffffe && guard < 1000; guard += 1) {
      const s = this.sector(difat);
      const v = new DataView(s.buffer, s.byteOffset, s.byteLength);
      for (let i = 0; i < perSector - 1; i += 1) {
        const id = v.getUint32(i * 4, true);
        if (id !== 0xffffffff) fatSectors.push(id);
      }
      difat = v.getUint32((perSector - 1) * 4, true);
    }
    for (const fs of fatSectors) {
      const s = this.sector(fs);
      const v = new DataView(s.buffer, s.byteOffset, s.byteLength);
      for (let i = 0; i < perSector; i += 1) this.fat.push(v.getUint32(i * 4, true));
    }
  }

  private chain(start: number, table: number[]): number[] {
    const out: number[] = [];
    let id = start;
    for (let guard = 0; guard < 1_000_000; guard += 1) {
      if (id >= table.length || id === 0xfffffffe || id === 0xffffffff) break;
      out.push(id);
      id = table[id]!;
    }
    return out;
  }

  private readDirectory() {
    const first = this.view.getUint32(0x30, true);
    const dirBytes = this.chain(first, this.fat).map((s) => this.sector(s));
    const size = dirBytes.reduce((n, s) => n + s.length, 0);
    const all = new Uint8Array(size);
    let at = 0;
    for (const s of dirBytes) {
      all.set(s, at);
      at += s.length;
    }
    const v = new DataView(all.buffer);
    for (let off = 0; off + 128 <= all.length; off += 128) {
      const nameLen = v.getUint16(off + 0x40, true);
      const type = all[off + 0x42]!;
      if (type !== 1 && type !== 2 && type !== 5) continue;
      let name = "";
      for (let i = 0; i < Math.max(0, nameLen - 2); i += 2) name += String.fromCharCode(v.getUint16(off + i, true));
      this.entries.push({
        name,
        type,
        start: v.getUint32(off + 0x74, true),
        size: v.getUint32(off + 0x78, true),
      });
    }
    const root = this.entries.find((e) => e.type === 5);
    if (root && root.start !== 0xfffffffe) {
      this.miniStream = this.readBig(root.start, root.size);
      const miniFirst = this.view.getUint32(0x3c, true);
      const miniBytes = this.chain(miniFirst, this.fat).map((s) => this.sector(s));
      const flat = new Uint8Array(miniBytes.reduce((n, s) => n + s.length, 0));
      let at = 0;
      for (const s of miniBytes) {
        flat.set(s, at);
        at += s.length;
      }
      const mv = new DataView(flat.buffer);
      for (let i = 0; i + 4 <= flat.length; i += 4) this.miniFat.push(mv.getUint32(i, true));
    }
  }

  private readBig(start: number, size: number): Uint8Array {
    const parts = this.chain(start, this.fat).map((s) => this.sector(s));
    const out = new Uint8Array(size || parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      if (at >= out.length) break;
      out.set(p.subarray(0, Math.min(p.length, out.length - at)), at);
      at += p.length;
    }
    return out;
  }

  /** One stream by name, or null when the file has no such stream. */
  stream(name: string): Uint8Array | null {
    const e = this.entries.find((x) => x.type === 2 && x.name.toLowerCase() === name.toLowerCase());
    if (!e) return null;
    if (e.size < this.miniCutoff && this.miniStream) {
      const out = new Uint8Array(e.size);
      let at = 0;
      let id = e.start;
      for (let guard = 0; guard < 100000 && at < e.size; guard += 1) {
        if (id >= this.miniFat.length || id === 0xfffffffe || id === 0xffffffff) break;
        const from = id * this.miniSize;
        out.set(this.miniStream.subarray(from, from + Math.min(this.miniSize, e.size - at)), at);
        at += this.miniSize;
        id = this.miniFat[id]!;
      }
      return out;
    }
    return this.readBig(e.start, e.size);
  }
}

/** PowerPoint keeps its own bookkeeping strings and the design template's placeholders in text
 *  records too; neither is lecture content, so both are dropped. */
const INTERNAL = [
  /^_*PPT\d+$/i,
  /^OfficeTheme$/i,
  /^DefaultDesign$/i,
  /^\*+$/,
  /^Click to edit/i,
  /^(First|Second|Third|Fourth|Fifth) level$/i,
  /^These are the notes for page \d+$/i,
];

/** "D e f a u l t" and "___PPT10" are stored a character at a time; glue them back before judging. */
function squeeze(line: string): string {
  const tokens = line.trim().split(/\s+/);
  const single = tokens.filter((t) => t.length === 1).length;
  return tokens.length > 3 && single / tokens.length > 0.6 ? tokens.join("") : line.trim();
}

function cleanSlideText(raw: string): string {
  return raw
    .split(/[\r\n]+/)
    .map((line) => {
      const t = line.trim();
      // Some records store a word one character at a time ("T i t l e"); put those back together.
      return /^(?:\S\s)+\S$/.test(t) ? t.replace(/\s+/g, "") : t;
    })
    .filter((line) => line && !INTERNAL.some((re) => re.test(line)))
    .join("\n");
}

const cp1252 = (b: number) => (b >= 0x80 && b <= 0x9f ? " " : String.fromCharCode(b));

function tidy(s: string): string {
  return s
    .replace(/\r/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Word 97-2003: the piece table says which stretches of the WordDocument stream are text. */
export function docText(cfb: CompoundFile): string {
  const word = cfb.stream("WordDocument");
  if (!word) return "";
  const dv = new DataView(word.buffer, word.byteOffset, word.byteLength);
  const flags = dv.getUint16(0x0a, true);
  const table = cfb.stream((flags & 0x0200) !== 0 ? "1Table" : "0Table") ?? cfb.stream("1Table") ?? cfb.stream("0Table");
  if (!table) return "";
  const tv = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const fcClx = tv.getUint32(0x01a2, true);
  const lcbClx = tv.getUint32(0x01a6, true);
  if (!lcbClx || fcClx + lcbClx > table.length) {
    // Word 6/95 has no piece table: the text is one run of bytes between fcMin and fcMac.
    const fcMin = dv.getUint32(0x18, true);
    const fcMac = Math.min(dv.getUint32(0x1c, true), word.length);
    if (fcMac > fcMin) {
      let s = "";
      for (let i = fcMin; i < fcMac; i += 1) s += cp1252(word[i]!);
      const out = tidy(s);
      if (out) return out;
    }
    return rescueUtf16(word);
  }
  let at = fcClx;
  // Skip the property blocks in front of the piece table.
  while (at < fcClx + lcbClx && table[at] === 0x01) {
    const cb = tv.getUint16(at + 1, true);
    at += 3 + cb;
  }
  if (table[at] !== 0x02) return "";
  const lcb = tv.getUint32(at + 1, true);
  const plc = at + 5;
  const pieces = Math.floor((lcb - 4) / 12);
  const out: string[] = [];
  for (let i = 0; i < pieces; i += 1) {
    const cpStart = tv.getUint32(plc + i * 4, true);
    const cpEnd = tv.getUint32(plc + (i + 1) * 4, true);
    const pcd = plc + (pieces + 1) * 4 + i * 8;
    const fcRaw = tv.getUint32(pcd + 2, true);
    const compressed = (fcRaw & 0x40000000) !== 0;
    const fc = compressed ? (fcRaw & 0x3fffffff) / 2 : fcRaw & 0x3fffffff;
    const len = cpEnd - cpStart;
    if (len <= 0 || fc >= word.length) continue;
    if (compressed) {
      let s = "";
      for (let k = 0; k < len && fc + k < word.length; k += 1) s += cp1252(word[fc + k]!);
      out.push(s);
    } else {
      const end = Math.min(word.length, fc + len * 2);
      out.push(new TextDecoder("utf-16le").decode(word.subarray(fc, end)));
    }
  }
  return tidy(out.join(""));
}

const PPT_TEXT_CHARS = 0x0fa0;
const PPT_TEXT_BYTES = 0x0fa8;
const PPT_CSTRING = 0x0fba;

/** PowerPoint 97-2003: walk the record tree and keep every text record, in document order. */
export function pptText(cfb: CompoundFile): string {
  const stream = cfb.stream("PowerPoint Document");
  if (!stream) return "";
  const out: string[] = [];
  const walk = (from: number, to: number, depth: number) => {
    let at = from;
    while (at + 8 <= to && depth < 32) {
      const ver = stream[at]! | (stream[at + 1]! << 8);
      const type = stream[at + 2]! | (stream[at + 3]! << 8);
      const len = (stream[at + 4]! | (stream[at + 5]! << 8) | (stream[at + 6]! << 16) | (stream[at + 7]! << 24)) >>> 0;
      const body = at + 8;
      const end = Math.min(to, body + len);
      if (len > to - body) return;
      const container = (ver & 0x000f) === 0x0f;
      if (container) {
        walk(body, end, depth + 1);
      } else if (type === PPT_TEXT_CHARS) {
        out.push(new TextDecoder("utf-16le").decode(stream.subarray(body, end)));
      } else if (type === PPT_TEXT_BYTES || type === PPT_CSTRING) {
        let s = "";
        for (let k = body; k < end; k += 1) s += cp1252(stream[k]!);
        out.push(s);
      }
      at = body + len;
      if (len === 0) at = body;
    }
  };
  walk(0, stream.length, 0);
  return tidy(out.map(cleanSlideText).join("\n")).split("\n").map(squeeze).filter((l) => l && !INTERNAL.some((re) => re.test(l))).join("\n");
}

/** Text of an old binary Office file, by extension. Throws "empty" when nothing readable is found. */
/** Last resort: long runs of Arabic/Latin text stored as UTF-16, in the order they appear. */
function rescueUtf16(bytes: Uint8Array): string {
  const keep = (c: number) => (c >= 0x20 && c <= 0x7e) || (c >= 0x0600 && c <= 0x06ff) || c === 0x0a || c === 0x0d || c === 0x09;
  const runs: string[] = [];
  let cur: string[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const c = bytes[i]! | (bytes[i + 1]! << 8);
    if (keep(c)) cur.push(String.fromCharCode(c));
    else {
      if (cur.length >= 8) runs.push(cur.join(""));
      cur = [];
    }
  }
  if (cur.length >= 8) runs.push(cur.join(""));
  return tidy(runs.join("\n"));
}

export function legacyOfficeText(buffer: ArrayBuffer, ext: "doc" | "ppt"): string {
  const cfb = new CompoundFile(buffer);
  const text = ext === "doc" ? docText(cfb) : pptText(cfb);
  if (!text) throw new Error("empty");
  return text;
}
