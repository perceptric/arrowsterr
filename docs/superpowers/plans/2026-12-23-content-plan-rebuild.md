# Content Plan Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Board, Table, Timeline, Calendar and Drafts with one Content plan page and one page per piece, on one status and one owner.

**Architecture:** A database trigger keeps the two old status columns in step, so old and new code can run together. Pure modules (`piece.ts`, `planView.ts`, `covers.ts`) decide statuses, actions, columns and covers. One hook loads and saves the plan, and three views and a piece page draw it. The writer, editor and publishing code stay as they are.

**Tech Stack:** Next.js 16.4, React 19, TypeScript, Supabase (Postgres, RLS), Tailwind v4, TipTap 2, `node --test`.

**Spec:** `docs/content-plan-rebuild.md` (it links the mockup). Files that travel with this plan are in `docs/superpowers/plans/2026-12-23-content-plan-rebuild/`, called `PLAN_FILES` below.

**Shipping:** Tasks 1 to 3 change no screen and can ship first. Tasks 4 to 12 ship together, because the page is only whole after Task 11.

## Global Constraints

- Follow `CLAUDE.md`. The only stylesheet is `src/app/globals.css`. Change rules in place and delete what you replace. No `!` to win, one rule per selector, one flat class per part.
- Reuse `ui.tsx` (`Button`, `IconButton`, `Tag`, `Seg`, `Input`, `TextArea`, `Prop`, `SidePanel`), `Figure.tsx` (`EmptyScreen`, `EmptyNote`), `Dialogs.tsx` (`askConfirm`) and `Pickers.tsx` (`Dropdown`, `DateField`).
- Tokens only: no raw hex in classes or components. The eight type styles, `rounded-aw*`, `shadow-aw-sm/lg`.
- One `primary` button per screen. Card and row buttons are `secondary` and `sm`.
- Nothing opens in the middle of the screen (`tests/noPopups.test.ts`).
- Status words are exactly `Planned`, `Writing`, `Ready`, `Published`, `Needs attention`. Buttons start with a verb. Titles are nouns.
- Stored values stay `planned | brief | writing | review | published`. "Ready" is a shown word, never a stored one.
- MCP messages never say "Arrowsterr", "Zippie" or "in the app" (`tests/whiteLabel.test.ts`).
- Pure modules import by relative path ending in `.ts`. Limits are named constants. Each regex has a comment with a regex101 link.
- Every save to a piece goes through `savePiece` (it checks `rev`).
- Before each commit, `npm run lint`, `npm test` and `npm run typecheck` pass. End commits with the attribution lines the session gives.
- Run `npm ci` once first.

## Review Focus

1. **An old link or email.** `/editorial-calendar?item=`, `/drafts?piece=`, `/drafts?doc=` and `/content-plan?task=` open the same piece as before. Test in Task 11.
2. **A piece finished outside the writer** (an upload, a Google Doc, your AI). Its stored status is `writing`, and it must show as Ready with Publish. Test in Task 1.
3. **Two people changing one piece, or a poll landing during a save.** The later save is refused with a message, and a poll never puts the old value back on screen. Test in Task 7.
4. **Hundreds of keywords, or no volume, date or cluster.** Columns stay short, and empty values sort last and never read as 0. Test in Task 5.
5. **Clusters reordered by an ideas refresh, or a new cover added later.** Tints and covers already on screen stay the same. Test in Task 4.

## File Map

| File | Job |
|---|---|
| `src/lib/piece.ts` | Shown status, attention, next action, allowed drags |
| `src/lib/planView.ts` | Columns, groups, sorting, calendar days, auto dates |
| `src/lib/covers.ts` | The 20 drawings, which one a piece gets, cluster tone |
| `src/lib/pieceResults.ts` | Daily clicks and AI answers for a live page |
| `src/components/plan/usePlanData.ts` | Load, poll, save, act, delete with undo |
| `src/components/plan/PlanPage.tsx` | Title, search, views, cluster rings, which screen is open |
| `src/components/plan/{PlanBoard,PlanList,PlanCalendar}.tsx` | The three views |
| `src/components/plan/{PiecePage,PieceDetails,PieceResults}.tsx` | One piece |
| `src/components/plan/{Cover,ClusterPage,AddPiece}.tsx` | Cover, a cluster's page, adding pieces |
| `src/components/plan/parts.tsx` | Edited: status pill, owner mark, volume, progress |
| `src/components/writer/Article.tsx` | `ArticleView`, moved out of `LibraryPage.tsx` |

---

### Task 1: The rules for a piece

**Files:**
- Create: `src/lib/piece.ts`
- Test: `tests/piece.test.ts`

**Interfaces:**
- Consumes: `WriteState` from `src/lib/writeFlow.ts`.
- Produces:
  - `type PieceStatus = "planned" | "writing" | "ready" | "published"`
  - `const PIECE_STATUSES: { id: PieceStatus; label: string }[]`
  - `type PieceLike = { status: string; url: string | null; task_status: string; assignee_id: string | null; assigned_zippie: boolean; blocked_note: string | null }`
  - `pieceStatus(p: PieceLike, w: WriteState): PieceStatus`
  - `attention(p: PieceLike, w: WriteState): string | null` (the reason, or null)
  - `type PieceAction = { id: "write" | "outline" | "ready" | "publish" | "link" | "retry" | "resolve"; label: string }`
  - `nextAction(p: PieceLike, w: WriteState): PieceAction | null`
  - `canMove(p: PieceLike, w: WriteState, to: PieceStatus): boolean`
  - `storedStatus(s: PieceStatus): "planned" | "writing" | "review" | "published"`
  - `readStatus(word: string): PieceStatus | "attention" | null` (accepts new, stored and task words)

