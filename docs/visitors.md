# Visitor Identification

Visitor Identification (Visitors for short here) shows you which companies visit your website, the pages they read and, when someone fills in a form, who they are. It lives in Visibility › Visitor Identification. It works the same way as Claritia's Visitors (Claritia's `docs/visitors-plan.md`, migration 227), so the two products tell one story about a visit.

Here's what you'll find on this page: how a visit is counted, where the company name comes from, how a name gets attached, how the score works, and what's kept.

## How it works

1. **The tag.** The Arrowsterr tag (`/t/script.js`) now has a small beacon at the end (`src/lib/visitsScript.ts`). It does nothing until the tag carries the site's key in `data-site`. The setup on the Visitors page makes the key and gives you the full tag, so analytics and Visitors share one line.
2. **A page view.** The beacon sends each page view, including a single-page app's moves, to `/api/visits/<key>` as a tiny text message. It also sends the time the page was in front when someone leaves it. The route answers with an empty 204 straight away and does the work afterwards, so the site never waits.
3. **One row a day.** The server keeps one row per visitor per site per day in `site_visits` (`supabase/116_site_visits.sql`). A visitor is a one-way hash of their address, browser, site and day, so the same person on another day counts as someone new. No cookies, no device IDs and no stitching across days.
4. **What doesn't count.** Bots, link previews, prefetches, Do Not Track and Global Privacy Control are dropped. A page only counts when it comes from the site's own domain or one of its subdomains. Each key is capped at 600 views a minute and each address at 60.

## Setup

Visitors opens on its setup until the tag is live. It's a setup page beside the sidebar (`Wizard`), laid out like Claritia's, and it asks one thing a step so nobody has to take in the whole job at once:

1. **Website.** The site is read as you type, so its name and what it's built with show before you continue.
2. **Site builder.** The one we found is already picked. You can pick another, and the steps later on follow it.
3. **Who adds the tag.** You, or a developer.
4. **The tag.** The line to copy with the steps for your builder, or a developer's email address to send it to.
5. **Live check.** We look for the tag on your home page. Once it's found, the page listens for the first visit.

Each step has its own moving picture, drawn with Hairline: the site's blocks rise, its pieces come together, the tag drops into the page (or slides out of an envelope for a developer), and visitors hop onto the site for the live check. Your brand sits on a card under it.

Back on the first step leaves setup for the page underneath, which holds a button to open it again. Where you got to is kept in your browser, so you can close the page while a developer works on it and come back to the check. If we find the tag on the site in step 1, setup ends there.

## The company

The company comes from MoltSets' IP to company, on the suite's own account (`MOLTSETS_API_KEY`). A few rules keep it honest, because a wrong company costs more than a missing one:

- It's kept only when one company holds at least half the network, so a café or a phone network reads as Unknown.
- Clouds, hosting and home internet providers never count, and neither does your own domain.
- Each answer is cached for 30 days under a salted hash of the address, never the address itself, so a repeat visitor costs nothing.
- Each workspace gets 3,000 new lookups a month. Past that, or without the key, visits still count with no company.

## A name on a visit

A person's name comes only from their own form fill on your site. When someone sends a form with an email in it, the beacon reads the email and a name field (and nothing else), and that day's visit gets their name. A few things to know:

- Password forms are never read, and any form inside `data-arrowsterr-ignore` is skipped. HubSpot forms work too.
- Throwaway inboxes are dropped. A work email names the company when the network didn't, and Gmail-style addresses never do.
- A fill only names a visit that already has a page view today, from the same browser on the same address.

## The overview

Above the views sit five key numbers and three pictures: visits by day with the part AI sent in blue, countries as flags with a bar each, and sources the same way. Pointing at a flag shows the country's name, and pointing at a day shows its counts. Picking a flag or a source opens Visits with only those rows. The server sends the newest 2,000 visits (`VISIT_CAP`), so on a busier site the chart starts at the first whole day it has.

## Accounts, score and journey

The page opens on **Accounts**, because a B2B buyer is usually a company rather than one person. Each account adds up its visits and form fills into a score out of 100, and the reasons always add up to the score:

| What happened | Points |
| --- | --- |
| Asked for a demo (a form on a demo, contact, sales, quote, trial or booking page) | 30 |
| Filled a form | 20 |
| Saw the demo page | 15 |
| Saw pricing | 12 |
| Another person from the team | 10 |
| Compared you with another tool | 8 |
| Came back on another day | 6 |
| Found you through AI | 3 |
| Read other pages (up to 10) | 1 each |

