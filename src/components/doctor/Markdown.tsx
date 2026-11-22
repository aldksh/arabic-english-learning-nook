import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { remarkStudy } from "@/lib/study-markdown";

export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-doctor break-words" dir="auto">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkStudy]}
        components={{
          table: ({ node: _node, ...props }) => (
            <div className="table-wrap">
              <table {...props} />
            </div>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