- [ ] **Step 1: Write the failing test**

```ts
const p = (x: Partial<PieceLike> = {}): PieceLike => ({ status: "planned", url: null, task_status: "todo", assignee_id: null, assigned_zippie: false, blocked_note: null, ...x });
const none: WriteState = { kind: "outline" };
const doc: WriteState = { kind: "publish", docId: "d", draftId: null, briefId: null };
const busy: WriteState = { kind: "busy", label: "Writing" };
const failed: WriteState = { kind: "retry", target: "draft", error: "No pages", briefId: "b" };

test("each stored status shows as one of four", () => {
  assert.equal(pieceStatus(p({ status: "brief" }), none), "planned");
  assert.equal(pieceStatus(p({ status: "review" }), doc), "ready");
  assert.equal(pieceStatus(p({ status: "published" }), none), "published");
  assert.equal(pieceStatus(p(), busy), "writing");
});
test("a draft from an upload or your AI is Ready, and a teammate's own draft stays Writing", () => {
  assert.equal(pieceStatus(p({ status: "writing" }), doc), "ready");
  assert.equal(pieceStatus(p({ status: "writing", assignee_id: "u" }), doc), "writing");
});
test("a stopped draft needs attention, with its reason", () => {
  assert.equal(attention(p(), failed), "No pages");
  assert.equal(attention(p({ task_status: "blocked", blocked_note: "Waiting on legal" }), none), "Waiting on legal");
  assert.equal(attention(p({ task_status: "blocked" }), none), "This piece is blocked.");
  assert.equal(attention(p({ status: "published", task_status: "done" }), failed), null);
});
test("one next action for each piece", () => {
  const label = (x: PieceLike, w: WriteState) => nextAction(x, w)?.label ?? null;
  assert.equal(label(p(), none), "Write");
  assert.equal(label(p(), { kind: "review", briefId: "b" }), "Review outline");
  assert.equal(label(p({ status: "writing" }), busy), null);
  assert.equal(label(p({ status: "writing", assignee_id: "u" }), doc), "Mark ready");
  assert.equal(label(p({ status: "review" }), doc), "Publish");
  assert.equal(label(p({ status: "review" }), none), "Add live link");
  assert.equal(label(p({ status: "writing" }), failed), "Try again");
  assert.equal(label(p({ task_status: "blocked" }), none), "Mark fixed");
  assert.equal(label(p({ status: "published" }), none), null);
});
test("drags: never to Published, and Zippie's pieces only from Planned to Writing", () => {
  const mine = p({ status: "writing", assignee_id: "u" });
  assert.equal(canMove(mine, doc, "ready"), true);
  assert.equal(canMove(mine, doc, "planned"), true);
  assert.equal(canMove(mine, doc, "published"), false);
  assert.equal(canMove(p(), none, "writing"), true);
  assert.equal(canMove(p(), none, "ready"), false);
  assert.equal(canMove(p({ status: "writing" }), busy, "planned"), false);
  assert.equal(canMove(p({ status: "published" }), none, "planned"), false);
});
test("old words still read", () => {
  assert.deepEqual(["ready", "review", "done", "doing", "todo", "blocked", "needs_attention", "nope"].map(readStatus), ["ready", "ready", "published", "writing", "planned", "attention", "attention", null]);
});
```

