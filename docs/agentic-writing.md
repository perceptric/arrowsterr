# Agentic Writing

One button on each Editorial Calendar row takes a keyword from outline to draft to a live post. The writer follows the method we used for the Perceptric and Arrowsterr blogs: a voice taken from a real sample, strict house rules, review passes after the draft, and branded images (screenshots of every example, diagrams, charts and a featured image).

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
4. **Voice**: the writing guide for this piece: the Brand Voice, the house rules that apply and the person it writes in. Read only here; it changes on the Brand page.

## 3. The brand is set up for you

Nobody fills in the Brand page before writing. The first outline (or the first generated section in the Library grid) runs `ensureBrandSetup` (`src/lib/brandSetupServer.ts`), which fills in only what's missing and never changes what a person saved:

- **Brand Kit:** learned from the brand's homepage with the existing kit learner (`learnKit`). A site that can't be read gets the default kit with the brand's name.
- **Brand Guidelines:** one Claude call reads the homepage and writes what the company is, what it offers, who it writes for, the proof the page states, its own words and its call to action (`brandSetup.ts`). A site that can't be read gets the name and the website, so writing still starts.
- **Brand Voice:** the Perceptric blog's voice (`DEFAULT_VOICE` in `houseRules.ts`) with the brand's own name and the reader from its guidelines.
- **Voice sample:** a brand with no pasted writing of its own (300 characters or more) writes from the Perceptric sample (`DEFAULT_SAMPLE`). The writer copies how it sounds and never its facts or names.

### The voice: sample plus house rules

The Brand Voice is a short summary (tone words, sentence length, use and avoid). Real samples carried the Perceptric voice much further, so every prompt also gets two more parts.

**Voice sample** (`brand_voices.sample_text`, the writing pasted on the Brand page, or `DEFAULT_SAMPLE`): every section, review and fix prompt includes it with "write the way this sounds".

**House rules** (`HOUSE_RULES` in `houseRules.ts`), the same for every brand, shown in the outline's Voice tab:

- Short paragraphs, 1 to 3 sentences, about 60 words at most.
- A list at least every 150 to 250 words: steps, options, checklists, do and don't. List items are plain sentences with no bold lead-in.
- Most sentences 12 to 25 words. No short sentences for drama; join them.
- Talk to the reader ("you"). Write as "we".
- Like a friendly expert: every tip has its reason, advice is gentle, new terms are explained and nobody is scolded.
- A straight answer first, then something the reader couldn't have guessed: an exception, a worked example, a number in their world or an honest limit.
- Every featured example says "{Name} is a {kind of} {company or software} that {what it does}" near its start. In a list, every entry opens differently.
- A feeling adverb now and then ("Thankfully,", "Luckily,"), about one every 300 to 400 words, never the same twice. Never "quietly".
- Kind and professional about every company. No verdict words ("the catch", "falls short", "lazy", "nobody reads").
- No setups and reveals ("Here's the thing:", "The result?"), no slogan lines, no staged one-line paragraphs.
- No em or en dashes. No "not X, Y" or "X, not Y". No lists of three for rhythm. No emoji.
- No "In conclusion" and no recap ending; end on a next step.
- 9th grade words.
- Facts only from the sources. A stat names its source. A made-up example reader is fine when the text says it's one.
- Few links: the source of a statistic, a price or a quote, one a section and one per site, and each of the brand's own pages once. `trimLinks` in `linkBudget.ts` takes out the rest before the style passes and after the fact check, unless the brand turns the rule off.

Headings have their own rule (`HEADING_STYLE`): plain labels, with 1 to 4 natural questions. The outline and Zippie's Subheadings skill share it. These come from the article rules in `CLAUDE.md`, so when those change, change these too (`tests/writerRules.test.ts`).

The rules live in `src/lib/houseRules.ts`: each rule has its prompt line and, where it can, a code check (see 6).

## 4. The outline prepares every task

The outline is the writer's full set of instructions, so the draft never has to guess. `WriterBrief` gains:

