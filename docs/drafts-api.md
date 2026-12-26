# Drafts from outside Arrowsterr

People already write in Claude, ChatGPT, Google Docs, Word and their CMS. This brings that writing into Drafts, so it gets the same brief, brand voice, score, version history and Publish as a draft the Agentic Writer made.

There are three ways in:

1. **Your own AI, through MCP.** The person's AI reads the brand voice and the brief, writes, pushes the draft, scores it and fixes it.
2. **The REST API.** A script or a CMS pushes drafts to `/api/v1/drafts` (see [API.md](API.md)).
3. **Import in the app.** In Drafts, **Add content** takes a file, a Google Doc, a Google Drive folder that syncs every day, or a live page.

## How a draft is stored

An outside draft is a row in `docs`, like any other, tied to a Content Plan piece (`calendar_item_id`). The piece is the keyword's piece, made when needed with status `writing` and `extra.in_writer_at`, so the draft shows in the Drafts grid and the Editorial Calendar.

`supabase/107_drafts_api.sql` adds:

- `docs.source`: `mcp`, `api`, `upload`, `gdoc`, `drive` or `url`. Null for a draft made in the app.
- `docs.external_id`: the caller's own id, unique in a workspace. Pushing again with the same one updates the same draft. The importers set it: `upload:{brand}:{file name}`, `gdoc:{id}`, `drive:{id}` and `url:{address}`.
- `docs.source_url`: where it was read from.
- `draft_syncs`: the Drive folders a brand syncs.

`meta.imported_at` is when it last came in. `meta.source_version` is the source's own version (a Drive file's `modifiedTime`), so an unchanged doc is never read again.

Before an update replaces a draft's text, the old text goes to `doc_versions` (reason = the source), so Version history can bring it back. The newest 50 are kept.

A keyword that already has a draft is refused with that draft's id (409), so nothing is written over by accident.

## The pieces

| File | What it does |
|---|---|
| `src/lib/draftConvert.ts` | Markdown (with front matter), HTML, Google Docs exports and Word files to the editor's document. Pure. |
| `src/lib/draftScore.ts` | The score: house style lint, length against the brief's word target, the brief's H2s and entities, links, headings. Pure. |
| `src/lib/drafts.ts` | The service: list, get, save (upsert), score, publish, brief, brand voice. Fires the `draft.created` and `draft.updated` webhooks. |
| `src/lib/draftImport.ts` | File, Google Doc, page and Drive folder imports, and the daily `draft_sync` job. |
| `src/lib/mcp/draftTools.ts` | The MCP tools. |
| `src/app/api/v1/drafts/` | The REST API. |
| `src/app/api/drafts/import/route.ts` | What **Add content** calls. |
| `src/components/writer/AddContent.tsx` | The **Add content** panel in Drafts. |

## MCP tools

Every tool takes `brand` first, so a brand key only reaches its own brand's drafts. Each call uses 1 task, like every MCP call, except `add_visuals` (30).

| Tool | Does |
|---|---|
| `get_brand_voice` | The sample articles the brand writes like, when it writes from samples. Otherwise its tone, words to use and avoid, reader, writer persona, guidelines, house rules, banned words and a sample. |
| `get_brief` | A piece's brief as Markdown, by draft, piece id or keyword. |
| `list_drafts` | The brand's drafts, newest change first. |
| `get_draft` | One draft as Markdown or HTML, with its meta and a `visuals` field: `none`, `running`, `done` or `failed`, with how many visuals went in and how many notes were left. |
| `create_draft` | Push a new draft in Markdown. `external_id` makes it an upsert. |
| `update_draft` | Replace the text, title or meta. |
| `score_draft` | The score, what's missing and what to fix first. |
| `add_visuals` | Adds screenshots, charts and diagrams to a draft where they help, and a featured image when it has none. Takes `brand` and `draft`. Runs in the background for a few minutes and only fills parts that have no visual yet. The old text is kept in Version history. Uses 30 tasks, and none when visuals are already going in. Refused with "Visuals aren't turned on for this workspace yet." when visuals aren't turned on for the workspace. |
| `publish_draft` | Send to the brand's connected site, as a draft there or live. |

The `write_draft_in_my_voice` prompt chains them: voice, brief, write, push, score, fix until 85 or more.

## Import

- **File**: `.docx`, `.md`, `.html` or `.txt`, up to 8 MB. Uploading the same file name again updates its draft.
- **Google Doc**: read through the workspace's Google Drive app when it's connected, else the public export (the doc must be shared as "anyone with the link").
- **Drive folder**: needs the Google Drive app (Settings → Integrations, Apps for Zippie). It's read through the app's Composio connection (`appGet` in `composio.ts`). Up to 50 Google Docs per folder are read when added, then about once a day by the scheduler (`queueDraftSyncs`). A new doc becomes a draft. A changed doc updates its draft, unless someone edited that draft in Drafts since its last import. Removing a folder stops the sync and keeps its drafts.
- **Page**: any live page. Only its `<article>` or `<main>` is read.

## Plans

Writing, importing and publishing drafts are part of SEO Research. Reading and scoring drafts don't need it. The REST API is on Pro and up, and the MCP server on every plan.
