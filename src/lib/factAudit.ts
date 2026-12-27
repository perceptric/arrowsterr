// The values a line states (numbers, amounts, percents, dates and quoted words), so code can tell when new words bring
// one the sources don't have. Pure.

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON = [...MONTHS, "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"].join("|");
const month = (n: string) => MONTHS.findIndex((m) => m.startsWith(n.toLowerCase().replace(/\.$/, "").slice(0, 3))) + 1;
const pad = (n: number | string) => String(n).padStart(2, "0");

/** Text compared fairly: links taken out (they're checked apart), bold marks gone, quotes and dashes made plain. */
function norm(t: string): string {
  return t
    .normalize("NFC")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*?([^*]+)\*\*?/g, "$1")
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

const RE_QUOTE = /"([^"]{2,400})"/g;
const RE_DATE_DMY = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MON})\\.?,?\\s+(\\d{4})\\b`, "gi");
const RE_DATE_MDY = new RegExp(`\\b(${MON})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi");
const RE_DATE_ISO = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
const RE_NUM = /(?<![\d.])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|(?<![\d.,])\d+(?:\.\d+)?(?!\d)/g;

/** Every number, date and quoted phrase in a text, as "kind value" strings. */
export function values(text: string): string[] {
  let t = norm(text);
  const found: string[] = [];
  const mask = (re: RegExp, f: (m: RegExpExecArray) => string) => {
    t = t.replace(re, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpExecArray;
      found.push(f(m));
      return " \u0000 ";
    });
  };
  mask(RE_QUOTE, (m) => `quote ${m[1].toLowerCase()}`);
  mask(RE_DATE_DMY, (m) => `date ${m[3]}-${pad(month(m[2]))}-${pad(m[1])}`);
  mask(RE_DATE_MDY, (m) => `date ${m[3]}-${pad(month(m[1]))}-${pad(m[2])}`);
  mask(RE_DATE_ISO, (m) => `date ${m[0]}`);
  for (const m of t.matchAll(RE_NUM)) found.push(`number ${m[0].replace(/,/g, "").replace(/\.0+$/, "")}`);
  return found;
}

const PUNCTUATION = /[^\p{L}\p{N}]+/gu;

/** A check of a text's values against what's known: true when every one is there. Quoted words count when the known text
 * says them, with or without the quotation marks. */
export function backedBy(known: string): (text: string) => boolean {
  const have = new Set(values(known));
  const flat = norm(known).toLowerCase().replace(PUNCTUATION, " ");
  return (text) => values(text).every((v) => have.has(v) || (v.startsWith("quote ") && flat.includes(v.slice("quote ".length).replace(PUNCTUATION, " ").trim())));
}