- [ ] **Step 2:** Run `node --test tests/piece.test.ts`. Expected: FAIL, cannot find `piece.ts`.
- [ ] **Step 3: Implement `piece.ts`.** Order in `pieceStatus`: published first, then `w.kind === "busy"` is writing, then the stored status, with the upload rule last. `nextAction` checks attention first, then busy (null), then the status.
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "add one set of rules for a content piece"`

---

### Task 2: One status in the database

**Files:**
- Create: `supabase/117_one_status.sql` (copy `PLAN_FILES/117_one_status.sql` as it is)
- Test: `tests/oneStatusSql.test.ts`

If `117_` is taken by then, use the next free number in the file name and here.

**Interfaces:**
- Produces: column `calendar_items.cover smallint null`; trigger `calendar_items_one_status`, which keeps `status`, `task_status` and `owner` in step; one backfill; and a rank of its own for every piece, old and new.

- [ ] **Step 1: Write the failing test**

```ts
test("117 keeps the two statuses in step and sends no alerts for the backfill", () => {
  const sql = readFileSync("supabase/117_one_status.sql", "utf8");
  assert.match(sql, /add column if not exists cover smallint/);
  assert.match(sql, /create trigger calendar_items_one_status before insert or update/);
  const off = sql.indexOf("disable trigger calendar_items_log");
  const on = sql.indexOf("enable trigger calendar_items_log");
  assert.ok(off > 0 && off < sql.indexOf("update public.calendar_items set") && on > sql.lastIndexOf("update public.calendar_items c"));
  assert.doesNotMatch(sql, /\b(begin|commit);|concurrently/i);
});
```

The trigger's name must sort before `calendar_items_shape`, because Postgres runs same-time triggers by name.

- [ ] **Step 2:** Run `node --test tests/oneStatusSql.test.ts`. Expected: FAIL, no such file.
- [ ] **Step 3:** Copy the file in.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5: Check it on a throwaway Postgres 16** (never a real database). From `PLAN_FILES`, run with `psql -v ON_ERROR_STOP=1` in this order: `117_check_setup.sql`, `supabase/109_content_projects.sql`, `117_check.sql`. The check runs the migration twice, first inside one transaction. Expected: psql exits 0, `alerts` is 0, `rev_up_on_second_run` and `ranks_changed_on_second_run` are 0, and the first table reads (each piece also goes up 1 for its new rank):

| keyword | status | task_status | teammate set | rev up |
|---|---|---|---|---|
| a (review, todo, owner a@x.com) | review | review | yes | 3 |
| b (planned, review) | review | review | no | 2 |
| c (planned, blocked) | writing | blocked | no | 2 |
| d (writing, done) | review | done | no | 2 |
| e (published) | published | done | no | 1 |
| f (brief) | brief | todo | no | 1 |
| g (owner gone@x.com) | writing | doing | no, email kept | 1 |
| h (published, moved to doing) | published | done | no | 2 |
| i (writing, review; assignee and reviewer left the team) | review | review | yes, reviewer kept too | 2 |

The nine pieces start on one shared rank and end on nine: d, c (by due date), then a, b, e, f, g, h, i as they were added. The 500 pieces added in one statement get 500 ranks, all after those, in the order they were added.

Then piece f reads writing/doing, writing/blocked with "No pages", review/review, published/done, review/review and planned/todo. Piece m reads review/review, owner `A@x.com`, then no owner.

Owner written alone on piece j (teammate set / assigned to Zippie): matched yes/no; unmatched no/no, email kept; unmatched on Zippie's piece no/yes; matched on Zippie's piece yes/no; matched while the same save hands it to Zippie no/yes. On insert, k (owner only) gets its teammate and l (teammate only) gets its owner. Published e moved to doing stays published/done.

- [ ] **Step 6: Commit** `git commit -m "keep a piece's two statuses in step"`

---

### Task 3: Zippie, MCP and the docs use the same words

**Files:**
- Modify: `src/lib/zippiePlanTools.ts`, `src/lib/mcp/tools.ts` (`get_content_plan`, `update_content_plan`), `src/lib/contentPlan.ts` (`activityText` labels), `docs/API.md`
- Test: `tests/piece.test.ts`, `tests/contentPlan.test.ts`

**Interfaces:**
- Consumes: `readStatus`, `storedStatus`, `PIECE_STATUSES`.
- Produces in `piece.ts`: `statusChange(word: string): { status: string } | { task_status: "blocked" } | null` and `taskWord(task: string): string` (`todo` → `Planned`, `doing` → `Writing`, `review` → `Ready`, `done` → `Published`, `blocked` → `Needs attention`).

- [ ] **Step 1: Write the failing tests**

```ts
test("a status word becomes one stored change", () => {
  assert.deepEqual(statusChange("ready"), { status: "review" });
  assert.deepEqual(statusChange("review"), { status: "review" });
  assert.deepEqual(statusChange("doing"), { status: "writing" });
  assert.deepEqual(statusChange("done"), { status: "review" }); // "done" used to mean approved, so it never marks a piece live
  assert.deepEqual(statusChange("blocked"), { task_status: "blocked" });
  assert.equal(statusChange("nope"), null);
});
```

In `contentPlan.test.ts`, the line that expects "Dana Lee moved it to In review" now expects `"Dana Lee moved it to Ready"`.

- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Zippie: the schema's status enum becomes `planned, writing, ready, published, needs_attention`, answers use those words, and `readStatus` reads the argument so old words in saved skills still work. Setting `published` is refused with `"Publish the draft, or add its live link, to mark it published."`
  - MCP: input enums gain `ready` beside `review`, and both filter and save as `review`. Answers keep the stored words.
  - `docs/API.md`: one line under `/calendar` saying `review` is shown as Ready.
- [ ] **Step 4:** Run `npm test`. Expected: PASS, `whiteLabel.test.ts` included.
- [ ] **Step 5: Commit** `git commit -m "use one set of status words in Zippie and MCP"`

---

### Task 4: Covers

**Files:**
- Create: `src/lib/covers.ts`, `src/components/plan/Cover.tsx`
- Modify: `src/app/globals.css` (components layer, by the `aw-plan` rules), `src/lib/hairline/README.md` (one line saying where the covers live)
- Test: `tests/covers.test.ts`

**Interfaces:**
- Produces:
  - `const COVERS: readonly { name: string; lines: string; accent: string }[]`
  - `const STARTING_COVERS = 20`, `const TONES = 5`
  - `coverFor(id: string, chosen: number | null): number`
  - `clusterTone(clusterId: string | null): 0 | 1 | 2 | 3 | 4 | 5` (0 is no cluster)
  - `<Cover item={{ id, cover, cluster_id }} image={string | null} size="thumb" | "card" | "page" | "pick" />`

- [ ] **Step 1: Write the failing test**

```ts
test("20 covers, each with lines and one highlight", () => {
  assert.equal(COVERS.length, 20);
  assert.equal(new Set(COVERS.map((c) => c.name)).size, 20);
  for (const c of COVERS) assert.ok(c.lines.startsWith("M") && c.accent.startsWith("M") && !/NaN|undefined/.test(c.lines + c.accent), c.name);
});
test("a piece keeps its cover, even after more covers are added", () => {
  assert.equal(coverFor("3f2504e0-4f89-41d3-9a0c-0305e82c3301", null), 16);
  assert.equal(coverFor("6ba7b810-9dad-11d1-80b4-00c04fd430c8", null), 17);
  assert.equal(coverFor("a", 3), 3);
  assert.equal(coverFor("a", 99), 17); // a cover that no longer exists falls back
});
test("a cluster's tone comes from its id, never its order", () => {
  assert.equal(clusterTone(null), 0);
  assert.equal(clusterTone("3f2504e0-4f89-41d3-9a0c-0305e82c3301"), 2);
  assert.equal(clusterTone("6ba7b810-9dad-11d1-80b4-00c04fd430c8"), 3);
});
```

- [ ] **Step 2:** Run `node --test tests/covers.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Port `PLAN_FILES/covers.js` to TypeScript with the drawings unchanged. The pick is `hash = (hash * 31 + charCode) >>> 0` over the id, then `% STARTING_COVERS`; a tone is the same hash `% TONES + 1`. `STARTING_COVERS` never changes, even when drawings are added.
  - SVG: `preserveAspectRatio="xMidYMid slice"`, `vector-effect="non-scaling-stroke"`, stroke 1 for lines and 1.5 for the highlight, `aria-hidden`.
  - View boxes: thumb `92 22 56 56`, card and page `48 20 144 60`, pick `24 10 192 80`.
  - Tones as `--tone`: 0 `var(--faint)`, 1 `var(--data-1)`, 2 `var(--data-2)`, 3 `var(--data-6)`, 4 `var(--data-3)`, 5 `var(--data-5)`. Fill is `color-mix(in srgb, var(--tone) 6%, var(--panel))`, lines are `color-mix(in srgb, var(--tone) 42%, var(--panel))`.
  - With an image, `Cover` shows it (`object-fit: cover`, `alt=""`, `loading="lazy"`). When it fails to load, it shows the drawing.
