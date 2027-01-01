# Agentic Writing

One button on each Editorial Calendar row takes a keyword from outline to draft to a live post. The writer reads whole sample articles and writes the way they're written, with no writing rules and no editing passes. Then the facts are checked, the layout is tidied, and branded images go in (screenshots of every example, diagrams, charts and a featured image).

Builds on `docs/content-v2.md` (research, brief, draft, check) and `docs/content-grid.md` (Library grid, sections, Publish). Nothing there is thrown away.

## 1. The Write column

A new column sits right after **Keyword** in the Editorial Calendar list (pinned with it), in the Day panel and in the Library grid. It replaces the **Library** column and "Import to Library": the first click puts the piece in the Library.

| Piece state | Button | Open button (next to it) |
|---|---|---|
| No outline | **Write outline** | none |
| Outline being written | `Researching` or `Outlining` tag | none |
| Outline ready | **Write draft** | Opens the outline in the right sidebar |
| Draft being written | `Writing`, `Reviewing`, `Images` or `Checking` tag | Opens the outline (read only) |
| Draft ready | **Publish content** | Opens the draft in a new tab (Library full view, `/library/<docId>`) |
| Published | **View post** (opens the live URL) | Opens the draft |
| Failed | **Try again** | The reason in the tooltip |

- The state comes from one pure function, `writeState(item, brief, draft, doc)` in `src/lib/writeFlow.ts`, so the Calendar, Day panel, Library grid and Keyword Deep Dive always show the same button.
- **Write draft** approves the outline and starts the draft in one click (`approve` then `draft` in `/api/agentic-writer`). It counts as one of the month's articles, as today.
- **Publish content** opens the existing `PublishPanel` for the brand's sites. When the CMS reports the post live, the row turns **View post** (already done in `/api/cms`).
- Bulk: pick rows, then **Write outline** or **Write draft**.
- The Content status moves on its own: Brief ready, Writing, In review, Published (`statusPatch`).

## 2. The outline sidebar

The open button on an outline opens a right `SidePanel` (wide) with the outline editor (`BriefEditor`, compact mode). Every edit saves as you type. The sidebar's footer holds **Write draft**. The Calendar row updates when the sidebar closes.

The sidebar has four tabs:

1. **Outline**: H1, title options, meta description, slug, H2s with points and H3s, FAQ, CTA.
2. **Examples**: the tools, companies or pages the article features, one card each (see 4).
3. **Images**: every image the draft will make, with its kind, where it goes and what it shows (see 5). Remove one or change its words.
4. **Voice**: the writing guide for this piece: the brand's names, its reader and the person it writes in. Read only here; it changes on the Brand page.

## 3. The brand is set up for you

Nobody fills in the Brand page before writing. The first outline (or the first generated section in the Library grid) runs `ensureBrandSetup` (`src/lib/brandSetupServer.ts`), which fills in only what's missing and never changes what a person saved:

- **Brand Kit:** learned from the brand's homepage with the existing kit learner (`learnKit`). A site that can't be read gets the default kit with the brand's name.
- **Brand Guidelines:** one Claude call reads the homepage and writes what the company is, what it offers, who it writes for, the proof the page states, its own words and its call to action (`brandSetup.ts`). A site that can't be read gets the name and the website, so writing still starts.
- **Brand Voice:** the Perceptric blog's voice (`DEFAULT_VOICE` in `brandSetup.ts`) with the brand's own name and the reader from its guidelines.
- **Writing samples:** nothing to set up. A brand with none of its own writes like the default ones (below).

### The writing: samples, no rules

Every brand's writing is written like sample articles (`src/lib/styleSamples.ts`, `writerSamples.ts`):

- **The default ones.** Seven articles by people at Salt Water Digital and monday.com, first published before ChatGPT. Only their links are in the code. The app reads each one from its own site and keeps it for 90 days. Nobody sees or manages them.
- **The brand's own.** Up to 10 articles (`style_samples`, migration 120), added as links or pasted writing in Settings › Writing style (`/settings/writing-style`) or by asking Zippie. One is enough to replace the defaults, and removing the last one brings them back.

There's no switch and no list of writing rules. The team can add rules of its own in Settings › Writing for what samples can't show, like how prices are written.

The same samples are used everywhere: outlines, articles, a section written again, page refreshes, Zippie's chat (`get_writing_samples`, `add_writing_samples`) and the MCP server's `get_brand_voice`.

