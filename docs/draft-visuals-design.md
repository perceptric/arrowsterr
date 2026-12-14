# Draft visuals: design

How the writing agent adds screenshots, charts and diagrams to an article. The step-by-step build plan is `docs/superpowers/plans/2026-12-13-visual-agent.md`.

## 1. What we learned

### Good posts

Two posts that look the way we want, both made by Claude in coding sessions:

| Post | Visuals |
|---|---|
| arrowsterr.com/blog/frase-alternatives | 11 framed homepage screenshots, one under each tool heading. A comparison table with 24 logos. A steps diagram. 2 figures of Arrowsterr's own product. |
| tryomniscient.com/blog/attio-alternatives | 13 framed screenshots. A logo on every tool heading. A "which tool fits you" tree. 7 star ratings with their source. A steps diagram. A price chart. |

Claude made them by working in a loop. It read the finished draft, opened each tool's site, looked at every screenshot, took it again when a pop-up covered the page, and placed each image under the heading it belonged to.

### The app's writer

The app's writer is a fixed pipeline: 4,462 lines in 20 `writer*.ts` files. A 12-item list takes 24 to 95 Claude calls. Its image part has these problems:

| Problem | Where |
|---|---|
| Images are planned in the outline, before any text exists, from one fixed rule. | `writerBrief.ts:401` |
| Placement matches an H2 by exact text. Tools under H3s get no screenshot. A renamed H2 loses its images. | `writerBrief.ts:433-442`, `writerDraft.ts:534-538` |
| Only Write draft (Calendar, Library, Zippie) makes images. The section grid, `refresh_page`, MCP drafts and imports never do. | `gridServer.ts:41`, `drafts.ts:242` |
| A screenshot is always the top 900 pixels of the URL in the outline, usually the homepage. | `worker.mjs:418-467` |
| Nobody looks at a screenshot. Code only checks for a blank page or a bot-wall phrase. | `worker.mjs:370-390`, `:328` |
| Notes about missing images are hidden in the editor, and Checks doesn't count them. | `globals.css:1494`, `ArticleReview.tsx:81-111` |
| No captions. The editor has no caption field and export writes a bare `<img>`. | `docHtml.ts:57-60` |
| An uploaded image's alt text is its file name. | `PlainEditor.tsx:184` |
| WordPress gets file names like `0.png`. The featured image's alt text is looked up in the wrong place. | `wpSyncServer.ts:83`, `wpSync.ts:209` |
| JPEG and PNG only. One image worker. A 10-minute cutoff. | `writerImagesServer.ts:98`, `worker.mjs:29`, `writerImages.ts:10` |

## 2. What we rebuild

1. **The visual part becomes an agent.** It is a loop where Claude calls tools, sees the images it gets back and follows an editable skill. It runs on the finished article, the same way the good posts were made.
2. **The loop runs on a general agent runtime** (`src/lib/agent/`). It runs inside the job queue and can pause while the worker takes screenshots. Other writing jobs can use it later.
3. **The text writer keeps its pipeline for now.** Once visuals run on the finished article, nothing in the text pipeline blocks them. Section 10 lists what moving the text writing onto the same runtime would take. That is its own plan, after this one ships.

## 3. What a person sees

| Where | What happens |
|---|---|
| Write draft | The draft saves as soon as the text is done. Then the visual agent starts on it. The draft shows "Adding visuals" until it finishes. |
| Editor toolbar | An **Add visuals** button runs the agent on any article: grid, MCP, imports, refreshed pages, old drafts. It only works on parts that have no visual yet. |
| Zippie and MCP | An `add_visuals` tool does the same as the button. |
| Autopilot | Runs it after each draft, like Write draft. |
| Editor | Each visual is a figure with a caption. Selecting one shows its alt text and caption fields and a Remove button. A note the agent leaves ("Add a screenshot of the Momos dashboard: it needs a login") shows in yellow where it belongs. |
| Checks | A Visuals group: the number of visuals, open notes, missing alt text, the featured image. |
| Skills page | **Visual planning** is a System skill. A workspace copies it and edits the copy. The agent uses the workspace's copy when there is one. |

## 4. The agent

### Input

The first message is a map of the article: one line per part, then each part's text.

```
p0  intro                                  140 words   visuals: none
p1  H2 "Best AI customer support pricing"  90 words    visuals: none
p2  H3 "Intercom Fin"                      310 words   links: intercom.com/fin   visuals: none
...
```

Each part's text is cut at 1,500 characters, and the whole map at 60,000. The map also gives the keyword, the search intent and the brief's examples (name and URL), when there is a brief.

