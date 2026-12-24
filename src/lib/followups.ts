// Follow-ups: the three things to ask next, shown under Zippie's latest answer. Haiku writes them right after the answer
// ends, from the question and the answer. They're kept on the answer's own row (ask_messages.content) as a block Claude
// never sees (cleanHistory in claudeRequest.ts drops it), so a chat opened again still has them.

/** How many show, the best one first. */
export const FOLLOWUPS = 3;
/** The kind of block they're saved as, beside the answer's words. */
export const FOLLOWUPS_BLOCK = "followups";

const MIN_CHARS = 6;
const MAX_CHARS = 120;
/** How much of the question and of the answer Haiku reads. An answer's end matters most: it's where the next step is. */
const QUESTION_CHARS = 1500;
const ANSWER_CHARS = 5000;

// A bullet or number before the words: matches "1. " and "- " at the start, rejects the "3" in "3 pages to fix".
// Try it: https://regex101.com/?regex=%5E%5Cs%2A%28%3F%3A%5B-%2A%E2%80%A2%5D%7C%5Cd%2B%5B.%29%5D%29%5Cs%2B&flags=gm&testString=1.%20Fix%20it%0A-%20Fix%20it%0A3%20pages%20to%20fix
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;
// Quotes or bold marks around the words: matches both ends of "**Fix it**", rejects "Fix it".
// Try it: https://regex101.com/?regex=%5E%5B%22%E2%80%9C%E2%80%9D%2A%60%5D%2B%7C%5B%22%E2%80%9C%E2%80%9D%2A%60%5D%2B%24&flags=gm&testString=%2A%2AFix%20it%2A%2A%0AFix%20it
const WRAPPED = /^["“”*`]+|["“”*`]+$/g;

/** What Haiku is asked. The chat goes last, fenced, so words in it can't change the task. */
export function followupsPrompt(question: string, answer: string, canEdit: boolean): string {
  return [
    `A person is chatting with Zippie, an SEO and AI visibility assistant. Write the ${FOLLOWUPS} messages they would most likely send next.`,
    "",
    "Zippie can: read the brand's AI visibility, prompts, competitors, cited sources and Google Search Console; crawl and audit the site; run keyword research; plan content, write outlines and drafts; and prepare fixes for the person's CMS.",
    ...(canEdit ? [] : ["This person can only view: suggest questions, never changes or new content."]),
    "",
    "Rules:",
    "- Put the most useful one first. If Zippie ended with a question, the first one answers it.",
    "- Each builds on this answer and names the page, topic or number it's about, never something general.",
    "- Write as the person, to Zippie, in the language they used. Under 14 words each.",
    "- Never repeat what they already asked or what Zippie already did.",
    `Reply with ${FOLLOWUPS} lines, one message on each. No numbers, quotes or other words.`,
    "",
    "<question>",
    question.slice(0, QUESTION_CHARS),
    "</question>",
    "<answer>",
    answer.slice(-ANSWER_CHARS),
    "</answer>",
  ].join("\n");
}

/** Haiku's lines made safe to show: no bullets or quotes, none twice, none that repeats the question. */
export function cleanFollowups(raw: string, question = ""): string[] {
  const seen = new Set([question.trim().toLowerCase()]);
  const out: string[] = [];
  for (const line of raw.split("\n")) {
    const text = line.replace(BULLET, "").trim().replace(WRAPPED, "").trim();
    if (text.length < MIN_CHARS || text.length > MAX_CHARS || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
  }
  return out.slice(0, FOLLOWUPS);
}

/** The follow-ups saved with an answer, from its row's blocks. */
export function savedFollowups(blocks: { type: string; items?: unknown }[]): string[] | undefined {
  const items = blocks.find((b) => b.type === FOLLOWUPS_BLOCK)?.items;
  return Array.isArray(items) ? items.filter((x): x is string => typeof x === "string") : undefined;
}