- [ ] **Step 4:** Run `npm test`. Expected: PASS, `oneStylesheet.test.ts` included.
- [ ] **Step 5: Commit** `git commit -m "add hairline covers for pieces with no image"`

---

### Task 5: Columns, groups and days

**Files:**
- Create: `src/lib/planView.ts`
- Modify: `src/lib/contentPlan.ts`, `src/lib/contentPlanDb.ts` (columns, below)
- Test: `tests/planView.test.ts`

**Interfaces:**
- Consumes: Task 1; `PlanItem`, `byRank` from `contentPlan.ts`; `slots` from `research.ts`.
- Produces:
  - `type PlanPiece = PlanItem & { shown: PieceStatus; needs: string | null; next: PieceAction | null; write: WriteState; image: string | null }`
  - `asPiece(i: PlanItem, w: WriteState, image: string | null): PlanPiece`
  - `matches(p: PlanPiece, f: { q: string; cluster: string }, clusterName: (id: string | null) => string): boolean`
  - `boardColumns(pieces: PlanPiece[]): { status: PieceStatus; pieces: PlanPiece[] }[]` (rank order; Published by `published_at`, newest first)
  - `type ListSort = "rank" | "volume" | "due"`
  - `listGroups(pieces, clusters: { id: string; name: string }[], sort: ListSort): { id: string; name: string; pieces: PlanPiece[] }[]` (No cluster last, empty groups left out)
  - `clusterShare(pieces: PlanPiece[], id: string): { live: number; all: number }`
  - `gridDays(cursor: string, mode: "month" | "week"): string[]` (Monday first, whole weeks, `YYYY-MM-DD`)
  - `autoDates(undated: PlanPiece[], taken: string[], start: string, perWeek: number): { id: string; due_date: string }[]`
  - `volumeLevel(v: number | null): 0 | 1 | 2 | 3 | 4` (null 0, under 100 1, under 400 2, under 900 3, else 4)
  - `difficultyWord(kd: number): "Easy" | "Medium" | "Hard" | "Very hard"` (under 30, under 50, under 70, else, as `KeywordDeepDive` does today)
  - `const BOARD_PAGE = 30`

In `src/lib/contentPlanDb.ts`, `PLAN_COLS` and `PlanItem` gain `cover`, `published_at` and `extra`, and `PieceChange` gains `cover`, `status`, `url`, `current_url`, `stage`, `secondary` and `extra`. `listPlan` already falls back when a column is missing.

- [ ] **Step 1: Write the failing test**, with a `piece(keyword, extra)` helper as in `tests/contentPlan.test.ts`:

```ts
test("empty volume and dates sort last, and are never 0", () => {
  const ps = [piece("none", { volume: null }), piece("low", { volume: 0 }), piece("high", { volume: 900 })];
  assert.deepEqual(listGroups(ps, [], "volume")[0].pieces.map((x) => x.keyword), ["high", "low", "none"]);
  assert.equal(volumeLevel(null), 0);
  assert.equal(volumeLevel(0), 1);
});
test("pieces with no cluster, or one that is archived, sit in No cluster at the end", () => {
  const ps = [piece("a"), piece("b", { cluster_id: "c1" }), piece("c", { cluster_id: "gone" })];
  assert.deepEqual(listGroups(ps, [{ id: "c1", name: "Reviews" }], "rank").map((g) => [g.name, g.pieces.length]), [["Reviews", 1], ["No cluster", 2]]);
});
test("the board always has four columns in order", () => {
  assert.deepEqual(boardColumns([]).map((c) => c.status), ["planned", "writing", "ready", "published"]);
});
test("a month is whole weeks from Monday", () => {
  const d = gridDays("2027-01-12", "month");
  assert.equal(d[0], "2026-12-28");
  assert.equal(d.at(-1), "2027-01-31");
  assert.deepEqual(gridDays("2026-12-23", "week"), ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
});
test("auto dates skip taken days and start with pages closest to a sale, then volume", () => {
  const ps = [piece("tofu", { stage: "tofu", volume: 900 }), piece("bofu", { stage: "bofu", volume: 10 }), piece("mofu", { stage: "mofu", volume: 50 })];
  const out = autoDates(ps, ["2027-01-04"], "2027-01-04", 2);
  assert.deepEqual(out.map((x) => x.id), ["bofu", "mofu", "tofu"]); // the helper uses the keyword as id
  assert.equal(out.some((x) => x.due_date === "2027-01-04"), false);
  assert.equal(new Set(out.map((x) => x.due_date)).size, 3);
});
```

