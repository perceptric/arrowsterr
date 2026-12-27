# Zippie skills, the writer persona and every anti-AI writing skill

> **Replaced in December 2026.** The writing skills, house rules, style passes and their scripts described here are gone. Articles are now written like sample articles: see `docs/agentic-writing.md`. The rest of this page is kept as history.

Three changes:

1. **The writer uses every writing skill we use for Perceptric**, so drafts read like a careful person wrote them in the brand's own voice.
2. **Zippie gets Skills and Knowledge the way Otto has them in Omniscient**, and takes over technical SEO and internal linking as skills he runs in chat.
3. **Onboarding learns the brand and builds a full writer persona** before the first draft.

The current draft editor stays as it is. Written November 13, 2026.

---

## 1. Where we start

| Piece | Today | Change |
|---|---|---|
| Writer style passes | 5 skills in `skills/` (humanizer, anti-ai-writing, writing-enforcer, proofread, claim-boundary-checker) as one cached system prompt (`writerStyle.ts`) | All 23 writing skills, each placed at the step it fits (section 2) |
| Voice | The Perceptric voice with the brand's name, plus a pasted sample (`brandSetup.ts`, `houseRules.ts`) | A full writer persona built at onboarding (section 4) |
| Zippie skills | 7 short built-in instructions (`zippieSkills.ts`) that a workspace can turn off or add to | Playbook skills in the Agent Skills format, in 3 scopes, picked by `/` or by Zippie himself (section 3) |
| Zippie Knowledge | Files, links and notes (`ZippiePage.tsx`, `read_knowledge`) | Kept, with Add to Knowledge from chat and pages by kind, as in Omniscient |
| Technical SEO | Removed as pages and saved crawls (PR 133) | Zippie runs the checks on demand in chat, with no saved crawl (section 3.2) |
| Fixes on the site | `propose_changes` with plays alt, meta, schema, faq, links (`plays.ts`), each waits for approval | New plays for redirects, broken links, canonicals and robots rules, all still waiting for approval |

---

## 2. Every anti-AI writing skill, and where it runs

The writer runs these in order on every draft. The same skills are also Zippie skills, so a person can run any of them on any text in chat. Each keeps its license file (MIT, Apache 2.0 or CC-BY-SA 4.0) in `skills/`.

| Step | Skill | What it does in the writer |
|---|---|---|
| Persona | `voice-profiler` | Builds the brand's writer persona at onboarding (section 4) |
| Research | `writing-fragments` | Turns the research into frozen fact notes, one fact per note with its quote |
| Order | `writing-beats` | Orders the points so each builds on the one before |
| Draft | `writing-shape` | Writes block by block: prose for argument, lists only for parallel items, tables for repeated shapes |
| Draft | `draft-content`, `content-creation` | Channel rules: title, meta, H2s, FAQ, CTA |
| Claims | `claim-boundary-checker` | A ledger of every claim: supported, unsupported or uncertain, each fixed |
| Lint | `perceptric-writer` lint, ported to `houseLint.ts` | Code checks: dashes, contrast lines, lists of three, recap endings, paragraph length, reading level |
| AI tells | `anti-ai-writing` (strict review) | Finds banned words, banned structures and the deeper tells (stated morals, tidy endings, vague references) |
| AI tells | `humanizer` | The Wikipedia "Signs of AI writing" patterns |
| AI tells | `writing-enforcer` | The 47-pattern check as a second opinion |
| Structure | `proseshape` | Fixes default shapes: hook, three tips, upbeat close, epilogue paragraph |
| Voice | `humanize` | Rewrites flagged lines in the brand's persona (from step 1) |
| Voice | `brand-review` | Flags lines that could sit on any other blog and sections with no named thing |
| Simple | `plain-language`, `orwells-rules` | Short everyday words at the persona's reading level, no dead phrases |
| Facts | `humanizer-en` post-edit audit, ported to `factAudit.ts` | After every rewrite: no number, date, name, quote, link or hedge changed. A changed line goes back |
| Copyedit | `redline-edit` (medium) | Errors, consistency, wordiness |
| Length | `cut-to-length` | Only when the brief sets a word target |
| Series | `style-sheet` | Keeps spellings and terms the same across a brand's posts |
| Proof | `proofread` | Ship or Hold. Hold keeps Publish off |
| Update | `content-refresh` | For Update a live page: dated facts marked current, stale or to check |
| Routing | `writing-quality-router` | Zippie only: picks the right skill when someone asks to "fix this text" |
| Not used | `business-writing`, `business-writing-intent-enforcer`, `journalism-ap` | Memos and press releases. Available as Zippie skills, outside the article writer |

