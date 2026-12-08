import { ChevronLeft, ChevronRight, ExternalLink, FileText, Loader2, Presentation } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Occlusion } from "./Occlusion";
import type { StudyDoc } from "@/lib/types";

type Slide = { n: number; title: string; lines: string[]; images: string[] };

/** Splits the extracted text back into slides using the [Slide n] markers the reader wrote. */
function slidesFromText(text: string): Slide[] {
  const parts = text.split(/^\s*\[(?:Slide|Page)\s+(\d+)\]\s*$/gim);
  const out: Slide[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const n = Number(parts[i] ?? out.length + 1);
    const body = (parts[i + 1] ?? "").trim();
    if (!body) continue;
    const lines = body
      .split("\n")
      .map((l) => l.replace(/^[-•*]\s*/, "").trim())
      .filter(Boolean);
    const [title = "", ...rest] = lines;
    out.push({ n, title, lines: rest, images: [] });
  }
  if (!out.length && text.trim()) {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    out.push({ n: 1, title: lines[0] ?? "", lines: lines.slice(1), images: [] });
  }
  return out;
}

/** Pulls the pictures that belong to each slide straight out of the .pptx zip. */
async function pptxImages(blob: Blob, slides: Slide[]): Promise<Slide[]> {
  try {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const names = Object.keys(zip.files);
    const out: Slide[] = [];
    for (const slide of slides) {
      const relsName = `ppt/slides/_rels/slide${slide.n}.xml.rels`;
      const images: string[] = [];
      const rels = zip.files[relsName];
      if (rels) {
        const xml = await rels.async("string");
        const targets = Array.from(xml.matchAll(/Target="([^"]*media\/[^"]+)"/g)).map((m) => m[1] ?? "");
        for (const target of targets.slice(0, 3)) {
          const path = target.startsWith("/") ? target.slice(1) : `ppt/${target.replace(/^\.\.\//, "")}`;
          const file = zip.files[path] ?? names.map((n) => zip.files[n]!).find((f) => f.name.endsWith(target.replace(/^\.\.\//, "")));
          if (!file) continue;
          const data = await file.async("blob");
          const mime = /\.(png)$/i.test(file.name) ? "image/png" : /\.(jpe?g)$/i.test(file.name) ? "image/jpeg" : /\.gif$/i.test(file.name) ? "image/gif" : "application/octet-stream";
          if (mime === "application/octet-stream") continue;
          if (data.size < 4000) continue; // skip bullets, logos and other tiny decorations
          images.push(URL.createObjectURL(new Blob([data], { type: mime })));
        }
      }
      out.push({ ...slide, images });
    }
    return out;
  } catch {
    return slides;
  }
}

/** One page of a PDF, drawn with pdf.js on a canvas. */
function PdfPage({ doc, page, zoom }: { doc: StudyDoc; page: number; zoom: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pages, setPages] = useState(0);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let dead = false;
    let task: { cancel: () => void } | null = null;
    (async () => {
      try {
        if (!doc.blob) return;
        const pdfjs = await import("pdfjs-dist");
        const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(await doc.blob.arrayBuffer()) }).promise;
        if (dead) return;
        setPages(pdf.numPages);
        const p = await pdf.getPage(Math.min(page, pdf.numPages));
        if (dead || !canvas.current) return;
        const base = p.getViewport({ scale: 1 });
        const width = canvas.current.parentElement?.clientWidth ?? 340;
        // Fit the whole page on the phone screen: width AND the room left under the
        // header and above the bottom nav, so the page controls stay visible.
        const room = Math.round(window.innerHeight * 0.40);
        const fit = Math.min(width / base.width, room / base.height) * zoom;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = p.getViewport({ scale: fit * dpr });
        const ctx = canvas.current.getContext("2d");
        if (!ctx) return;
        canvas.current.width = Math.floor(viewport.width);
        canvas.current.height = Math.floor(viewport.height);
        canvas.current.style.width = `${Math.round(base.width * fit)}px`;
        canvas.current.style.height = "auto";
        task = p.render({ canvasContext: ctx, viewport } as never) as unknown as { cancel: () => void };
        await (task as unknown as { promise: Promise<void> }).promise;
        if (!dead) setBusy(false);
      } catch {
        if (!dead) {
          setBusy(false);
          setFailed(true);
        }
      }
    })();
    return () => {
      dead = true;
      try {
        task?.cancel();
      } catch {
        /* already finished */
      }
    };
  }, [doc, page, zoom]);

  if (failed) return null;
  return (
    <div className="relative w-full">
      {busy && (
        <div className="absolute inset-0 grid place-items-center">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      )}
      <canvas ref={canvas} className="mx-auto block h-auto w-full rounded-xl bg-white" />
      <span className="pointer-events-none absolute bottom-1 end-2 rounded-full bg-night/70 px-2 py-0.5 text-[0.65rem] font-bold text-night-foreground">
        {page} / {pages || "…"}
      </span>
    </div>
  );
}

