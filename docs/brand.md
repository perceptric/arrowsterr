# Arrowsterr brand

This guide helps you build a screen that looks like Arrowsterr on the first try. The app is the window drawn on arrowsterr.com, at full size: a slim rail, a breadcrumb bar and thin lines on white paper. When you move from the website into the product, you should feel that you walked through a door in the same house.

Tokens and parts live in `src/app/globals.css`, and the components live in `src/components/ui.tsx`. If something else in the repo disagrees with this file, this file wins.

## The idea in two rules

1. **Ink acts.** Every button that does something is dark ink. One filled button per screen, so people always know the main step.
2. **Blue answers.** Signal Blue `#0943B0` is kept for data, the thing you picked, links and Zippie. When you see blue, the app is telling you something.

Three habits follow from those rules:

- **Lines draw the boxes.** A card is white with one thin gray line. A page's head and the chat bar draw theirs from edge to edge. Shadows are only for things that float, such as menus and panels, so depth always means something.
- **Color means status or data.** Green, amber and red mark good, careful and bad. The six data colors belong to charts.
- **Numbers lead.** A screen opens with its key numbers, then the detail, because that's what people came for.

## Why parts don't fight

The stylesheet has three layers, and each one is stronger than the one before:

| Layer | Holds | Example |
|---|---|---|
| `base` | Plain tags | How any `<table>` or `<input>` looks |
| `components` | One flat class per part | `.aw-btn`, `.aw-tabs` |
| `utilities` | Tailwind classes on an element | `mt-4`, `text-muted` |

So a class you put on an element always wins, and you never need a trick to change one spot. If a class seems to do nothing, a rule is in the wrong layer, and fixing that rule helps every screen.

You can also change how tight a whole area feels. Put `data-density="compact"` or `data-density="roomy"` on any wrapper, and the rows, tables and boxes inside follow.

## Color

| Role | Token | Tailwind | Value |
|---|---|---|---|
| Headings, values | `--ink` | `ink` | #0F0F0F |
| Body text | `--body` | `body` | #262626 |
| Labels, captions | `--muted` | `muted` | #4D4D4D |
| Placeholders, quiet marks | `--faint` | `faint` | #6B6B6B |
| Filled buttons | `--act` | `act` | #333333 |
| Data, picks, links, Zippie | `--signal` | `brand` | #0943B0 |
| Blue text on a tint | `--signal-strong` | | #072F80 |
| Fill of the picked thing | `--signal-soft` | `brand-pale` | #E8EEFA |
| Behind a figure | `--mist` | `mist` | #F1F4FA |
| Page, cards, menus | `--panel` | `paper` | #FFFFFF |
| The rail | `--canvas` | `canvas` | #FBFBFB |
| Hover, tags, wells | `--soft` | `surface-2` | #F5F5F5 |
| Line around a box | `--line` | `rule` | #E8E8E8 |
| Line between rows | `--line-light` | `rule-faint` | #F1F1F1 |
| Stronger line | `--line-strong` | `rule-strong` | #D4D4D4 |
| Good / its fill | `--pos` / `--pos-soft` | `pos` / `pos-bg` | #086444 / #E3F4EC |
| Careful / its fill | `--warn` / `--warn-soft` | `warn` / `warn-bg` | #8A4B00 / #FDF0DC |
| Bad / its fill | `--neg` / `--neg-soft` | `neg` / `neg-bg` | #B42318 / #FDECEA |

Screens use the Tailwind names and never a raw hex, because that's how one token change reaches every screen.

### Charts

Lines and bars take `--data-1` to `--data-6` in order: blue, orange, green, red, sky, brown. The set was checked so people who are color-blind can tell neighbors apart.

- **You are always blue.** Competitors take the next colors, and a brand keeps its color when a filter changes.
- **Six is the limit.** Past that, group the rest as "Other", because a seventh color is hard to tell apart.
- **Lines are 2px on a light grid.** Every chart has a legend or names at the line ends, so color is never the only clue.

## Type

Inter for every word, and Geist Mono for code. There are eight sizes, and each one sets its own line height, spacing and weight, so you only pick a name.

| Class | Size | Use |
|---|---|---|
| `text-tiny` | 11/16 | Rail names, chart ticks |
| `text-note` | 12/18 | Captions, table heads |
| `text-ui` | 13/20 | The default for the app |
| `text-lead` | 14/22 | A line under a title |
| `text-read` | 15/24 | Longer reading, the chat |
| `text-head` | 18/26 | Section titles |
| `text-title` | 22/28 | Page titles |
| `text-display` | 34/40 | One big number or a greeting |

