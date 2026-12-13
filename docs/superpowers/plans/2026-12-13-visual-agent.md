# Visual Agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An agent that reads a finished article, decides where a screenshot, chart or diagram helps, makes it, looks at it and places it, guided by an editable skill.

**Architecture:** A general agent runtime (`src/lib/agent/`) runs a Claude tool loop inside `agent_run` jobs and pauses while the Fly worker makes images. The visual tools (`src/lib/visuals/`) record placements, and on finish the runtime applies them to the latest copy of the article. Write draft, an Add visuals button, Zippie and MCP all start the same run.

**Tech Stack:** Next.js 16, TypeScript, Supabase (Postgres, storage bucket `doc-images`), Anthropic SDK 0.131 (`messages.create` with tools), TipTap 2, Playwright in `scripts/worker.mjs`, `node --test`.

**Spec:** `docs/draft-visuals-design.md`

## Global Constraints

- Follow `CLAUDE.md`: one stylesheet (`src/app/globals.css`), change rules in place, tokens only, reuse existing parts.
- No magic numbers. Every limit is a named const (a hook blocks raw numbers).
- Pure modules import with relative paths ending in `.ts`, so `node --test` can load them (see `src/lib/writerBrief.ts` imports).
- Limits (spec section 4): `MAX_TURNS = 40`, `MAX_RENDERS = 30`, `MAX_TAKES_PER_URL = 3`, `RUN_MS = 15 * 60_000`, `MAX_COST_USD = 2`, `RENDER_WAIT_MS = 4 * 60_000`, `TURN_BUDGET_MS = 90_000`.
- Map limits: `PART_CHARS = 1500`, `MAP_CHARS = 60_000`. Alt text: 1 to 160 characters, must not start with "Image of" or "Picture of".
- Cache: `SHOT_CACHE_DAYS = 60`. Screenshot clip: `FOCUS_TOP_PAD = 80`, `FOCUS_MAX_H = 1400`. WebP quality `0.86`.
- Model: `writerModel()` from `src/lib/writerServer.ts`. Cost through `charge("claude", claudeCost(...))` as `src/lib/ask.ts:423` does.
- `TASK_COST.visuals = 30` for a run on its own. A run started by Write draft costs nothing extra.
- MCP messages for brand keys never say "Arrowsterr", "Zippie" or "in the app" (`tests/whiteLabel.test.ts`).
- Everything ships behind `ai_settings.visualAgent` (boolean, default false).
- Before each commit: `npm run lint`, `npm test`, `npm run typecheck` pass.
- Commit trailer on every commit:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01M8mVGqHtYkkmoEdYekVaYc`

## Review Focus

1. **A person edits the article while the run works.** Placements land by heading text in the latest copy. Their edits stay, and the old copy is in `doc_versions`. Test in Task 3 and Task 9.
2. **A job retries after a crash mid-run.** No visual is added twice and no tool call runs twice. Test in Task 3 (`visualId` skip) and Task 4 (resume with results already saved).
3. **An article with no tools in it (a how-to).** The run may place zero screenshots and finish cleanly. The featured image is still made. Test in Task 9.
4. **Add visuals runs twice on the same article.** Parts that already have a visual show `visuals: 1` in the map, and `place` refuses a second visual with the same source in a part. Test in Task 2 and Task 5.
5. **The model errors 3 times in a row, or a limit is hit.** Placements made so far are applied and a note says to run Add visuals again. Test in Task 4.

---

### Task 1: Tables for runs, the shot cache and run images

**Files:**
- Create: `supabase/108_visual_agent.sql`
- Test: `tests/visualAgentSql.test.ts`

**Interfaces:**
- Produces:
  - Table `agent_runs`: `id uuid pk`, `workspace_id uuid not null`, `kind text not null check (kind in ('visuals'))`, `doc_id uuid not null references docs on delete cascade`, `draft_id uuid null references writer_drafts on delete set null`, `status text not null default 'running' check (status in ('running','done','failed'))`, `messages jsonb not null default '[]'`, `waiting_on jsonb null`, `waiting_since timestamptz null`, `state jsonb not null default '{}'` (placements, notes, counters), `turns int not null default 0`, `cost_usd numeric not null default 0`, `errors int not null default 0`, `result jsonb null`, `created_by uuid null`, `created_at`, `updated_at`. Members of the workspace can read. Only the service role writes.
  - Table `page_shots`: `key text pk`, `url text`, `focus text`, `path text`, `width int`, `height int`, `page_title text`, `final_url text`, `focus_found boolean`, `taken_at timestamptz`. Service role only.
  - `writer_images`: `draft_id` becomes nullable; new columns `run_id uuid null references agent_runs on delete cascade`, `focus text null`, `page_title text null`, `final_url text null`, `focus_found boolean null`, `cache_key text null`; check `(draft_id is not null or run_id is not null)`; unique index `(run_id, n) where run_id is not null`.
  - `lease_writer_image` also leases rows whose `run_id` points to an `agent_runs` row with status `running`.
  - Kind check on `writer_images` stays as it is.

- [ ] **Step 1: Write the failing test**

```ts
test("108 makes agent_runs, page_shots and run rows in writer_images", () => {
  const sql = readFileSync("supabase/108_visual_agent.sql", "utf8");
  assert.match(sql, /create table if not exists public\.agent_runs/);
  assert.match(sql, /create table if not exists public\.page_shots/);
  assert.match(sql, /alter column draft_id drop not null/);
  assert.match(sql, /add column if not exists run_id uuid/);
  assert.match(sql, /draft_id is not null or run_id is not null/);
  assert.match(sql, /create or replace function public\.lease_writer_image/);
  assert.match(sql, /agent_runs[\s\S]*status = 'running'/);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/visualAgentSql.test.ts`
Expected: FAIL, the file doesn't exist.

- [ ] **Step 3: Write `supabase/108_visual_agent.sql`**

Start from `supabase/057_writer_images.sql` for the lease function and its grants, and keep `skip locked`.

- [ ] **Step 4: Run it to see it pass**

Run: `node --test tests/visualAgentSql.test.ts`
Expected: PASS

- [ ] **Step 5: Commit** `git add supabase/108_visual_agent.sql tests/visualAgentSql.test.ts && git commit -m "Add tables for visual agent runs and the shot cache"`

---

### Task 2: Article parts and the map

**Files:**
- Create: `src/lib/visuals/types.ts`, `src/lib/visuals/parts.ts`
- Test: `tests/visualParts.test.ts`

**Interfaces:**
- Produces (`types.ts`):

```ts
import type { DrawnKind } from "../imageTemplates.ts";
export type VisualKind = "screenshot" | Exclude<DrawnKind, "featured">;
export type PartRef = { id: string; level: 0 | 2 | 3 | 4; text: string; index: number }; // level 0 is the intro
export type Part = PartRef & { start: number; end: number; words: number; links: string[]; visuals: string[]; body: string };
export type Where = { at: "top" } | { at: "after"; words: string } | { at: "end" };
export type Visual = { id: string; kind: VisualKind; src: string; width: number; height: number; url?: string };
export type Placement = { visual: Visual; part: PartRef; where: Where; alt: string; caption: string };
export type VisualNote = { part: PartRef; text: string };
```

- Produces (`parts.ts`):
  - `docParts(doc: PmNode): Part[]`. Splits top-level blocks. Every H2, H3 and H4 starts a part, and blocks before the first H2 make part `p0` (level 0, text "intro"). Ids are `p0`, `p1`… in order. `index` counts headings from 0. `start`/`end` are top-level block indexes, end exclusive. `links` holds the hosts of link marks. `visuals` holds the `src` of each image node in the part. `body` is the plain text.
  - `articleMap(parts: Part[], extra: { keyword?: string; intent?: string; examples?: { name: string; url: string }[] }): string`. One line per part: `p2  H3 "Intercom Fin"  310 words  links: intercom.com  visuals: 0`. Then a `## p2` section per part with `body` cut at `PART_CHARS`. The whole string is cut at `MAP_CHARS`, and a cut part ends with `[cut: read_part p2]`.
  - Exports `PART_CHARS`, `MAP_CHARS`.

- [ ] **Step 1: Write the failing tests** in `tests/visualParts.test.ts`

```ts
test("parts: intro, H2 and H3 each start a part, in order", () => {
  const parts = docParts(doc([p("Hi there."), h(2, "Best tools"), p("List."), h(3, "Intercom Fin"), p("Fin answers."), h(3, "Zendesk AI"), p("Zendesk.")]));
  assert.deepEqual(parts.map((x) => [x.id, x.level, x.text]), [["p0", 0, "intro"], ["p1", 2, "Best tools"], ["p2", 3, "Intercom Fin"], ["p3", 3, "Zendesk AI"]]);
  assert.deepEqual([parts[2].start, parts[2].end], [3, 5]);
});
test("parts: an article that opens with an H2 has no intro part", () => {
  assert.equal(docParts(doc([h(2, "A"), p("x")]))[0].id, "p0");
  assert.equal(docParts(doc([h(2, "A"), p("x")]))[0].level, 2);
});
test("parts: images in a part are listed as visuals", () => {
  const parts = docParts(doc([h(2, "A"), img("https://x/a.webp"), p("x")]));
  assert.deepEqual(parts[0].visuals, ["https://x/a.webp"]);
});
test("map: one line per part with words, links and visuals, then each body", () => {
  const m = articleMap(docParts(doc([h(3, "Intercom Fin"), p("Fin costs $0.99.", "https://intercom.com/fin")])), { keyword: "ai support pricing" });
  assert.match(m, /p0 {2}H3 "Intercom Fin" {2}3 words {2}links: intercom\.com {2}visuals: 0/);
  assert.match(m, /## p0\nFin costs \$0\.99\./);
});
test("map: a long part is cut at PART_CHARS with a read_part pointer", () => {
  const m = articleMap(docParts(doc([h(2, "A"), p("w ".repeat(PART_CHARS))])), {});
  assert.match(m, /\[cut: read_part p0\]/);
});
```

(`doc`, `p`, `h`, `img` are small builders at the top of the test file that make `PmNode`s.)

- [ ] **Step 2: Run** `node --test tests/visualParts.test.ts`. Expected: FAIL, the module is missing.
- [ ] **Step 3: Implement `docParts` and `articleMap`** with the signatures above.
- [ ] **Step 4: Run** `node --test tests/visualParts.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Split articles into parts for the visual agent"`

---

### Task 3: Applying placements to the latest article

**Files:**
- Create: `src/lib/visuals/place.ts`
- Test: `tests/visualPlace.test.ts`

**Interfaces:**
- Consumes: `docParts`, `Placement`, `VisualNote`, `PartRef` (Task 2).
- Produces:
  - `findPart(parts: Part[], ref: PartRef, headingCount: number): Part | null`. Same level and text first, then same text at any level, then the part at `ref.index` when the doc still has `headingCount` headings.
  - `applyVisuals(doc: PmNode, placements: Placement[], notes: VisualNote[], headingCount: number): { doc: PmNode; placed: number; unplaced: number }`.
    - Image node: `{ type: "image", attrs: { src, alt, title: caption, caption, visualId, width, height } }`.
    - `top` goes right after the heading. `after` goes after the first paragraph in the part whose text contains the words, case-insensitive, else `end`. `end` goes after the part's last block.
    - If the block before the new image is an image, move it after the next paragraph.
    - Skip a placement whose `visualId` is already in the doc.
    - Notes become `{ type: "note", attrs: { kind: "visual" }, content: [paragraph] }` at the top of their part.
    - Placements whose part can't be found go at the end under a note "Visuals to place: these didn't match a heading." followed by the image nodes.

- [ ] **Step 1: Write the failing tests**

```ts
test("top puts the image right under the heading", () => { /* doc h3 Intercom, p; place top; image is block 1 */ });
test("after puts the image after the paragraph with the words", () => { /* two paragraphs; after 'pricing page'; image follows the second */ });
test("a renamed level still finds the part by text", () => { /* ref level 2 'Intercom Fin'; doc has it as H3; placed */ });
test("a renamed heading falls back to position when the heading count is the same", () => { /* ref index 1 text 'Old'; doc heading 1 is 'New'; placed under 'New' */ });
test("an unknown part goes into Visuals to place at the end, never dropped", () => {
  const out = applyVisuals(d, [placementFor({ level: 2, text: "Gone", index: 9 })], [], 1);
  assert.equal(out.unplaced, 1);
  assert.equal(last(out.doc).type, "image");
  assert.match(textOf(out.doc), /Visuals to place/);
});
test("two images never sit back to back", () => { /* two placements top of same part: second moves after next paragraph */ });
test("a visual already in the doc is skipped (a retried job adds nothing)", () => {
  const once = applyVisuals(d, [pl], [], 1).doc;
  const twice = applyVisuals(once, [pl], [], 1);
  assert.equal(twice.placed, 0);
  assert.equal(countImages(twice.doc), 1);
});
test("a person's edit made during the run stays", () => { /* doc has an extra paragraph the run never saw; it is still there after apply */ });
test("visual notes go at the top of their part with kind visual", () => { /* note node attrs.kind === "visual" */ });
```

- [ ] **Step 2: Run** `node --test tests/visualPlace.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `findPart` and `applyVisuals`.** Work on a deep copy, and insert from the last top-level index to the first so indexes stay valid.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Place visuals in the latest article by heading"`

---

### Task 4: The agent runtime

**Files:**
- Create: `src/lib/agent/types.ts`, `src/lib/agent/limits.ts`, `src/lib/agent/run.ts`
- Test: `tests/agentRun.test.ts`

**Interfaces:**
- Produces (`types.ts`):

```ts
export type Block = Record<string, unknown> & { type: string };
export type Message = { role: "user" | "assistant"; content: string | Block[] };
export type ToolResult = { content: string | Block[]; isError?: boolean };
export type ToolOut = ToolResult | { waitFor: string[] };   // worker row ids
export type WorkerRow = { id: string; status: "queued" | "working" | "done" | "failed"; public_url: string | null; error: string | null; meta: Record<string, unknown> };
export type Tool<C> = {
  name: string; description: string; input_schema: Record<string, unknown>;
  run: (input: Record<string, unknown>, ctx: C) => Promise<ToolOut>;
  // Called in a later job, once the rows from waitFor are settled. Closures don't survive between jobs, so the input is passed again.
  resume?: (input: Record<string, unknown>, rows: WorkerRow[], ctx: C) => Promise<ToolResult>;
};
export type Paused = { toolUseId: string; tool: string; input: Record<string, unknown>; rowIds: string[] };
// ready holds the tool_result blocks of the same reply that didn't pause; they go in the same user message.
export type Waiting = { paused: Paused[]; ready: Block[] };
export type RunRow = { id: string; status: "running" | "done" | "failed"; messages: Message[]; waiting_on: Waiting | null; waiting_since: string | null; state: Record<string, unknown>; turns: number; cost_usd: number; errors: number; created_at: string };
export type ModelReply = { content: Block[]; stop_reason: string; cost: number };
export type AgentDeps<C> = {
  model: (system: string, tools: Tool<C>[], messages: Message[]) => Promise<ModelReply>;
  rows: (ids: string[]) => Promise<WorkerRow[]>;
  save: (patch: Partial<RunRow>) => Promise<void>;
  finish: (run: RunRow, why: "done" | "limit" | "failed") => Promise<void>;
  now: () => number;
};
export type TurnOut = { wait: number } | { done: true };
```

- Produces (`limits.ts`): the limit consts from Global Constraints, plus `MAX_ERRORS = 3` and `WAIT_S = 10`.
- Produces (`run.ts`): `runAgentTurn<C>(run: RunRow, system: string, tools: Tool<C>[], ctx: C, deps: AgentDeps<C>): Promise<TurnOut>`.
  - Follows spec section 5. When every row in `waiting_on` is settled, or `RENDER_WAIT_MS` has passed since `waiting_since`, each paused call gets its result from `tool.resume(input, rows, ctx)`. Rows still open then are passed as `failed` with error "took too long". All results of one reply, `ready` and resumed, go in one user message in the order of the reply's `tool_use` blocks.
  - A `finish` tool call ends the run with `"done"`.
  - Limit hit: append one user text "You've reached the limit for this run. Call finish now." (store `state.limitWarned = true`). On the next limit hit, call `deps.finish(run, "limit")`.
  - A model error adds 1 to `errors` and returns `{ wait: WAIT_S }`. At `MAX_ERRORS` it calls `deps.finish(run, "failed")`.
  - Tool results are saved before the next model call. On resume, a `tool_use` that already has a `tool_result` is never run again.

- [ ] **Step 1: Write the failing tests** with a fake `deps.model` that replays a script of replies.

```ts
test("runs tools and stops when the model calls finish", async () => { /* script: [tool_use read_part], [tool_use finish] → done, finish("done") called once */ });
test("a tool that needs the worker pauses the run and resumes with its rows", async () => {
  // turn 1: model asks screenshot → waitFor ["r1"]; out = { wait: WAIT_S }; saved waiting_on.rowIds = ["r1"]
  // turn 2: rows r1 working → { wait: WAIT_S }, model not called
  // turn 3: rows r1 done → tool_result from resume(input, rows) is appended, model called again
});
test("rows still open after RENDER_WAIT_MS count as failed", async () => { /* now() jumps 4 min; resume() gets status failed, error 'took too long' */ });
test("results of one reply keep the order of its tool_use blocks", async () => { /* reply: read_part, screenshot, place → one user message: results in that order after resume */ });
test("on resume a tool call that already has a result is not run again", async () => { /* messages end with assistant tool_use + user tool_result; tool.run never called */ });
test("several tool calls in one reply all run, and the run pauses once", async () => { /* two screenshots in one reply → one wait with both row ids */ });
test("a limit warns once, then finishes with limit", async () => { /* turns = MAX_TURNS; first call appends warning; second calls finish("limit") */ });
test("three model errors in a row finish the run as failed", async () => { /* model throws; errors 1, 2 → wait; 3 → finish("failed") */ });
test("the turn stops at TURN_BUDGET_MS and asks to go on", async () => { /* now() passes 90 s after the first reply → { wait: 1 } */ });
```

- [ ] **Step 2: Run** `node --test tests/agentRun.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `runAgentTurn`.**
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Add an agent runtime that pauses for worker jobs"`

---

### Task 5: The visual tools

**Files:**
- Create: `src/lib/visuals/tools.ts`
- Test: `tests/visualTools.test.ts`

**Interfaces:**
- Consumes: `Tool`, `ToolOut`, `ToolResult`, `WorkerRow` (Task 4); `Part`, `Placement`, `VisualNote`, `Where`, `Visual` (Task 2); `cleanSpec`, `DrawnKind` (`src/lib/imageTemplates.ts`); `unsupportedNumbers` (`src/lib/writerImages.ts`).
- Produces:

```ts
export type VisualState = { placements: Placement[]; notes: VisualNote[]; renders: number; takes: Record<string, number>; visuals: Record<string, Visual>; headingCount: number };
export type VisualCtx = {
  parts: Part[];
  articleText: string;
  state: VisualState;
  vet: (url: string) => Promise<{ ok: true; url: string } | { ok: false; why: string }>;
  links: (url: string) => Promise<{ text: string; url: string }[]>;
  queueShot: (url: string, focus: string) => Promise<{ cached: Visual & { title: string; focusFound: boolean } } | { rowId: string }>;
  queueDraw: (spec: ImageSpec) => Promise<{ rowId: string }>;
};
export function visualTools(): Tool<VisualCtx>[];  // read_part, find_pages, screenshot, draw, place, remove, note, finish
export function altProblem(alt: string): string | null;
```

  - `find_pages` returns up to 40 links, each passed through `vet`.
  - `screenshot` checks `vet`, counts `takes[url]` against `MAX_TAKES_PER_URL` and `renders` against `MAX_RENDERS`. A cached shot returns at once with an image block (`{type:"image", source:{type:"url", url}}`) plus text "Page title: … Focus found: yes. From the cache." Otherwise it returns `waitFor: [rowId]`, and `resume` gives the image block and the same text, or "Failed: <error>". `resume` also adds the `Visual` to `state.visuals`, with an id `v<n>` Claude uses in `place`.
  - `draw` runs `cleanSpec(spec, kind)` and `unsupportedNumbers(spec, articleText)`. Either error comes back as `isError` text that names the problem, so Claude can fix it. A good spec returns `waitFor`, and `resume` works like the screenshot's.
  - `place` checks the part id, `altProblem`, the same `src` already in `part.visuals` or in `state.placements` for that part, and the visual id existing in `state.visuals`. It does not check images next to each other; `applyVisuals` moves those.
  - `remove` deletes from `state.placements` only.

- [ ] **Step 1: Write the failing tests**

```ts
test("draw refuses numbers the article doesn't have and says which", async () => { /* articleText has $39; spec has $49 → isError, text includes "$49" */ });
test("screenshot refuses a URL vet rejects", async () => { /* vet → ok:false why "robots.txt" → isError "robots.txt" */ });
test("screenshot stops after MAX_TAKES_PER_URL takes of one URL", async () => {});
test("screenshot from the cache returns at once with an image block", async () => {});
test("screenshot not in the cache pauses on its row", async () => { /* out.waitFor = ["r1"] */ });
test("place refuses an unknown part, bad alt text and a repeat in the same part", async () => {});
test("altProblem: empty, over 160, 'Image of'", () => {
  assert.equal(altProblem("Intercom pricing page"), null);
  assert.match(altProblem("")!, /empty/);
  assert.match(altProblem("x".repeat(161))!, /160/);
  assert.match(altProblem("Image of a page")!, /Image of/);
});
test("remove only removes this run's placements", async () => {});
```

- [ ] **Step 2: Run** `node --test tests/visualTools.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `visualTools` and `altProblem`.** Write each tool's `description` in plain words. They are what Claude reads.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Add the visual agent's tools"`

---

### Task 6: Worker rows for runs and the shot cache

**Files:**
- Create: `src/lib/visuals/shots.ts`
- Modify: `src/lib/writerImagesServer.ts` (`sniff`, `saveImage`, `leaseNextImage`), `src/app/api/writer/image-done/route.ts`
- Test: `tests/visualShots.test.ts`

**Interfaces:**
- Produces (`shots.ts`, pure):
  - `shotKey(url: string, focus: string): string`. sha256 of the normalized URL (lowercase host, no `www.`, no hash, no trailing slash, no `utm_*`) plus `"\n"` plus the trimmed, lowercased focus. First 32 hex characters.
  - `shotPath(key: string): string`, which gives `shots/${key}.webp`.
  - `fresh(takenAt: string, now: number): boolean`, true when under `SHOT_CACHE_DAYS` old.
- Modifies:
  - `sniff(b: Uint8Array): "png" | "jpg" | "webp" | null` also accepts WebP (`RIFF....WEBP`).
  - `leaseNextImage` returns `focus` for run rows.
  - `saveImage(db, worker, id, bytes, size, meta: { title?: string; finalUrl?: string; focusFound?: boolean } = {})`: the current signature plus `meta`, saved on the row. For a run row with `cache_key`, it also uploads to `shotPath(key)` and upserts `page_shots`.
  - `image-done` reads `title`, `final`, `found` from the query string and passes them as `meta`.

- [ ] **Step 1: Write the failing tests**

```ts
test("shotKey ignores www, case, hash, trailing slash and utm, and keeps focus", () => {
  assert.equal(shotKey("https://WWW.Intercom.com/pricing/?utm_source=x#a", ""), shotKey("https://intercom.com/pricing", ""));
  assert.notEqual(shotKey("https://intercom.com/pricing", "Fin"), shotKey("https://intercom.com/pricing", ""));
});
test("fresh: 59 days yes, 61 days no", () => {});
test("sniff accepts webp", () => { assert.equal(sniff(webpBytes), "webp"); });
```

- [ ] **Step 2: Run** `node --test tests/visualShots.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `shots.ts` and the changes above. Export `sniff` if it isn't exported already.
- [ ] **Step 4: Run** `node --test tests/visualShots.test.ts tests/writerImages.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Cache screenshots by page and accept WebP"`

---

### Task 7: Worker focus, WebP and page facts

**Files:**
- Create: `scripts/shotFocus.mjs`
- Modify: `scripts/worker.mjs` (`screenshot()` at `:418-467`, `canvasBytes` at `:408-415`, the image-done call)
- Test: `tests/shotFocus.test.ts`

**Interfaces:**
- Produces (`shotFocus.mjs`, pure):
  - `focusClip(box: {x,y,width,height}, page: {width,height}): {x,y,width,height}`. `x = 0`, `width = page.width`, `y = max(0, box.y - FOCUS_TOP_PAD)`, `height = min(FOCUS_MAX_H, max(SHOT_H, box.height + FOCUS_TOP_PAD * 2))`, and the clip stays inside the page.
  - Exports `FOCUS_TOP_PAD = 80`, `FOCUS_MAX_H = 1400`, `SHOT_H = 900`.
- Worker changes:
  - With `job.focus`: `page.getByText(focus, { exact: false }).first()`. If it is visible within 3 s, `scrollIntoViewIfNeeded()`, take a full-page shot clipped with `focusClip`, and set `focusFound = true`. Otherwise use today's viewport shot with `focusFound = false`.
  - Read `page.title()` and `page.url()` before the frame step.
  - `canvasBytes` for screenshots: in the frame page, draw the `#canvas` element's shot into a `<canvas>` and call `toDataURL("image/webp", 0.86)`. If the result doesn't start with `data:image/webp`, keep today's JPEG.
  - Send `title`, `final` and `found` on the image-done URL.

- [ ] **Step 1: Write the failing test**

```ts
test("focusClip pads above, keeps full width and stays in the page", () => {
  assert.deepEqual(focusClip({ x: 200, y: 2000, width: 600, height: 300 }, { width: 1440, height: 5000 }), { x: 0, y: 1920, width: 1440, height: 900 });
  assert.deepEqual(focusClip({ x: 0, y: 40, width: 100, height: 100 }, { width: 1440, height: 5000 }).y, 0);
  assert.equal(focusClip({ x: 0, y: 100, width: 100, height: 3000 }, { width: 1440, height: 5000 }).height, 1400);
  assert.equal(focusClip({ x: 0, y: 4800, width: 100, height: 100 }, { width: 1440, height: 5000 }).y + 900 <= 5000, true);
});
```

- [ ] **Step 2: Run** `node --test tests/shotFocus.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `focusClip`** and the worker changes.
- [ ] **Step 4: Run** the test. Expected: PASS. Then by hand: `node scripts/worker.mjs` against a local app with one queued row for `https://intercom.com/pricing` with focus `Fin`. Expected: a WebP clip of the Fin price block.
- [ ] **Step 5: Commit** `git commit -m "Worker: focus on words, WebP output, page title"`

---

### Task 8: The Visual planning skill and its loader

**Files:**
- Modify: `src/lib/skills/defs/writing.ts`, `src/lib/skills/defs/shared.ts` (`SKILL_TOOLS`)
- Create: `src/lib/skills/load.ts`
- Test: `tests/skills.test.ts` (add), `tests/skillLoad.test.ts`

**Interfaces:**
- Produces:
  - A System skill `visual-planning` (group `writing`, speed `deep`, result "Visuals in the article"), tools `read_part, find_pages, screenshot, draw, place, remove, note, finish`. Its steps, table and skip list are copied word for word from spec section 9.
  - `workspaceSkill(db: SupabaseClient, ws: string, name: string): Promise<Skill | null>`. The workspace-scope `ask_skills` row whose SKILL.md `name` matches, else the System skill with that name, else null. Personal skills are never used in jobs.
  - `skillSystem(skill: Skill): string`, which is `skillText(skill)` plus the house rules (`rulesText()`).

- [ ] **Step 1: Write the failing tests**

```ts
test("visual-planning is a System skill with the agent's tools", () => {
  const s = SYSTEM_SKILLS.find((x) => x.name === "visual-planning")!;
  assert.ok(s);
  assert.deepEqual(parseSkill(s.files["SKILL.md"]).head.tools, ["read_part", "find_pages", "screenshot", "draw", "place", "remove", "note", "finish"]);
});
test("workspaceSkill prefers the workspace's copy", async () => {
  const db = fakeDb({ ask_skills: [{ id: "a", workspace_id: "w", scope: "workspace", builtin: null, files: { "SKILL.md": copyWithName("visual-planning") } }] });
  assert.equal((await workspaceSkill(db as never, "w", "visual-planning"))!.id, "a");
});
test("workspaceSkill ignores personal copies and falls back to System", async () => {});
```

- [ ] **Step 2: Run** `node --test tests/skills.test.ts tests/skillLoad.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the skill def, the `SKILL_TOOLS` entries and `load.ts`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Add the Visual planning skill"`

---

### Task 9: Starting, running and finishing a visuals run

**Files:**
- Create: `src/lib/visuals/server.ts`
- Modify: `src/lib/jobs.ts` (`JobKind` gets `"agent_run"`), `src/lib/worker/handlers.ts` (`export const agent_run = agentRunJob;`), `src/lib/plans.ts` (`TASK_COST.visuals = 30`)
- Test: `tests/visualServer.test.ts`

**Interfaces:**
- Consumes: Tasks 2 to 8; `renderImage`, `renderFrame` (`imageTemplates.ts`); `brandKit` loading as in `draftImages`; `vetPage`; `pageFacts` (for `links`); `writerModel`, `claudeCost`, `charge`.
- Produces:
  - `startVisuals(db, p: { workspaceId: string; docId: string; draftId?: string; by?: string }): Promise<{ runId: string; started: boolean }>`. If the doc already has a `running` run, return it with `started: false`. Otherwise create the run with `state.headingCount`, the first user message (`articleMap`), and a featured image row when `meta.image` is empty. Then enqueue `agent_run` with key `agent_run:<runId>`, `maxAttempts: 6`.
  - `agentRunJob(db, job: Job): Promise<void>`. Loads the run, builds `VisualCtx` and `AgentDeps`, calls `runAgentTurn`, and maps `{ wait }` to `retry(count:false)` with that many seconds, as `drive()` does in `writerBrief.ts:707-718`.
  - `finishVisuals(db, run: RunRow, why): Promise<void>`. Reads the latest doc and saves it to `doc_versions` with reason `"visuals"`. Runs `applyVisuals`, adds the failure note when `why === "failed"`, and sets the featured image in `meta.image` and `meta.imageAlt` when it was made. Saves the doc, then sets the run `status` and `result: { placed, unplaced, notes, summary }`.
  - `visualsOf(db, docId: string): Promise<{ status: "none" | "running" | "done" | "failed"; placed?: number; notes?: number }>` for the editor.

- [ ] **Step 1: Write the failing tests** with `fakeDb` and a fake model.

```ts
test("startVisuals makes one run per doc and queues the job", async () => { /* second call returns started:false and the same runId */ });
test("startVisuals queues the featured image only when meta.image is empty", async () => {});
test("finishVisuals saves the old copy to doc_versions and applies placements", async () => {});
test("finishVisuals keeps a person's edit made during the run", async () => { /* doc changed between start and finish */ });
test("a how-to with no tools finishes with zero screenshots and a featured image", async () => { /* model calls finish at once */ });
test("a failed run applies what was placed and adds the 'run Add visuals again' note", async () => {});
```

- [ ] **Step 2: Run** `node --test tests/visualServer.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `server.ts` and the job wiring.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Run the visual agent as a job"`

---

### Task 10: Entry points

**Files:**
- Create: `src/app/api/visuals/route.ts`
- Modify: `src/lib/writerDraft.ts` (step `images`, around `:807-811`), `src/lib/writerServer.ts` (deps), `src/lib/zippieWriter.ts` (new tool), `src/lib/mcp/draftTools.ts` (new tool), `src/lib/writeFlow.ts` (step label)
- Test: `tests/visualEntry.test.ts`, `tests/whiteLabel.test.ts` (runs over every tool already)

**Interfaces:**
- Consumes: `startVisuals`, `visualsOf` (Task 9).
- Produces:
  - `POST /api/visuals` with `{ workspaceId, docId }`. Editors only. Takes `TASK_COST.visuals` through `take()`, and gives the tasks back when `started` is false. Returns `{ runId, started }`. `GET /api/visuals?docId=` returns `visualsOf`.
  - `runDraft`: when `ai_settings.visualAgent` is on, the `images` step is skipped (`images: { placed: [], missing: [], featured: null }`). After `saveDoc`, it calls `startVisuals({ draftId })` and adds no tasks. When the flag is off, nothing changes.
  - The step label "Adding visuals" shows while `visualsOf` is `running`.
  - Zippie tool `add_visuals { doc }`: same as the route, editors only.
  - MCP tool `add_visuals { brand, draft }` and a `visuals` field in `get_draft`'s result (`status`, `placed`, `notes`). Brand-key text never names the app.

- [ ] **Step 1: Write the failing tests**

```ts
test("runDraft with visualAgent on skips the old image step and starts a run after saving", async () => { /* draftDeps fake; images dep never called; startVisuals called once with draftId */ });
test("runDraft with visualAgent off still calls the old image step", async () => {});
test("POST /api/visuals gives tasks back when a run is already going", async () => {});
test("add_visuals is listed for MCP and its brand-key text is white-label", async () => {});
```

- [ ] **Step 2: Run** `node --test tests/visualEntry.test.ts tests/whiteLabel.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the route, the `runDraft` branch and the two tools.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Start the visual agent from Write draft, the editor, Zippie and MCP"`

---

### Task 11: Editor

**Files:**
- Create: `src/lib/visuals/imageNode.ts` (pure), `src/components/content/VisualImage.ts` (TipTap `Image.extend` that uses it)
- Modify: `src/components/content/PlainEditor.tsx`, `src/components/writer/SectionPanel.tsx`, `src/components/research/writerNodes.ts` (note `kind` attr), `src/lib/draftConvert.ts` (figure and figcaption on import), `src/app/globals.css` (`:1494` and the figure rule)
- Test: `tests/visualImage.test.ts`

**Interfaces:**
- Produces:
  - `imageNode.ts`: `figureSpec(attrs: { src: string; alt: string; caption?: string; visualId?: string; width?: number; height?: number }): unknown[]`. It gives `["figure", {class:"aw-fig"}, ["img", imgAttrs], ["figcaption", {}, caption]]` when there is a caption, else `["img", imgAttrs]`. `imgAttrs` writes `visualId` as `data-visual-id`.
  - `VisualImage = Image.extend(...)` adds the `caption`, `visualId`, `width` and `height` attributes, renders with `figureSpec`, and parses `figure img` (caption from `figcaption`) and `img`.
  - `draftConvert.ts`: a `<figure>` with an `<img>` and a `<figcaption>` becomes one image node with `caption`, so MCP drafts and imports keep captions.
  - Note node: a `kind` attribute (`data-kind`), default `""`.
  - Both editors use `VisualImage` in place of `Image`.
  - The selected-image panel in `PlainEditor`: Alt text and Caption inputs (`updateAttributes`) and Remove. It reuses `aw-props`.
  - Toolbar: an **Add visuals** button. It POSTs `/api/visuals`, polls `GET /api/visuals` every 5 s with `usePoll` (`src/components/writer/parts.tsx:76`), and reloads the doc when the run is done.
  - Upload alt text starts as `""` (`PlainEditor.tsx:184`, `SectionPanel.tsx`).
  - `globals.css:1494` becomes `.aw .aw-editor aside.aw-note:not([data-kind="visual"]) { display: none; }`. The figure caption style goes on the existing `aw-fig` rule, with no new class.

- [ ] **Step 1: Write the failing test**

```ts
test("figureSpec wraps a captioned image in a figure", () => {
  assert.deepEqual(figureSpec({ src: "https://x/a.webp", alt: "A", caption: "Cap", visualId: "v1" }),
    ["figure", { class: "aw-fig" }, ["img", { src: "https://x/a.webp", alt: "A", "data-visual-id": "v1" }], ["figcaption", {}, "Cap"]]);
  assert.equal(figureSpec({ src: "https://x/a.webp", alt: "A" })[0], "img");
});
test("an imported figure keeps its caption", () => {
  const doc = htmlToDoc('<figure><img src="https://x/a.webp" alt="A"><figcaption>Cap</figcaption></figure>').content;
  const img = doc.content![0];
  assert.deepEqual([img.type, img.attrs!.alt, img.attrs!.caption], ["image", "A", "Cap"]);
});
```

- [ ] **Step 2: Run** `node --test tests/visualImage.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the extension and the editor changes.
- [ ] **Step 4: Run** `npm test` and `node --test tests/oneStylesheet.test.ts`. Expected: PASS. Then by hand with the `run` skill: open a draft, click Add visuals, see the status, then the figures and the yellow notes.
- [ ] **Step 5: Commit** `git commit -m "Editor: captions, alt text panel, Add visuals button, visible visual notes"`

---

### Task 12: Export, WordPress and Checks

**Files:**
- Create: `src/lib/visuals/checks.ts`
- Modify: `src/lib/docHtml.ts` (`case "image"` at `:57-60`), `src/lib/wpSync.ts` (`:196-215`), `src/lib/wpSyncServer.ts` (`upload` at `:69-93`), `src/components/writer/ArticleReview.tsx` (`checksOf` at `:74`)
- Test: `tests/visualExport.test.ts`

**Interfaces:**
- Produces:
  - `docHtml`: an image with a caption gives `<figure><img src alt width height loading="lazy"><figcaption>…</figcaption></figure>`. Without one, `<img … width height loading="lazy">`. Both are escaped.
  - `mediaName(alt: string, src: string): string`. A slug of the alt text, at most 60 characters, else the old file name. `upload(src, alt, name?)` uses it.
  - `wpSync`: the featured image's alt text is `req.options.imageAlt`, from `meta.imageAlt`, else the post title. Body image alt text is read from the `<img>` tag whose `src` matches, in place of the ±400 character window.
  - `visualChecks(doc: PmNode, meta: { image?: string }): Check[]`. Lines:
    - Featured image: ok when set, warn when missing.
    - Visuals: the count of image nodes. Info.
    - Visual notes: warn when any note has `kind` "visual", ok when none.
    - Alt text: warn with the count when any image has empty alt text, or alt text equal to its file name.
  - `checksOf` calls `visualChecks` in place of its own image lines.

- [ ] **Step 1: Write the failing tests**

```ts
test("docHtml writes a figure with figcaption for a captioned image", () => {
  assert.match(docToHtml(docWith(img({ src: "https://x/a.webp", alt: "A", caption: "Intercom pricing page, December 2026", width: 1600, height: 1000 }))), /<figure><img src="https:\/\/x\/a\.webp" alt="A" width="1600" height="1000" loading="lazy"><figcaption>Intercom pricing page, December 2026<\/figcaption><\/figure>/);
});
test("the WordPress block keeps the caption", () => { /* wpConvert of that HTML has wp-block-image and figcaption */ });
test("mediaName makes a file name from alt text", () => { assert.equal(mediaName("Intercom's pricing page, with Fin", "https://x/3.webp"), "intercoms-pricing-page-with-fin"); });
test("visualChecks warns on visual notes and empty alt, counts the featured image", () => {});
```

- [ ] **Step 2: Run** `node --test tests/visualExport.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the changes.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Export captions, name WordPress files from alt text, add Visuals checks"`

---

### Task 13: Docs and the first real run

**Files:**
- Modify: `docs/agentic-writing.md` (section 5 and the step table in section 6), `docs/drafts-api.md` (`add_visuals`, `visuals` in `get_draft`)

- [ ] **Step 1:** Rewrite `docs/agentic-writing.md` section 5 to describe the visual agent, and point to `docs/draft-visuals-design.md`. Fix the claims the old section made that the code never did (WebP, scrolling to a part).
- [ ] **Step 2:** Add `add_visuals` to `docs/drafts-api.md`.
- [ ] **Step 3:** Run `npm run lint`, `npm test`, `npm run typecheck`. Expected: all pass.
- [ ] **Step 4: Commit** `git commit -m "Document the visual agent"`
- [ ] **Step 5:** After deploy, turn on `ai_settings.visualAgent` for our own workspace. Run Add visuals on the Momos draft (`d7e4e606-6a37-4922-8cc9-5f3433cd9428`). Expected: a framed screenshot under each of its tool headings, captions with the month, notes for any page that blocked the bot, and a featured image. Compare it with `arrowsterr.com/blog/frase-alternatives` and `tryomniscient.com/blog/attio-alternatives`.