**How the text goes in:** each skill's rules are rewritten as our own short checklists (as `STYLE_SYSTEM` does today) and cached once for every article. Tool, file and script parts of a skill are left out. `node scripts/skills.mjs` rebuilds `skillText.ts` from `skills/`.

**What fixes are allowed:** only flagged lines are rewritten, and the fact audit runs after each pass. The lint runs again after every rewrite, since rewrites bring tells back.

---

## 3. Zippie skills

### 3.1 How skills work (taken from Omniscient)

- **Format:** a skill is a folder led by `SKILL.md` in the Agent Skills format: a name, a description that says when to use it ("Use it when..."), the tools it may call, then sections for When to use, When not to use, Steps, Hard calls, Output and Rules. Extra files hold long reference lists.
- **Scopes:** System (ours, read only, copy to change), Workspace (owners and admins edit) and Personal.
- **Picking:** type `/` in the chat to pick one, or Zippie picks one himself from the descriptions with `use_skill`. The answer shows "Used Site health check".
- **Saving from chat:** Create a skill and Add to Knowledge end in a card with Save. Nothing is written before the click.
- **Changes to a site** always go through `propose_changes` and wait for approval.
- **Checks:** a test makes sure every system skill names only tools Zippie has. Evals check that a plain sentence picks the right skill.

### 3.2 New tools Zippie needs

| Tool | What it does | Cost |
|---|---|---|
| `crawl_page` | Reads one page: status, redirects, title, meta, canonical, robots tags, hreflang, headings, links, images, structured data, word count | Free (our server) |
| `crawl_site` | Reads up to 200 pages from the sitemap and internal links, with the same fields | Free, about 2 minutes |
| `check_urls` | Status and redirect chain for a list of links | Free |
| `page_speed` | Google PageSpeed Insights for a URL, mobile and desktop | Free up to 25,000 a day (check) |
| `read_robots` | robots.txt and the sitemap index, read and checked | Free |
| `get_rankings` | The rank tracker's keywords and positions for a page or domain | Already paid in Traffic |
| `get_clusters` | Opportunities clusters, pillars and pages | Free |

New plays for `propose_changes`: `redirects` (a redirect map, on CMSs that support it), `fix_links` (swap or remove broken links), `canonical`, `robots` (AI crawler rules).

### 3.3 Every skill Zippie can run

**Technical SEO**

| Skill | What it does | Tools |
|---|---|---|
| Site health check | Crawls up to 200 pages and reports errors, redirect chains, broken pages, noindex pages, canonical problems, duplicate titles and descriptions, thin pages and orphan pages, most harmful first | `crawl_site`, `check_urls` |
| Page audit | Checks one URL from top to bottom and lists each fix with the reason | `crawl_page`, `page_speed` |
| Indexing check | robots.txt, sitemap, noindex, canonicals and blocked files: what Google can and can't reach | `read_robots`, `crawl_site` |
| Page speed | Core Web Vitals for key page types, with fixes in plain words | `page_speed` |
| Broken links and redirects | Finds broken internal and outside links and proposes redirects or swaps | `crawl_site`, `check_urls`, `propose_changes` (fix_links, redirects) |
| Structured data | Checks JSON-LD and adds Article, FAQ, HowTo, Product or LocalBusiness where it fits | `crawl_page`, `propose_changes` (schema) |
| Image check | Missing alt text and oversized images | `crawl_site`, `propose_changes` (alt) |
| Canonicals and duplicates | Finds duplicate pages and proposes the right canonical | `crawl_site`, `propose_changes` (canonical) |
| Hreflang check | Language and region tags that point back to each other | `crawl_site` |
| Site move check | Compares an old URL list with the new site and builds the redirect map | `check_urls`, `propose_changes` (redirects) |
| AI crawler access | Which AI bots robots.txt lets in (GPTBot, ClaudeBot, PerplexityBot, Google-Extended) and the rules to change | `read_robots`, `propose_changes` (robots) |
| llms.txt writer | Writes the site's llms.txt (exists today) | `get_site_content` |

**Internal linking**