## 4. The outline prepares every task

The outline is the writer's full set of instructions, so the draft never has to guess. `WriterBrief` gains:

- `examples`: for listicles and example posts, one entry per featured item: name, URL, kind ("SEO software", "B2B blog"), the opening sentence ("Ahrefs is an SEO software that..."), 2 to 4 facts with the source numbers behind them, and the screenshot URL (its homepage or the exact page the article talks about).
- `images`: each with a `kind` (featured, screenshot, chart, steps, comparison, checklist, anatomy), where it goes, what it shows, its alt text, and for charts the numbers with their source numbers.
- `checks`: facts the writer could not confirm from the sources, listed for the person to verify. The draft never states them as fact.

**Example pages are read too.** Each example's URL goes into the article research (049) next to Google's top 10 and the AI-cited pages, read by Playwright on the worker. The example's facts then come from its own page, and the claim check covers them.

The outline prompt (`samplesBriefPrompt`) says what to cover and which facts can be used, and leaves how it reads to the samples. `cleanBrief` checks every example URL is a real web address and every chart number points to a source.

## 5. Visuals

The visual agent adds screenshots, charts and diagrams to a finished article. The design and the reasons are in `docs/draft-visuals-design.md`; this is what runs.

Everything is behind `ai_settings.visualAgent` (off by default). With it off, Write draft keeps the old images step (step 7 in section 6), the Add visuals button is hidden, Zippie isn't offered `add_visuals`, and the MCP `add_visuals` tool refuses with "Visuals aren't turned on for this workspace yet." The Visual planning skill is the agent's own (`JOB_SKILLS` in `src/lib/skills/format.ts`), so it is never in Zippie's skill list or the / menu, and the skill builder doesn't offer the agent's tools.

**How it runs.** A run is a Claude tool loop inside `agent_run` jobs (`src/lib/agent/`, tools in `src/lib/visuals/`). It reads a map of the article (one line per H2, H3 and H4 part, each cut at 1,500 characters, the whole map at 60,000), decides where a picture helps, makes it, looks at it and places it. It follows the Visual planning System skill (`src/lib/skills/defs/writing.ts`); a workspace can edit its own copy. When the agent needs the worker it pauses, and the next job picks up from the saved transcript, so a crash repeats no tool call. Limits for a run are in `src/lib/agent/limits.ts`: 40 turns, 30 renders, 3 takes of one URL, 15 minutes, $2 of model cost, 4 minutes to wait for one worker job. When a limit is hit, the runtime tells the model once to call `finish`, then ends the run itself; the placements made so far are kept, with no note. The run also ends only when a `finish` call is accepted: the first `finish` may be refused once, with the tool parts that sit in a list next to a screenshot and still have no visual, note or `skip`; the second always ends the run. When the model fails 3 times in a row, or refuses (`stop_reason` "refusal"), the run fails: the placements made so far are kept and a note says to run Add visuals again. Each request caches the system prompt, the tools and the transcript up to its last block, so a turn pays full price only for what is new.

**Starting a run.**
- Write draft starts one after it saves the article, at no extra cost. Autopilot holds its publish while that run goes and publishes when it ends, done or failed, so the post carries the visuals.
- **Add visuals** (editor toolbar), Zippie's `add_visuals` and the MCP `add_visuals` tool run it on any article. It costs `TASK_COST.visuals` (30 tasks), given back when a run is already going.
- `POST /api/visuals { workspaceId, docId }` returns `{ runId, started }`. `GET /api/visuals?workspaceId=&docId=` returns `{ status: none|running|done|failed, placed?, notes? }`. MCP `get_draft` returns the same as its `visuals` field.
- One run per article at a time. A run quiet for longer than `STALE_MS` (`RUN_MS + RENDER_WAIT_MS` plus 5 minutes, in `limits.ts`) has lost its job: it reads as failed in `GET /api/visuals`, `get_draft` and the Library, and it is closed when visuals are started again or by the worker's hourly sweep (`closeStaleRuns`). Closing it sends a publish Autopilot held for it.

