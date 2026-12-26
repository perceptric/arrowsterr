// The visual agent's own skill (visuals/server.ts). How articles are written isn't a skill: it comes from the brand's
// sample articles (styleSamples.ts).

import { AGENT_TOOLS, def, type Def } from "./shared.ts";

export const VISUALS: Def[] = [
  def({
    slug: "visual-planning",
    title: "Visual planning",
    group: "visuals",
    speed: "deep",
    result: "Visuals in the article",
    tools: [...AGENT_TOOLS],
    description: 'Reads a finished article and decides where a screenshot, chart or diagram helps the reader, then makes each one, checks it and places it with alt text and a caption. Use it when someone says "add visuals", "add screenshots", "add images to this article", "plan the visuals" or "where do charts help".',
    intro: "The rules the visual agent follows for an article: which parts get a picture, which kind, and what counts as a good one. Kinds.md has the table of kinds and the list of what to skip.",
    use: ["A finished article that has no visuals yet, or only some."],
    notFor: ["Writing or rewriting the article text: use Write draft."],
    steps: [
      "Read the map. For each part, decide whether a reader would understand it faster, or trust it more, with a picture. Write down why. A part with no good reason gets nothing.",
      "Use the table below to pick the kind.",
      "For a screenshot, pick the page that matches the article. Use `find_pages` on the homepage when the brief gives only a domain. A pricing article shows the pricing page and a feature article shows the feature page. In a list of tools or products, every tool's own part gets a screenshot of that tool's page (the page that fits the article), even when the part is short. When the part has no link to the tool's own site, run `find_pages` on the tool's homepage domain: guess the domain from the name, and use the brief's links to check it. Use focus words when the part talks about one spot on the page.",
      "Look at every image you get back. Take it again, with other focus words or another page, when something covers the page, it asks for a login, it shows an error or it's the wrong page. After 2 bad takes, leave a note instead.",
      "Place each good visual with alt text (one plain sentence saying what it shows, with its numbers) and a caption. Screenshot captions name the page and the month: \"Intercom pricing page, December 2026\". Chart captions name the source.",
      "Call `finish` with one line on what you added and what you left as notes.",
    ],
    output: ["One line on what was added and what was left as notes."],
    files: { "kinds.md": `# When to use which kind\n\n| The part... | Kind |
|---|---|
| names a product, tool or site the reader may try | screenshot of the page that fits the article |
| walks through a public screen | screenshot focused on the spot the text describes |
| compares 3 or more numbers | chart |
| explains a process with 3 or more steps | steps |
| explains a loop, a funnel, levels, stages of growth, a roadmap or a two by two | steps, with the layout of that shape |
| compares 2 or 3 options on the same traits | comparison |
| lists things to check or do | checklist |
| explains the parts of a page or a thing | anatomy |\n\nSkip:\n- the intro, definitions, opinions, the FAQ and the conclusion, unless a row above fits\n- parts under 80 words, except a tool's own part in a list\n- stock photos, faces and decoration\n- pages behind a login\n- a second visual in a part, except a part that covers more than one tool` },
  }),
];