| Skill | What it does | Tools |
|---|---|---|
| Cluster link plan | For one cluster: which pages link to the pillar, which the pillar links to, and the anchor for each | `get_clusters`, `crawl_site` |
| Add internal links | Links a post to up to 3 related pages using words already in the text (exists as a play) | `propose_changes` (links) |
| Orphan page rescue | Pages nothing links to, and the older posts that should link to them | `crawl_site`, `propose_changes` (links) |
| Link a new post | When a post goes live, adds links to it from 3 to 5 older posts | `get_site_content`, `propose_changes` (links) |
| Anchor text review | Anchors that are vague ("click here") or repeat the same exact keyword too often | `crawl_site` |
| Cannibalization check | Two pages fighting for one keyword, and whether to merge, redirect or split | `get_rankings`, `get_clusters`, `crawl_page` |

**On-page and content**

| Skill | What it does | Tools |
|---|---|---|
| Meta titles and descriptions | Exists | `propose_changes` (meta) |
| FAQ sections | Exists | `get_prompt_answers`, `propose_changes` (faq) |
| Content refresh | Marks each dated fact on a live page current, stale or to check, then plans the update (`content-refresh`) | `crawl_page` |
| Answer-first rewrite | Rewrites a section so it answers the question in the first sentence, the way AI answers and featured snippets quote | `crawl_page`, `get_prompt_answers` |
| Content brief | A brief for one keyword from the top pages and AI answers | `find_content_gaps`, `get_prompt_answers` |
| Write outline | Picks a piece from the Editorial Calendar and starts the writer's outline, with headings built from real searches | `get_content_plan`, `write_outline`, `writing_status` |
| Write article | Picks a piece from the calendar and writes it start to finish: outline, then draft, without stopping | `get_content_plan`, `write_article`, `writing_status` |
| Landing page | Splits keywords into blog posts and landing pages, then writes the landing pages from 50 real ones (`write-landing-page`, `landingPages.ts`) | `get_content_plan`, `update_content_plan`, `write_article`, `publish_article` |

**AI visibility**

| Skill | What it does | Tools |
|---|---|---|
| AI visibility review | Exists | `get_ai_visibility`, `get_visibility_trend` |
| Competitor teardown | Exists | `get_competitors`, `get_prompt_answers` |
| Prompt finder | Suggests prompts to track from the plan and the market | `get_content_plan`, `add_prompts` |
| Cited source outreach | Sources AI cites that never mention the brand, and what to pitch each one | `get_cited_sources` |
| Community replies | Exists | `get_prompt_answers` |

**Research and reporting**

| Skill | What it does | Tools |
|---|---|---|
| Content gaps | Topics competitors rank or get cited for that the brand doesn't cover | `find_content_gaps` |
| Cluster review | Checks the Opportunities clusters and suggests merges or splits | `get_clusters` |
| Rank drop explainer | Why a keyword fell: page changes, new competitors, lost links, a split between two pages | `get_rankings`, `crawl_page` |
| Monthly SEO report | Rankings, AI visibility, posts published and the next 3 moves | `get_rankings`, `get_ai_visibility`, `get_content_plan` |

**Writing (the anti-AI skills from section 2, for any text in chat)**

Writer persona, Humanize in our voice, Anti-AI review, 47-pattern check, Fix default structure (ProseShape), Claim check, Fact-safety check, House lint, Plain language, Brand review, Copyedit, Proofread, Cut to length, Style sheet, Business writing (memos and plans), Press release (AP style). Each says which text it's for, and "Fix this text" picks one through the router.

**Helpers (from Omniscient)**

Create a skill, Add to Knowledge (pages by kind: "Competitor: Acme", "Product: Glide 3", "Persona: Stride writer").

That's 52 skills in all: 12 technical SEO, 6 internal linking, 7 on-page, 5 AI visibility, 4 research and reporting, 16 writing, 2 helpers.

**Update, December 25, 2026:** There are 100 now. Writing has 11 more for parts of a piece (`defs/writing.ts`): headlines, introductions, endings, subheadings, transitions, calls to action, layout, reader questions, counterarguments, repetition and summaries. Two groups are new. Writing style (`defs/style.ts`, 18) changes how a text sounds: a style guide, AP, Chicago, US and UK English, tone, rhythm, active voice and so on. Writing formats (`defs/formats.ts`, 18) drafts one kind of text, such as a newsletter, a case study or an ad, and now holds Business writing and Press release. Typing a group's name after / lists all of its skills, and Zippie's own list has room for 130 (`CATALOG_MAX`).

---

### 3.x Automations and the chats sidebar

