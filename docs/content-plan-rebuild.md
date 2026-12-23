# Content plan rebuild

One page for everything a brand plans, writes and publishes. It takes the place of Board, Table, Timeline, Calendar and Drafts.

**The look:** the clickable mockup "Content plan redesign", version `1798007751-7ffd`, https://claude.ai/artifact/Ko92E6y22of3YMoN2pR8Bd (private to its owner). Artboards: 1 Board, 2 List, 3 Calendar, 4 Planned piece, 5 Writing piece, 6 Ready piece, 7 Published piece, 8 Placeholder covers. The mockup decides layout and spacing. `docs/brand.md` decides colors, type and corners, so match each mockup value to the nearest token.

## 1. One status, one owner

| Shown | Stored `status` | Stored `task_status` |
|---|---|---|
| Planned | `planned`, `brief` | `todo` |
| Writing | `writing` | `doing` |
| Ready | `review` | `review` |
| Published | `published` | `done` |

- **Needs attention** is a flag on a piece, never a fifth column. It shows when `task_status` is `blocked` or the writer failed.
- A written draft that Zippie or an upload brought in shows as Ready, even when its stored status is still `writing`.
- The owner is Zippie, one teammate or nobody. The old `owner` email becomes the matching teammate. An email that matches nobody stays in the row and shows under Details.
- The public API and MCP keep the stored words (`review`), so nobody's integration breaks. MCP also accepts `ready`. Zippie speaks the four shown words and still accepts the old five.

## 2. The page

Title, search and one primary button, **Add piece**. Under it: Board, List, Calendar, then the clusters as small progress rings that filter (published of all).

**Board.** Four columns. Planned has small cards with a square picture, volume, due date and owner. Writing has a cover and one bar segment per section. Ready has a cover and Publish. Published has a cover, a 28-day click line and its total. Each column shows 30 cards, then Show more. "New" at the foot of Planned opens a box to type a keyword.

**List.** Pieces grouped by cluster: picture and keyword, status, volume, owner, due date, one action. The volume and due headings sort. Ticking rows offers Write and Delete. A cluster's name opens its page (owner, launch date, brief), as today. Export CSV sits in the More menu.

**Calendar.** Month or week. Pieces sit on their day. "No date" on the right holds the rest, with a pace (1, 2 or 3 a week) and Auto-schedule, which can be undone.

**Dragging.** Planned to Writing starts the writing. A teammate's piece can move freely between Planned, Writing and Ready. Zippie's pieces move by themselves. Nothing can be dropped on Published: Publish does that.

## 3. The piece page

Opens at `/content-plan?item=<id>`, so the address can be shared and Back works. From the top: cover, cluster icon, title, one row of properties (status, owner, due date, volume, cluster), comments, then what the status needs:

- **Planned:** monthly searches beside the cluster's other pieces, difficulty, the page to update, notes for the writer.
- **Writing:** "Zippie is writing part 4 of 6" and the outline filling in. A teammate's piece shows the editor.
- **Ready:** the article in its editor, with Publish.
- **Published:** clicks over 28 days, AI answers that cite it, the article.

The one primary button is the piece's next step. A closed **Details** fold holds what has no room above: stage, slug, live link, other keywords, reviewer, start, priority, labels, waits on, custom columns, history and Delete. An empty field from the old board stays hidden, so no saved information is lost.

## 4. Covers

An article with a featured image shows it. Every other piece gets one of 20 hairline drawings, tinted by its cluster and picked from the piece's id, so it stays the same on every screen. Change cover lets a person pick another. It is a placeholder in the app only, and never goes out as the article's featured image.

Clusters take their tint from their id, because their order changes when ideas refresh. Red is left out: it means Needs attention.

## 5. Adding pieces

Add piece opens the box on the Board. Several lines add several pieces. Beside it: **Find ideas** (Research), **Upload a draft** (the existing import) and **Build my plan** (the existing plan builder and monthly refresh, with its progress shown over the page). An empty plan offers the same.

## 6. What goes away

Timeline, saved views, grouping by status or person, and editing the list like a spreadsheet. Old addresses and email links open the same piece in its new place.

## 7. Everywhere

- Viewers see everything and get no action buttons, dragging or editing. Plans without the writer get Upgrade where Write would be.
- On a phone the Board shows one column at a time with a swipe, and the Calendar's "No date" list goes under the month.
- Color never carries a meaning alone: a status always has its word, a cluster its name.