There are three weights, set once as tokens in `globals.css`:

| Token | Tailwind | Weight | Use |
|---|---|---|---|
| `--w-text` | `font-normal` | 400 | Reading text, menus and table cells |
| `--w-mid` | `font-medium` | 500 | Titles, labels, buttons, big numbers and the picked thing |
| `--w-strong` | `font-semibold` | 600 | Bold words |

They're light on purpose, so size, space and lines set the order on a page. Longer reading, such as Zippie's answers, takes `text-body`, and `text-muted` is for captions and side notes.

Titles have tight spacing, as on the website. Labels stay in sentence case. A size such as `text-[13px]` fails a test, since that's how the old app ended up with 26 sizes.

## Shape

Corners grow with the thing: 4px marks (`rounded-aw-xs`), 6px tags (`rounded-aw-sm`), 8px fields, dropdowns, chips and rows (`rounded-aw`), 10px boxes (`rounded-aw-lg`), 14px windows and large cards (`rounded-aw-xl`). Buttons and switches are pills (`rounded-full`). Spacing sits on a 4px grid.

## The frame

| Part | Size | Holds |
|---|---|---|
| Sidebar | 240px | Your workspace, New chat, Chat and the sections, then your chats, with Settings and your tasks at the end |
| Rail | 76px | The sidebar, folded: a section with several pages opens them as a menu, and so do the chats |
| Bar | 53px | The brand, where you are, and the page's actions |
| Side list | 240px | Settings' pages, in Settings only |
| Page | The rest | Its head, then the work |

Settings has many pages, so they get a second list beside the sidebar and are always in view. Its text and forms share one reading width, and only wide tables and Brand Kits use the whole page. Everything else is in the one sidebar. Point at a section and its pages show beside its name, and any other open menu closes; a press, or Enter on the keyboard, opens them and keeps them open. Chat's pages, Knowledge, Skills, Automations and Email reports, are also tabs over each of them. An empty page there fills the room above the chat box, and its picture gets smaller before anything has to scroll. Your chats fill the rest of the sidebar, and the search at the end of New chat finds one. Each group's heading has an icon, and its chats hang from it on a thin line, as in a tree. A button in the bar (or ⌘B) folds it to the rail when you'd like more room. On a phone it becomes one bar with a menu, where a section's pages open under its name, and a side list becomes a row of pills that scrolls sideways. On a phone the calendar turns into a list of its days. Tables keep their columns on a phone and scroll inside their card, so a number never loses its name.

A page's title comes first, then its tabs or filters. That order stays the same on every page, so people learn it once. All of it is one part, `PageHead`, over a line that runs from edge to edge, and tabs sit on that line. Chat has one head for its four pages, so each page starts with a line on what it's for and its main button.

## Figures