- `examples`: for listicles and example posts, one entry per featured item: name, URL, kind ("SEO software", "B2B blog"), the opening sentence ("Ahrefs is an SEO software that..."), 2 to 4 facts with the source numbers behind them, and the screenshot URL (its homepage or the exact page the article talks about).
- `images`: each with a `kind` (featured, screenshot, chart, steps, comparison, checklist, anatomy), where it goes, what it shows, its alt text, and for charts the numbers with their source numbers.
- `voice`: which house rules are on, the person (we or I) and the sample's first lines, so the outline shows what the draft will sound like.
- `checks`: facts the writer could not confirm from the sources, listed for the person to verify. The draft never states them as fact.

**Example pages are read too.** Each example's URL goes into the article research (049) next to Google's top 10 and the AI-cited pages, read by Playwright on the worker. The example's facts then come from its own page, and the claim check covers them.

The outline prompt (`briefPrompt`) gets the house rules, the examples rules and the image kinds, and `cleanBrief` checks every example URL is a real web address and every chart number points to a source.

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

## 6. The draft: write, review, check, images

The `write_article` steps become:

| Step | What happens | Model |
|---|---|---|
| 1. Sections | One call each, with the voice sample, the house rules, the examples, the brand facts and what AI answers say today in the cached prefix. Each section reads the whole draft so far (up to 16,000 characters, from the end) | Sonnet 5.5 |
| 1b. Flow | One call reads the whole draft and fixes what writing it a section at a time breaks: repeats, sections that open the same way, seams and clashes (section 11) | Sonnet 5.5 |
| 2. Style lint | Code checks every sentence against the house rules: dashes, banned words, "not X, Y" patterns, short sentences, paragraph length, words since the last list, "quietly", repeated adverbs, missing "{Name} is a..." openers | none |
| 3. Style review | One call reads the whole draft against the rules (the method of the humanizer, anti-ai-writing strict review and writing-enforcer skills, written as our own rules) and returns the ids of lines that break them, with the reason | Opus 5.5 (the judge) |
| 4. Style fix | One call rewrites only the flagged lines from steps 2 and 3, keeping facts and links. Step 2 runs again; a line that still fails keeps its fixed text and is listed in the draft's review notes | Sonnet 5.5 |
| 4b. Score round | The draft's score and its information gain over the top pages; below the bar, the sections they name are revised once (section 11) | Opus 5.5 for the gain, Sonnet 5.5 for the revise |
| 5. Claim check | The judge reads the source pages at length. A line they don't support is repaired from the pages when it can be, and cut when it can't. Links checked, then the lint runs again | Opus 5.5 (the judge) |
| 6. Proofread | Code: a title's number matches the count of items ("11 Best" and 11 H2s), dates match their weekdays, no leftover markers, no repeated paragraphs | none |
| 7. Images | With `visualAgent` off: screenshots, then the image specs (one call) and renders, then each image goes in where the outline put it. With it on this step is skipped and the visual agent starts after step 9 (section 5) | Sonnet 5.5 for specs, or the agent |
| 8. Modules | As today | Sonnet 5.5 |
| 9. Save | Into the doc, Status Ready, with the FAQ as FAQPage structured data in the doc's meta | none |

Each step saves its output before the next, as today, so a killed job starts where it stopped and pays once. The Library's draft view shows a **Review notes** panel: lines the style fix could not clear, facts in `checks`, and visuals that need a person.

The writing skills live in `skills/` (MIT or Apache 2.0, each with its LICENSE, and NOTICE where we changed one). Each one belongs to a pass:

- **Style review and fixes** (`STYLE_SYSTEM` in `writerStyle.ts`): humanizer (v3.1.0), humanize-writing, anti-ai-writing, writing-enforcer with its AI pattern catalog, and proofread.
- **Polish** (`POLISH_SYSTEM` in `writerPolish.ts`): proseshape, brand-review, plain-language, orwell, redline, answer-readiness, paragraph-structure, useful-action, and copy-edit (off by default; it suits product-led posts best).
- **Claim check** (`CLAIM_METHOD`): claim-boundary-checker and copy-proof-check.