With several brands, the list shows the chats about the brand on screen, with a switch to All brands. The chats sit in the app's own sidebar, under its pages: Pinned, Content writing, Automation runs and Recents (`ChatsList.tsx`). New chat and the search over the chats share the top row. Knowledge, Skills, Automations and Email reports are the four tabs of Zippie Training (`ZippieTraining.tsx`), and the pages in its menu; each keeps its own address.

Onboarding fills in Knowledge from what its research learned: About, Who buys and Competitors pages for the brand (`brandKnowledge.ts`, `api/knowledge-fill`). Anyone with an empty Knowledge can type a website to get the same pages. A page that's already there is never changed. The writer skips pages read from another brand's site in the same workspace (`brandOfPage`).

Automations (`/automations`, `AutomationsPage.tsx`; `/scheduled` still opens it) are small workflows Zippie runs for you. Each one is a trigger and a list of steps, built on a canvas the way you'd build an email flow. Open one and you get two tabs: Build, where the trigger sits on top and the steps run down below it, and Runs, where each run shows up step by step.

**Triggers.** One of three things starts an automation:

- **When I press Run.** It runs only when someone presses Run. These have no on or off.
- **On a schedule.** Every day, weekdays, every week or every month, at an hour in a time zone. The worker's 10-minute tick starts each one that's due. A missed time runs once when the worker is back, so it never catches up one by one.
- **When something happens.** One of the app's events: the daily AI check, a visibility alert, a brief that's ready, a page going live, an outside draft coming in or changing, or an AI Shopping alert. These are the same events webhooks get (`integrationTypes.ts`), sent from the same `dispatch` in `integrations.ts`, and they reach automations on every plan. With more than one brand, you can limit it to one brand. Zippie reads the event's details with the first Ask Zippie step.

Scheduled and event automations start as drafts. Turn on lets them run; the person who turns one on is the person it runs as.

**Steps.** Press + between two cards to add a step there, and click a card to change it in the side panel. An automation holds up to 12 steps.

- **Ask Zippie** sends an instruction, with an optional skill, into the run's chat. Each one uses tasks, like a message.
- **Wait** pauses the run for some hours or days, up to 30.
- **Send email** sends Zippie's latest answer in the run to you, the admins or everyone, with a link to the chat.
- **Post to team chat** sends the latest answer to the Slack, Teams or Discord set up in Settings. With none set up, the step is skipped and the run carries on.

An automation can run once it has an Ask Zippie step and every Ask Zippie step has words. Until then the builder says what's missing, and Run and Turn on wait. The builder saves as you type.

**Runs.** Run and each trigger make an `automation_runs` row with a copy of the steps, so changing the automation doesn't change a run that's already going. The worker runs one step per `zippie_task` job and queues the next; a Wait queues it for later. All of a run's answers land in one chat, named like "Weekly AI check · Dec 21", under Automation runs in the sidebar. A run fails, and says why, when the workspace is out of tasks or the person it runs as has left the workspace; leaving also turns the automation off.

**Code.** In the code and database an automation is a "task" (`zippie_tasks`). The pure parts (triggers, steps, checking one, the next run, which automations an event starts) are in `src/lib/zippieTasks.ts`, tested in `tests/zippieTasks.test.ts`. The run engine is `src/lib/zippieTasksServer.ts`, the API is `/api/zippie-tasks`, and the email is `automationEmail` in `journeyEmails.ts`. `supabase/113_zippie_tasks.sql` makes the table and adds `ask_threads.task_id`; `supabase/114_automations.sql` adds triggers, events and steps, moves old one-instruction tasks into an Ask Zippie step, and makes `automation_runs`. The worker runs both files on its own. A workspace keeps up to 25 automations, and only the person who made one, or an editor, can change it.

## 4. The writer persona at onboarding

This step is required. The first draft waits for it.

**What it reads** (on the server, while the person answers the onboarding questions):

1. The homepage, the about page and up to 5 product or service pages.
2. Up to 8 of the brand's own blog posts, newest first, from the sitemap.
3. Anything the person adds: a link to a post they like, or a pasted sample.

**What it builds** (the `voice-profiler` method, one Sonnet call plus code stats):

- **Voice stats in code** from the brand's own posts: sentence and paragraph length, "we", "I" or "you", contractions, reading grade, list and heading habits.
- **The persona:**
  - who the writer is (only what the site says), the reader, and the point of view the brand argues
  - tone words, words to use and words to avoid, and how to write the brand's name
  - approved proof: each number or client result the site states, with its URL
  - claims to never make
  - the CTA
