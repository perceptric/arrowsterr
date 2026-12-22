# Arrowsterr brand (v11)

Arrowsterr's app is calm and white: a near-white shell, white panels, dark ink, gray hairlines, Inter at 13px on a 4px grid, pill buttons, 6px status tags, 8px inputs and 12px cards. **Signal Blue `#0943B0` is the one accent**: the logo, the primary button, the picked thing, focus and your own brand in charts. Color only means status or a series in a chart. Depth comes from soft ring shadows, never borders. Tokens live in `src/app/globals.css`, one set of names, and the Tailwind names used across the app map onto them. The parts live in `src/components/ui.tsx`. Where anything else in the repo disagrees with this file, this file wins.

v11 (December 2026) rebuilt the system on the model of Omniscient's: one token set in place of three, one part per job, and the shared parts as components. The brand itself (Signal Blue, Inter, the logo, Zippie and the voice) did not change.

## Principles
1. **Clarity first.** Labels say what a number is. Units sit next to the number.
2. **Numbers lead.** A screen opens with its key numbers, then the detail. A number shows its change when there is a previous value.
3. **Signal Blue is the one accent.** It marks the primary button, the picked thing, focus and your brand in charts. If two things are blue and only one is the point, make the other gray.
4. **Depth comes from rings.** Raised things (the page, cards, menus, side panels) carry a soft 1px ring shadow, never a border or a dark frame.
5. **Color means status.** Green, amber and red only mark good, watch and bad. Everything else is white, gray and ink.
6. **Explain once.** A tool explains itself on its first screen. Working screens hold labels, buttons and real errors only.

## Voice and copy
Write like the Navigator: the friend in the passenger seat with the map open. Calm about the problem, glad about the win, always pointing somewhere.
- 9th grade words and a warm, friendly tone. Mix short and longer sentences (most 12 to 25 words, as in `docs/agentic-writing.md`) and give each tip its reason. "You" for the reader, "we" only for what Arrowsterr does.
- **Nouns for names.** Page titles, section and card headings, tabs, menu items, field labels and empty-state titles are short nouns: "Sources", "Competitors", "Fixes". Never a phrase or a question such as "Needs you" or "Who AI recommends". The line under the heading explains it.
- **Verbs for buttons.** "Run check", "Add prompts", "Publish". An action keeps its name through the flow: "Publish" gives "Published".
- Numbers over adjectives: "Named in 38% of answers". Digits for every number, "38%", "+6.1 pts", "#3", "$99/mo", "3,960".
- Sentence case. Product names keep their case: ChatGPT, Perplexity, Gemini, Claude, Google AI Overviews.
- Say "competitor", never "rival". No em dashes. No "not X, Y" or "X, not Y". No lists of three in prose. No emoji or exclamation marks in the product.
- Errors say what happened and what to do: "Gemini timed out on 3 prompts. We retry in 1 hour." Deletes name the thing: "Delete Acme and its 214 answers?"

## Color
| Role | Token | Tailwind | Light |
|---|---|---|---|
| Primary action, picked, focus, your brand | `--signal` | `brand` | #0943B0 |
| Hover on primary, blue text on a tint | `--signal-strong` | | #072F80 |
| Picked fill, brand tag | `--signal-soft` | `brand-pale` | #EEF3FD |
| Focus halo | `--signal-ring` | | 15% Signal Blue |
| Headings, numbers, values | `--ink` | `ink` | #171717 |
| Body text | `--body` | `body` | #3F4250 |
| Labels, captions, metadata | `--muted` | `muted` | #5E6270 |
| Placeholders, disabled | `--faint` | `faint` | #8B8F9C |
| Panels, cards, menus, setup pages | `--panel` | `paper` | #FFFFFF |
| The app shell | `--canvas` | | #FBFBFC |
| Hover, bands, wells | `--soft` | `surface-2` | #F6F7F9 |
| Pressed | `--pressed` | | #EEF0F4 |
| Tooltips, inverted chips | `--inverted` | `dark` | #171717 |
| Default line, table grid | `--line` | `rule` | #E7E9EE |
| Light line | `--line-light` | `rule-faint` | #F0F1F4 |
| Input ring, emphasis line | `--line-strong` | `rule-strong` | #D5D8E0 |
| Good / its fill | `--pos` / `--pos-soft` | `pos` / `pos-bg` | #15803D / #EAF6EE |
| Watch / its fill | `--warn` / `--warn-soft` | `warn` / `warn-bg` | #B45309 / #FDF3E2 |
| Bad / its fill | `--neg` / `--neg-soft` | `neg` / `neg-bg` | #B91C1C / #FCECEC |
| Logo's inner chevron, second chart series | `--sky` | | #4F7FE0 |
| One win per view, never text | `--spark` | | #F5B70A |

