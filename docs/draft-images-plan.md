# Draft images: the full plan

How the writing agent should handle images in every draft, from the outline to the published post. It builds on `docs/agentic-writing.md` (section 5, Branded images) and replaces nothing there that works.

The trigger: the Momos draft "12 Best Ai Customer Support Pricing for Multi-Location Brands" (draft `d7e4e606`) came out with 4,153 words, 12 featured vendors and zero images. The Checks panel only said "No images" as an info line, so nobody was told that 12 screenshots and the charts never happened.

## 1. How images work today

### 1.1 The steps

| Step | Where | What happens |
|---|---|---|
| Outline | `briefPrompt` in `src/lib/writerBrief.ts` | Claude plans images: a screenshot under every featured example, plus 3 to 8 others (chart, steps, comparison, checklist, anatomy). Each has a placement (an exact H2, or "intro"), what it shows and alt text. |
| Example shots | `withExampleShots` in `writerBrief.ts` | Adds a screenshot for any featured example that has none, under the H2 whose text contains the example's name. |
| Clean | `cleanBrief` in `writerBrief.ts` | Drops a screenshot with no URL and a chart with no numbers or sources. Keeps at most 30. |
| Draft step 7 | `draftImages` in `src/lib/writerImagesServer.ts` | Builds the task list (`imageTasks`): the featured image as n 0, then each brief image in order, at most 32. One Claude call writes a spec for every drawn image (`specPrompt`). Each spec is checked (`cleanSpec`, `unsupportedNumbers`). Each screenshot URL is vetted (`vetPage`: public address, robots.txt). A row per image goes into `writer_images` with status `queued`. |
| Worker | `images()` in `scripts/worker.mjs` | One image worker by default (`IMAGERS=1`). It leases a row, opens the page at 1440 by 900, accepts cookie prompts, hides banners and chat bubbles, checks for bot walls, and takes a JPEG. It puts the shot in the browser frame page and pictures the frame. Drawn images are pictured from their HTML page. 20 seconds a page. |
| Save | `/api/writer/image-done` → `saveImage` | Saves the file to the `doc-images` bucket at `<workspace>/<draft>/<version>/<n>.jpg` or `.png` and marks the row `done`. |
| Wait | `imagesResult` in `src/lib/writerImages.ts` | The draft job checks back until every row is done or failed, for up to 10 minutes (`WAIT_MS`). After that, open rows count as missing. |
| Build | `buildDoc` in `src/lib/writerDraft.ts` | For each section, images whose placement equals the section's H2 go after its first paragraph. Missing images become notes ("Add screenshot: ..."). The featured image goes into the doc's meta. |
| Publish | `src/lib/cms.ts`, `src/lib/wpConvert.ts` | Images are uploaded to the site's media library once each by file name, and the post points there. |

### 1.2 What goes wrong

Each problem below was found in the code. Together they explain the Momos draft.

1. **Placement only matches H2 text.** `buildDoc` places an image only when `placement` equals a section's H2. The Momos draft lists its vendors under H3s ("Intercom Fin", "Zendesk AI") inside one H2. `withExampleShots` looks for an H2 that contains the vendor's name, finds none, and adds no screenshot.
2. **Images that match nothing disappear.** When the flow pass, the style fix or the score round renames an H2, the image's placement no longer matches. The image was made and paid for, but `buildDoc` never puts it anywhere and writes no note.
3. **No warning when a draft has no images.** The Checks panel (`ArticleReview.tsx`, line 111) shows "No images" as info, with no warning. The featured image lives only in the meta, so the editor never shows it and the count says zero even when it exists.
4. **Only one writing path makes images.** Write draft in the Calendar runs the image step. The Library grid's section-by-section writing, Zippie's `refresh_page`, MCP `create_draft` and Google Doc or URL imports never do. The Momos draft has `source: null` and repeated sections ("Quick Overview" as both H3 and H2), which suggests it came through the grid.
5. **The screenshot is usually the homepage.** The brief asks for "its homepage or the exact page the article talks about", and Claude mostly picks the homepage. A pricing article needs the pricing page.
6. **No scrolling to the part that matters.** `docs/agentic-writing.md` says the worker scrolls to the part the outline names. The worker has no code for it: every shot is the top 900 pixels.
7. **Alt text is generic.** Example shots get `Screenshot of {name}`. Captions exist in the types (`PlacedImage.caption`) and are never filled in.
8. **Slow on long lists.** One worker at about 20 to 30 seconds per image means a 12-vendor list with 6 drawn images takes 8 to 10 minutes. That is right at the 10-minute cutoff, so late images turn into notes.
9. **No way to fix one image.** A failed shot leaves a note. The person can only upload a file by hand. There is no Retake, Change page or Redraw.
10. **Files are larger than they need to be.** The doc says WebP. The code saves JPEG and PNG at 1600 pixels with one size only.
11. **The doc and the code disagree** on WebP and on scrolling. This plan fixes both and updates the doc.

