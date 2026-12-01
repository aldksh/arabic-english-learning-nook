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
  const { lang } = useI18n();
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-14 w-full rounded-2xl border-border bg-chip px-3 text-start font-bold">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {docs.map((d) => (
          <SelectItem key={d.id} value={d.id}>
            <span className="flex min-w-0 items-center gap-2">
              <FileIcon kind={d.kind} size="sm" />
              <span
                className={`min-w-0 whitespace-normal break-words ${lang === "ar" ? "text-right" : "text-left"}`}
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
