import { FileText, Printer } from "lucide-react";
import type { ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { downloadWord, printHtml, questionsHtml } from "@/lib/export";
import { useI18n } from "@/lib/i18n";
import type { Question } from "@/lib/types";

/** Print or download a question set, with or without the answers. */
export function PrintMenu({
  title,
  questions,
  trigger,
  children,
}: {
  title: string;
  questions: Question[];
  trigger: ReactNode;
  children?: ReactNode;
}) {
  const { t, dir } = useI18n();
  const labels = { name: t("printName"), score: t("printScore"), answer: t("answer") };
  const html = (withAnswers: boolean) => questionsHtml(title, questions, withAnswers, dir, labels);
  const suffix = (withAnswers: boolean) => (withAnswers ? ` - ${t("answersSuffix")}` : "");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuItem onClick={() => printHtml(html(true))}>
          <Printer /> {t("printWithAnswers")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => printHtml(html(false))}>
          <Printer /> {t("printNoAnswers")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => downloadWord(title + suffix(true), html(true))}>
          <FileText /> {t("wordWithAnswers")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => downloadWord(title, html(false))}>
          <FileText /> {t("wordNoAnswers")}
        </DropdownMenuItem>
        {children && <DropdownMenuSeparator />}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