/** Slide-by-slide view of the doctor's file: real PDF pages, or slide cards built from the deck. */
export function Slides({ doc }: { doc: StudyDoc }) {
  const { t, dir } = useI18n();
  const [mode, setMode] = useState<"slides" | "text">(doc.blob ? "slides" : "text");
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const isPdf = doc.kind === "pdf";

  useEffect(() => {
    if (isPdf || mode !== "slides" || !doc.blob) return;
    let dead = false;
    setSlides(null);
    (async () => {
      const base = slidesFromText(doc.text);
      const withImages = await pptxImages(doc.blob!, base);
      if (!dead) setSlides(withImages);
    })();
    return () => {
      dead = true;
    };
  }, [doc, isPdf, mode]);

  useEffect(
    () => () => {
      slides?.forEach((s) => s.images.forEach((u) => URL.revokeObjectURL(u)));
    },
    [slides],
  );

  const total = isPdf ? undefined : (slides?.length ?? 0);
  const current = slides?.[index];

  const go = (step: number) => {
    setIndex((i) => {
      const max = (total ?? 9999) - 1;
      return Math.max(0, Math.min(i + step, max));
    });
  };

  const swipe = (dx: number) => {
    if (Math.abs(dx) < 45) return;
    const forward = dir === "rtl" ? dx > 0 : dx < 0;
    go(forward ? 1 : -1);
  };

  const openOriginal = () => {
    if (!doc.blob) return;
    const url = URL.createObjectURL(doc.blob);
    window.open(url, "_blank");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const atEnd = total !== undefined && index >= total - 1;

  return (
    <div>
      <div className="no-print mb-2 flex items-center gap-1.5">
        <div className="flex flex-1 rounded-full border border-border/70 bg-card p-0.5 shadow-card">
          {(["slides", "text"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`flex-1 rounded-full px-2 py-1.5 text-[0.7rem] font-bold transition-colors ${
                mode === m ? "bg-gradient-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              {t(m === "slides" ? "slidesView" : "textView")}
            </button>
          ))}
        </div>
        {doc.blob && (
          <button
            type="button"
            onClick={openOriginal}
            className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1.5 text-[0.7rem] font-bold text-primary shadow-card"
          >
            <ExternalLink className="size-3.5" /> {t("openFile")}
          </button>
        )}
      </div>

      {mode === "text" ? (
        <pre className="max-h-[65vh] overflow-auto whitespace-pre-wrap rounded-3xl bg-card p-4 font-sans text-sm leading-relaxed shadow-card" dir="auto">
          {doc.text}
        </pre>
      ) : (
        <div
          className="select-none"
          onTouchStart={(e) => {
            const t0 = e.touches[0];
            if (t0) start.current = { x: t0.clientX, y: t0.clientY };
          }}
          onTouchEnd={(e) => {
            const s = start.current;
            const t0 = e.changedTouches[0];
            start.current = null;
            if (!s || !t0) return;
            if (Math.abs(t0.clientX - s.x) < Math.abs(t0.clientY - s.y) * 1.2) return;
            swipe(t0.clientX - s.x);
          }}
        >
          {isPdf ? (
            <Occlusion doc={doc} slide={index + 1}>
              <div className="overflow-hidden rounded-2xl bg-card p-1.5 shadow-card">
                <PdfPage doc={doc} page={index + 1} zoom={zoom} />
              </div>
            </Occlusion>
          ) : !slides ? (
            <div className="grid h-56 place-items-center rounded-2xl bg-card shadow-card">
              <Loader2 className="size-6 animate-spin text-primary" />
            </div>
          ) : (
            <Occlusion doc={doc} slide={current?.n ?? index + 1}>
              <SlideCard slide={current} total={slides.length} />
            </Occlusion>
          )}

          <div className="no-print mt-2 flex items-center justify-between gap-2" dir={dir}>
            <button
              type="button"
              onClick={() => go(-1)}
              disabled={index === 0}
              aria-label={t("prevSlide")}
              className="grid size-10 place-items-center rounded-full bg-card text-primary shadow-card disabled:opacity-40"
            >
              <ChevronRight className="size-5 rtl:block ltr:hidden" />
              <ChevronLeft className="size-5 ltr:block rtl:hidden" />
            </button>
            <span className="text-xs font-bold text-muted-foreground">
              {isPdf ? (
                t("pageSwipeHint")
              ) : (
                <span dir="ltr">
                  {index + 1} / {total ?? 0}
                </span>
              )}
            </span>
            <div className="flex items-center gap-1.5">
              {isPdf && (
                <button
                  type="button"
                  onClick={() => setZoom((z) => (z >= 2 ? 1 : Math.min(2, z + 0.5)))}
                  className="rounded-full bg-card px-2.5 py-1.5 text-[0.7rem] font-bold text-primary shadow-card"
                >
                  {zoom === 1 ? t("zoomIn") : `${zoom}×`}
                </button>
              )}
              <button
                type="button"
                onClick={() => go(1)}
                disabled={atEnd}
                aria-label={t("nextSlide")}
                className="grid size-10 place-items-center rounded-full bg-gradient-gold text-gold-foreground shadow-gold disabled:opacity-40"
              >
                <ChevronLeft className="size-5 rtl:block ltr:hidden" />
                <ChevronRight className="size-5 ltr:block rtl:hidden" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** One slide, laid out like a slide: heading at the top, its own points under it. */
function SlideCard({ slide, total }: { slide: Slide | undefined; total: number }) {
  const { t } = useI18n();
  if (!slide) {
    return (
      <div className="grid h-56 place-items-center rounded-2xl bg-card text-sm font-bold text-muted-foreground shadow-card">
        {t("slidesUnavailable")}
      </div>
    );
  }
  const many = slide.lines.length > 7;
  const hasImages = slide.images.length > 0;
  return (
    <article className="relative flex min-h-[38vh] max-h-[52vh] flex-col overflow-hidden rounded-2xl border border-border/60 bg-white shadow-card">
      <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-primary" />
      <div className={`flex flex-1 gap-2 overflow-y-auto p-3.5 ${hasImages ? "flex-col" : ""}`}>
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-[0.95rem] font-bold leading-snug text-[#241a3d]" dir="auto">
            {slide.title || `${t("slideL")} ${slide.n}`}
          </h3>
          <ul className={`mt-2 space-y-1 ${many ? "text-[0.72rem] leading-[1.5]" : "text-[0.8rem] leading-[1.6]"}`} dir="auto">
            {slide.lines.map((line, i) => (
              <li key={i} className="flex gap-1.5 text-[#3b3355]">
                <span className="mt-[0.42em] size-1.5 shrink-0 rounded-full bg-[#7c4dff]" />
                <span className="min-w-0 break-words">{line}</span>
              </li>
            ))}
          </ul>
        </div>
        {hasImages && (
          <div className="mt-auto flex w-full shrink-0 items-center justify-center gap-1.5">
            {slide.images.map((src) => (
              <img key={src} src={src} alt="" className={`w-auto rounded-lg object-contain ${slide.images.length > 1 ? "max-h-32 max-w-[48%]" : "mx-auto max-h-44 max-w-full"}`} />
            ))}
          </div>
        )}
      </div>
      <div className="mt-auto flex items-center justify-between border-t border-border/50 px-3.5 py-1.5 text-[0.65rem] font-bold text-[#7c4dff]">
        <span className="inline-flex items-center gap-1">
          <Presentation className="size-3" /> {t("slideL")} {slide.n}
        </span>
        <span dir="ltr">
          {slide.n} / {total}
        </span>
      </div>
    </article>
  );
}

/** The المحتوى tab: the file itself as slides, with the extracted text one tap away. */
export function ContentView({ doc }: { doc: StudyDoc }) {
  const { t } = useI18n();
  const canSlides = !!doc.blob && (doc.kind === "pdf" || doc.kind === "ppt" || /\[(Slide|Page)\s+\d+\]/i.test(doc.text));
  if (!canSlides) {
    return (
      <div>
        <p className="mb-2 flex items-center gap-1.5 text-[0.7rem] font-bold text-muted-foreground">
          <FileText className="size-3.5" /> {t("textOnlyNotice")}
        </p>
        <pre className="max-h-[65vh] overflow-auto whitespace-pre-wrap rounded-3xl bg-card p-4 font-sans text-sm leading-relaxed shadow-card" dir="auto">
          {doc.text}
        </pre>
      </div>
    );
  }
  return <Slides doc={doc} />;
}