Each pass's system prompt is the skills that are on, as numbered methods, then the house rules that are on. It's cached once and shared by every article that uses the same settings. `node scripts/skills.mjs` rebuilds `src/lib/skillText.ts` from `skills/`, and `WRITING_SKILLS` in `src/lib/writerSettings.ts` lists which pass each skill joins and whether it starts on.

### Writing from samples

A brand with **Write from samples** on (Settings › Writing style, `/settings/writing-style`) skips everything above. It has up to 10 sample articles (`style_samples`, migration 120), added as links or pasted writing, in the app or by asking Zippie. Until it has one, the starter articles in `src/lib/styleSamples.ts` are used, read from their own sites and cached for 90 days. The switch is `writer_settings.settings.samples`, off until someone turns it on.

- **Outline:** a light plan (`samplesBriefPrompt` in `writerSamples.ts`): what to cover and which facts it can use. Headings aren't checked against searches.
- **Draft:** one call reads every sample and writes the whole article in Markdown (`articlePrompt`). No house rules, skills, style passes, length round or score round.
- **Kept:** the team's own rules, brand facts, approved proof, the fact check, images, modules and the proof for unfinished text.
- **New:** a line that repeats 12 words in a row from a sample is reworded, or cut.
- **Everywhere else:** Zippie's chat hides the writing skills and reads the samples with `get_writing_samples`; section rewrites, page refreshes and the MCP server's `get_brand_voice` use them too.

### Writer settings: how a team trains its writer

Zippie is the content writer, so there is no Writer page. Settings holds what the writer works from, with a table per group and a switch per row. Rules, Skills, Knowledge and Autopilot are in Settings › Writing (`/settings/writing`):

| Page | What it sets | Where it lives |
|---|---|---|
| Voice | The writer persona and the brand voice | `brands.writer_persona`, `brands.voice` (as before) |
| Guidelines | The written rules, links and reference files | `brand_guidelines` (as before) |
| Rules | Turn house rules off, add the team's own rules in plain words (up to 30). The facts rule is always on | `writer_settings.settings.rulesOff`, `.custom` |
| Skills | Turn each writing skill on or off, per pass | `writer_settings.settings.skills` |
| Knowledge | Which of the workspace's Knowledge pages the writer reads | `writer_settings.settings.knowledgeOff` |

`writer_settings` (migration 115) has one row per brand; viewers read it and editors change it. A brand with no row uses the defaults: the skills that start on, every house rule and every team Knowledge page. `loadWriterSettings` in `writerServer.ts` reads the row and the workspace's Knowledge pages (team pages only, never someone's personal ones) for every brief and draft. The pages that are on go into the brand text, up to about 12,000 characters, as facts about the brand that the writer uses and never cites. Custom rules join the house rules everywhere the rules are read: the brief, every section, the style review and the polish. The code lint only checks the house rules that are on.

A fix that adds, drops or changes a number or a link is thrown away, and that section keeps its first text. Each fixed section is saved as it lands, so a killed job picks up at the next section and never pays for the review twice.

## 7. The Library

The Library holds every piece that is in work: outlines, drafts and published posts. The grid stays, with the Write column after the keyword and a filter at the top: All, Outlines, Drafts, Published. Opening a row works as today: an outline opens in the same sidebar, a draft in full view.

## 8. Build order

| Step | Build | Done when |
|---|---|---|
| 1 | `writeFlow.ts` and the Write column in the Calendar, Day panel and Library; the outline sidebar; one-click Write draft | Write outline, Write draft, Publish content and View post all work on one row without leaving the Calendar |
| 2 | Voice sample and house rules on the Brand page; the rules in every prompt; style lint, review and fix | A draft passes the lint with no dashes, no short dramatic lines and every example opening with "is a" |
| 3 | Examples in the outline, read by the research; `checks` | Every featured example's facts point to its own page |
| 4 | Screenshots and image templates on the worker; images in the draft; Review notes | A listicle draft has a screenshot of every example that allows it, and notes for the rest |
| 5 | Images into the CMS media library on Publish; featured image | A WordPress post shows every image from its own media library |

## 9. Tests

Reliability first: each test proves a flaky case.