Figures are small line drawings that move, built with [Hairline](https://github.com/lucasmarkes/hairline) (MIT). They're how Zippie shows a skill before it runs: links that join up, a page that gets its headings, a stamp that prints.

- **One figure per skill.** `src/lib/skillFigures.ts` maps every skill to its figure, and a test checks that none is missing.
- **Same pen everywhere.** Thin gray-blue lines, one stroke in Signal Blue on the part that matters, no fills, no shadows and no words.
- **They answer, then rest.** A figure turns toward the pointer and settles. `play` gives it a slow tour for places nobody points at, such as a skill at work.
- **One part draws them all.** Use `<Figure name="chain" />`. It loads when it's near the screen, and it stays still for people who asked for less motion.
- **Our own figures** live in `src/lib/hairline/figures`, next to a copy of Hairline's core. Its README explains how to draw a new one.

Figures appear on skill cards, a skill's page, the `/` menu, a running skill, empty screens, locked pieces, sign-in, Home and the picture side of a setup page. Charts, tables and forms go without them, because there people are reading.

## Motion

Three speeds: `--t-fast` 120ms, `--t` 160ms and `--t-slow` 400ms. Two curves: `--ease-ui` for hover and color, `--ease-out` for things that arrive. A filled button shrinks a touch when pressed. Apart from figures, things only move to answer the person.

## Parts

Use the component, and change it in place when it falls short. A second version beside the first is how parts start to drift.

| Component | Class | What it is |
|---|---|---|
| `Button` | `aw-btn` | A flat pill, with no shadow. `primary` is dark ink (one per screen), `secondary` is white inside a thin line, `ghost` is text, `danger` is red. Sizes `sm` 28px, `md` 34px, `lg` 40px. |
| `IconButton` | `aw-iconbtn` | A 32px button with one icon and a name for screen readers. |
| `PageHead` | `aw-head` | The top of every page: the title and its buttons, then the tabs or filters, over a line from edge to edge. |
| `Prop` | `aw-prop` | One property: an icon and its name, then the value. Inside `aw-piece-fields` a field reads as plain words, and its line shows when you point at it or type. |
| `MoreMenu` | `aw-pop` | The three dots, always last in a row of buttons, after the main one: a page's less used actions, with anything that deletes last and in red. |
| `Composer` | `zp-cbox` | The chat box. At the foot of a page it's a bar one line high, under a line of its own, so it never covers the work. Its hint never wraps or gets cut off. It opens upward into the full box, with names on the buttons, when you type in it. |
| Links to the app | `aw-applink` | A page of the app in Zippie's reply: its icon and its name. It opens beside the chat. |
| `Tag` | `aw-tag` | A status, with a soft fill and deep text. |
| `Chip` | `aw-chip` | A small soft gray tag. With `onClick` it's white inside a thin line and turns on and off, and the picked one goes soft blue. Never a row of three or more to pick from: that is a `Dropdown`. |
| `Input`, `TextArea`, `Field` | `aw-input`, `aw-label` | White inside a thin line (`--line-strong`). The line gets darker (`--line-on`) when you point at it, and blue when you type. A search field has its icon inside. `Field` ties its label to the one control in it. |
| `Switch` | `aw-switch` | On or off, saved as you flip it. |
| Pickers | `aw-dropdown` | Any choice of three or more. Plain by default, `--field` in a form, `--bar` for the filters under a title. Those two have the same line as a field, and every filter looks the same. |
| `Seg` | `aw-seg` | A choice of two, side by side. The type takes exactly two; three or more go in a `Dropdown`, or in `Tabs` when they are pages. |
| `Tabs` | `aw-tabs` | Pages inside a page, with an ink line under the open one. |
| `Card` | `aw-frame` | A white box with one line. Inside a card, use `aw-well`, a soft gray area. |
| `Flag`, `Hint` | `aw-flag`, `aw-hint` | A country as its flag with the name on hover. `Hint` is the small dark label, for anything shown as a picture only. |
| `StatStrip`, `Meter` | `aw-strip`, `aw-card-stat` | Key numbers, each with its name and change. |
| Tables | `aw-table`, `aw-sheet` | A quiet head, thin lines between rows, gray on hover. |
| `SidePanel` | `aw-side-panel` | One thing in detail, beside its list. The keyboard stays inside while it's open and goes back to where it was after (`usePanelFocus`). |
| `Wizard` | `aw-wiz` | A setup page. See below. |
| `Figure`, `EmptyScreen`, `EmptyNote` | `aw-fig`, `aw-empty` | A figure, alone or over an empty screen's title and first step. |
| `LockedNote`, `LockedShowcase`, `PlanTag` | `aw-locked`, `aw-show` | What a higher plan adds. The note sits where the piece would be, and the showcase on Billing lists them all. Which ones show comes from the plan limits (`src/lib/locked.ts`). |
| `Thinking`, `SkeletonRows`, `ErrorNote` | `aw-think`, `aw-skel`, `aw-error` | Loading and errors. While a page or box loads, nine Hairline blocks lift in a wave (`src/lib/hairline/throbber.ts`). `Opening` is the same picture, larger, for the whole screen while the app opens. Inside a button or a line of text, the small ring (`aw-spin`) stays, since the blocks can't be read that small. |

### Saving

People trust a page that keeps their words, so every page follows the same four rules:

- **Saves as you type:** `useAutoSave`. It saves after a pause and again on leaving, and a change waits until its save works. The page says "Saving…", "Saved" or "Not saved", and never "Saved" beside an error.
- **Has a Save button:** what's typed goes in `useStash`, so it's still there after a look at another page.
- **Didn't load:** show `ErrorNote` with Try again and no form. A blank form would save blanks over the real thing.
- **Deletes something:** say everything that goes with it, or offer Undo.

### Setup pages

The app has no pop-ups. Everything it asks is a page of its own beside the rail (`src/components/Wizard.tsx`), always laid out the same way:

- **On top:** Back, the icon and name of what's being set up, then one short bar a step on the right.
- **On the left:** one question in large type, a short line under it, the fields or choices, then the one filled button.
- **On the right:** a mist panel with a picture of what's being made. On narrow windows it sits above the question.
- **The pictures** (`WizardPictures.tsx`) show the person's own brand, with its logo, name and domain, and change as they type. Parts still to come are gray bars.
- **A moving figure** can stand in for the drawn window when a step is easier to grasp as something happening, such as a tag dropping into a page. Use `FigurePicture`: it plays the figure on its own and keeps the person's brand on a card under it.
- **Never** a stand-in company, made-up names or made-up numbers in a picture.
- A title may be a question ("Where should it go?"), and it stays the same while someone types.

Onboarding asks its questions on the same page, filling the window under the logo bar.

## Voice and copy

Write like the friend in the passenger seat with the map open: calm about the problem, glad about the win, always pointing somewhere.

- Use 9th grade words and a warm tone. Mix short and longer sentences and give each tip its reason. "You" is the reader, and "we" is only for what Arrowsterr does.
- **Nouns for names.** Page titles, tabs, menu items and field labels are short nouns: "Sources", "Competitors", "Fixes". The line under the heading explains it.
- **One name for one thing.** A piece has the same title and status in the Calendar, List, Drafts and on its own page (`titleOf`, `PieceStatus`). A page goes by its name in the sidebar everywhere it's mentioned.
- **Verbs for buttons.** "Run check", "Add prompts", "Publish". An action keeps its name through the flow, so "Publish" gives "Published".
- Numbers over adjectives: "Named in 38% of answers". Digits for every number: "38%", "+6.1 pts", "#3", "$99/mo".
- Sentence case. Product names keep their case: ChatGPT, Perplexity, Gemini, Claude, Google AI Overviews.
- Say "competitor", never "rival". No em dashes, no lists of three in prose, no emoji or exclamation marks in the product.
- Errors say what happened and what to do: "Gemini timed out on 3 prompts. We retry in 1 hour." Deletes name the thing: "Delete Acme and its 214 answers?"

## Icons

Outline icons in `currentColor`: 15px in buttons, 16px by default, 17px in the rail. They're gray, and color stays for tools' own logos and status.

## Logo

The **Climb and Spark**: an outer chevron in Signal Blue, an inner chevron in Sky and a four-point sparkle in Signal Blue above. The wordmark sets "Arrowsterr" in ink, Inter 600, −0.02em. Files are in `public/brand/`, in color and white. On the rail the white mark sits on a Signal Blue tile. Use 28px in emails and 40px on deck covers, and never go under 16px. Please don't recolor or reorder the chevrons, fill the sparkle with gold, or set the name in a font as a logo.

## Zippie

Zippie is the AI assistant and the mascot. In a chat and on buttons, Zippie is the small blue character. On Home, empty screens and full-page messages such as the 404, he's the same character in 3D (`Zippie3d.tsx`): he turns to the pointer, blinks, and hops when pressed. On Home he stands over a faint grid that runs to the horizon (`ZippieGrid.tsx`). The grid is all there is behind him: nothing else moves round him. He is never a line drawing, and he never stands in for a loading picture. `Figure name="zippie"` shows him, a small WebGL program draws him (`src/lib/zippie3d`), and `shape.ts` there holds his measures, so change both when the flat Zippie changes. Zippie stays out of charts.

Until the first chat about a brand he stands on the chat bar and calls "Ask me anything about your SEO". It goes with the first chat, or when the person closes it.

His runner game (`ZippieGame.tsx`) fills the one long wait, while a new brand is researched. Short waits keep the plain loader.

Emails have their own scenes with Zippie, described in `docs/emails.md`.

Under his latest answer come three **follow-ups**, the things to ask next. The first sits on soft gray with a Recommended tag. A press on the words sends them, and the plus puts them in the chat box to change first. An older answer shows none.

## Accessibility

- Body text meets 4.5:1 and large text 3:1.
- Every control shows focus: a blue line on fields, a 2px blue outline elsewhere, for the keyboard only.
- Icon buttons have a name and a tooltip. A chart has a summary line or a table. Color always comes with a number, a name or a place.
- "Reduce motion" stops every figure and transition.

## Checks

`tests/oneStylesheet.test.ts`, `tests/noPopups.test.ts` and `tests/skillFigures.test.ts` guard these rules. If one fails, its message says which rule to look at, so start there.