- [ ] **Step 2:** Run `node --test tests/planView.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Build days in local time from the parts of the string, as `isoDay` does, so a time zone never shifts a date. `autoDates` asks `slots` for `undated.length + taken.length` days and drops the taken ones.
- [ ] **Step 4:** Run it again. Expected: PASS. Run it once more with `TZ=Pacific/Auckland` and once with `TZ=America/Los_Angeles`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "add the content plan's columns, groups and days"`

---

### Task 6: Clicks and AI answers for live pieces

**Files:**
- Create: `src/lib/pieceResults.ts`
- Modify: `src/lib/seoAnalyticsServer.ts`, `src/app/api/seo-analytics/route.ts` (a new action beside `results`)
- Test: `tests/pieceResults.test.ts`

**Interfaces:**
- Consumes: the existing SQL function `analytics_trends(p_brand, 'page', p_keys, p_from, p_to)`, `pagePath`, `lastDay`, and `pageKey` and `isAnswered`.
- Produces:
  - `const CLICK_DAYS = 28`
  - `dailyClicks(rows: { key: string; day: string; clicks: number }[], page: string, to: string): number[]` (28 numbers, oldest first, 0 for a missing day)
  - `citedBy(chats: Chat[], url: string): { engine: string; answers: number }[]` (most first; one answer counts once)
  - Server: `clickTrends(db, brandId, state, itemIds?: string[]): Promise<Record<string, number[]>>`
  - `POST /api/seo-analytics { action: "clicks", brandId, workspaceId, itemIds? }` → `{ clicks: Record<string, number[]>; to: string; connected: boolean }`

- [ ] **Step 1: Write the failing test**

```ts
test("28 days, oldest first, with gaps as 0", () => {
  const out = dailyClicks([{ key: "/a", day: "2026-12-20", clicks: 4 }, { key: "/a", day: "2026-11-23", clicks: 2 }, { key: "/b", day: "2026-12-20", clicks: 9 }], "/a", "2026-12-20");
  assert.equal(out.length, 28);
  assert.equal(out[27], 4);
  assert.equal(out[0], 2);
  assert.equal(out.reduce((a, b) => a + b, 0), 6);
});
test("an answer that links a page twice counts once, whatever the address looks like", () => {
  const chat = (engine: string, urls: string[]) => ({ engine, prompt: "p", text: "t", error: null, brands: [], sources: urls.map((url) => ({ url, title: null })) }) as unknown as Chat;
  const chats = [chat("chatgpt", ["https://www.x.com/a/", "https://x.com/a#top"]), chat("gemini", ["https://x.com/b"]), chat("chatgpt", ["https://x.com/a"])];
  assert.deepEqual(citedBy(chats, "https://x.com/a"), [{ engine: "chatgpt", answers: 2 }]);
});
```

- [ ] **Step 2:** Run `node --test tests/pieceResults.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The route makes the same access checks as `results`, reads only this brand's published pieces that have an address, and takes at most 200 ids. When Google isn't connected it answers `{ clicks: {}, connected: false }`.
- [ ] **Step 4:** Run `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "add daily clicks for live pieces"`

---

### Task 7: The page and the Board

**Files:**
- Create: `src/components/plan/usePlanData.ts`, `src/components/plan/PlanPage.tsx`, `src/components/plan/PlanBoard.tsx`, `src/components/plan/AddPiece.tsx`
- Modify: `src/components/plan/parts.tsx`, `src/components/App.tsx` (`page === "plan"` renders `PlanPage`, with the same `refresh` and `writer` props `ResearchPage` gets), `src/lib/contentPlanDb.ts`, `src/app/globals.css`
- Test: `tests/planPending.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 4, 5 and 6; `listPlan`, `savePiece`, `writerStates`, `docsForItems`, `useWriteActions`, `usePoll`, `recordUndo`.
- Produces:
  - `listCovers(sb, siteId): Promise<Map<string, string>>` in `contentPlanDb.ts`: a piece's featured image, from `docs` selecting only `calendar_item_id, image:meta->>image`.
  - `usePlanData({ sb, auth, site, brandId, canEdit, writer }) → { pieces: PlanPiece[] | null; clusters: PlanCluster[]; people: People; clicks: Record<string, number[]>; error; reload(); save(p, change: PieceChange); act(p); move(p, to: PieceStatus, rank: string); remove(ids: string[]); add(text: string, opts?: { cluster_id?: string | null; due_date?: string | null }); setDates(list: { id: string; due_date: string | null }[]); overlays: ReactNode }`
  - `mergePoll(fresh: PlanItem[], mine: PlanItem[], saving: Set<string>): PlanItem[]` in `planView.ts`
  - `parts.tsx`: `StatusPill({ piece })`, `OwnerMark({ piece, people })`, `Volume({ value })`, `Due({ date, late })`, `Sections({ total, done, stopped })`
  - `type PlanScreen = "board" | "list" | "calendar"`, kept in the stash at `plan:<brandId>:screen`

- [ ] **Step 1: Write the failing test**

```ts
test("a poll never puts back the value a person is changing", () => {
  const mine = [piece("a", { rev: 4, due_date: "2027-01-08" }), piece("b", { rev: 2 })];
  const fresh = [piece("a", { rev: 4, due_date: null }), piece("b", { rev: 3, due_date: "2027-01-09" }), piece("c")];
  const out = mergePoll(fresh, mine, new Set(["a"]));
  assert.deepEqual(out.map((x) => x.due_date), ["2027-01-08", "2027-01-09", null]);
});
test("a slow poll never brings back an older copy", () => {
  assert.equal(mergePoll([piece("a", { rev: 3 })], [piece("a", { rev: 5 })], new Set())[0].rev, 5);
});
test("pasted lines become keywords, once each", () => {
  assert.deepEqual(keywordLines(" crm tools \n\nCRM  Tools\nbest crm"), ["crm tools", "best crm"]);
});
```

