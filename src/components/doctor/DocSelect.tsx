import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import type { StudyDoc } from "@/lib/types";
import { FileIcon } from "./FileIcon";

export function DocSelect({
  docs,
  value,
  onChange,
  placeholder,
}: {
  docs: StudyDoc[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
}) {
  const { lang, dir } = useI18n();
  return (
    <Select value={value} onValueChange={onChange} dir={dir}>
      <SelectTrigger className="h-auto min-h-14 w-full min-w-0 gap-2 whitespace-normal rounded-2xl border-border bg-chip px-3 py-3 text-start font-normal [&>span]:min-w-0 [&>span]:flex-1 [&>span]:line-clamp-none [&>svg]:shrink-0">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-2rem)]">
        {docs.map((d) => (
          <SelectItem key={d.id} value={d.id} className="py-3 ps-3 pe-8 text-sm [&>span:last-child]:min-w-0 [&>span:last-child]:flex-1 [&>span:first-child]:start-auto [&>span:first-child]:end-2">
            <span className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2" dir={dir}>
              <span className="shrink-0"><FileIcon kind={d.kind} size="sm" /></span>
              <span
                className={`min-w-0 whitespace-normal [overflow-wrap:anywhere] ${lang === "ar" ? "text-right" : "text-left"}`}
                dir="auto"
              >
                {d.name}
              </span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
