# Arrowsterr: rules for anyone changing this code

## Never stack code on top of code

- **One stylesheet.** `src/app/globals.css` is the only one. Never add a second stylesheet, and never add a block that loads later to win.
- **Change things in place.** To change how a part looks, edit its rule. To change a look everywhere, edit the token. Delete what you replace in the same change.
- **Three layers, so parts can't fight.** Plain tags sit in `base`, parts in `components`, Tailwind classes in `utilities`. A class on an element always beats a rule, so never add `!` to win. If a class seems to do nothing, a rule is in the wrong layer: fix the rule.
- **A part never styles another part's tags.** One flat class per part. No `.card p` or `.page table` rules that reach into whatever sits inside.
- **Fields opt out with `aw-bare`.** Inputs and text boxes get the field look by default; a bare one (inline editing, a chat box) adds `aw-bare`.
- **One rule per selector.** No `#id` or `:root` added to a selector to beat another rule. `!important` is for print, reduced motion and beating an inline style.
- **One part per job.** Before adding a class or component, look for the one that already does it. The shared parts are components in `src/components/ui.tsx`: `Button`, `IconButton`, `Tag`, `Chip`, `ChipsInput`, `Input`, `TextArea`, `Field`, `Prop`, `Seg`, `Tabs`, `Card`, `StatStrip`, `SidePanel`, `PageHead`. Pictures use `Figure`, `EmptyScreen` and `EmptyNote` (`src/components/Figure.tsx`). Questions and set-up use `Wizard` (`src/components/Wizard.tsx`). Use them instead of writing their classes. Reuse or change a part; do not add a second version beside it.
- **One set of tokens.** Colors, shadows, corners, density and timing are the `:root` tokens in `globals.css` (`--signal`, `--ink`, `--line`, `--row`, `--r-md` ...). Do not add another naming scheme or alias.
- **No new "look" files.** A redesign is a change to tokens and rules in `globals.css` plus `docs/brand.md`. It is never a new layer, a new version file or a wrapper around the old code.

`tests/oneStylesheet.test.ts` checks these rules and `tests/skillFigures.test.ts` checks the figures. Keep them passing.

## The look

`docs/brand.md` is the source of truth. The short version:

- The app is the window drawn on arrowsterr.com: one sidebar with New chat, Chat (with Zippie as its icon), each section's pages in a menu beside its name, and the chats (it folds to a slim rail), a breadcrumb bar, thin lines on white paper.
- **Ink acts, blue answers.** Buttons are dark (`primary`, one per screen). Signal Blue is for data, picks, links and Zippie.
- Boxes have one thin line (`border-rule`). Fields, filters and buttons have one too, and no gray fill. Shadows are only for things that float: `shadow-aw-sm`, `shadow-aw-lg`. Colors are the token utilities (`text-muted`, `bg-surface-2`). Never a raw hex in a class.
- Eight type styles: `text-tiny`, `text-note`, `text-ui`, `text-lead`, `text-read`, `text-head`, `text-title`, `text-display`. Never `text-[13px]` or Tailwind's `text-sm`.
- Buttons, chips and segmented controls are pills. Corners: `rounded-aw-xs` 4, `rounded-aw-sm` 6 (tags), `rounded-aw` 8 (fields), `rounded-aw-lg` 10 (boxes), `rounded-aw-xl` 14 (windows), `rounded-full`. Never a raw size such as `rounded-md`.
- A page starts with `PageHead`: its title, then its tabs or filters, over a line from edge to edge. Then the work.
- Charts take `var(--data-1)` to `var(--data-6)` in order, and the person's own brand is always 1.
- A new skill needs a line in `src/lib/skillFigures.ts`, so it gets a moving picture. New figures go in `src/lib/hairline/figures`.
- Headings, tabs, labels and menu items are nouns. Buttons start with a verb. A setup page's title may be a question.

## No pop-ups

