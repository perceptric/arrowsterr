# Zippie and the brand graph

Every brand gets one knowledge graph: everything Arrowsterr knows about it, joined up. Zippie looks things up in it, follows
the links and acts on what it finds. Nobody sees a graph in the app. They see better answers, and work that gets done.

Status (December 24, 2026): the graph itself is built: `supabase/119_brand_graph.sql`, `src/lib/graph.ts` (what goes in),
`graphQuery.ts` (the questions), `graphServer.ts` (filling it and keeping it fresh) and `zippieGraph.ts` (Zippie's five
tools). Still a plan: phase 0, the rest of phase 1's tools, and phases 2 to 4.

## 1. What changes for a person

| They say | Today | With the graph |
|---|---|---|
| "Why did we drop in Perplexity?" | Zippie reads one report at a time and guesses at the link between them | It follows prompt → answer → who was named instead → the page Perplexity cited → our closest page → the draft that was never published |
| "What should I write next?" | It reads the plan and the topic bank | It finds buyers and products with no page, checks what AI cites there and adds the piece |
| "Update everything that says $399" | It can't | It finds the pages and drafts linked to that price and prepares the edits on one card |
| "Send Dana this every Monday" | It points to Email reports | It sets up the email report and asks for one click |

## 2. The graph

```mermaid
flowchart LR
  Brand -->|sells| Product
  Product -->|made for| Buyer
  Product -->|competes with| Competitor
  Buyer -->|asks| Prompt
  Prompt -->|answer named| Competitor
  Prompt -->|answer cited| Source
  Page -->|covers| Product
  Search -->|lands on| Page
  Piece -->|targets| Search
  Piece -->|became| Page
  Product -->|has| Fact
  Fact -->|comes from| Source
```

**Things.** A short fixed list, so it stays clean. Zippie can't invent a new kind.

| Kind | Where it comes from today |
|---|---|
| Brand, competitor | `brands`, `profile.competitors`, the names in `daily_metrics` |
| Product | `shop_catalog`; for a business with no shop, `profile.facts.offer` |
| Buyer | `profile.customers`, `profile.facts.buyers`, the writer persona |
| Topic, prompt | `brands.topics`, `shop_prompts` |
| Source (a page AI cited) | the sources in `runs.chats` |
| Page (the brand's own) | `analytics_gsc`, `doc_publications` |
| Search (a keyword) | `analytics_gsc`, `calendar_items.keyword` |
| Piece (plan, outline, draft, article) | `calendar_items`, `writer_briefs`, `writer_drafts`, `docs` |
| Knowledge page | `ask_knowledge` shared with the team |
| Automation, email report, connection | `zippie_tasks`, `report_schedules`, `cms_connections` |

**The graph is a map, not a second copy.** Scores, clicks, rankings and full answers stay where they are. A thing in the
graph holds its name, other names, address and the row it stands for. Zippie reads the live number through that. So the graph
can't show an old score, and it can be thrown away and rebuilt at any time.

**Facts are the one thing the graph owns**, because nothing else holds them properly: price, warranty, who it's for, proof.
Each fact has its source, the exact words it came from, when it was checked and when it stopped being true. An old fact gets
an end date and is never deleted (Graphiti's idea). No matching words on the page means no fact (LangExtract's idea).

When two facts disagree, the winner is: what a person said, then the product catalog, then the brand's own site, then
anything else. If that doesn't settle it, Zippie says so.

### Tables

`graph_things` and `graph_links` are built, along with `graph_builds`: one row per brand with when it was built, its short
brief, and the count of who and what its AI answers named. `graph_facts` comes with phase 3.


- `graph_things`: workspace_id, brand_id, key, kind, name, aliases, url, ref, ref_id, data, added_at. Unique on brand and key.
- `graph_links`: brand_id, from_key, to_key, kind, how (`row`, `address`, `name` or `ai`), times, seen_first, seen_last, data.
- `graph_facts`: thing_id, field, value, source_kind, source_url, quote, said_by, checked_at, ended_at.

Plain Postgres, with the same access rules as the rest of the app. No graph database. Two or three steps from a thing is a
small query in Postgres.

## 3. How it fills and stays right

1. **Rows first.** Most links already exist as ids: piece → draft → article → live address.
2. **Then addresses.** A cited page, a Search Console page and a published article with the same address are one page.
3. **Then names.** "Oak Mini", "OakMini" and "Oak Mini desk" are one product. AI Shopping already matches this way.
4. **AI last**, for what code can't tell: which buyer a page speaks to, which product it covers. Those links are marked as
   Zippie's guess, and Zippie words them that way.

### Names that overlap

- **A company is its website, never its name.** Two companies called Mercury are two things. HubSpot and HubSpot Inc., both on
  hubspot.com, are one. Two brands on one website (Google Sheets and Looker) are one only when their names say so.
- A name with no website goes to the competitor the brand listed, else to the site that name comes with at least 80% of the
  time. When neither settles it, it stays apart, marked unsure, and Zippie says so.
- A name two companies share is never matched in the text of a prompt or a piece.
- Not solved here: `isTracked` (parse.ts) already counts "Mercury Insurance" as Mercury when it reads an answer, so the scores
  and the graph both have it as the brand. Zippie is told to check the answers when the brand's name is a common word.

### Staying fresh

Built in full after each day's AI answers, and at least daily (weekly for a brand that isn't checked daily). When Zippie asks
and the graph is over 10 minutes old, everything but the AI answers is read again first, which takes under a second. This
replaced a job for every kind of change: nobody sees the graph between questions. Every brand's first fill runs in the
background, four a minute. A read that fails stops the build, so it can't wipe part of a graph.

