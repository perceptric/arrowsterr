// A chat's name, the way Claude names chats: a short topic from the first message, written by Haiku while the reply
// streams. Until it lands, and when it fails, the chat shows the start of the first message (firstLine).

/** The most a chat name may hold, in characters and words. */
export const TITLE_CHARS = 60;
const TITLE_WORDS = 7;
/** How much of the first message Haiku reads. */
const PROMPT_CHARS = 2000;

// Any run of spaces, tabs or line breaks: matches "a \n b" between the letters, rejects "ab".
// Try it: https://regex101.com/?regex=%5Cs%2B&flags=g&testString=a%20%0A%20b%0Aab
const SPACES = /\s+/g;
// Markdown marks: matches "**" in "**Pricing**", rejects "Pricing".
// Try it: https://regex101.com/?regex=%5B%2A_%60%23%3E%5D&flags=g&testString=%2A%2APricing%2A%2A%0APricing
const MARKS = /[*_`#>]/g;
// A label before the name: matches "Title: " in "Title: Pricing", rejects "Pricing".
// Try it: https://regex101.com/?regex=%5E%5Cs%2A%28title%7Cname%29%5Cs%2A%3A%5Cs%2A&flags=im&testString=Title%3A%20Pricing%0APricing
const LABEL = /^\s*(title|name)\s*:\s*/i;
// Quotes around the name: matches the quotes in "\"Pricing\"", rejects "Pricing".
// Try it: https://regex101.com/?regex=%5E%5B%22%5C%27%E2%80%9C%E2%80%9D%E2%80%98%E2%80%99%5D%2B%7C%5B%22%5C%27%E2%80%9C%E2%80%9D%E2%80%98%E2%80%99%5D%2B%24&flags=gm&testString=%22Pricing%22%0APricing
const QUOTES = /^["'“”‘’]+|["'“”‘’]+$/g;
// Punctuation at the end: matches "." in "Pricing.", rejects "Pricing".
// Try it: https://regex101.com/?regex=%5B.%21%3F%3A%3B%2C%5D%2B%24&flags=m&testString=Pricing.%0APricing
const END_MARKS = /[.!?:;,]+$/;
// A letter or digit in any language: matches "P" in "Pricing", rejects "...".
// Try it: https://regex101.com/?regex=%5B%5Cp%7BL%7D%5Cp%7BN%7D%5D&flags=u&testString=Pricing%202026%0A...
const WORDY = /[\p{L}\p{N}]/u;

/** The start of the first message, as the name a chat has until Haiku names it. */
export function firstLine(message: string): string {
  const one = message.replace(SPACES, " ").trim();
  return one.length > TITLE_CHARS ? `${one.slice(0, TITLE_CHARS)}…` : one;
}

/** What Haiku is asked. The message goes last, fenced, so words in it can't change the task. */
export function titlePrompt(message: string): string {
  return [
    "Name this chat in 2 to 6 words, the way a chat app names a conversation in its sidebar.",
    "Name the topic as a noun phrase in sentence case. No quotes, no ending punctuation, no emoji.",
    "Keep product, brand and site names as written. Reply with the name only.",
    "",
    "<first_message>",
    message.slice(0, PROMPT_CHARS),
    "</first_message>",
  ].join("\n");
}

/**
 * Haiku's reply made safe to show as a name: one line, no quotes or markdown, no ending period, at most 7 words and
 * 60 characters. Null when nothing usable is left, so the chat keeps its first line.
 */
export function cleanTitle(raw: string): string | null {
  const line = (raw.split("\n").find((l) => l.trim()) ?? "").replace(MARKS, "").replace(SPACES, " ").trim().replace(LABEL, "").replace(QUOTES, "").replace(END_MARKS, "").trim();
  if (!WORDY.test(line)) return null;
  const words = line.split(" ").slice(0, TITLE_WORDS).join(" ");
  const short = words.length > TITLE_CHARS ? words.slice(0, TITLE_CHARS).trim() : words;
  return short.charAt(0).toUpperCase() + short.slice(1);
}