`keywordLines(text: string): string[]` also lives in `planView.ts`. It trims, joins double spaces and drops repeats whatever their case.

- [ ] **Step 2:** Run `node --test tests/planPending.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the data hook.**
  - Move loading, polling (5 s while something is being written, 30 s otherwise) and saving over from `ContentPlanPage.tsx`, and delete with a 10-second undo from `usePlan.tsx`.
  - `act` by action: `write` on a piece owned by nobody or Zippie sets `assigned_zippie` and calls `useWriteActions().act`. On a teammate's piece it saves `status: "writing"` and opens the piece. `outline` and `publish` go to `useWriteActions().act`, `ready` saves `status: "review"`, `retry` calls `act`, `resolve` saves `task_status: "doing"`, and `link` opens the piece with Details open.
  - `StaleError` shows its own message and reloads.
  - Before 117 has run (`listPlan` answers `ready: false`), the page is read-only with an `EmptyNote`: "The new Content plan turns on in a few minutes."
- [ ] **Step 4: Implement the page and Board** to artboard 1 and spec section 2.
  - The breadcrumb, search, `Seg` for the three screens, and cluster rings (`aria-pressed`, title "3 of 8 live"). Past six clusters, the rest go in a `Dropdown`.
  - A card is one button for the whole card, with its action button beside it, never inside it. The Planned card's action shows on hover and focus, and always on touch screens.
  - Dragging keeps today's drop line and `rankAt`. A column that `canMove` refuses doesn't light up.
  - Everything a drag does can be done on the piece page with a keyboard.
  - Until Task 10, opening a piece goes to `/drafts?item=<id>`.
- [ ] **Step 5:** Run `npm test`, `npm run lint` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Look at it** with a test workspace at 1440 and 390 px wide, beside artboard 1. Check as an editor and as a viewer, and with an empty plan. Expected: no sideways scroll on the page, one dark button, and no actions for a viewer.
- [ ] **Step 7: Commit** `git commit -m "add the new content plan page and board"`

---

### Task 8: The List and a cluster's page

**Files:**
- Create: `src/components/plan/PlanList.tsx`, `src/components/plan/ClusterPage.tsx` (`ClusterView` moved from `ContentPlanPage.tsx`, using `PlanList` for its pieces)
- Modify: `src/lib/planView.ts`, `src/components/plan/PlanPage.tsx`, `src/app/globals.css`
- Test: `tests/planView.test.ts`

**Interfaces:**
- Consumes: `listGroups`, `usePlanData`, `downloadCsv` from `research/shared.tsx`, `actMany` from `useWriteActions`.
- Produces: `planCsv(pieces: PlanPiece[], name: { cluster(id: string | null): string; owner(p: PlanPiece): string }): { head: string[]; rows: (string | number | null)[][] }`

- [ ] **Step 1: Write the failing test**

```ts
test("the CSV keeps every column people export today", () => {
  const { head, rows } = planCsv([piece("crm", { volume: null, status: "review" })], { cluster: () => "Reviews", owner: () => "Zippie" });
  assert.deepEqual(head, ["keyword", "cluster", "job", "stage", "theme", "volume", "difficulty", "status", "due date", "owner", "page url", "now ranks", "also covers"]);
  assert.equal(rows[0][5], null);
  assert.equal(rows[0][7], "Ready");
});
```

- [ ] **Step 2:** Run `node --test tests/planView.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** to artboard 2: a real table with a `rowgroup` per cluster and sort buttons in the volume and due headings (`aria-sort`). Ticked rows show a bar with Write and Delete. Write asks first through `askConfirm`, naming how many drafts will start. Deleting more than 10 asks first, as today.
- [ ] **Step 4:** Run `npm test`, lint and typecheck. Expected: PASS. Look at it as in Task 7, Step 6, with 300 pieces too.
- [ ] **Step 5: Commit** `git commit -m "add the content plan list"`

---

### Task 9: The Calendar

**Files:**
- Create: `src/components/plan/PlanCalendar.tsx`
- Modify: `src/components/plan/PlanPage.tsx`, `src/app/globals.css` (edit the `aw-cal-*` rules in place)
- Test: `tests/planView.test.ts`

**Interfaces:**
- Consumes: `gridDays`, `autoDates`, `usePlanData().setDates`, `Cover`.
- Produces: `dayCells(days: string[], pieces: PlanPiece[], cursor: string, today: string): { day: string; out: boolean; today: boolean; pieces: PlanPiece[] }[]` in `planView.ts`

- [ ] **Step 1: Write the failing test**

```ts
test("days hold their pieces, and days outside the month are marked", () => {
  const cells = dayCells(gridDays("2027-01-12", "month"), [piece("a", { due_date: "2027-01-05" }), piece("b")], "2027-01-12", "2027-01-05");
  assert.equal(cells[0].out, true);
  const five = cells.find((c) => c.day === "2027-01-05")!;
  assert.deepEqual([five.today, five.pieces.length], [true, 1]);
  assert.equal(cells.reduce((n, c) => n + c.pieces.length, 0), 1);
});
```

- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement** to artboard 3. A day shows three pieces, then "2 more", which switches to that week. Dropping on a day saves the date and dropping on No date clears it. Published pieces stay put. Clicking an empty day opens the add box with that date. Auto-schedule starts tomorrow, saves through `setDates` as one undo step, and shows a toast with Undo.
- [ ] **Step 4:** Run `npm test`, lint and typecheck. Expected: PASS. Look at month and week at both widths.
- [ ] **Step 5: Commit** `git commit -m "add the content plan calendar"`