A touch counts in full on its day and half as much every 14 days after, so an account that goes quiet cools down. The stages are **Ready to buy** at 60, **Engaged** at 30 and **Aware** below that. The logic lives in `src/lib/visitorAccounts.ts` and runs in the browser, with no AI and no background job.

**Visits** is the other view, with one row per visitor per day. Opening a visit shows its lead score, the visit told in one line, the pages in order with time on each, and other visits from the same company. Opening an account shows Overview, Score, Journey (every touch with the moments it became known, engaged and ready to buy) and People.

## Privacy and what's kept

- No IP addresses are stored. The 30-day company cache holds only a salted hash.
- Visits are kept for 90 days and cleared as new visits come in.
- Nothing is sent under Global Privacy Control or Do Not Track, or after the site calls `Arrowsterr.consent(false)`. Sites in the EU, the UK and Switzerland will usually want to call that on load and `Arrowsterr.consent(true)` after their banner says yes.
- `docs/legal/tracking-notice.md` has a paragraph customers can paste into their privacy policy, and MoltSets is listed as a sub-processor in `docs/legal/dpa.md`.

## Files

- `src/lib/visits.ts`: what counts, sources and the tag (pure).
- `src/lib/visitsServer.ts`: page views, time, form fills and MoltSets on the server.
- `src/lib/visitorAccounts.ts`: visits, accounts, the score and the journey (pure).
- `src/lib/visitsScript.ts`: the beacon added to `/t/script.js`.
- `src/app/api/visits/[key]/route.ts`: what the beacon posts to.
- `src/app/api/visitors/route.ts`: the page's data, the site key, reading the site for setup, the live tag check and the email to a developer.
- `src/lib/siteLook.ts`: a site's name and builder, from its home page (pure).
- `src/components/VisitorsSetup.tsx`: the setup, one question a step.
- `src/lib/hairline/figures/visits.ts`: its five moving pictures.
- `src/components/VisitorsPage.tsx`: Accounts, Visits and the panels.
- `src/components/VisitorsOverview.tsx`: the pictures on top.
- `src/components/Flag.tsx` and `public/flags/`: a country as its flag. The pictures are from country-flag-icons under the MIT license (`public/flags/LICENSE`), and load from our own server, so they look the same on Windows, Mac and phones.
- `public/avatars/notionists-1.svg` to `notionists-24.svg`: the drawn faces for people. These are drawings from the Notionists set by Zoish, shared under CC0 (free to use with no credit needed), and made with DiceBear. Each person who fills in a form gets one picked from their email (`avatarOf` in `src/lib/visitorAccounts.ts`), so the same person always has the same face. Nothing is fetched from another site, and the drawing says nothing about what the real person looks like.
- `tests/visitors.test.ts`: the rules above, MoltSets with a fake fetch, the server with a fake database, and the beacon in a fake page.

## Before it's live

The database part takes care of itself: the app runs `supabase/116_site_visits.sql` on its own within 10 minutes of deploying (README, Migrations run on their own).

The one step you'll do by hand is adding `MOLTSETS_API_KEY`, the suite's MoltSets key (the same one Claritia and Omniscient use), to the web app on the OVH server. Until it's there, visits still come in, but every company shows as Unknown, so it's safe to deploy first and add the key after.

1. SSH into the OVH server, the same way RiseLocale's deploy does (`ubuntu@149.56.19.140`).
2. Open the web app's `.env`, usually `/docker/arrowsterr-web/.env`, and add a line `MOLTSETS_API_KEY=...`. It helps to use an editor such as `nano` here instead of `echo`, so the key doesn't end up in your shell history. If the file isn't there, `docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' <web container>` shows the folder the app was started from.
3. In that folder, run `docker compose up -d`. Compose sees that the settings changed and restarts the web container with the key.

The worker doesn't need the key, because company lookups only happen when a visit comes in to the web app.

## Running cost

Sharing the suite's MoltSets account, Visitors adds about $0 a month at Beta (50 teams). At Growth (500 teams), lookups across the suite will likely move that account up a plan, at around $600 a month (check). The beacons, the rows and the page add nothing on the current servers, and there are no Claude tokens involved.

## What's next

Claritia's setup wizard can also add the tag for you through GitHub, Webflow, Tag Manager, Shopify or WordPress. Arrowsterr already connects to most of those sites for publishing, so that's a good next step when you're ready.
