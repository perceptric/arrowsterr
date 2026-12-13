# Draft images: the algorithm

## Where this comes from

The blog posts on arrowsterr.com and tryomniscient.com were made by Claude in coding sessions, and their images look good. Both use the same recipe:

- One homepage screenshot under every tool heading (H3), in a browser frame with the domain in the bar.
- Alt text "{Tool} homepage". Caption "{Tool} homepage, {Month Year}".
- One WebP file per domain, used again across posts (`/assets/blog/tools/hubspot.com.webp` on Omniscient).
- A small logo next to each tool in the comparison table.
- One pricing chart drawn from the numbers in the post.
- A featured image with the title.

The in-app writer doesn't follow this recipe. It plans images in the outline and places them by exact H2 text, so a list with tools under H3s (the Momos draft) gets none. The fix is to run the same recipe inside the app, on the finished draft.

## The algorithm

Input: a finished draft (any source), its brand and workspace.

```
addImages(draft):
  tools = findTools(draft)                      // step 1
  for each tool in tools, 3 at a time:
    shot = cachedShot(tool.domain)              // step 2
           ?? takeShot(tool.domain)
    if shot: place it under tool.heading        // step 3
    else:    put a note under tool.heading
  addLogos(draft, tools)                        // step 4
  addPriceChart(draft, tools)                   // step 5
  addFeaturedImage(draft)                       // step 6
  save draft
```

### Step 1. Find the tools

1. Take every H2 and H3 heading.
2. A heading is a tool when it names a product: "1. HubSpot", "HubSpot CRM", "Intercom Fin". When the draft has a brief, its `examples` list gives the names and URLs.
3. Get each tool's domain, first hit wins:
   - the brief's example URL
   - the first outside link in that section
   - one Claude call for all names that are left: "name → official domain, or null"
4. Skip a heading that already has an image under it.

### Step 2. Get the screenshot

1. **Cache.** Look for `shots/{domain}/{YYYY-MM}.webp` in the `doc-images` bucket. If one exists from the last 60 days, use it. Most tools show up in many posts, so most shots come from here and cost nothing.
2. **Take it.** This is the current worker code (`scripts/worker.mjs`):
   - open `https://{domain}` at 1440 × 900
   - accept the cookie prompt, press Escape, hide banners and chat bubbles
   - wait for the page to settle, shoot the top of the page
3. **Check it.** Reject a blank page or a bot wall (current checks). On a reject, try `https://www.{domain}` once.
4. **Save it** as WebP at `shots/{domain}/{YYYY-MM}.webp` and record the date.
5. Give up after 2 tries and leave a note: "Add screenshot: {Tool} ({domain})".

### Step 3. Place it

- Right under the tool heading, before its first paragraph, the same spot as on both blogs.
- Browser frame with the domain in the bar (the frame the worker already draws).
- Alt: "{Tool} homepage". Caption: "{Tool} homepage, {Month Year}".

### Step 4. Logos

If the draft has a comparison table with one row per tool, put the tool's logo before its name. Logo source: `https://www.google.com/s2/favicons?domain={domain}&sz=64`, copied into the bucket so the post never loads it from Google.

### Step 5. Price chart

If two or more tools have a starting price written in the draft, draw one bar chart of those prices with the existing chart template. Every number must appear in the draft text (the current `unsupportedNumbers` check). Place it under the comparison table, or under the first H2 when there is no table. Caption: "Starting price per month, from each tool's pricing page".

### Step 6. Featured image

Keep the current branded title image (`renderFrame` with the title). Show it in the editor above the H1 and count it in Checks.

## When it runs

- At the end of every draft, from every path: Write draft, the Library grid, Zippie `refresh_page`, MCP `create_draft`.
- From an **Add images** button in the editor, for any old draft (Momos included).
- Running it twice changes nothing, because step 1 skips headings that already have an image.

## Checks panel

One line: "Screenshots: 12 of 12 tools", with a warning when any are missing and a link to the first note.

## What changes in the code

| Change | File |
|---|---|
| New `addImages(draft)`: steps 1, 3, 4, 5, 6 on the finished doc | new `src/lib/draftImages.ts` |
| Screenshot cache by domain and month, WebP save | `src/lib/writerImagesServer.ts`, `/api/writer/image-done` |
| Call `addImages` at the end of every writing path | `writerDraft.ts`, grid writer, `zippieTools.ts`, `mcp/draftTools.ts` |
| Remove the outline's image planning and the H2 text matching | `writerBrief.ts` (`withExampleShots`, image rule), `writerDraft.ts` (`buildDoc` image placement) |
| Add images button and the Checks line | editor toolbar, `ArticleReview.tsx` |

The worker, the browser frame, the chart templates, the `writer_images` queue and the publish upload all stay as they are.

## Tests

- `findTools`: tools under H3s, under H2s, numbered headings, names with no link.
- Placement: shot lands under the right heading; running twice adds nothing.
- Cache: a fresh shot is reused; one older than 60 days is taken again.
- The Momos draft's HTML gets 12 screenshots under its 12 tool headings.
