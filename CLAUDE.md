# Arrowsterr: rules for anyone changing this code

## Never stack code on top of code

- **One stylesheet.** `src/app/globals.css` is the only one. Never add a second stylesheet, and never add a block that loads later to win.
- **Change things in place.** To change how a part looks, edit its rule. To change a look everywhere, edit the token. Delete what you replace in the same change.
- **Three layers, so parts can't fight.** Plain tags sit in `base`, parts in `components`, Tailwind classes in `utilities`. A class on an element always beats a rule, so never add `!` to win. If a class seems to do nothing, a rule is in the wrong layer: fix the rule.
- **A part never styles another part's tags.** One flat class per part. No `.card p` or `.page table` rules that reach into whatever sits inside.
- **Fields opt out with `aw-bare`.** Inputs and text boxes get the field look by default; a bare one (inline editing, a chat box) adds `aw-bare`.
- **One rule per selector.** No `#id` or `:root` added to a selector to beat another rule. `!important` is for print, reduced motion and beating an inline style.
- **One part per job.** Before adding a class or component, look for the one that already does it. The shared parts are components in `src/components/ui.tsx`: `Button`, `IconButton`, `Tag`, `Chip`, `ChipsInput`, `Input`, `TextArea`, `Field`, `Prop`, `Seg`, `Tabs`, `Card`, `StatStrip`, `SidePanel`. Pictures use `Figure`, `EmptyScreen` and `EmptyNote` (`src/components/Figure.tsx`). Questions and set-up use `Wizard` (`src/components/Wizard.tsx`). Use them instead of writing their classes. Reuse or change a part; do not add a second version beside it.
- **One set of tokens.** Colors, shadows, corners, density and timing are the `:root` tokens in `globals.css` (`--signal`, `--ink`, `--line`, `--row`, `--r-md` ...). Do not add another naming scheme or alias.
- **No new "look" files.** A redesign is a change to tokens and rules in `globals.css` plus `docs/brand.md`. It is never a new layer, a new version file or a wrapper around the old code.

`tests/oneStylesheet.test.ts` checks these rules and `tests/skillFigures.test.ts` checks the figures. Keep them passing.

## The look

`docs/brand.md` is the source of truth. The short version:

- The app is the window drawn on arrowsterr.com: one sidebar with New chat, Zippie Training, each section's pages in a menu beside its name, and the chats (it folds to a slim rail), a breadcrumb bar, thin lines on white paper.
- **Ink acts, blue answers.** Buttons are dark (`primary`, one per screen). Signal Blue is for data, picks, links and Zippie.
- Boxes have one thin line (`border-rule`). Shadows are for things that float or press: `shadow-aw-sm`, `shadow-aw-lg`. Colors are the token utilities (`text-muted`, `bg-surface-2`). Never a raw hex in a class.
- Eight type styles: `text-tiny`, `text-note`, `text-ui`, `text-lead`, `text-read`, `text-head`, `text-title`, `text-display`. Never `text-[13px]` or Tailwind's `text-sm`.
- Buttons, chips and segmented controls are pills. Corners: `rounded-aw-xs` 4, `rounded-aw-sm` 6 (tags), `rounded-aw` 8 (fields), `rounded-aw-lg` 10 (boxes), `rounded-aw-xl` 14 (windows), `rounded-full`. Never a raw size such as `rounded-md`.
- A page starts with its title, then its tabs or filters, then the work.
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

This covers articles, blog posts, landing pages, docs, help text, emails, social posts, release notes and any other prose for readers. Buttons, labels and short UI text keep this file's copy rules, and they stay kind and respectful too.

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

## Article headings are plain labels, with a few natural questions

This covers every H2 and H3 in articles: blog posts, guides, comparisons, alternatives, reviews, pricing posts, free-tool guides and help articles. Landing pages, product pages and UI text keep their own rules. Clio's and Zapier's articles both work this way.

- Use a question only where a reader would naturally ask one: What is X? Why is X important? How does X work? Is X worth it? How much does X cost? Which should you choose? That's usually 1 to 4 in an article, mostly near the top.
- Name everything else plainly: "Lead capture best practices", "Common lead capture mistakes", "Types of lead capture", "The 8 best Typeform alternatives in 2026", "When to stay with Mailchimp".
- In comparisons, name the topic: "Semrush vs Ahrefs keyword research", "Semrush vs Ahrefs pricing". In reviews and pricing posts, name the part or the plan: "Ahrefs Lite plan ($129 a month)".
- Under a "how to" or "mistakes" section, let each H3 say the advice or the mistake itself: "Fix links that point to dead pages", "Treating estimates as exact".
- Put the article's keyword, or a close form of it, in a few main headings, where it reads naturally. Repeating it is fine.
- Plain is right. Never reword a heading to sound fresh or clever, and never write about searchers or the article itself ("Why people look for...", "How we chose...").
- Answer or explain the heading in the first sentence or two under it. If the section covers something else, change the heading. Under a label, don't open with "Yes" or "No", because nobody asked a question.
- FAQ entries are always questions, and none of them repeats a heading.