- **A sample paragraph** in that voice, for the person to approve.

**What the person sees:** the last onboarding step, "Your writer". It shows the persona card and the sample paragraph, with Edit and Looks right.

**Where it's saved:** in `brand_voices` (voice, sample and persona) and as a Knowledge page "Persona: {Brand} writer". The writer and Zippie both read it.

**With no blog:** it uses the homepage copy for tone and the house rules for the rest. A line says "Add 2 posts you like to make it sharper".

**Rules it never breaks:** no invented experience, clients, numbers or stories. A gap becomes a question on the card.

---

## 5. Phases

| Phase | Weeks | Ships | Done when |
|---|---|---|---|
| 1. Writer persona at onboarding | 1.5 | Reading, voice stats, persona, "Your writer" step, saved to voice and Knowledge | On the 20 recorded topics' brands, every persona has only facts from the site, and its sample paragraph passes the house lint |
| 2. All writing skills in the writer | 2 | `skillText.ts` from all skills, the new passes in section 2, `houseLint.ts`, `factAudit.ts` | On the 20 baseline topics, house rule findings fall from 4.6 per article to under 1, and no fact changes through the passes |
| 3. Skills like Omniscient | 1.5 | `SKILL.md` format, 3 scopes, `/` menu, `use_skill`, Create a skill, Add to Knowledge, evals | Evals pick the right skill on 35 plain sentences |
| 4. Technical SEO and linking skills | 2 | The tools in 3.2, the new plays, the 18 technical and linking skills | Each skill runs on 3 test sites and every proposed change waits for approval |
| 5. The rest of the catalog | 1 | On-page, AI visibility, research, reporting and writing skills in chat | Every system skill names only tools Zippie has |

**Status, November 13, 2026:** Phases 3, 4 and 5 shipped in #136. The sidebar has Home and Zippie tabs, the chat bar floats on every page and opens Zippie on the right, and Skills and Knowledge have their own pages. All 50 system skills and the new tools are live. The skill-picking evals and the 3-site runs are still to do.

**Update, December 17, 2026:** The Home and Zippie tabs are gone. Zippie is the Home page (`/home`, and `/` lands there): a greeting, the chat box, suggestions and a This week card with ready drafts, articles being written and the change in AI visibility against last week. The sidebar has New chat, Home, the modules and then the chats. Skills and Knowledge left the sidebar: the Skills and Knowledge buttons in every chat box open the skills menu (with All skills) and the Knowledge panel (with Add page). Their full pages moved to `/skills` and `/knowledge`; the old `/zippie` addresses still work.

**Phase 1 shipped (writer persona).** Onboarding starts building the persona as soon as the site is read, and "Your writer" is the last step: the persona card, the measured voice stats and the sample paragraph, with Edit and Looks right. Saving writes the voice and the persona to `brand_voices` (087), the brand's own posts as the voice sample when it has none, and the Knowledge page "Persona: {Brand} writer". Every writer prompt now carries the persona: who writes, the point of view, approved proof and claims to never make. Brand > Tone of voice shows it with Edit and Build again. Code: `src/lib/writerPersona.ts` (pure), `writerPersonaRead.ts`, `writerPersonaServer.ts`, `/api/writer-persona`, `src/components/WriterPersona.tsx`.

Tried on 5 real brands (perceptric.com, ahrefs.com, basecamp.com, allbirds.com, stripe.com) with `scripts/writer-persona-try.mjs`: 53 of 54 proof lines quoted their page word for word and were kept, the one that didn't was dropped, every sample paragraph passed the house rules on the first try, and a build took 12 to 25 seconds. 
**Phase 2 shipped (every writing skill in the writer), with the lint target not yet met.** The writer now runs: the house lint with the Perceptric `lint.py` ported (`houseLint.ts`), the review and fixes, a second fix round for what the lint still finds, code-only fixes (`tidy.ts`: straight quotes, a repeated feeling adverb dropped, long paragraphs split), a polish call with proseshape, brand-review, plain-language, orwells-rules and redline-edit against the writer persona (`writerPolish.ts`), and a proof that returns Ship or Hold (`proofDraft`). Every rewrite and every edit passes the fact audit (`factAudit.ts`, the `post_edit_audit.py` port) or is thrown away.

Run on the 20 recorded topics (`tests/fixtures/writer/phase2/summary.json`):