## 2. What we want

- Every draft from any writing path gets its images, or a clear note for each one it couldn't make.
- Every featured example gets one screenshot of the right page, under its own heading, whatever the heading level.
- No image is ever lost. Anything that can't be placed shows up where a person will see it.
- A person can retake, change, redraw, replace or remove any image from the editor in one click.
- The Checks panel warns when images are missing and counts the featured image.
- A 12-item list finishes its images in about 4 minutes.
- Published images have real alt text, a caption with the source, a clean file name and a WebP file at two sizes.

## 3. The design

### 3.1 Placement by anchor

Each brief image gets an `anchor`, a stable reference to where it goes, kept next to the old `placement` text.

```ts
type ImageAnchor =
  | { at: "intro" }
  | { at: "section"; key: string }          // the section's key in the brief, kept through renames
  | { at: "example"; name: string }         // a featured example, wherever its heading ends up
  | { at: "after"; text: string };          // after the first paragraph that mentions this text
```

`BriefImage` gains `anchor?: ImageAnchor`. Old briefs without one fall back to `placement` exactly as today.

A new pure function, `placeImages(doc, images)` in `src/lib/writerImages.ts`, runs on the finished editor document. It looks for a spot in this order:

1. An `example` anchor goes after the first paragraph under the heading (H2, H3 or H4) whose text contains the example's name. Longest name first, so "HubSpot CRM" beats "HubSpot".
2. A `section` anchor goes after the first paragraph of the section that still has that key. Renames don't matter.
3. An `after` anchor goes after the first paragraph that mentions the text.
4. Then the old `placement` text, matched against every heading level.
5. Anything still unplaced goes into a single "Images to place" note at the end of the article, listing each image with a button to place it. The draft's review notes count it too.

`buildDoc` calls `placeImages` once at the end, instead of matching per section. Two images never sit back to back: the second moves after the next paragraph.

**Example shots for H3 lists.** `withExampleShots` gets the outline's H3s as well (`h2s` becomes `headings: { level, text }[]`). It adds the screenshot with `anchor: { at: "example", name }` whether the example sits under an H2 or an H3. One screenshot per example, deduped by URL.

### 3.2 The right page for each screenshot

The outline picks a `shotUrl` for each example from the article's intent. The brief prompt states the rules, and `cleanBrief` checks them:

| The article is about | The screenshot shows |
|---|---|
| Pricing, cost, plans | The pricing page |
| A feature or use case | The page for that feature |
| Examples of something (blogs, landing pages, emails) | The exact example page |
| Reviews, alternatives, best tools | The homepage |

When the outline names no exact page, a new step, `findShotPage` in `src/lib/writerImagesServer.ts`, finds one before the task is queued:

1. Read the example's homepage links (the research reader already fetches pages).
2. Pick the link whose path or text matches the intent: `/pricing`, `/plans`, "Pricing" for pricing articles, the feature name for feature articles.
3. Vet it with `vetPage` (public address, robots.txt). Fall back to the homepage when nothing matches or the page fails.

