<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules (The Doctor)
- No backend and no accounts: all study data lives in the browser's IndexedDB (`src/lib/db.ts`), so each device keeps its own private library.
- AI calls go straight from the browser to the Gemini API with the student's own key kept in localStorage (`src/lib/gemini.ts`); the original app worked this way and the user confirmed it.
- File text is extracted on-device (`src/lib/extract.ts`), with heavy parsers loaded via dynamic import so SSR never evaluates them; scanned PDFs and images fall back to Gemini OCR.
- All UI strings come from `src/lib/i18n-dict.ts` (English + Arabic, RTL); add every new string in both languages.
- Pages share `PageHeader` (night-sky header) + `Panel` (light rounded content sheet) from `src/components/doctor/`.
- AI explanations follow `STUDY_FORMAT` in `src/lib/gemini.ts` (`> [!TAG]` callouts, `==highlight==`), rendered by the `remarkStudy` plugin in `src/lib/study-markdown.ts`; change both together so the markup always becomes styled boxes.
- File-grounded chat lives in `AskFiles`, validates citations against supplied chunks, and persists scoped history in IndexedDB so answers never expose invented file sources.
- Home-screen installation is manifest-only through `InstallApp`; do not register an app-shell service worker unless offline use is explicitly requested, to keep previews fresh.
- Exam drafts are keyed by question set; completed result IDs include the draft start timestamp so retakes preserve previous results.
- Question generation validates per-type quotas and repairs omissions before saving; essay and short-answer questions use free-text controls across practice and exam views so selected written types cannot silently become multiple choice.
- Shared typography is controlled by global size and weight tokens; file selectors use trigger-constrained widths and direction-aware wrapping so both languages remain readable without per-page overrides.
- Library renames preserve document IDs and contents; update linked name metadata atomically in IndexedDB while preserving custom titles, so saved references remain consistent.