- AI engines keep their own marks: `--e-chatgpt`, `--e-perplexity`, `--e-claude`, `--e-gemini`, `--e-grok`, `--e-aimode`.
- Charts: you are always Signal Blue; competitors are dark to light gray in rank order (#1F2937, #6B7280, #A3A8B3), everyone else #E5E7EB. Lines are 2px with one soft area fill under the main line; grids are dashed `--line`, three or four of them, no vertical lines. Every chart has a legend or direct labels.
- Dark mode: `data-theme="dark"` on `<html>` swaps the same tokens to cool darks (#151821 panels on a #0E1015 shell). Never hard-code a hex in a component.

## Type
Inter for every word. Geist Mono only for code and ids. The app's root size is 13px, numbers are tabular, and big type is tight.

| Class | Size | Weight | Tracking | Use |
|---|---|---|---|---|
| `h1.aw-h2` | 26px | 600 | −0.03em | Page titles |
| `aw-h2` | 20px | 600 | −0.025em | Section titles, empty states |
| `aw-wiz__title` | 30px (26px on phones) | 600 | −0.03em | The question on a setup page |
| `aw-h3` | 18px | 600 | −0.02em | Side panel titles |
| `aw-h4` | 14px | 600 | −0.01em | Card titles |
| body | 13px | 400 | 0 | Default text |
| `aw-label` | 12px | 500 | 0 | Field labels |
| `aw-small` | 13px | 400 | 0 | Secondary text, in `muted` |
| `aw-micro` | 12px | 500 | 0 | Captions, section labels in the sidebar |

Article text in the editor reads at 15px with a 1.7 line height.

## Shape and depth
- 4px grid: 4, 8, 12, 16, 24, 32px.
- Corners grow with the size of the thing: `--r-xs` 4px (keys, kind tags), `--r-sm` 6px (status tags), `--r-md` 8px (inputs, menu rows, sidebar links), `--r-lg` 12px (cards, menus), `--r-xl` 16px (the page panel, side panels), `--r-pill` (buttons, icon buttons, chips, segmented controls, switches, faces). In Tailwind: `rounded-aw-xs`, `rounded-aw-sm`, `rounded-aw`, `rounded-aw-lg`, `rounded-aw-xl`, `rounded-full`.
- Shadows, by job: `--sh-card` (cards, the page), `--sh-hover` (a card under the pointer), `--sh-chip` (chips, the picked segment), `--sh-outline` (secondary buttons), `--sh-input` and `--sh-focus` (fields), `--sh-primary` (the primary button), `--sh-pop` (menus, pickers, toasts), `--sh-modal` (dialogs, side panels). In Tailwind: `shadow-aw-sm` (chip), `shadow-aw` (card), `shadow-aw-lg` (pop).
- App shell: the `canvas` shell with 8px of room, the 232px sidebar on the shell, and the page as one white panel (16px corners, `--sh-card`). Side panels and rails split from the page with a `--line` hairline.

## Motion
Three speeds and two curves: `--t-fast` 120ms for small things, `--t` 150ms for hover and color, `--t-slow` 280ms for panels and setup pages; `--ease-out` for most things and `--ease-spring` for pops. Only transform, opacity, color and shadow animate. Buttons shrink to 98% when pressed, icon buttons to 94%. Nothing moves to decorate. "Reduce motion" turns all of it off. Getting-started, trial and usage emails are the one place motion is there for delight: a looping scene with Zippie and a short rise-in (`docs/emails.md`). Alerts, reports, errors and sign-in emails stay still. The sign-in page is the other place: the rows of keywords in its dark panel drift slowly past, so the size of the keyword database feels real. Everything on the form side stays still.

## Components
Each part is one class family in `globals.css` and one component in `src/components/ui.tsx`. Use the component; write the class only where the component can't go (a link that looks like a button uses `buttonClass()`).

| Component | Class | What it is |
|---|---|---|
| `Button` | `aw-btn` | A 32px pill, 13px medium. `variant`: primary (Signal Blue with its ring, one per screen), secondary (white on a ring), ghost (text, gray on hover), danger (soft red). `size`: sm 28px, lg 36px. `block` fills the width. |
| `IconButton` | `aw-iconbtn` | A round 32px button (sm 28px, xs 24px) with a 16px gray icon, an `aria-label` and a tooltip. Secondary actions are icons. |
| `Tag` | `aw-tag` | A 22px status tag with 6px corners, a soft fill and deep text. `tone`: neutral, brand, pos, warn, neg, muted. |
| `Chip` | `aw-chip` | A 24px white chip on a ring. With `onClick` it is a 28px toggle; the picked one takes the soft blue. |
| `Input`, `TextArea` | `aw-input`, `aw-textarea` | 32px fields, white, 8px corners, a ring that turns Signal Blue on focus. Bare `<input>`, `<textarea>` and `<select>` look the same. |
| Pickers | `aw-dropdown`, `aw-ctl`, `aw-composer` | Dropdowns, date fields and the page header's controls have no box: the value as plain text with a faint chevron, a soft gray fill on hover and while open, as in Notion. Only typing gets a field. A comment box is a soft gray `aw-composer` with the send arrow inside; Enter sends. |
| `Field` | `aw-label` | A label over its control (or beside it with `row`), with an optional line of help. |
| `Seg` | `aw-seg` | A segmented control: a soft pill track, the picked option a raised white pill. `aw-seg--sm` for tight spots. |
| `Tabs` | `aw-tabs` | Tabs under a header: plain words with a 2px Signal Blue line under the open one. |
| `Card` | `aw-frame` | The card: white, 12px corners, `--sh-card`, a 14px title. A card inside a card turns into a soft gray well. |
| `StatStrip` | `aw-strip` | A page's key numbers in one card: the lead number with its trend line, then the rest, each a big tabular number over a muted label with its change. A plain row of numbers uses `aw-stats` with `aw-stat` cells. |
| Tables | `aw-table`, `aw-sheet` | Every table and data grid looks the same, as in Notion: no column lines, a 12px muted header, hairline rows, a soft gray row on hover. The grid (`Sheet`) has no row numbers; its tick boxes and row buttons (`aw-rowact`) show on the row under the pointer, and stay once a row is picked. |
| `Wizard` | `aw-wiz`, `aw-stage` | A setup page: the one place the app asks something. See Setup pages below. |
| `Choice` | `aw-choice` | A card to pick on a setup page: an icon, a name and one line. The picked one has a Signal Blue ring. |
| `SidePanel` | `tw-side-panel` | The one side panel, for looking at one thing beside its list: 16px corners, `--sh-modal`, a sticky head and foot. |
| `Thinking`, `SkeletonRows` | `aw-think`, `aw-skel` | Loading: a short line with a spinner, or skeleton rows. |
| `ErrorNote` | `aw-error` | What went wrong and what to do, with the ref to quote to support. |

Other shared classes: `aw-ico` (the round white chip behind a row's kind icon, gray icon), `aw-text-link` (a Signal Blue text action), `aw-steps` (numbered steps), `aw-props` (a details rail). Before adding a class or component, use or change the one that does the job.

### Setup pages

The app has no pop-ups. Everything it asks is a page of its own in the page panel, always laid out the same way (`src/components/Wizard.tsx`):

- **On top:** Back, the icon and name of what's being set up, then one short bar a step on the right.
- **On the left:** one question in large type, a short line under it, the fields or choices, then the one primary button. Fields are 40px here, and dropdowns get a box like the fields around them. The column is 480px wide, 600px with `size="lg"` and 760px with `size="wide"` for tables.
- **On the right, the stage:** a soft gray panel with a picture of what's being made. On narrow windows it sits above the question.
- **The pictures** (`WizardPictures.tsx`) show the person's own brand, with its logo, name and domain, and change as they type. `LinkPicture` joins the brand to an app or a person. `BrowserPicture` is their site or a shared page. `MailPicture`, `DocPicture`, `CoverPicture`, `ListPicture` and `FlowPicture` are an email, an article, a PDF cover, a list and a set of steps. Parts still to come are gray bars.
- **Never** a stand-in company, made-up names or made-up numbers in a picture.
- A title may be a question ("Where should it go?"), and it stays the same while someone types.

Onboarding asks its questions on the same page, filling the window under the logo bar.

## Icons
Outline line icons with `currentColor`: 14px in tags, 16px by default, 20px in panel headers. Icons are gray; color stays for tools' own logos and status.

## Logo
The **Climb and Spark**: an outer chevron in Signal Blue, an inner chevron in Sky and a four-point sparkle in Signal Blue above. The wordmark sets "Arrowsterr" in `--ink`, Inter 600, −0.02em. Files are in `public/brand/` (color and white versions of the logo and the mark). Use 24px in the sidebar, 28px in emails, 40px on deck covers, never under 16px. Never recolor or reorder the chevrons, fill the sparkle with gold, or set the name in a font as a logo.

## Zippie
Zippie is the AI assistant and the mascot: a small navy character with a gold spark. In the app, Zippie is the chat (Ask Zippie, the Zippie panel and Skills). The character appears on empty states, onboarding, the 404 page and the scenes at the top of getting-started, trial and usage emails, never next to errors or in charts.

## Accessibility
- Body text meets 4.5:1 and large text 3:1. `--faint` and `--sky` never carry text that has to be read.
- Every control shows focus: the Signal Blue ring (`--sh-focus`) on fields, a 2px Signal Blue outline elsewhere, keyboard only.
- Icon-only buttons have an `aria-label` and a tooltip. Charts have a summary line or a table. Never color alone: pair it with a number, a label or a position.

## Running cost
None. The system is styles and browser code only: no new services or AI calls.