The system prompt is the Visual planning skill (the workspace's copy or the System one), then the house rules, then the tool rules.

### Tools

| Tool | Input | Returns | Pauses the run |
|---|---|---|---|
| `read_part` | part id | the part's full text | no |
| `find_pages` | url, what to look for | the links on that page with their text (up to 40), each one checked by `vetPage` | no |
| `screenshot` | url, focus words (optional), why | the framed image, which Claude sees, plus the page title, whether the focus words were found and whether it came from the cache. Or the reason it failed. | yes |
| `draw` | kind (chart, steps, comparison, checklist, anatomy), spec | the drawn image, which Claude sees. Or the errors: a spec `cleanSpec` rejects, or numbers that aren't in the article. | yes |
| `place` | visual id, part id, where, alt, caption | ok, or why not: the part doesn't exist, the part already has this visual, it would sit right after another visual, the alt text is empty, over 160 characters or starts with "Image of" | no |
| `remove` | visual id | ok. It only removes visuals this agent made. | no |
| `note` | part id, text | ok. Leaves a yellow note for a person. | no |
| `finish` | one-line summary, `skip` (optional: parts left out on purpose, each with a reason) | ends the run. The first call may refuse once, listing parts that sit in the same list as a screenshot and have no visual, note or skip. The next call always ends the run. | no |

Claude can call several tools in one turn. The runtime runs them all, and pauses once if any of them need the worker.

### What code enforces, whatever the skill says

- Chart and diagram numbers must appear in the article text (`unsupportedNumbers`).
- Every URL passes `vetPage`: a public address, and robots.txt allows it.
- Tools give no way to copy images from other sites. Visuals are screenshots, drawings and the featured image.
- Limits for each run, in `src/lib/agent/limits.ts`:

| Limit | Value |
|---|---|
| Model turns | 40 |
| Screenshots and drawings together | 30 |
| Takes of the same URL | 3 |
| Wall-clock time | 15 minutes |
| Model cost | $2.00 |
| Wait for one worker job | 4 minutes |

When a limit is hit, the runtime tells Claude once to call `finish`. If it doesn't, the runtime finishes the run itself. Either way, the visuals placed so far are kept.

The run ends when a `finish` call is accepted, not when Claude calls it. `finish` checks the tool list once (`finishChecked` in the run state): a part with the same level and the same parent headings as a part that got a screenshot, and with no placement, article visual, note or skip, is listed in a refusal and the summary is not saved. Claude then takes it, notes it or names it in `skip`, and calls `finish` again. The second call always ends the run, so there is one push-back per run.

### The featured image

Code makes it at the start of every run when the article has none. It is the current title template, with no choice by the agent. Its alt text is the H1 and it is saved as `meta.imageAlt`.

## 5. Pausing and resuming

A run lives in a new `agent_runs` table and moves forward in `agent_run` jobs.

```
agentRunJob(run):
  if run.waiting_on:
    rows = worker rows in run.waiting_on
    if any row still open and waited < 4 min: return wait 10 s
    add tool_result blocks for the paused tool calls (image URL, or the failure)
    clear run.waiting_on
  until 90 s have passed in this job:
    reply = Claude(system, tools, run.messages)          // cached system and tools
    save reply; charge its cost
    if reply has no tool calls: finish
    (a finish call ends the run only when its result is not an error)
    run every tool call in the reply
    if any tool queued worker rows:
      save run.waiting_on = row ids; return wait 10 s
    save the tool results
    if a limit was hit: tell Claude to call finish (once)
  return wait 1 s                                       // next job turn goes on
```

- Images go into the transcript as URL sources (`{type: "image", source: {type: "url", url}}`). The `doc-images` bucket is public, so the stored transcript stays small.
- A job that dies is picked up again by the queue. It resumes from the saved transcript and repeats no tool call that already has a result.
- Three model errors in a row end the run as `failed`. Visuals already placed are still applied, and the article gets a note: "Visuals couldn't be finished. Run Add visuals again."

## 6. Screenshots

The worker keeps its current steps: 1440 × 900, accept cookies, press Escape, scroll, hide pop-ups, check for a bot wall. Then:

1. **Focus.** With focus words, the worker finds the first visible element that contains them, scrolls it into view with 80 pixels above it, and clips around it: full width, at most 1,400 pixels tall. If the words aren't found, it uses the top of the page and says so.
2. **WebP.** The frame page encodes the final image as WebP (quality 86) with the browser canvas. No new server package is needed.
3. **Page facts.** The worker sends back the final URL, the page title and whether the focus words were found.
4. **Cache.** Every shot is saved in `shots/<key>.webp` and a `page_shots` row, where key is a hash of the normalized URL and the focus words. A shot younger than 60 days is used again without the worker. Public pages look the same for every workspace, so the cache is shared.

Claude sees every screenshot. The skill tells it to take the shot again, or drop it, when a pop-up covers the page, the page asks for a login, shows an error or is the wrong page.

## 7. Placing visuals

`docParts(doc)` splits the article into parts. Each H2, H3 and H4 starts a part, and the text before the first H2 is `intro`. Each part keeps its heading's level, text and position, so it can be found again.

`place` only records a placement. On `finish`, the runtime:

1. Reads the article's latest copy. A person may have edited it while the run was working.
2. Saves the old copy to `doc_versions`.
3. Finds each placement's part by heading level and text. If none matches, by text at any level. If none matches, by position, when the number of headings hasn't changed.
4. Puts the visual at `where`:
   - `top`: right under the heading
   - `after: <words>`: after the first paragraph with those words
   - `end`: after the part's last block
5. Moves a visual down one paragraph if it would sit right after another visual.
6. Puts anything still unplaced in a "Visuals to place" block at the end of the article, as real images under a note. Nothing is dropped.
7. Skips a visual whose id is already in the article, so a retried job never adds it twice.

## 8. Editor, export and publish

| Part | Change |
|---|---|
| Image node | Gets `caption`, `visualId`, `width` and `height` attributes. Shows as a figure with its caption. |
| Selected image | A small panel with Alt text and Caption fields, and Remove. |
| Uploads | Alt text starts empty, so Checks asks for it. Today it is the file name. |
| Notes | Visual notes (`kind: "visual"`) show in the editor. Other notes stay hidden, as today. |
| Export (`docHtml.ts`) | A captioned image becomes `<figure><img …><figcaption>…</figcaption></figure>`. `wpConvert.ts` already turns that into a WordPress image block with its caption. Every image gets `width`, `height` and `loading="lazy"`. |
| WordPress upload | The file name comes from the alt text, like `intercom-pricing-page.webp`. The featured image's alt text comes from `meta.imageAlt`. |
| Checks | The Visuals group from section 3. |

Other CMSs (Webflow, Shopify, HubSpot, Ghost, Wix) keep linking to our bucket, as today. Uploading body images to them is a separate change.

## 9. The skill

`src/lib/skills/defs/writing.ts` gets a `visual-planning` System skill. Its steps:

1. Read the map. For each part, decide whether a reader would understand it faster, or trust it more, with a picture. Write down why. A part with no good reason gets nothing.
2. Use the table below to pick the kind.
3. For a screenshot, pick the page that matches the article. Use `find_pages` on the homepage when the brief gives only a domain. A pricing article shows the pricing page and a feature article shows the feature page. In a list of tools or products, every tool's own part gets a screenshot of that tool's page (the page that fits the article), even when the part is short. When the part has no link to the tool's own site, run `find_pages` on the tool's homepage domain: guess the domain from the name, and use the brief's links to check it. Use focus words when the part talks about one spot on the page.
4. Look at every image you get back. Take it again, with other focus words or another page, when something covers the page, it asks for a login, it shows an error or it's the wrong page. After 2 bad takes, leave a note instead.
5. Place each good visual with alt text (one plain sentence saying what it shows, with its numbers) and a caption. Screenshot captions name the page and the month: "Intercom pricing page, December 2026". Chart captions name the source.
6. Call `finish` with one line on what you added and what you left as notes.

| The part... | Kind |
|---|---|
| names a product, tool or site the reader may try | screenshot of the page that fits the article |
| walks through a public screen | screenshot focused on the spot the text describes |
| compares 3 or more numbers | chart |
| explains a process with 3 or more steps | steps |
| compares 2 or 3 options on the same traits | comparison |
| lists things to check or do | checklist |
| explains the parts of a page or a thing | anatomy |

Skip:
- the intro, definitions, opinions, the FAQ and the conclusion, unless a row above fits
- parts under 80 words, except a tool's own part in a list
- stock photos, faces and decoration
- pages behind a login
- a second visual in a part, except a part that covers more than one tool

A workspace's copy can change any of this. Section 4's limits still apply.

## 10. Later: the text writer on the same runtime

Not in this plan. When visuals have shipped, moving the text writing onto the runtime would mean:

- Tools such as `read_source`, `write_part`, `check_facts`, `score` and `read_brand_voice`, built from the current pipeline's functions.
- A writing skill that holds what the outline and section prompts hold today.
- A side-by-side test on the 20 recorded topics in `writerFixtures.ts`, with the current score and judge, before switching.

## 11. Cost

| Item | Estimate |
|---|---|
| Model (Sonnet 5.5) for a 12-tool list: about 15 turns and 14 images seen, with the system prompt and tools cached | about $0.40 to $0.80 |
| Screenshots | worker time only; free when cached |
| Tasks: Add visuals on its own | 30 (`TASK_COST.visuals`) |
| Tasks: inside Write draft | included in the article's tasks |

## 12. Rollout

1. Build it behind `ai_settings.visualAgent`, on for our own workspaces.
2. Run Add visuals on the Momos draft and 10 recorded topics. Compare the results with the two good posts.
3. Turn it on for everyone. Write draft uses the agent, and the old image step stops running.
4. Two weeks later, delete the old image planning: the outline's image rule, `withExampleShots`, the image step in `runDraft` and the H2 matching in `buildDoc`.