**Screenshots** (`screenshot` job kind, `scripts/worker.mjs`):
- 1440 by 900 window, waits for the page to settle, accepts cookie prompts, hides consent banners, chat bubbles and sticky bars (shadow DOM too).
- With focus words, the worker scrolls to the first visible element that has them and clips around it: full width, 80 pixels above, at most 1,400 pixels tall. If they aren't found it takes the top of the page and says so.
- Saved as WebP (quality 86, JPEG when the browser can't), in a browser frame with the page address in the bar. The frame is 1440 pixels wide and as tall as the shot, so a tall focus clip keeps its shape.
- Cached 60 days per URL, focus words and frame look (the brand's frame without its address), so one brand's framed shot is never another's (`page_shots`). A shot from the cache is copied into the run's own folder, so a later take of the page never changes an article.
- 20 seconds a page, robots.txt respected, private addresses refused (`netCheck.ts`), no logins. The agent looks at every shot and takes it again, or leaves a note, when a pop-up covers the page, it asks for a login, or it shows an error.

**Diagrams and charts** (`render_image` job kind): Claude never draws free HTML for these. It fills a small JSON spec, and the worker renders a fixed template in the Brand Kit's colors, fonts, corners and logo:
- `steps`: numbered steps in a row or a column, or one of six other layouts (`layout`): a roadmap, a cycle, a funnel, a pyramid, a climb or a two by two (`src/lib/imageLayouts.ts`). A layout that can't hold the number of parts gives way to the cards.
- `comparison`: two or three columns side by side
- `checklist`: a card of items with checks
- `anatomy`: the parts of a page, labeled
- `bars`: a bar chart, one accent color and the rest gray, every number with its source under the chart
- `featured`: 1600 by 840, the logo, the title and a drawing of the article's subject

Templates live in `src/lib/imageTemplates.ts` (pure HTML from a spec, so tests run offline). Text is at least 30px in the 1600px file, so it reads at 760px wide. A chart number must appear in the article (`unsupportedNumbers`). The featured image is made by code at the start of every run when the article has none, and its alt text is the H1.

**Image styles.** A brand's drawn images all share one of 22 styles (`src/lib/imageStyleList.ts`): Hairline, Editorial, Swiss, Flat, Duotone, Bento, Glass, Aurora, Glow, Blueprint, Soft 3D, 3D emoji, Sticker, Paper cut, Watercolor, Sketch, Riso print, Halftone, Bauhaus, Pattern, Pixel and Offset. All of them use the brand's own colors, fonts and logo.
- **Which style:** `imageStyle` in the Brand Kit. Claude picks it when it learns the kit, from the site's text and CSS (it doesn't see the site's pictures). People change it in the Brand Kit under Article images. When it is empty, `pickStyle` finds the best fit from the kit's colors, fonts, corners, shadow and tone, the same one every time.
- **What it shows:** `pickArt` turns the title, and Claude's three objects (`art` in the spec) when there are any, into three objects out of 747 and one of 31 Hairline figures. A budgeting article gets a piggy bank, a water heater article a thermometer. The 3D emoji style picks from the 513 objects that have an emoji.
- **Inside the article:** charts, steps, comparisons, checklists, parts of a page and screenshot frames take one of six matching looks (`skin`).
- **The logo:** a white logo on a light ground gets a dark plate, and a dark logo on a dark ground a white one.
- **The drawings:** `node scripts/image-art.mjs` writes `src/lib/imageArt.ts` from Phosphor and Hairline (both MIT). Rough.js (MIT) draws the Sketch style. The file is 1.2 MB, so only the server loads it. `node scripts/image-art-more.mjs` then writes `src/lib/imageArtMore.ts` (4.8 MB, server only): 315 Fluent Emoji from Microsoft for the 3D emoji style, a wash of every object painted with p5.brush for Watercolor, and the shapes of the steps layouts from AntV Infographic (all MIT). Everything is made ahead, so drawing an image runs no script and calls none of these projects. The words on the layouts are ours, in the brand's font.

**Placing.** The agent only records placements. Part ids mean the parts of the map the agent read, for the whole run. When the run ends, the placements are applied to the latest copy of the article, by heading text and the headings above it (then at any level, then by position), so a person's edits stay. Of several headings with the same text, like each tool's Pricing in a list, the one nearest the place the agent saw wins. The copy before is saved in `doc_versions`, once per run however many times the save is tried again. Two images never sit side by side. A visual whose heading is gone, or that has no room there away from another image, goes in a yellow visual note at the end. A retried job never adds a visual twice (`visualId`). The editor and Zippie's Apply (revise and refresh cards) check their saves against the server copy, so neither overwrites a finished run.

**In the editor and on Publish.** Each visual is a figure with alt text and a caption (a screenshot's names the page and the month). Export writes `<figure><img><figcaption>`, with `width`, `height` and `loading="lazy"`. On Publish the images go into the site's own media library (WordPress media, Webflow assets, Shopify files, HubSpot files, Ghost images) and the post points there, so nothing loads from Arrowsterr. WordPress file names come from the alt text, like `intercom-pricing-page.webp`. The featured image becomes the post's featured image. Checks has a Visuals group: how many, open notes, missing alt text and the featured image.

## 6. The draft: write, check, lay out, images

| Step | What happens | Model |
|---|---|---|
| 1. Article | One call reads every sample and writes the whole article in Markdown (`articlePrompt`). `articleSections` turns it into sections matched to the outline | ChatGPT, or Sonnet 5.5 |
| 2. Copy check | A line that repeats 12 words in a row from a sample gets new words, or is cut | ChatGPT, or Sonnet 5.5, only when one is found |
| 3. Fact check | The judge reads the source pages at length. A line they don't support is repaired from the pages when it can be, and cut when it can't. Links that aren't sources or the brand's pages become plain words | Opus 5.5 (the judge) |
| 4. Mend | Lines the cuts left hanging get new words: a line leading into a list, an answer without its first sentence, a count that no longer matches, a quote left open (`looseLines`) | ChatGPT, or Sonnet 5.5, only when one is found |
| 5. Layout | Code (`layOut` in `writerFormat.ts`): no line leads into nothing, a list of one is a paragraph, no empty headings, each page linked once, no FAQ question the article already has as a heading, and the closing line stands before the FAQ | none |
| 6. Images | With `visualAgent` off: screenshots, then the image specs (one call) and renders, spread through each section and never between a line and its list. With it on this step is skipped and the visual agent starts after step 9 (section 5) | Haiku 5.5 for specs, or the agent |
| 7. Modules | Each built, checked and retried once. One that shows a table is skipped when its section has a table | Haiku 5.5 |
| 8. Proof | Code: leftover markers, a doubled word, a repeated paragraph, a wrong weekday, a count that doesn't match. It says Ship or Hold. The title's number matches the count of items | none |
| 9. Save | Into the doc, Status Ready, with the FAQ as FAQPage structured data in the doc's meta | none |

Each step saves its output before the next, so a killed job starts where it stopped and pays once.

### Writer settings: how a team trains its writer

Zippie is the content writer, so there is no Writer page. Settings holds what the writer works from, with a table per group and a switch per row. Rules, Knowledge and Autopilot are in Settings › Writing (`/settings/writing`):

| Page | What it sets | Where it lives |
|---|---|---|
| Voice | The writer persona and the brand voice | `brands.writer_persona`, `brands.voice` (as before) |
| Guidelines | The written rules, links and reference files | `brand_guidelines` (as before) |
| Rules | The team's own rules in plain words (up to 30) | `writer_settings.settings.custom` |
| Knowledge | Which of the brand's own and All brands Knowledge pages the writer reads | `writer_settings.settings.knowledgeOff` |

`writer_settings` (migration 115) has one row per brand; viewers read it and editors change it. A brand with no row has no rules of its own and reads every one of its own and All brands Knowledge page. `loadWriterSettings` in `writerServer.ts` reads the row and the workspace's Knowledge pages (team pages only, never someone's personal ones) for every brief and draft. The pages that are on go into the brand text, up to about 12,000 characters, as facts about the brand that the writer uses and never cites. The team's rules go into every brief, article and section.

## 7. The Library

The Library holds every piece that is in work: outlines, drafts and published posts. The grid stays, with the Write column after the keyword and a filter at the top: All, Outlines, Drafts, Published. Opening a row works as today: an outline opens in the same sidebar, a draft in full view.

## 8. Build order

| Step | Build | Done when |
|---|---|---|
| 1 | `writeFlow.ts` and the Write column in the Calendar, Day panel and Library; the outline sidebar; one-click Write draft | Write outline, Write draft, Publish content and View post all work on one row without leaving the Calendar |
| 2 | Writing samples on the Brand pages, read by every prompt | A draft reads like the samples and copies none of their lines |
| 3 | Examples in the outline, read by the research; `checks` | Every featured example's facts point to its own page |
| 4 | Screenshots and image templates on the worker; images in the draft; Review notes | A listicle draft has a screenshot of every example that allows it, and notes for the rest |
| 5 | Images into the CMS media library on Publish; featured image | A WordPress post shows every image from its own media library |

## 9. Tests

Reliability first: each test proves a flaky case.

- `writeState` gives the right button for every mix of outline, draft and post states, including a failed draft over a ready outline.
- Two quick clicks on Write draft make one draft and one charge.
- The faults found in real drafts (a line leading into nothing, a list of one, a repeated FAQ question, stacked images) come out fixed, and the 20 recorded articles come out laid out right.
- New words never bring in a number the sources don't have.
- A screenshot that times out, a page that blocks the bot and a blank page each leave a note, and the draft still finishes.
- A job killed during images restarts with no duplicate files.
- An image spec with a number that has no source is dropped to a note.
- The title count fix: "10 Best" with 11 items becomes "11 Best".
- Publish uploads each image once, and a second Publish reuses the uploaded files.

## 10. Running cost

Claude Sonnet 5.5 at $2 input and $10 output per million tokens (from `docs/content-v2.md`, check). The brand, research and outline stay a cached prefix. The figures below are from the version with style passes, which are gone; today's cost hasn't been measured.

| Line | Per article | Cost |
|---|---|---|
| Today's full article (brief, sections, modules) | from `docs/content-grid.md` | ~$0.53 |
| Bigger outline (examples, images, checks) | +2K in, +4K out | ~$0.05 |
| Style review | 10K in plus the cached blocks, 2K out | ~$0.04 |
| Style fixes | about 6 sections, 2K in and 1.2K out each | ~$0.10 |
| Writing skills, cached | read on about 7 calls, written now and then | ~$0.05 |
| Image specs | 8K in, 3K out | ~$0.05 |
| Example pages read, screenshots and renders | plain fetches on the web service, Chromium on the worker | ~$0 |
| Lint and proofread | code | $0 |
| **One article** | | **~$0.82** |

Setting up a brand costs about $0.04 once (the kit and guidelines calls), so about $4 for 100 brands. Images add about 2 MB of storage per article (12 images at about 150 KB) and leave the VPS once, when Publish copies them to WordPress.

| Line | Beta (50 teams, 500 articles) | Growth (500 teams, 5,000 articles) |
|---|---|---|
| Claude for articles | ~$410 | ~$4,100 |
| DataForSEO and AI engine calls (today) | ~$30 (check) | ~$300 (check) |
| Brand setup (new brands that month) | ~$2 | ~$20 |
| Image storage (1 GB a month at Beta, 10 GB at Growth, on the VPS disk) | ~$0 (check) | ~$0 (check) |
| Worker on the VPS: more memory at Growth (check) for screenshots and renders | $0 | ~$12 (check) |
| **Monthly total** | **~$442** | **~$4,432** |

That adds about $147 at Beta and about $1,482 at Growth over today's article cost.

## 11. The checks

**What the writer knows.** The cached prefix carries the brand's profile as brand facts (`knowledgeText` in `writerAgent.ts`), the team's Knowledge pages, approved proof and what AI answers said in the last 30 days about the tracked prompts closest to the keyword. The AI answers show what's missing and are never cited.

**The writer.** ChatGPT (`gpt-6.2-sol`) writes the outline, the article, reworded lines, single sections and page refreshes (`writerModel.ts`). `WRITER_MODEL` picks another model, such as `gpt-6.2-astra` or a Claude one. With no OpenAI key, or when OpenAI fails, Claude Sonnet 5.5 writes instead and the server log says why. Fact notes, modules, image specs and the visual agent use Claude's everyday model, Haiku 5.5 (`CLAUDE_MODEL`).

**The judge.** The fact check runs on Claude, on a stronger model than its everyday one: `JUDGE_MODEL`, Opus 5.5 by default, at effort "high". It gets no samples, and reads each source page up to 12,000 characters.

**Repairs.** The fact check returns a fix with each line it names. A fix is kept when every number and quote it adds is in the pages, the notes or the brand facts (`backedBy` in `factAudit.ts`). Otherwise the line is cut.

**FAQ.** The finished FAQ becomes FAQPage JSON-LD in `meta.schema`, which Publish sends to WordPress and the other sites.

**Score.** `draftScore.ts` gives 0 to 100 for length, the brief's sections and names, links, headings and layout slips. It doesn't judge style.

**Autopilot.** A draft the proof holds (Hold) stays in Drafts. The Autopilot chat says why, and nothing goes to the site.
