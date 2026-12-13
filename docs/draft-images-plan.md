# Draft images: an image skill the agent follows

## The idea

The agent decides where an image helps the reader, and which kind, while it writes the outline. The rules for that decision live in a skill, so they can be changed without touching code:

- **Image planning**, a System skill that ships with the app. It holds the default rules.
- A workspace can copy it on the Skills page and edit it ("never screenshot competitors", "use our product shots", "a chart in every pricing post"). The writer uses the workspace's copy when there is one.
- On the outline screen, a person can still edit or remove any planned image (this already works).

A second short pass after the draft is written re-checks the plan against the final text, using the same skill.

## How it fits today's code

| Piece | Today | Change |
|---|---|---|
| Skills | `src/lib/skills/` holds System skills. `skillsOf` in `src/lib/ask.ts` loads workspace and personal skills from `ask_skills`. The writer already uses writing skills as a cached system prompt (`STYLE_SYSTEM`). | Add an `image-planning` System skill. The writer loads it the same way. |
| Outline | `briefPrompt` in `writerBrief.ts` has one fixed image rule (line 401). | Replace that rule with the skill, sent as the outline call's system prompt. |
| Placement | Images match an H2 by exact text. Tools under H3s get nothing, and a renamed H2 loses its images. | Images point at an outline part by id, and say where in it they go. |
| Making images | The worker takes screenshots and draws charts and diagrams (`scripts/worker.mjs`, `writerImagesServer.ts`). | Add focus and page choice to screenshots, plus a screenshot cache. |

## The skill

`src/lib/skills/defs/writing.ts` gets one new entry. Its SKILL.md says:

```md
---
name: image-planning
description: Decides where an image helps the reader of an article, which kind, and what it shows. The writer reads it when it plans the outline and when it checks the finished draft.
---

# Image planning

For each part of the outline, ask: would the reader understand this part faster,
or trust it more, with a picture? Add an image only when the answer is yes, and
say why in one line. A part with no good reason gets no image.

## When an image makes sense

| The part... | Use | Shows |
|---|---|---|
| names a product, tool or site the reader may try | screenshot | the page that matches the article: the pricing page in a pricing article, the feature page in a feature article, the homepage in a "best tools" list |
| walks through a public screen or page | screenshot | that screen, focused on the part the text talks about |
| compares 3 or more numbers (prices, scores, counts) | chart | the numbers from the text, with their source |
| explains a process with 3 or more steps | steps | the steps in order |
| compares 2 or 3 options on the same traits | comparison | the options side by side |
| gives things to check or do | checklist | the items |
| explains the parts of a page or a thing | anatomy | the parts, labeled |
| shows the brand's own product doing the thing | brand shot | a screen from the brand's media in Knowledge |
| has a comparison table of tools | logos | each tool's logo in its row |

## When it doesn't

- The intro, definitions, opinions, FAQs and the conclusion, unless a row above fits.
- A part that is only a few sentences long.
- Decoration, stock photos and people's faces.
- A page behind a login.
- Two images in a row. At most one per part, except one screenshot per tool in a tool list.

## For each image, give

- part: the outline part's id
- where: "top" (right under the heading), "after: <words from a paragraph>", or "end"
- kind, why (one line), shows, alt (one plain sentence), caption
- screenshot: url and focus (words on the page to center on, or empty for the top)
- chart: each number with its label, and the source it comes from
```

A workspace's edited copy can change any of these rules. The code still enforces the safety limits in the next section, whatever the skill says.

## The rules code enforces

The skill decides. Code only blocks what must never ship:

- Every chart number must appear in the article text (`unsupportedNumbers`, today).
- A screenshot URL must pass `vetPage`: public address, robots.txt allowed (today).
- At most 32 images a draft (today).
- An image with no `why`, or with a kind the skill doesn't list, is dropped from the outline.

## The algorithm

