// The last look at a finished draft, with no AI: a marker someone left in, a word or a paragraph twice, a count that
// doesn't match its list, a date on the wrong weekday, an intro line with no list after it. Pure.
import { inlinePlain, type Section } from "./writerDraft.ts";
import { leadsIn, miscount, openQuote } from "./writerFormat.ts";
import { splitSentences as sentences } from "./sentences.ts";

export type Proof = { verdict: "Ship" | "Hold"; reasons: string[] };

const MARKER = /\[(?:detail needed|update needed|insert|todo|tbd|placeholder|source needed)[^\]]*\]|\{\{[^}]{1,60}\}\}|lorem ipsum/i;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DATED = new RegExp(`\\b(${WEEKDAYS.join("|")}),?\\s+(${MONTHS.join("|")})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, "gi");
// A doubled word in lower case ("the the"). Capitalized pairs are often names ("New New Product Development Game").
const DOUBLED = /\b([a-z]+)\s+\1\b/g;

/** The proof: Ship, or Hold with every reason. */
export function proofDraft(sections: Section[]): Proof {
  const reasons: string[] = [];
  const where = (s: Section) => (s.h2 ? `"${s.h2}"` : "the intro");
  const seenParas = new Map<string, string>();
  for (const s of sections) {
    s.blocks.forEach((b, bi) => {
      const text = inlinePlain([b.text, ...b.items, ...b.rows.flat()].join(" "));
      if (MARKER.test(text)) reasons.push(`A marker is left in ${where(s)}: ${text.match(MARKER)![0]}`);
      for (const m of text.matchAll(DOUBLED)) if (!/^(that|had|is)$/i.test(m[1])) reasons.push(`"${m[0]}" in ${where(s)}`);
      for (const m of text.matchAll(DATED)) {
        const d = new Date(Date.UTC(Number(m[4]), MONTHS.indexOf(m[2].toLowerCase()), Number(m[3])));
        if (WEEKDAYS[d.getUTCDay()] !== m[1].toLowerCase()) reasons.push(`${m[0]} is a ${WEEKDAYS[d.getUTCDay()][0].toUpperCase()}${WEEKDAYS[d.getUTCDay()].slice(1)}, in ${where(s)}`);
      }
      if (b.type === "p") {
        const key = inlinePlain(b.text).toLowerCase().replace(/\s+/g, " ").trim();
        if (key.split(" ").length >= 8) {
          if (seenParas.has(key)) reasons.push(`A paragraph appears twice: in ${seenParas.get(key)} and ${where(s)}`);
          else seenParas.set(key, where(s));
        }
        const off = miscount(b, s.blocks[bi + 1]);
        if (off) reasons.push(`${where(s)} says ${off} and lists ${s.blocks[bi + 1].items.length}`);
        if (leadsIn(b.text) && !s.blocks[bi + 1]) reasons.push(`"${sentences(b.text).pop()}" leads into nothing, in ${where(s)}`);
        if (openQuote(b.text)) reasons.push(`A quotation mark is never closed in ${where(s)}`);
      }
    });
  }
  return { verdict: reasons.length ? "Hold" : "Ship", reasons: [...new Set(reasons)].slice(0, 30) };
}

/** The proof's Hold reasons on a saved draft (writer_drafts.styled), or null when it may go out. Autopilot never sends a
 * held draft to the site (writerPublish.ts). */
export function holdReasons(styled: unknown): string[] | null {
  const proof = (styled as { proof?: { verdict?: string; reasons?: unknown } } | null)?.proof;
  if (proof?.verdict !== "Hold") return null;
  return (Array.isArray(proof.reasons) ? proof.reasons : []).map(String).filter(Boolean);
}