---

### Task 10: The piece page

**Files:**
- Create: `src/components/plan/PiecePage.tsx`, `src/components/plan/PieceDetails.tsx`, `src/components/plan/PieceResults.tsx`, `src/components/writer/Article.tsx`
- Modify: `src/components/writer/LibraryPage.tsx` (imports `ArticleView` from its new file), `src/components/plan/PlanPage.tsx`, `src/lib/piece.ts`, `src/app/globals.css`
- Test: `tests/piece.test.ts`

**Interfaces:**
- Consumes: `usePlanData`; `getBrief`, `getDraftForBrief`, `briefIdForItem`; `getDoc`, `createDoc`; `Comments` from `PiecePanel.tsx` (its History list moves to Details); `ArticleResults`; `citedBy`; `useZippieRecord`.
- Produces:
  - `writingLine(owner: string, headings: string[], sections: unknown[], step: string): { line: string; at: number; total: number }` in `piece.ts`
  - `detailRows(p: PlanItem, custom: { id: string; name: string }[]): string[]` in `piece.ts`, the ids of fields to show
  - `<PiecePage id data view userId onBack detailsOpen? />`
  - `ArticleView` gains `frame?: "page" | "piece"`. In `piece` it draws only the editor and its tools, with no Back bar, title or properties.

- [ ] **Step 1: Write the failing test**

```ts
test("the writing line counts the part being written", () => {
  const heads = ["Intro", "One", "Two", "Three"];
  assert.deepEqual(writingLine("Zippie", heads, [{}, {}], "sections"), { line: "Zippie is writing part 3 of 4", at: 2, total: 4 });
  assert.equal(writingLine("Zippie", heads, [{}, {}, {}, {}], "check").line, "Zippie is checking facts");
  assert.equal(writingLine("Zippie", [], [], "research").line, "Zippie is researching");
});
test("Details always has the basics, and an old field only when it holds something", () => {
  const basics = ["stage", "slug", "url", "secondary"];
  assert.deepEqual(detailRows(item({}), []), basics);
  assert.deepEqual(detailRows(item({ reviewer_id: "u", labels: ["q1"], priority: null, extra: { c9: "x" } }), [{ id: "c9", name: "Angle" }]), [...basics, "reviewer", "labels", "c9"]);
  assert.deepEqual(detailRows(item({ owner: "gone@x.com", assignee_id: null }), []), [...basics, "owner"]);
});
```

- [ ] **Step 2:** Run `node --test tests/piece.test.ts`. Expected: FAIL.
- [ ] **Step 3: Move `ArticleView`** and its helpers to `writer/Article.tsx` with no change in behavior. Run typecheck and commit `git commit -m "move the article view to its own file"`.
- [ ] **Step 4: Implement the page** to artboards 4 to 7 and spec section 3.
  - The address becomes `/content-plan?item=<id>` with `pushState`, and Back returns to the screen it came from, at the same scroll place.
  - Writing, by a teammate: when there's no doc yet, `createDoc` with `calendar_item_id`. If someone else made it first (the id is unique), read theirs.
  - The doc loads once per version the writer saved, as `PieceView` does today, so the editor never jumps under someone typing.
  - An outline waiting for review shows `OutlineView`.
  - Change cover opens the 20 drawings inline under the cover and saves `cover`. It's hidden when the piece has a featured image, and for viewers.
  - Published: a click chart with a hover value and `role="img"` label. With nothing connected, "Connect Google to see clicks" links to Integrations. With no clicks yet, "Results show here in a few days." Keep `ArticleResults` under the chart for before and after.
  - Saving a live link on a new piece also saves `status: "published"`, as the calendar does today.
  - A piece that was deleted shows an `EmptyNote` with Back.
- [ ] **Step 5:** Run `npm test`, lint and typecheck. Expected: PASS. In a test workspace, take one piece from Write to Ready, edit it, change its cover and add a comment. Don't publish to a real site.
- [ ] **Step 6: Commit** `git commit -m "add one page for each piece"`

---

### Task 11: Links, adding and building a plan

**Files:**
- Modify: `src/lib/contentRoutes.ts`, `src/components/App.tsx` (lines 101, 104, 756, 1074 to 1087, 1167, 1187), `src/components/plan/{PlanPage,AddPiece,Inbox}.tsx`, `src/components/writer/{parts,WriteButton}.tsx`, `src/components/writer/AddContent.tsx`, `src/components/zippie/{WritingChats,WriterPage,WriterCards}.tsx`, `src/components/research/ResearchPage.tsx`, `src/lib/{nurture,nurturePlan,drafts,emailJourney}.ts`, `src/lib/worker/handlers.ts`, `scripts/email-previews.ts`
- Test: `tests/contentRoutes.test.ts`

**Interfaces:**
- Produces:
  - `type ContentPage = "plan" | "writer"`
  - `planScreenFromPath(path: string): "board" | "list" | "calendar" | null`
  - `pieceFromSearch(path: string, search: string): { by: "item" | "brief" | "doc"; id: string } | null`
  - `pieceHref(id: string): string` → `/content-plan?item=<id>`
  - `OPEN_TASK_EVENT` moves here from `ContentPlanPage.tsx`

- [ ] **Step 1: Change the test**