| Don't write | Write |
|---|---|
| What are the best practices for lead capture? | Lead capture best practices |
| What are common robots.txt mistakes? | Common robots.txt mistakes |
| Semrush vs Ahrefs: which is better for keyword research? | Semrush vs Ahrefs keyword research |
| How people look for a lawyer | Keyword research for law firms |
| Summary: best GEO tools | The best GEO tools |
| How we chose the best GEO tools | What makes the best GEO tool? |

Numbered points ("1. Keep the form short"), step names ("Step 2: ...") and "How to ..." headings are fine. Keep the site's usual capitalization. This rule wins over any skill or guide that asks for all-question, benefit-led or clever article headings.

## Make articles interesting to read

Headings stay plain (see the rule above). The interest goes in the text under them. These habits come from studying a law firm SEO guide by Clio, a legal software company, that explains a dry topic well. We borrow its methods and never its sentences.

- **Open with the reader's goal and what's at stake.** Say what they want and what happens without it, then list what they'll be able to do by the end ("By the end of this guide, you'll know how to...").
- **Answer first, then add the interesting part.** Start each section with a straight answer, then give the catch, the reason or the exception.
- **Follow one example the whole way.** Pick one realistic reader, such as a three-lawyer family firm in Tucson, and bring them back in most sections. Say it's made up the first time.
- **Get inside someone's head.** Write out the questions their customer is silently asking, in that person's own words: "Can I afford this? Will they call me back?"
- **Compare new ideas to everyday things.** One short comparison per hard idea is plenty: "A backlink works a bit like a referral from another lawyer."
- **Ask the reader's next question for them.** A line like "So how do you pick the first page?" carries people from one section to the next. Use it a few times per article.
- **Put numbers in the reader's world.** "$30,000 a year" becomes real as "six extra clients at $5,000 each". Name the source of every outside number.
- **Show the thing.** Give a real title tag, a message to copy or a before and after. If a paragraph has only advice in it, add an example.
- **Drop tips where they're needed.** A short "Tip:" with one useful detail beats a list of tips at the end.
- **Say the honest part.** Tell people what's slow, what may not work and when they don't need this at all. It's often the line they remember.
- **Offer the fork in the road.** Say who can do it alone, who should get help, and which warning signs to look for when hiring.
- **Keep paragraphs to one to three sentences,** and let an aside in brackets sound like a person now and then.

Interest never comes from made-up facts, quotes, clients or results. It also doesn't need hype, worn phrases ("a marathon, not a sprint"), jokes about people or a long story before the answer.

| Flat | Interesting |
|---|---|
| Reviews are important for local rankings. | Two firms sit side by side on the map. One has 4 reviews and the other has 60. Which one would you call first? |
| SEO takes several months. | Plan for several months. That's hard when the bill arrives every month, so agree now on what you'll check at day 30, 60 and 90. |
| Practice area pages should be detailed. | Someone facing a custody hearing wants to know what happens next. Tell them, in order, and your page has already helped. |

Before you finish, read the first two sentences of every section. If a reader could guess them without opening the article, add an example, a number or the honest catch.

### List posts and reviews

These come from studying Zapier's list of IT automation software. A brand's own list-post rules win where they differ.

- **Have a point of view.** Say who would love this tool, who would get annoyed with it, and what surprised you. A page of features leaves the reader to work that out alone.
- **Only claim what really happened.** Write "we tested" when someone on the team used it. Otherwise say how you looked: help docs, demo videos, plan pages, user reviews. Zapier's writer admits which way it was, and it makes the rest easier to trust.
- **Open every entry differently.** Start with a first impression, a moment the reader knows, an everyday comparison or the one thing that sets it apart. Then read all the first sentences in a row. If they all say "X is a tool that...", rewrite them.
- **Show one job from start to finish.** Follow one request, order or prompt through the tool, so people can picture using it.
- **Give every drawback a consequence.** "Slack alerts start on Pro" becomes "Slack alerts start on Pro, so on Starter someone has to remember to log in."
- **Compare the entries with each other by name.** "It costs more than Otterly.ai, and you get unlimited seats for it" helps more than two separate descriptions.
- **Say early where our own product stops.** Name the job it doesn't do before you list the ones it does.
- **Explain each thing you judged by the headache it prevents.** "Ease of use" means little until you say what happens when a team gives up on a new tool.
- **Keep the parts the same and the prose different.** Every entry gets a picture, short pros and cons, a few short paragraphs and the price. The order never changes, so people can skim, and the writing does.
- **Go easy on jokes.** One light comparison every few entries is plenty, and it should explain something.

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
