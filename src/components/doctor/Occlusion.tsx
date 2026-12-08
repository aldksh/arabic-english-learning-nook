import { Check, Eye, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { dueBoxes, getMasks, newBox, putMasks, reviewBox, type MaskBox } from "@/lib/masks";
import type { StudyDoc } from "@/lib/types";

/**
 * Wraps a slide so he can drag a box over a label, hide it, and test himself on it later.
 * The boxes are saved on the phone and spaced like his flashcards, so nothing here needs
 * the internet.
 */
export function Occlusion({ doc, slide, children }: { doc: StudyDoc; slide: number; children: ReactNode }) {
  const { t } = useI18n();
  const [boxes, setBoxes] = useState<MaskBox[]>([]);
  const [editing, setEditing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [open, setOpen] = useState<string[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let live = true;
    setBoxes([]);
    setEditing(false);
    setTesting(false);
    setOpen([]);
    setAsking(null);
    setDraft(null);
    void getMasks(doc.id, slide).then((found) => {
      if (live) setBoxes(found);
    });
    return () => {
      live = false;
    };
  }, [doc.id, slide]);

  const save = (next: MaskBox[]) => {
    setBoxes(next);
    void putMasks(doc.id, slide, next);
  };

  const point = (clientX: number, clientY: number) => {
    const rect = area.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return { x: 0, y: 0 };
    return { x: ((clientX - rect.left) / rect.width) * 100, y: ((clientY - rect.top) / rect.height) * 100 };
  };

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!editing) return;
    e.preventDefault();
    e.stopPropagation();
    const p = point(e.clientX, e.clientY);
    origin.current = p;
    setDraft({ x: p.x, y: p.y, w: 0, h: 0 });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* not every browser allows capture */
    }
  };

  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const from = origin.current;
    if (!editing || !from) return;
    const p = point(e.clientX, e.clientY);
    setDraft({ x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), w: Math.abs(p.x - from.x), h: Math.abs(p.y - from.y) });
  };

  const up = () => {
    const box = draft;
    origin.current = null;
    setDraft(null);
    if (!editing || !box) return;
    if (box.w >= 4 && box.h >= 3) save([...boxes, newBox(box.x, box.y, box.w, box.h)]);
  };

  const answer = (box: MaskBox, knew: boolean) => {
    save(boxes.map((b) => (b.id === box.id ? reviewBox(b, knew) : b)));
    setAsking(null);
    setOpen((ids) => ids.filter((id) => id !== box.id));
  };

  const due = dueBoxes(boxes).length;
  const covered = (box: MaskBox) => !open.includes(box.id);

  return (
    <div>
      <div
        ref={area}
        className="relative"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onTouchStart={(e) => {
          if (editing) e.stopPropagation();
        }}
        onTouchEnd={(e) => {
          if (editing) e.stopPropagation();
        }}
      >
        {children}
        {(boxes.length > 0 || draft) && (
          <div className={`absolute inset-0 ${editing ? "cursor-crosshair" : ""}`}>
            {boxes.map((box) => {
              const revealed = !covered(box);
              return (
                <button
                  key={box.id}
                  type="button"
                  aria-label={t(revealed ? "maskHide" : "maskReveal")}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (editing) {
                      save(boxes.filter((b) => b.id !== box.id));
                      return;
                    }
                    if (!testing) return;
                    setOpen((ids) => (ids.includes(box.id) ? ids : [...ids, box.id]));
                    setAsking(box.id);
                  }}
                  className={`absolute rounded-lg border-2 transition-colors ${
                    editing
                      ? "border-dashed border-gold bg-gold/15"
                      : testing && !revealed
                        ? "border-solid border-night/60 bg-night/95 shadow-card"
                        : testing
                          ? "border-solid border-success bg-success/15"
                          : "pointer-events-none border-dashed border-gold/70 bg-gold/5"
                  }`}
                  style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` }}
                >
                  {editing && (
                    <span className="absolute -end-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-destructive text-destructive-foreground">
                      <X className="size-3" />
                    </span>
                  )}
                </button>
              );
            })}
            {draft && (
              <div
                className="absolute rounded-lg border-2 border-dashed border-gold bg-gold/20"
                style={{ left: `${draft.x}%`, top: `${draft.y}%`, width: `${draft.w}%`, height: `${draft.h}%` }}
              />
            )}
          </div>
        )}
      </div>

      <div className="no-print mt-1.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setEditing((on) => !on);
            setTesting(false);
            setOpen([]);
            setAsking(null);
          }}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[0.7rem] font-bold shadow-card ${
            editing ? "bg-gradient-gold text-gold-foreground" : "bg-card text-primary"
          }`}
        >
          <Eye className="size-3.5" /> {t(editing ? "maskDone" : "maskEdit")}
        </button>
        {boxes.length > 0 && !editing && (
          <button
            type="button"
            onClick={() => {
              setTesting((on) => !on);
              setOpen([]);
              setAsking(null);
            }}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[0.7rem] font-bold shadow-card ${
              testing ? "bg-gradient-primary text-primary-foreground" : "bg-card text-primary"
            }`}
          >
            <Check className="size-3.5" /> {t(testing ? "maskStopTest" : "maskTest")}
            {due > 0 && <span className="rounded-full bg-gold px-1.5 text-[0.65rem] text-gold-foreground">{due}</span>}
          </button>
        )}
        {editing && boxes.length > 0 && (
          <button
            type="button"
            onClick={() => save([])}
            className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1.5 text-[0.7rem] font-bold text-destructive shadow-card"
          >
            <Trash2 className="size-3.5" /> {t("maskClear")}
          </button>
        )}
        <span className="text-[0.65rem] font-semibold text-muted-foreground">
          {editing ? t("maskHint") : testing ? t("maskTestHint") : boxes.length ? `${boxes.length} ${t("maskBoxes")}` : ""}
        </span>
      </div>

      {asking && (
        <div className="mt-1.5 flex items-center gap-1.5 rounded-2xl bg-card p-2 shadow-card">
          <span className="flex-1 text-xs font-bold">{t("maskAsk")}</span>
          <button
            type="button"
            onClick={() => {
              const box = boxes.find((b) => b.id === asking);
              if (box) answer(box, true);
            }}
            className="rounded-full bg-gradient-primary px-3 py-1.5 text-[0.7rem] font-bold text-primary-foreground"
          >
            {t("maskKnew")}
          </button>
          <button
            type="button"
            onClick={() => {
              const box = boxes.find((b) => b.id === asking);
              if (box) answer(box, false);
            }}
            className="rounded-full bg-secondary px-3 py-1.5 text-[0.7rem] font-bold text-secondary-foreground"
          >
            {t("maskAgain")}
          </button>
        </div>
      )}
    </div>
  );
}