```ts
test("every old address opens the plan, on the closest screen", () => {
  for (const p of ["/calendar", "/drafts", "/library", "/content", "/agentic-writer", "/opportunities", "/editorial-calendar", "/topic-bank", "/plan", "/projects"]) assert.equal(contentPageFromPath(p), "plan", p);
  assert.equal(planScreenFromPath("/calendar"), "calendar");
  assert.equal(planScreenFromPath("/editorial-calendar/"), "calendar");
  assert.equal(planScreenFromPath("/opportunities"), "list");
  assert.equal(planScreenFromPath("/topic-bank"), "list");
  assert.equal(planScreenFromPath("/drafts"), "board");
  assert.equal(planScreenFromPath("/content-plan"), null); // the screen they last used
});
test("every old link opens its piece", () => {
  assert.deepEqual(pieceFromSearch("/editorial-calendar", "?item=c1"), { by: "item", id: "c1" });
  assert.deepEqual(pieceFromSearch("/drafts", "?item=c1&brand=b"), { by: "item", id: "c1" });
  assert.deepEqual(pieceFromSearch("/drafts", "?piece=b1"), { by: "brief", id: "b1" });
  assert.deepEqual(pieceFromSearch("/drafts", "?outline=b1"), { by: "brief", id: "b1" });
  assert.deepEqual(pieceFromSearch("/drafts", "?doc=d1&brand=b"), { by: "doc", id: "d1" });
  assert.deepEqual(pieceFromSearch("/content-plan", "?task=c1"), { by: "item", id: "c1" });
  assert.equal(pieceFromSearch("/content-plan", "?q=x"), null);
});
```

Update the other cases in the file to the new page names.

- [ ] **Step 2:** Run `node --test tests/contentRoutes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the links.** `PlanPage` turns a brief or doc id into its piece and replaces the address with `pieceHref`. A doc with no piece opens in `ArticleView` on its own. Keep `brand=` working as it does today. New links and emails use `pieceHref` or `/content-plan`; old ones in inboxes still open through the test above. `openInLibrary` becomes `openPiece(brandId, itemId)`. The SEO-only plan lands on `plan`.
- [ ] **Step 4: Implement adding.** The box has three quiet links: Find ideas (`/keywords`), Upload a draft (`AddPanel`, now exported) and Build my plan. `PlanProgress`, `planRows`, `toItem`, the monthly refresh with its `REFRESH_DAYS = 30` wait, the upgrade path for unpaid plans, Restore the AI's plan and the old topic-bank move come over from `EditorialCalendar.tsx` into `AddPiece.tsx` and `PlanPage.tsx`. The empty plan's primary button is Build my plan.
- [ ] **Step 5:** Run `npm test`, lint and typecheck. Expected: PASS. Open each address in the test by hand, signed in.
- [ ] **Step 6: Commit** `git commit -m "send every content link to the new plan"`

---

### Task 12: Take the old screens out

**Files:**
- Delete: `src/components/plan/{ContentPlanPage,PlanViews,PiecePanel}.tsx`, `src/components/research/{EditorialCalendar,CalendarGrid,DayPanel,KeywordDeepDive,usePlan}.tsx`, `src/components/writer/{LibraryPage,DraftsList,NewDraft}.tsx`
- Modify: `src/lib/contentPlan.ts` and its test (views, timeline and grouping go), `src/lib/library.ts` and its test, `src/lib/contentPlanDb.ts` (saved views go), `src/components/research/{ResearchPage,shared}.tsx`, `src/components/zippie/WriterPage.tsx` (uses `PIECE_STATUSES`), `src/app/globals.css`, `docs/brand.md`, `docs/agentic-writing.md`, `docs/content-grid.md`
- Test: `tests/oneContentPlan.test.ts`

- [ ] **Step 1: Check use first.** Ask the product owner to run this, or to allow it, on the live database (it only reads):

```sql
select count(*) as views, count(distinct workspace_id) as workspaces, max(created_at) as newest from content_views;
select count(*) filter (where start_date is not null) as start_dates, count(*) filter (where waits_on is not null) as waits_on,
       count(distinct workspace_id) filter (where start_date is not null or waits_on is not null) as workspaces from calendar_items;
```

If any workspace other than the team's own uses saved views or start dates, stop and show the owner the numbers before deleting. The tables and columns stay either way.

- [ ] **Step 2: Write the failing test**

```ts
test("there is one content plan", () => {
  const gone = ["plan/ContentPlanPage", "plan/PlanViews", "plan/PiecePanel", "research/EditorialCalendar", "research/CalendarGrid", "research/KeywordDeepDive", "writer/LibraryPage", "writer/DraftsList"];
  for (const f of gone) assert.equal(existsSync(`src/components/${f}.tsx`), false, f);
  const css = readFileSync("src/app/globals.css", "utf8");
  assert.doesNotMatch(css, /aw-plan-tl/);
  const code = readdirSync("src", { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(`src/${f}`, "utf8")).join("\n");
  for (const c of new Set(css.match(/aw-(?:plan|cal)-[a-z]+/g))) assert.ok(code.includes(c), `${c} styles nothing`);
  assert.doesNotMatch(code, /"In review"|"Editorial Calendar"/);
});
```

- [ ] **Step 3:** Run it. Expected: FAIL.
- [ ] **Step 4: Delete and tidy.** Move `Comments` into `PiecePage.tsx` before deleting `PiecePanel.tsx`. Keep `Sheet.tsx`, since Research and Visitors use it. Add a short "Content plan" part to `docs/brand.md`: covers, cluster tones and the four statuses. Text that still says "Editorial Calendar" now says "Content plan".
- [ ] **Step 5:** Run `npm run lint`, `npm test`, `npm run typecheck` and `npm run build`. Expected: PASS.
- [ ] **Step 6: Walk through it** at 1440 and 390 px as an editor, a viewer and an SEO-only plan: add a keyword, write, drag, auto-schedule and undo, open a published piece, open an old email link. Expected: no console errors.
- [ ] **Step 7: Commit** `git commit -m "remove the old content plan screens"`