| Measure | Baseline | Phase 2 |
|---|---|---|
| House lint findings left, under today's full lint | 7.8 per article | **3.4 per article** |
| Of those: repeated feeling adverbs, long paragraphs | 31 | 0 |
| Of those: banned words | 26 | 6 |
| Of those: short sentences (6 words or fewer) | 59 | 31 |
| Of those: sentences over 35 words | 39 | 32 |
| Facts changed by the passes | not measured | **0 in 20 articles** (62 section rewrites and 39 edits refused by the audit, 345 edits kept) |
| Proof | none | 15 Ship, 5 Hold, each Hold a real problem (a count that doesn't match its list, a lead-in sentence repeated across a listicle) |
| Numbers with no match in the research | 3 of 248 | 3 of 275 |
| Time and cost | about 4 minutes, $1.01 an article | about 4.7 minutes, $1.19 an article (check) |

The target was under 1 finding an article. What's left is almost all sentence length.

**Phase 2b shipped: 0.7 findings an article, under the target of 1.** Three changes, measured by replaying them on the 20 Phase 2 articles (`scripts/writer-2b.mjs`, results in `tests/fixtures/writer/phase2/summary-2b.json`):

| Step | Findings an article | Sentence-length findings (all 20) |
|---|---|---|
| Phase 2 as shipped | 3.4 | 63 |
| One sentence splitter that knows initials and abbreviations (`sentences.ts`), and a short line with a link counts as a call to action | 2.6 | 44 |
| Code splits a sentence over 35 words at a semicolon or before ", and you/we/it/they" (`tidy.ts`) | 2.4 | 40 |
| The length round: each section with a short or long sentence rewritten once, changing nothing else | **0.7** | 7 |

Half of the old short-sentence findings were not sentences at all: "A.O. Smith" and "U.S." split into fragments. The five copies of the splitter are now one. The length round rewrote 33 sections and the fact audit passed all 33. It adds about $0.09 an article ($1.77 for the 20, check). What's left: a few banned words that are names in the article (Empower, Synergy Companies, credit utilization) and a few short questions used as headings.

About 8 weeks for one engineer. Phase 2 is the same work as Phase 5 of `docs/draft-and-write-build.md`, so they ship together.

---

## 6. Running cost

Claude Sonnet 5.5 at $2 in and $10 out per million tokens (check). Beta is 50 teams, Growth 500. Assumes 3 new brands a team in the first month and 10 articles a team a month.

| Line | Each | Beta a month | Growth a month |
|---|---|---|---|
| Writer persona (pages read free, 1 call: measured about 19K in and 2.5K out on 5 brands) | ~$0.06 a brand | ~$9 in the first month, ~$2 after | ~$90 first month, ~$20 after |
| Polish pass, round 2 fixes and the bigger cached skill text (measured: $1.19 against the $1.01 baseline) | ~$0.18 an article | ~$90 | ~$900 |
| Length round (Phase 2b, measured $0.09 an article) | ~$0.09 an article | ~$45 | ~$450 |
| Zippie skill runs (20 a team a month, ~$0.10 each) | ~$0.10 a run | ~$100 | ~$1,000 |
| Crawls, link checks, robots | our VPS | $0 | $0 |
| PageSpeed Insights | free quota (check) | $0 | $0 |
| **Added a month** | | **~$237** (first month ~$244) | **~$2,370** (first month ~$2,440) |

The voice check, claim ledger, copyedit and proof passes are counted in `docs/draft-and-write-build.md` and are left out here.

**Update, December 17, 2026 (later):** The chats left the sidebar. Every page header has Ask Zippie, which opens the panel on the right. The panel's header and Home's header have a Chats menu: search, the Content writing chats first, then the rest by day, with Delete on each row. The Writer's Recent writing list opens the same menu from All chats.

**Update, December 24, 2026:** Zippie links to pages and pieces in his replies, and a click opens them beside the chat (`src/lib/appPages.ts` lists the pages he may link to). "Show my drafts" puts a live list of the drafts in the chat (`show_drafts`, and the Drafts to review skill). The / menu ends with the app's pages.

**Update, December 24, 2026 (later):** Zippie's second sidebar is gone; its chats moved into the main one. Under his latest answer Zippie offers three follow-ups (`src/lib/followups.ts`): Haiku writes them once the answer is done, the best one is marked Recommended, a press sends one and the plus puts it in the chat box to change first. They're saved with the answer, so they're there when the chat is opened again.