- **Nothing opens as a box in the middle of the screen.** Every question, set-up, connection and "are you sure" is a setup page beside the rail: `Wizard` (`src/components/Wizard.tsx`). It has Back and the name on top, one question on the left with its button below, and a picture on the right. The rail stays.
- **One question a step.** Set-up with several questions passes `step` and `of`. Quick questions go through `askConfirm` and `askText` (`Dialogs.tsx`), which use the same page.
- **Every setup page has a picture.** `stage` is required: pass one from `WizardPictures.tsx`, drawn from the answers so far.
- **The picture shows the person's own brand.** Its logo, name and domain come from `useShownBrand()` (`src/lib/shownBrand.ts`). Never a stand-in company, made-up names or made-up numbers.
- **What may still cover the page:** a `SidePanel` that shows one thing beside its list, menus and pickers, ⌘K search and full-screen editors. A full-screen view carries `data-full`, so a setup page opens over all of it.

`tests/noPopups.test.ts` checks this. Keep it passing.

## Checks before you finish

```bash
npm run lint
```

```bash
npm test
```

```bash
npm run typecheck
```

## Warm voice for everything people read

This covers landing pages, docs, help text, emails, social posts, release notes and any other prose for readers. Articles have their own section below. Buttons, labels and short UI text keep this file's copy rules, and they stay kind and respectful too.

- Write like a friendly expert helping a smart beginner. Readers should feel welcome, respected and helped, and never lectured or rushed.
- Speak to the reader as "you" and use contractions (you're, it's, don't). Use plain 9th grade words, and explain any term a beginner might not know the first time it shows up.
- Mix short and longer sentences, so the writing flows and explains why. Where another rule here asks for short sentences, mix lengths in prose instead.
- Give every tip a reason in the same or next sentence: "Put easy questions first, so people build momentum before the harder ones." Never write two or more bare commands in a row.
- Offer advice gently with "try", "it helps to", "a good rule is" or "you'll usually want". Keep firm wording for steps that truly must happen.
- Keep linking words such as "so", "that way", "for example" and "here's why". Cut stiff ones such as "Furthermore" and "Moreover".
- Keep honest hedges ("usually", "often", "in most cases") when they're true.
- Say kindly when a step is tricky or slow, and describe mistakes with care ("It's easy to...", "A common slip is..."). Never scold, mock or talk down to the reader.
- Be fair to other companies and say what they do well.
- Open with what the reader will gain. End with one helpful next step and a friendly closing line.
- Avoid "not X, Y" and "X, not Y" patterns, groups of three used for rhythm, the word "quietly", hype words (delve, unlock, leverage, seamless, robust, game-changer, supercharge), chatbot lines ("Great question", "Let's dive in"), sarcasm, "obviously", "simply", ALL CAPS and stacked exclamation points.
- Before you finish, reread the piece as a new reader would. Rewrite any line that sounds cold, bossy or scolding, and check that every fact, number, link and heading is still there.

## Articles are written like the samples

Before you write or edit an article (a blog post, guide, comparison, alternatives post or review), read the articles in `docs/writing.md` and write the way they're written. They're the only style guide for articles, so no other writing rule in this file or in a skill applies to them. Facts still have to be true: never invent a number, quote, price, client or result.

## How to code (Karpathy rules)

These four rules come from Andrej Karpathy's notes on where AI coding agents go wrong. They apply to every code change in this repo. When another rule in this file is more specific, follow that one.

### 1. Think before coding
- Read the code you're about to change, and the code that calls it, before you edit anything.
- If a request could mean more than one thing, say what you're assuming. If a wrong guess would be costly, ask first.
- If you see a simpler way to reach the goal, say so before you build the harder one.

### 2. Simplicity first
- Write the least code that solves the problem. Skip options, layers and "just in case" code that nobody asked for.
- If 200 lines could be 50, rewrite it, so the next person has less to read.

### 3. Surgical changes
- Touch only what the task needs. Don't reformat or rename nearby code, so the diff stays easy to review.
- Match the style the file already uses.
- Remove only the dead code your own change created. Mention other dead code in your summary instead of deleting it.

### 4. Goal-driven execution
- Turn each task into a check you can run. For a bug, write a test that fails first, then make it pass.
- For work with several steps, write a short plan with a check for each step.
- Before you say you're done, run the checks and report what passed and what didn't.
