# Arrowsterr: rules for anyone changing this code

## Never stack code on top of code

- **One stylesheet.** `src/app/globals.css` is the only one. Never add a second stylesheet, and never add a block that loads later to win.
- **Change things in place.** To change how a part looks, edit its rule. To change a look everywhere, edit the token. Delete what you replace in the same change.
- **Rules live in `@layer components`.** A Tailwind class on an element always beats them, so never add `!` to a class to win. If a class seems to do nothing, a rule is fighting it: fix the rule.
- **Fields opt out with `aw-bare`.** Inputs and text boxes get the field look by default; a bare one (inline editing, a chat box) adds `aw-bare`.
- **One rule per selector.** No `#id` or `:root` added to a selector to beat another rule. `!important` is for print, reduced motion and beating an inline style.
- **One part per job.** Before adding a class or component, look for the one that already does it. The shared parts are components in `src/components/ui.tsx`: `Button`, `IconButton`, `Tag`, `Chip`, `ChipsInput`, `Input`, `TextArea`, `Field`, `Prop`, `Seg`, `Tabs`, `Card`, `StatStrip`, `SidePanel`. Use them instead of writing their classes. Reuse or change a part; do not add a second version beside it.
- **One set of tokens.** Colors, shadows, corners and timing are the `:root` tokens in `globals.css` (`--signal`, `--ink`, `--line`, `--sh-card`, `--r-md` ...). Do not add another naming scheme or alias.
- **No new "look" files.** A redesign is a change to tokens and rules in `globals.css` plus `docs/brand.md`. It is never a new layer, a new version file or a wrapper around the old code.

`tests/oneStylesheet.test.ts` checks the stylesheet rules. Keep it passing.

## The look

`docs/brand.md` is the source of truth. The short version:

- Inter for every word, 13px in the app. Signal Blue is the one accent. One primary button per screen.
- Buttons, icon buttons, chips and segmented controls are pills. Corners come from six tokens: `rounded-aw-xs` 4, `rounded-aw-sm` 6 (tags), `rounded-aw` 8 (inputs), `rounded-aw-lg` 12 (cards), `rounded-aw-xl` 16 (page panel, dialogs), `rounded-full`. Never a raw size such as `rounded-md` or `rounded-[10px]`.
- Depth comes from ring shadows, never borders: `shadow-aw-sm` (chip), `shadow-aw` (card), `shadow-aw-lg` (menu). Colors are the token utilities (`text-muted`, `bg-surface-2`, `border-rule`). Never a raw hex in a class.
- Headings, tabs, labels and menu items are nouns. Buttons start with a verb.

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