The chosen URL is saved on the image row, so the person sees which page was used.

### 3.3 Focus: the part of the page that matters

Each screenshot task can carry a `focus`:

```ts
type ShotFocus = { text?: string; selector?: string; mode: "top" | "element" | "fullpage-crop" };
```

- `top` (default): today's 1440 by 900 view.
- `element`: the worker finds the first visible element containing `text` (like "Fin" on Intercom's pricing page, or the price table), scrolls it into view with 80 pixels above it, and clips the shot to it plus a margin, at most 1440 by 1600.
- `fullpage-crop`: a full-page shot cut to the band around the match. Used when the element is taller than one screen.

The outline fills in `focus.text` from the fact the section cites ("$0.99 per outcome"). The worker falls back to `top` when the text isn't found, and records that on the row (`focus_found: false`).

This makes the code do what `docs/agentic-writing.md` already promises.

### 3.4 Checking each screenshot

Today the worker refuses bot walls (by page text) and blank pages (by pixel spread). New checks run in the worker after the shot, each with a clear reason in `writer_images.error`:

| Check | How | Then |
|---|---|---|
| Login wall | A visible password field, or the page went to a path with login, signin or auth | Fail, final. Note: "This page needs a login." |
| Soft 404 | The title or H1 has "not found" or "404" | Retry once on the homepage |
| Wrong site | The page's text and title don't contain the example's name or domain | Retry once on the homepage |
| Overlay left | A fixed element still covers over 30% of the view after hiding | Hide it and shoot again once, then keep the shot and flag it |
| Bot wall | Today's text check | Fail, final |
| Blank | Today's pixel check | Fail, final |

A retry on the homepage keeps the same row and n, so the file path stays the same.

### 3.5 Alt text and captions

- **Screenshots**: after the shot, the worker sends back the page title and the focus text it found. The app writes the alt text with no extra Claude call: `{Name}'s {page kind} page{, showing {focus text}}`. Example: "Intercom's pricing page, showing Fin at $0.99 per outcome."
- **Drawn images**: the spec call also returns `alt` (one plain sentence of what the image shows, with its numbers) and `caption`.
- **Captions**: screenshots get "Source: {host}{path}, captured {date}". Charts get "Source: {spec.source}". The caption goes into the image node's `title` today, and into a `<figcaption>` on publish (`wpConvert.ts` already reads `figcaption`).
- `cleanSpec` rejects alt text over 160 characters and alt text that starts with "Image of" or "Picture of".

### 3.6 The featured image

- The editor shows the featured image in a card above the H1, with Change, Redraw and Remove. The doc meta stays the source of truth (`meta.image`).
- The Checks panel counts it as its own line: "Featured image: ready", or a warning when missing.
- Publish keeps setting it as the post's featured image.

### 3.7 Every writing path gets images

One server function, `planDocImages(db, { workspaceId, docId, draftId? })`, plans images from the document itself instead of from a brief:

1. Read the doc's headings and paragraphs.
2. Find featured examples: headings that open with "{Name} is a...", or headings that name a brand with a link in the first paragraph. When a brief exists, use its `examples`.
3. Plan one screenshot per example (3.2 and 3.3), plus up to 6 drawn images from one Claude call that reads the article (the same `specPrompt` with a planning part added).
4. Queue rows in `writer_images` with `doc_id` set (a new column; `draft_id` becomes nullable).
5. When the rows finish, `placeImages` puts them into the latest copy of the doc with `replacePart`, the same way grid edits save.

Where it runs:

| Path | When |
|---|---|
| Write draft (Calendar) | As today, step 7, now with anchors and focus |
| Library grid | After the last section is written, and from the new **Add images** button |
| Zippie `refresh_page` | After the refresh, for sections that changed and have no image |
| MCP `create_draft` and `update_draft` | Only when the caller passes `images: true`. A new MCP tool, `add_images`, runs it on any draft |
| Google Doc, Drive and URL imports | Remote images in the import are copied into `doc-images` (3.10). New ones only from **Add images** |
| Any existing draft | The **Add images** button in the editor toolbar and in the Checks panel's image line |

**Add images** never touches images a person added or kept. It only fills headings that have no image yet.

### 3.8 Fixing one image in the editor

Every image the agent made carries its row id in the node attrs (`data-image-id`). Selecting it shows a small bar:

- **Retake**: shoot the same page again (new attempt, same row).
- **Change page**: paste a URL; it's vetted, then shot.
- **Focus**: type the text to center on, then shoot again.
- **Redraw** (drawn images): edit the spec's words and numbers in a small form and render again. The number check still runs.
- **Replace**: upload a file (today's upload path).
- **Remove**.

While a row is `queued` or `working`, the node shows a gray box with "Taking a screenshot of intercom.com/pricing" or "Drawing the chart". The editor checks the rows every 5 seconds while any are open.

Failed images stay as notes, now with Retake, Change page and Upload buttons right in the note.

New route: `POST /api/writer/image` with `{ workspaceId, imageId, action: "retake" | "url" | "focus" | "redraw" | "remove", ... }`. Editors only. Each retake uses 1 task. Uploads and removes are free.

### 3.9 Speed and reliability

- `IMAGERS` default goes from 1 to 3 on the worker. Each screenshot opens its own context, so they don't share state. Memory budget: about 300 MB per Chromium context; the worker box has room for 3 next to PDFs and page reading.
- `WAIT_MS` becomes 4 minutes plus 30 seconds per image, at most 15 minutes, so long lists don't get cut off and short drafts don't wait.
- Screenshots of the same host run one after another (a per-host lock in the lease query), so a site never gets hit by three bots at once.
- A row stuck in `working` past its lease goes back to `queued` up to 3 tries (today it reads as failed after 3 tries).
- Drawn images go first in the lease order: they never fail on someone else's site, so the draft gets most of its images quickly.
- The draft job doesn't hold its slot while waiting: it saves `step: "images"` and is rescheduled in 20 seconds, as today.

### 3.10 Files, sizes and publish

- The image-done route converts every image to WebP (quality 82) with `sharp`, and also saves an 800-pixel copy: `<n>.webp` and `<n>-800.webp`. The image node keeps the 1600 version as `src` and both in `srcset`.
- File names on publish come from the alt text: `intercom-pricing-page.webp`. Today's paths in our bucket stay as they are.
- Publish sends the alt text into the CMS media alt field (WordPress `alt_text`, Webflow `altText`, Shopify `alt`) as well as the `<img>` tag.
- Imports: remote `<img>` sources in Google Doc, Drive, URL and MCP drafts are fetched through `safeFetch`, checked by `sniff`, and copied into `doc-images`, so a draft never depends on someone else's server.

### 3.11 Checks panel

`ArticleReview.tsx` gets an Images group in place of the single line:

| Line | Ok | Warn |
|---|---|---|
| Featured image | Ready | Missing |
| Example screenshots | 12 of 12 | "9 of 12, 3 need a person" with a link to the first note |
| Other images | 4 | 0 in an article over 1,500 words |
| Alt text | All images have alt text | Missing or generic ("Screenshot of X", a file name) |
| Images to place | none | Any left in the "Images to place" note |
| Being made | none | "3 images being made" while rows are open |

The score (`draftScore`) gives the images group a small weight, so a list post with no screenshots can't score as ready.

## 4. Data changes

New migration `supabase/1xx_draft_images.sql`:

```sql
alter table public.writer_images
  alter column draft_id drop not null,
  add column if not exists doc_id uuid references public.docs (id) on delete cascade,
  add column if not exists anchor jsonb,              -- ImageAnchor
  add column if not exists focus jsonb,               -- ShotFocus
  add column if not exists alt text,
  add column if not exists caption text,
  add column if not exists page_title text,           -- what the worker saw
  add column if not exists focus_found boolean,
  add column if not exists small_url text,            -- the 800 pixel copy
  add column if not exists source text not null default 'draft' check (source in ('draft', 'doc', 'editor'));
alter table public.writer_images add constraint writer_images_owner check (draft_id is not null or doc_id is not null);
create unique index if not exists writer_images_doc_n on public.writer_images (doc_id, n) where doc_id is not null;
```

The `kind` check stays the same. `lease_writer_image` orders drawn kinds first and skips a host that already has a row in `working`.

## 5. Build order

Each phase ships on its own and leaves the app working.

| Phase | What | Files | Fixes |
|---|---|---|---|
| 1 | Never lose an image: `placeImages` with the fallback note, H3 example shots, Checks panel warnings, featured image counted | `writerImages.ts`, `writerDraft.ts`, `writerBrief.ts`, `ArticleReview.tsx` | Problems 1, 2, 3 |
| 2 | Anchors in the brief, kept through flow, style and score passes | `writerBrief.ts`, `writerFlow.ts`, `writerDraft.ts` | Problem 2 for good |
| 3 | Right page and focus: `findShotPage`, `focus` in the worker, the new screenshot checks | `writerImagesServer.ts`, `scripts/worker.mjs`, `writerBrief.ts` | Problems 5, 6 |
| 4 | Alt text, captions, WebP, two sizes, alt into the CMS | `writerImages.ts`, `image-done/route.ts`, `wpConvert.ts`, `cms.ts` | Problems 7, 10 |
| 5 | Speed: 3 image workers, host lock, adaptive wait, drawn first | `scripts/worker.mjs`, migration, `writerImages.ts` | Problem 8 |
| 6 | One-image fixes in the editor and the `/api/writer/image` route | `PlainEditor.tsx`, `SectionPanel.tsx`, new route | Problem 9 |
| 7 | Every path: `planDocImages`, Add images button, grid, `refresh_page`, MCP `add_images`, import copying | new `docImagesServer.ts`, `zippieTools.ts`, `mcp/draftTools.ts`, import routes | Problem 4 |
| 8 | Update `docs/agentic-writing.md` section 5 and `docs/drafts-api.md` to match | docs | Problem 11 |

After phase 7, run **Add images** on the Momos draft as the first real test.

## 6. Tests

All offline, in the style of `tests/agenticWriting.test.ts`.

- `placeImages`: example under an H2, under an H3, under an H4; a renamed H2 with a section anchor; an `after` anchor; two images in one section never back to back; an image with no match lands in "Images to place"; nothing is ever dropped (count in equals count out).
- `withExampleShots`: 12 examples under H3s give 12 screenshots; the same URL twice gives one.
- `findShotPage`: a pricing article picks `/pricing` from the links; no match falls back to the homepage; a robots-blocked page falls back.
- Worker checks (pure parts moved into a testable module): login wall, soft 404, wrong site, overlay share.
- Alt text: the screenshot formula; spec alt length and "Image of" rejection.
- Checks panel: each line's ok and warn states; the featured image counted.
- `imagesResult` with the new adaptive wait.
- Migration: `draft_id` or `doc_id` must be set.
- MCP: `add_images` with a brand key answers in neutral words (`tests/whiteLabel.test.ts` picks it up from `TOOLS`).
- An end-to-end fixture: the Momos draft's HTML goes through `planDocImages` with a fake worker and comes back with 12 screenshots under the right H3s.

## 7. Cost

- Screenshots cost nothing beyond worker time.
- Drawn images: one Sonnet call per draft for specs, alt text and captions, about the same as today.
- `findShotPage` reads one homepage per example with the existing reader, no Claude call.
- `planDocImages` adds one Claude call when there is no brief.
- Editor retakes and redraws: 1 task each.

## 8. What stays the same

- Drawn images still come from a JSON spec and fixed templates in the Brand Kit. Claude never writes free HTML for them.
- Every number in a chart still has to appear in the article text.
- robots.txt is respected, private addresses are refused, and no logins are used.
- `(draft_id, version, n)` stays unique, so a retried step never makes an image twice.
- Notes never publish (`docHtml.ts` and `exportClean` drop them).
