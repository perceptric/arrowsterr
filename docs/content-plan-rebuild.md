# Content plan rebuild

One page for everything a brand plans, writes and publishes, with three views: Calendar, List and Drafts.

**The look:** the clickable mockup "Content plan redesign", version `1798007751-7ffd`, https://claude.ai/artifact/Ko92E6y22of3YMoN2pR8Bd (private to its owner). The Board, the cluster rings and the covers it shows were taken out again to keep the plan simple. For the rest, the mockup decides layout and spacing. `docs/brand.md` decides colors, type and corners, so match each mockup value to the nearest token.

## 1. One status, one owner

| Shown | Stored `status` | Stored `task_status` |
|---|---|---|
| Planned | `planned`, `brief` | `todo` |
| Writing | `writing` | `doing` |
| Ready | `review` | `review` |
| Published | `published` | `done` |

- **Needs attention** is a flag on a piece, never a fifth status. It shows when `task_status` is `blocked` or the writer failed.
- A written draft that Zippie or an upload brought in shows as Ready, even when its stored status is still `writing`.
- The owner is Zippie, one teammate or nobody. The old `owner` email becomes the matching teammate. An email that matches nobody stays in the row and shows under More properties.
- The public API and MCP keep the stored words (`review`), so nobody's integration breaks. MCP also accepts `ready`. Zippie speaks the four shown words and still accepts the old five.

## 2. The page

Title, search and one primary button, **Add piece**. Under it: Calendar (the first one to open), List and Drafts.

**List.** Pieces grouped by cluster: keyword, status, volume, owner, due date, one action. The volume and due headings sort. Ticking rows offers Write and Delete. A cluster's name opens its page (owner, launch date, brief), as today. Export CSV sits in the More menu.

**Drafts.** The List's table without its groups: each draft's own title, what it needs, cluster, owner, due date, words and one action, in the order they need someone: needs attention, outlines to review, ready to publish, being written. A dropdown shows one kind at a time. It holds only the pieces that have been started and aren't live yet, also one with only an outline.

**Calendar.** Month or week. Every piece sits on a day: building the plan fills the calendar, and a piece added any other way gets the next free day when the plan opens. Pages closest to a sale go first, then the most searched. The pace starts at one a day. Picking another (1 to 5 a week) spreads the pieces nobody has started over the days again, which can be undone.

**Moving a piece.** Nothing is dragged. A piece's due date changes on its own page. Its status moves by itself or with the next step.

## 3. The piece page

Opens at `/content-plan?item=<id>`, so the address can be shared and Back works. It reads like a page in Notion, with nothing in a box. From the top: a bar with the way back, the article's or outline's tools, the primary button and the three-dot menu, always last; an icon and the title; the properties, a line each (status, owner, due date, searches with difficulty, page to update, cluster); **More properties**; comments; a thin line with the word count; then what the status needs:

- **Planned:** the notes for the writer as the page's own text, then what Zippie can start with.
- **Writing:** "Zippie is writing part 4 of 6" and the outline filling in. A teammate's piece shows the editor.
- **Ready:** the article in its editor, with Publish.
- **Published:** clicks over 28 days, AI answers that cite it, the article.

**Skills.** Research top 10 results, Write outline and Write draft (the primary button while Zippie can write it) each run a skill in the Zippie panel (`top-results`, `write-outline`, `write-article`). The research is there until the piece is live, in the three-dot menu once something is written. The two writing ones show while nothing is written and no teammate has the piece, so nobody's work is replaced.

The one primary button is the piece's next step. The closed **More properties** fold holds the rest: the cluster's other pieces with their searches, slug, live link, stage, other keywords, reviewer, start, priority, labels, waits on, custom columns and history. Copy link and Delete are in the three-dot menu at the top. An empty field from the old board stays hidden, so no saved information is lost.

## 4. Cluster colors

Clusters take their tint from their id, because their order changes when ideas refresh. Red is left out: it means Needs attention.

## 5. Adding pieces

Add piece opens a box above the view. Several lines add several pieces. Beside it: **Find ideas** (Research), **Upload a draft** (the existing import) and **Build my plan** (the existing plan builder and monthly refresh, with its progress shown over the page). An empty plan offers the same.

## 6. What goes away

The Board, Timeline, covers, saved views, grouping by status or person, and editing the list like a spreadsheet. Old addresses and email links open the same piece in its new place.

The Writer page is gone too, since the Writer is Zippie. `/writer` opens Zippie. Autopilot and the writing rules, skills and Knowledge moved to Settings › Writing; the voice and guidelines were already in Settings.

## 7. Everywhere

- Viewers see everything and get no action buttons or editing. Plans without the writer get Upgrade where Write would be.
- Color never carries a meaning alone: a status always has its word, a cluster its name.