```
outline(brief):
  skill = workspaceCopy("image-planning") ?? systemSkill("image-planning")
  plan  = claude(system = skill + house rules, prompt = briefPrompt(...))
  plan.images = clean(plan.images)               // limits above, parts must exist

draft(brief):
  ... write sections, flow, style, score (today) ...
  images = recheck(skill, finalText, plan.images)   // step A
  rows   = queue(images)                            // step B
  wait for rows (up to 4 min + 30 s per image)
  doc    = place(doc, rows)                         // step C
```

### Step A. Recheck against the final text

One short Claude call with the same skill. Input: the final draft and the planned images. It may:

- **keep** an image
- **move** it, when its part was merged or split
- **drop** it, when its part was cut or no longer needs it
- **add** one, when the draft gained a part that fits a rule (for example a tool the outline didn't have)

It returns the final list in the same shape. The code limits apply again.

### Step B. Make each image

**Screenshots**

1. If the skill gave a homepage URL but the article wants another page (pricing, a feature), read the homepage links and pick the one whose path or text matches (`/pricing`, "Pricing"). Fall back to the URL given.
2. Look in the cache: `shots/{host}{path}/{YYYY-MM}.webp`. Use a copy from the last 60 days.
3. If there is none, the worker opens the page at 1440 × 900, accepts cookies and hides pop-ups (today). If the image has a `focus`, it scrolls to the first visible element with those words and clips the shot around it. If the words aren't found, it uses the top of the page.
4. Reject a blank page, a bot wall, a login wall or a 404 page. Try the homepage once, then give up.
5. Save as WebP in the cache.

**Charts and diagrams**: one Claude call writes the specs and the worker draws them (today).

**Brand shots**: pick the image from the brand's Knowledge media whose name or description best matches `shows`.

**Logos**: the tool's favicon at 64 px, copied into the bucket.

### Step C. Place each image

1. Find the outline part by id, at any heading level.
2. Put the image at `where`: under the heading, after the paragraph with those words, or at the end of the part.
3. If the part or the words can't be found, put the image in an "Images to place" note at the end of the article. Nothing is dropped without a note.
4. A failed image becomes a note in its spot: "Add screenshot: Intercom pricing page".
5. Alt text and caption come from the plan. Screenshot captions get the capture month: "Intercom pricing page, December 2026".

## Drafts without an outline

The Library grid, Zippie `refresh_page`, MCP drafts and imports have no outline. For them, an **Add images** button runs Step A on the draft as it is, with an empty plan, then steps B and C. It skips parts that already have an image, so running it twice adds nothing. This also fixes old drafts like Momos.

## Checks panel

One Images line: how many images, how many failed, and a warning for any open "Add screenshot" note or "Images to place" note.

## Code changes

| Change | File |
|---|---|
| `image-planning` System skill | `src/lib/skills/defs/writing.ts` |
| Load the workspace copy or the System skill for the writer | `src/lib/writerServer.ts` (reuse `skillsOf` from `ask.ts`) |
| Outline call uses the skill as its system prompt; drop the fixed image rule; add `part`, `where`, `why`, `caption`, `focus` to `BriefImage` | `writerBrief.ts`, `writerImageTypes.ts` |
| Step A recheck call | `writerImages.ts`, `writerDraft.ts` step "images" |
| Page choice, focus, cache, WebP | `writerImagesServer.ts`, `scripts/worker.mjs`, `/api/writer/image-done` |
| Place by part id with the "Images to place" fallback | `writerImages.ts` (`imageNodes`), `writerDraft.ts` (`buildDoc`) |
| Add images button and Checks line | editor toolbar, `ArticleReview.tsx` |
| Remove `withExampleShots` and H2 text matching | `writerBrief.ts`, `writerDraft.ts` |

## Tests

- The outline uses the workspace's copy of the skill when it exists, else the System one.
- `clean`: drops an image with no `why`, an unknown kind, or a missing part.
- Step C: places under H2, H3 and H4 parts; "after" finds the paragraph; a missing part goes to "Images to place".
- Page choice: a pricing article picks `/pricing` from the homepage links.
- Cache: a shot from this month is reused; one older than 60 days is taken again.
- The Momos draft through Add images gets a screenshot under each of its 12 tools.