- `writeState` gives the right button for every mix of outline, draft and post states, including a failed draft over a ready outline.
- Two quick clicks on Write draft make one draft and one charge.
- The style lint catches each rule on a sample line and passes the clean version (dashes, "not X, Y", short lines, missing openers, lists too far apart).
- The style fix never changes a number, a link or a source.
- A screenshot that times out, a page that blocks the bot and a blank page each leave a note, and the draft still finishes.
- A job killed during images restarts with no duplicate files.
- An image spec with a number that has no source is dropped to a note.
- The title count fix: "10 Best" with 11 items becomes "11 Best".
- Publish uploads each image once, and a second Publish reuses the uploaded files.

## 10. Running cost

Claude Sonnet 5.5 at $2 input and $10 output per million tokens (from `docs/content-v2.md`, check). The brand, research and outline stay a cached prefix, and the writing skills (about 22K tokens) are a second cached block shared by every article, read at a tenth of the price.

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

## 11. Flow, gain and the score

`src/lib/writerFlow.ts` holds the passes that read the whole draft. All of them save their output, so a killed job picks up where it stopped.

**What the writer knows.** The cached prefix carries the brand's profile as brand facts (products, customers, features, position, competitors and the team's own facts, from `knowledgeText` in `writerAgent.ts`), and what AI answers said in the last 60 days for the brand's three tracked prompts closest to the keyword, with the pages they cite most (`loadAiView` in `writerServer.ts`). The writer may state brand facts about the brand. It reads the AI answers to see what to beat, and never cites them or takes a fact from them. The research reads up to 15 cited pages, and the prompts read up to 16 sources.

**Flow.** Right after the sections, one call reads the draft by section with an id on every line. It returns line edits and cuts for repeats, openers, seams and clashes. Each edit passes the fact audit and the lint (`applyEdits`). A cut never touches a line with a link, a block an edit changed, or the last line of a block.

**The judge.** The style review, the fact check and the gain check run on a stronger model than the writer: `JUDGE_MODEL`, Opus 5.5 by default, at effort "high". Opus 5.5 and Sonnet 5.5 refuse a temperature setting, so the judge's steadiness comes from the effort level and a JSON schema. The fact check and the gain check read the source pages at 12,000 characters each (`judgePrefix` in `writerBrief.ts`). Their calls are long, so a job turn that has already saved something leaves them to the next turn once it is 20 seconds in (`JUDGE_START_MS`).

**Repairs.** The fact check returns a fix with each line it names: the line rewritten so a source page supports it. A fix is kept when every number it adds is in the pages, the notes or the brand facts, and the lint finds no more in it than in the old line. Otherwise the line is cut. The draft keeps both lists (`checked.fixed`, `checked.cut`) and the lint count after.

**Score round.** Before the fact check, the draft gets its score (`draftScore.ts`, 0 to 100) and, from the judge, its information gain over the top pages (0 to 10) with the sections that only restate them. Under 75 points or under 6 for gain, each section they point to is revised once: what the top pages miss, the brief's missing names, and more depth when the draft is short. A revise may add a value only when a source or a note holds it (`reviseAudit`). The score on the finished draft is saved as `styled.score`.

**FAQ.** Each FAQ answer gets the fact notes that share the most words with its question. The finished FAQ becomes FAQPage JSON-LD in `meta.schema`, which Publish sends to WordPress and the other sites. A regenerated draft refreshes the schema it made, and leaves one a person wrote.

**Autopilot.** A draft the proof holds (Hold) stays in Drafts. The Autopilot chat says why, and nothing goes to the site.

**Eval.** `node scripts/writer-baseline.mjs` runs this production path on the 20 recorded topics into `tests/fixtures/writer/latest`, with fact notes, flow, polish, the judge and the gain check. Each article saves its usefulness next to its score: People Also Ask questions answered, the brief's names used, cites per 1,000 words, the draft score, the gain, repairs, cuts, the FAQ schema and the proof. `--fake` checks the wiring for free.

**Cost.** The judge costs twice the writer per token ($4 and $20 per million on Opus 5.5). The fact check writes the long judge prefix to the cache once (about 48K tokens), and the gain check reads it at a tenth of the price. Our estimate is about $0.60 more per article; the eval's usage numbers are the check.

