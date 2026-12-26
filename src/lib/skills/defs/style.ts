// Writing style: skills that change how a text sounds and keep what it says. Each one works on a draft, a page or text
// in the chat, and hands its changes back for the person to apply.

import { APPLY, def, KEEP, PERSONA, READ, TEXT_TOOLS, type Def } from "./shared.ts";

/** For AP and Chicago: the facts stay, and how they're written may change. */
const RESTYLE = "Every number, date, name, quote, link and hedge keeps its meaning. Only the way it's written changes.";
const REWRITTEN = "The rewritten text, then a short list of what changed and why.";

export const STYLE: Def[] = [
  def({
    slug: "style-guide",
    title: "Style guide",
    group: "style",
    speed: "deep",
    result: "Card you save",
    tools: ["crawl_site", "crawl_page", "read_knowledge", "propose_knowledge"],
    description: 'Builds the brand\'s written style guide from its best pages: voice, grammar choices, numbers, capitals, formatting, words to use and avoid, each with an example. Saves it to Knowledge. Use it when someone says "make a style guide", "writing guidelines", "editorial guidelines" or "rules for our writers".',
    intro: "One page of writing rules your whole team can follow, taken from how you already write.",
    use: ["A team with several writers, or an agency taking on a new client."],
    notFor: ["Who writes and how they sound: use Writer persona.", "Only a list of spellings: use Style sheet."],
    steps: [
      "Read the Persona and any Style page in Knowledge with read_knowledge, so the guide agrees with them.",
      "Call crawl_site for the homepage, two product or service pages and up to 6 posts. Use crawl_page on any page the person calls a good example.",
      "Note what the pages do most often for each choice: contractions, we or I, the serial comma, numbers, dates, headline capitals, list punctuation, product names, link text.",
      "Where pages disagree, pick the form used most and mark it as a choice for the person to confirm.",
      "Write the guide in this order: voice in three lines, grammar and punctuation, numbers and dates, capitals and names, formatting, words to use, words to avoid. Give every rule one example from the site.",
      "Call propose_knowledge with the page titled Style: <Brand> style guide. If one exists, replace it.",
    ],
    hard: ["Fewer than three pages of real text: say the guide is a start, and list the choices the person still needs to make."],
    rules: ["Keep it under 5,000 characters, so people read it and Zippie can follow it.", "A rule with no example on the site is marked as a suggestion."],
    output: ["One line on what the guide covers, the choices to confirm, then the card to save."],
  }),
  def({
    slug: "style-match",
    title: "Style match",
    group: "style",
    speed: "quick",
    result: "Rewritten text",
    tools: TEXT_TOOLS,
    description: 'Rewrites a text so it sounds like a sample the person gives: a post, a page or an email they like. Copies the sentence length, tone and layout, and none of the sample\'s wording or facts. Use it when someone says "write it like this", "match this style", "same tone as this post" or "copy the style of".',
    intro: "Give it a sample you like, and your text comes back sounding the same way.",
    use: ["Someone has a piece they like and wants another text to sound like it."],
    notFor: ["The brand's own saved voice: use Brand voice rewrite.", "Passing text off as written by a real person."],
    steps: [
      "Get both texts, the sample and the one to change: a draft with read_draft, a page with crawl_page, or text in the chat. Ask for the missing one.",
      "Measure the sample: average sentence length, paragraph length, contractions, who speaks to whom, how it opens, how it uses lists, how formal its words are.",
      "Say what makes the sample sound the way it does in three to five traits.",
      "Rewrite the text with those traits, line by line.",
      "Compare the two again and fix any trait that is still off.",
      APPLY,
    ],
    hard: ["A sample under about 100 words shows too little. Ask for a longer one, or say which traits are a guess."],
    rules: [KEEP, "Take the style only. No phrase of five words or more comes over from the sample."],
    output: ["The traits, then the rewritten text."],
  }),
  def({
    slug: "tone-shift",
    title: "Tone shift",
    group: "style",
    speed: "quick",
    result: "Rewritten text",
    tools: TEXT_TOOLS,
    description: 'Changes the tone of a text and keeps its meaning: warmer, more formal, more playful, calmer, more direct, more serious. Use it when someone says "make it friendlier", "more professional", "less salesy", "softer", "more fun" or "change the tone".',
    intro: "The same message in the tone you name.",
    use: ["The facts are right and the feeling is off."],
    notFor: ["Text that sounds like AI: use Brand voice rewrite.", "A different reader: use Audience rewrite."],
    steps: [
      READ,
      "Name the tone it has now and the one asked for. If the request is vague (\"better\", \"nicer\"), show the first two sentences in two tones and ask which fits.",
      "Find the words that set the tone: greetings, verbs, contractions, qualifiers, sentence length, how it says no and how it asks.",
      "Change those, and leave lines that already fit alone.",
      "Read it once as the person receiving it, and fix any line that sounds forced.",
      APPLY,
    ],
    hard: ["Bad news, complaints and legal or health topics: keep it plain and kind, and leave humor out even when asked for a light tone. Say why."],
    rules: [KEEP],
    output: [REWRITTEN],
  }),
  def({
    slug: "audience-rewrite",
    title: "Audience rewrite",
    group: "style",
    speed: "quick",
    result: "Rewritten text",
    tools: [...TEXT_TOOLS, "read_knowledge"],
    description: 'Rewrites one text for a different reader: a beginner, an expert, a buyer, a boss, a developer, another industry. Changes the examples, terms and order to what that reader cares about. Use it when someone says "rewrite this for", "make it for beginners", "explain it to executives" or "adapt this for our other audience".',
    intro: "The same facts, told for the person who needs them.",
    use: ["One text has to work for a second group of readers."],
    notFor: ["Only simpler words: use Plain language."],
    steps: [
      READ,
      "Write down the new reader in one line: what they know already, what they need to decide, what worries them. Check Knowledge for a page on this reader.",
      "Put what this reader needs most first, even when it came last before.",
      "Explain terms they may not know, and cut explanations they don't need.",
      "Swap examples for ones from their work, using only examples in the text or in Knowledge.",
      APPLY,
    ],
    rules: [KEEP, "When a fact doesn't matter to the new reader, list it as cut instead of dropping it without a word."],
    output: ["The reader in one line, the rewritten text, then what moved and what was cut."],
  }),
  def({
    slug: "ap-style",
    title: "AP style",
    group: "style",
    speed: "quick",
    result: "Edited text",
    tools: [...TEXT_TOOLS, "read_knowledge"],
    description: 'Edits a text to Associated Press style: numbers, dates, times, titles, states, abbreviations, percentages and attribution. Use it when someone says "AP style", "AP format", "news style" or "make this follow the AP Stylebook".',
    intro: "The style most newsrooms and PR teams in the US use, applied line by line.",
    use: ["Press material, news posts, or a brand that follows AP."],
    notFor: ["Writing a release from scratch: use Press release.", "Books and long reports: use Chicago style."],
    steps: [
      READ,
      "Check Knowledge for a Style page. Where the brand has its own rule, the brand's rule wins.",
      "Go through ap-style.md in order and fix each item in the text.",
      "List anything ap-style.md doesn't cover as a question. The current AP Stylebook has the last word.",
      APPLY,
    ],
    rules: [RESTYLE, "Words inside a quote stay as they were said."],
    output: ["The edited text, then a table: line, change, rule."],
    files: {
      "ap-style.md": `# AP style: the rules that come up most

## Numbers
- Spell out one to nine. Use figures from 10 up.
- Always use figures for ages, percentages, money, dimensions, scores, speeds and temperatures.
- Never start a sentence with a figure, except a year. Rewrite the sentence.
- Use the % sign with a figure: 4%.
- Write large amounts as $4 million and 2.5 billion.

## Dates and times
- With an exact date, shorten Jan., Feb., Aug., Sept., Oct., Nov. and Dec. Spell out March, April, May, June and July.
- Spell out the month when it stands alone or with only a year: January 2026.
- Use plain figures for days: Oct. 4, with no "th".
- Times: 9 a.m., 2:30 p.m., noon, midnight. No ":00".

## Names and titles
- Capitalize a formal title right before a name: Chief Executive Officer Ana Ruiz. Lowercase it after the name or alone.
- Full name the first time, last name after that.
- Spell out US state names in the text.

## Punctuation
- No comma before "and" in a simple list. Add one when the list would confuse without it.
- Periods and commas go inside quotation marks.
- Titles of books, films and songs take quotation marks and no italics.

## Words
- email, website, internet, online.
- "said" for attribution, in the past tense.
- Spell out an organization the first time. Skip the abbreviation in brackets after it.

## Headlines
- Capitalize the first word and proper names only.
- Use figures, and single quotation marks.
`,
    },
  }),
  def({
    slug: "chicago-style",
    title: "Chicago style",
    group: "style",
    speed: "quick",
    result: "Edited text",
    tools: [...TEXT_TOOLS, "read_knowledge"],
    description: 'Edits a text to the Chicago Manual of Style: serial comma, spelled-out numbers, italics for titles, headline capitals and tidy source notes. Use it when someone says "Chicago style", "CMOS", "Chicago Manual" or needs a book, ebook, white paper or long report edited to a style.',
    intro: "The style many publishers use for books and long reports, applied line by line.",
    use: ["Ebooks, white papers, reports and books."],
    notFor: ["News and PR: use AP style."],
    steps: [
      READ,
      "Check Knowledge for a Style page. Where the brand has its own rule, the brand's rule wins.",
      "Go through chicago-style.md in order and fix each item in the text.",
      "Put source notes in one form, using only the details the text gives. Mark a missing author, date or page as [SOURCE DETAIL NEEDED].",
      "List anything chicago-style.md doesn't cover as a question. The current manual has the last word.",
      APPLY,
    ],
    rules: [RESTYLE, "Never complete a citation from memory."],
    output: ["The edited text, then a table: line, change, rule."],
    files: {
      "chicago-style.md": `# Chicago style: the rules that come up most

## Numbers
- In general text, spell out whole numbers from zero to one hundred, and round ones such as two thousand.
- Use figures for exact larger numbers, measurements with a symbol, dates, pages and chapters.
- Percentages take figures. Pick "percent" or "%" and keep it the same all the way through.
- Use the short rule (spell out only one to nine) for technical text, and say that you did.
- Never start a sentence with a figure. Spell it out or rewrite the sentence.

## Dates
- October 4, 2026, with a comma after the year when the sentence goes on.
- Spell out centuries in lowercase: the twenty-first century.
- Decades: the 1990s, with no apostrophe.

## Punctuation
- Use the serial comma: red, white, and blue.
- Periods and commas go inside quotation marks.

## Titles
- Italics for books, reports, magazines, films and albums.
- Quotation marks for articles, chapters, poems and songs.
- Headline capitals: the first and last words and all main words. Lowercase a, an, the, and, but, or, for, nor and short prepositions.

## People
- Lowercase a job title after a name or alone. Capitalize it right before a name.

## Sources
- Notes and bibliography for general and history writing, author and date for science. Use one of them all the way through.
- Book note: First Last, *Title* (Publisher, Year), page.
- Web note: "Page Title," Site Name, date, URL.
`,
    },
  }),
  def({
    slug: "regional-english",
    title: "US and UK English",
    group: "style",
    speed: "quick",
    result: "Converted text",
    tools: TEXT_TOOLS,
    description: 'Converts a text between American, British, Canadian or Australian English: spelling, words, dates, punctuation and units. Use it when someone says "UK English", "British spelling", "Americanize this", "Australian English" or "localize the English".',
    intro: "Makes a text read as local in the English your readers use.",
    use: ["A page for readers in another English-speaking country, or a text that mixes spellings."],
    notFor: ["Translating to or from another language."],
    steps: [
      READ,
      "Name the English it uses now and the one asked for.",
      "Change spelling (color and colour), words (vacation and holiday), date order, quotation marks and punctuation.",
      "Flag phrases, holidays, laws and examples that only make sense in the first country, and suggest a local one.",
      "Give units and prices in both forms only when the text already has a source for the second figure, or when it's a plain unit conversion.",
      APPLY,
    ],
    hard: ["Canadian English mixes both: colour and centre with organize. Australian English follows British spelling in most words."],
    rules: ["Product names, company names, quotes, links and code stay as they are.", "Never convert a price with a guessed exchange rate."],
    output: ["The converted text, then the words that changed and the phrases to look at."],
  }),
  def({
    slug: "conversational-style",
    title: "Conversational style",
    group: "style",
    speed: "quick",
    result: "Rewritten text",
    tools: [...TEXT_TOOLS, "read_knowledge"],
    description: 'Rewrites stiff text the way a person would say it to a colleague: contractions, "you" and "we", direct questions and natural word order. Use it when someone says "make it conversational", "too stiff", "sounds corporate", "write like we talk" or "more human tone".',
    intro: "Stiff text, said out loud by someone who knows the subject.",
    use: ["Text that sounds like a policy document."],
    notFor: ["Contracts, policies and safety text, where exact wording matters."],
    steps: [
      READ,
      PERSONA,
      "Read each sentence as if saying it to one person across a table. Rewrite the ones nobody would say.",
      "Use contractions, talk to the reader as you, and turn nouns made from verbs back into verbs (\"make a decision\" becomes \"decide\").",
      "Keep one or two real questions where the reader would ask them.",
      "Cut chatty filler. A warm tone comes from being helpful.",
      APPLY,
    ],
    rules: [KEEP, "No slang the brand doesn't already use, and no jokes that weren't there."],
    output: [REWRITTEN],
  }),
  def({
    slug: "confident-style",
    title: "Confident style",
    group: "style",
    speed: "quick",
    result: "Rewritten text",
    tools: TEXT_TOOLS,
    description: 'Takes out apologies, padding and nervous qualifiers ("just", "I think", "sort of", "we try to") so the text sounds sure of itself, and keeps every honest limit. Use it when someone says "sounds weak", "too many hedges", "make it stronger", "more assertive" or "more confident".',
    intro: "Clears the nervous words and leaves the honest ones.",
    use: ["Proposals, about pages, pitches and emails that undersell."],
    notFor: ["Making a claim bigger than its proof. Use Claim check first when you're unsure."],
    steps: [
      READ,
      "Mark every hedge, apology and softener.",
      "Sort them: empty (\"just\", \"I feel like\", \"in order to try to\") or honest (\"in most cases\", \"in our test\", \"up to\").",
      "Cut the empty ones and state the point in the first half of the sentence.",
      "Leave the honest ones exactly as they are.",
      APPLY,
    ],
    hard: ["A sentence that only sounds weak because its claim has no proof: keep it, and ask for the proof."],
    rules: ["Never turn may into will, some into most, or one result into a promise.", "Keep every number, date, name, quote and link exactly as it was."],
    output: ["The rewritten text, then two lists: hedges cut, and hedges kept because they're true."],
  }),
  def({
    slug: "active-voice",
    title: "Active voice",
    group: "style",
    speed: "quick",
    result: "Edited text",
    tools: TEXT_TOOLS,
    description: 'Finds passive sentences and rewrites them so it\'s clear who does what, and leaves the passives that earn their place. Use it when someone says "active voice", "too passive", "fix the passive voice" or "who is doing this".',
    intro: "Puts the person or thing that acts at the front of the sentence.",
    use: ["Instructions, reports and pages full of \"was done\" and \"is provided\"."],
    steps: [
      READ,
      "List each passive sentence.",
      "Find who acts. When the text doesn't say, ask or mark [WHO?].",
      "Rewrite with that person or thing first and a plain verb.",
      "Keep a passive when who acted is unknown, doesn't matter, or when the thing acted on is the topic.",
      APPLY,
    ],
    rules: [KEEP, "Never name someone as responsible when the text doesn't."],
    output: ["The edited text, then the passives changed, and those kept with the reason."],
  }),
  def({
    slug: "sentence-rhythm",
    title: "Sentence rhythm",
    group: "style",
    speed: "quick",
    result: "Edited text",
    tools: TEXT_TOOLS,
    description: 'Fixes text that reads flat or choppy: joins stubby sentences, splits long ones and varies how they start, so it flows when read aloud. Use it when someone says "it reads choppy", "it sounds monotone", "vary the sentences", "improve the flow of the sentences" or "make it read better out loud".',
    intro: "Mixes sentence lengths and openings, so the text is easy to follow by ear.",
    use: ["A paragraph where every sentence is the same length or starts with the same word."],
    notFor: ["The order of the points: use Structure fix."],
    steps: [
      READ,
      "Count the words in each sentence and note the first word of each.",
      "Mark three or more in a row with about the same length or the same start, and any over 30 words.",
      "Join short ones that belong together with because, so, while or which. Split long ones at the second idea.",
      "Put the most important words at the end of the sentence, where they land.",
      "Read it through as if out loud, and smooth anything that trips.",
      APPLY,
    ],
    rules: [KEEP, "Never add a very short sentence for drama."],
    output: ["The edited text, then the average and the range of sentence length before and after."],
  }),
  def({
    slug: "concise-style",
    title: "Concise style",
    group: "style",
    speed: "quick",
    result: "Shorter text",
    tools: TEXT_TOOLS,
    description: 'Trims wordy sentences without dropping any point: doubled words, long lead-ins, empty adjectives and phrases one word can replace. No word target needed. Use it when someone says "too wordy", "make it concise", "cut the fluff", "get to the point" or "trim this".',
    intro: "Every point stays, in fewer words.",
    use: ["Text that says the right things and takes too long."],
    notFor: ["An exact word or character count: use Cut to length.", "Grammar and consistency too: use Copyedit."],
    steps: [
      READ,
      "List the points it makes, so none goes missing.",
      "Cut lead-ins (\"It is important to note that\"), doubles (\"each and every\"), and adjectives that add nothing.",
      "Swap phrases for words: \"due to the fact that\" becomes \"because\".",
      "Merge sentences that say the same thing twice, and keep the clearer one.",
      "Check the list of points again.",
      APPLY,
    ],
    rules: [KEEP, "Stop when the next cut would lose a point or make the text curt."],
    output: ["The shorter text, the word count before and after, and one line confirming that every point is still there."],
  }),
  def({
    slug: "concrete-detail",
    title: "Concrete detail",
    group: "style",
    speed: "quick",
    result: "Edited text",
    tools: [...TEXT_TOOLS, "read_knowledge"],
    description: 'Finds vague lines ("great results", "many companies", "innovative solutions") and makes them specific with real numbers, names and examples from the sources. Marks what\'s missing. Use it when someone says "too vague", "add specifics", "show, don\'t tell", "more concrete" or "add examples".',
    intro: "Swaps vague words for things a reader can picture or check.",
    use: ["Copy full of claims that any company could make."],
    steps: [
      READ,
      "Mark each vague word: size with no number, praise with no proof, people with no name or role, time with no date.",
      "Look for the real detail in the text, then in Knowledge with read_knowledge (Proof, Product and Brand pages).",
      "Rewrite the line around that detail.",
      "Where there's no detail anywhere, leave the line and add [DETAIL NEEDED: what would fit here].",
      APPLY,
    ],
    rules: ["Every detail has a source you can name. Never make up a number, a customer or an example.", "Keep existing facts, quotes and links exactly as they were."],
    output: ["The edited text, where each new detail came from, then the details still needed as questions."],
  }),
  def({
    slug: "storytelling-style",
    title: "Storytelling style",
    group: "style",
    speed: "quick",
    result: "Rewritten text",
    tools: TEXT_TOOLS,
    description: 'Turns facts into a true story: someone wants something, hits a problem, does something and ends up somewhere new. Use it when someone says "tell it as a story", "make it a story", "narrative style", "more engaging" or "bring this to life".',
    intro: "The same facts, in the order they happened to someone.",
    use: ["Case studies, founder posts, about pages and openings."],
    notFor: ["Reference pages and how-to steps, where readers want the answer first."],
    steps: [
      READ,
      "Find the person, what they wanted, what got in the way, what they did and what changed. Ask for any piece that's missing.",
      "Start at the moment the problem showed up.",
      "Tell it in order, one scene a paragraph, with a real detail in each.",
      "Slow down at the decision. Move quickly through the rest.",
      "End on what changed, and let the reader draw the lesson.",
      APPLY,
    ],
    hard: ["Only facts and no person: write it about the reader's situation as a plain example, and say that it's an example."],
    rules: ["Never invent a person, a scene, a feeling or a line of dialogue.", KEEP],
    output: ["The story, then the questions whose answers would make it stronger."],
  }),
  def({
    slug: "analogy-builder",
    title: "Analogies",
    group: "style",
    speed: "quick",
    result: "Options",
    tools: ["read_draft", "crawl_page", "read_knowledge"],
    description: 'Finds everyday comparisons that make a hard idea click, says where each one breaks down and writes the best one into the text. Use it when someone says "give me an analogy", "explain it with a metaphor", "how do I explain this" or "what is this like".',
    intro: "Explains something new by way of something the reader already knows.",
    use: ["A technical or abstract idea that readers struggle with."],
    steps: [
      READ,
      "Write the idea in one plain sentence, then the one part people get wrong.",
      "Think of what this reader does every day, and find 3 comparisons that work the same way in the part that matters.",
      "Test each: what matches, where it stops matching, and what a reader might wrongly conclude.",
      "Pick the best one and write it in one or two sentences, next to the plain explanation.",
    ],
    rules: ["The plain explanation always stays. The comparison helps it along.", "One comparison an idea.", "Skip comparisons about war, illness, or anything tied to one culture."],
    output: ["Three options with where each breaks down, the pick, and the lines to paste in."],
  }),
  def({
    slug: "technical-style",
    title: "Technical style",
    group: "style",
    speed: "quick",
    result: "Edited text",
    tools: TEXT_TOOLS,
    description: 'Edits text for developers and technical readers: exact terms used the same way each time, present tense, commands in order, code formatting, and limits stated up front. Use it when someone says "make it technical", "for developers", "documentation style", "engineering tone" or "like API docs".',
    intro: "Exact, consistent and easy to act on for people who build things.",
    use: ["Docs, changelogs, engineering posts and technical product pages."],
    notFor: ["Readers new to the subject: use Audience rewrite.", "A help article from scratch: use Help article."],
    steps: [
      READ,
      "List the terms. Use one name for each thing, the one in the product.",
      "Write in the present tense with direct commands for steps: one action a step, with the result when it isn't obvious.",
      "Put what's needed first, then the steps, then limits and errors.",
      "Set code, file names, settings and values in code format. Keep code itself untouched.",
      "Cut sales words and replace them with the number, the limit or the behavior.",
      APPLY,
    ],
    rules: [KEEP, "Never guess at how the product behaves. Mark it [TO CONFIRM]."],
    output: ["The edited text, the term list, then anything to confirm."],
  }),
  def({
    slug: "founder-voice",
    title: "Founder voice",
    group: "style",
    speed: "quick",
    result: "Rewritten text",
    tools: [...TEXT_TOOLS, "read_knowledge"],
    description: 'Rewrites company copy in the first person, the way a founder or expert at the company would say it, from their own notes, posts or a few answers. Use it when someone says "in my voice", "write as the founder", "first person", "sound like our CEO" or "ghostwrite this".',
    intro: "One real person speaking, built from their own words.",
    use: ["Founder posts, letters, newsletters and opinion pieces, with that person's approval."],
    notFor: ["The brand speaking as we: use Brand voice rewrite.", "Writing as someone outside the company."],
    steps: [
      "Ask who is speaking, then for two or three things they wrote or said. Check Knowledge for a Persona page about them.",
      READ,
      "Note how they talk: how they start, words they repeat, how blunt they are, how they show doubt.",
      "Ask up to three short questions for the parts only they know: why it matters to them, what they got wrong, what they'd say to a friend.",
      "Rewrite in the first person from those answers.",
      APPLY,
    ],
    rules: ["Never invent a memory, an opinion or a feeling for a real person. Leave [YOUR STORY: what to add] instead.", KEEP, "Say that the person should read and approve it before it goes out under their name."],
    output: ["The rewritten text, then the gaps only they can fill."],
  }),
  def({
    slug: "inclusive-language",
    title: "Inclusive language",
    group: "style",
    speed: "quick",
    result: "Report",
    tools: TEXT_TOOLS,
    description: 'Checks a text for words that leave people out or talk down to them (gender, age, disability, culture, background), says why and suggests a natural swap. Use it when someone says "inclusive language", "is this offensive", "gender neutral", "bias check" or "sensitivity check".',
    intro: "Makes sure everyone you're writing for feels spoken to.",
    use: ["Job posts, about pages, campaigns and anything for a wide audience."],
    steps: [
      READ,
      "Check for: he or she used for everyone, job titles with a gender, guesses about family or money, age labels, disability used as a figure of speech, idioms that don't travel, and \"simply\" or \"obviously\" next to something hard.",
      "For each, say who it could leave out and offer a swap that sounds natural.",
      "Sort them: worth changing, or your call.",
      APPLY,
    ],
    hard: ["Communities prefer different words, and preferences change. When you aren't sure, say so and suggest asking them.", "Words a person uses about themselves, and words inside quotes, stay."],
    rules: ["Flag the word, never the writer."],
    output: ["A table: line, why it could leave someone out, swap. Say so plainly when the text is fine."],
  }),
];