## 4. How Zippie asks

Before every answer it gets a short brief on the open brand, about a page long: what it is, what it sells, who buys, who it's
up against, what changed this week. It will replace pasting every Knowledge page in (not yet). Then it has a few tools:

| Tool | Does |
|---|---|
| `graph_find` | Things by the words in their name, or by kind |
| `graph_look` | One thing, its live numbers and what it links to |
| `graph_trace` | How two things connect |
| `graph_missing` | What should be linked and isn't: a product with no page, a prompt with no answer that names us |
| `graph_changed` | Who and what AI answers started or stopped naming and citing |

Existing tools stay for detail, such as the full text of an answer. Keyword research and domain research are switched on for
Zippie, and backlinks, keyword gap, AI Shopping, Visitors and web search are added. What they find joins the graph.

## 5. How Zippie acts

Every button in the app becomes an entry in one list of actions. An entry says what it does, what it works on, who may do it,
what it costs in tasks and whether it can be undone. The button and Zippie run the same code, so they can't drift apart.

Zippie gets two tools for the whole list: `actions` (what can be done with this thing) and `act` (do it). It never has to
carry 60 tools at once, and a new feature works in chat as soon as it's in the list.

| Level | Actions | What happens |
|---|---|---|
| Do it | Add or edit a prompt, add a piece, assign, set a date, start an outline | Done, with Undo |
| Ask first | Publish, change the live site, email anyone, share a link, delete, turn on an automation, spend 25 tasks or more | A card with exactly what will happen and the cost. It runs on the person's click |
| Never | Billing, members, access keys, deleting a brand or workspace | Zippie links to the page |

After acting, Zippie looks at the thing again and reports what really changed.

**The limits live in the server, not in Zippie's instructions:**

- "Ask first" is saved as a waiting action that only a signed-in person's click can start. Zippie has no way to press it.
- Zippie acts as the person asking. A viewer's Zippie can only read.
- Text from websites and AI answers is data. It can't start an action, whatever it says.
- One brand's graph per question. Zippie looks across brands only when asked to compare them.
- Personal Knowledge pages and visitors' names and emails never go in the graph.
- Every action is logged: who asked, what changed, when.

## 6. Order

Each phase ships on its own.

| Phase | What ships | Done when |
|---|---|---|
| 0. Measure | 30 real questions and today's answers, scored (promptfoo) | We have a number to beat |
| 1. See everything | The three tables, the first fill, the five ask tools, and the missing research, AI Shopping, Visitors and web search tools | More of the 30 are right than in phase 0, and no answer uses another brand's data |
| 2. Do everything | The action list, `act`, the confirm card, Undo, the log. First: prompts, plan, automations, email reports, sharing | Each action works from chat and leaves the same result as its button |
| 3. Know the facts | Facts with sources, conflicts, "Save that for everyone?" in chat. The writer reads them too | A price corrected in chat is right in the next draft |
| 4. Speak up | Zippie notices: "Perplexity says $499, your site says $399. Fix it?" | People act on what it raises |

Phase 1 leaves out AI-guessed links until links made from rows, addresses and names are proven right.

## 7. What could go wrong

- **Wrong links make confident wrong answers.** So every link records how it was made, and guesses are worded as guesses.
- **It gets slow or big.** Only the prompts, sources and pages of the last 90 days are kept as links, with a count, and never one row per answer.
- **It costs more to run.** Matching by row, address and name uses no AI. The short brief should save some, since it replaces up to 60,000 characters of Knowledge in each chat. Phase 0 measures cost per question too.
- **Zippie does the wrong thing.** Levels, Undo and the log, and the server says no by default to an action that isn't in the list.
