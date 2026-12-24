// The whole-draft passes of the Agentic Writer (docs/agentic-writing.md, "Flow, gain and the score"):
//   flow     one call right after the sections. Each section was written on its own, so this reads the draft as one
//            piece and fixes what that breaks: a point made twice, sections that open the same way, a seam, a clash.
//   gain     the judge compares the draft with the source pages: what does a reader get here that they don't?
//   revise   when the score (draftScore.ts) or the gain is low, the sections it names are rewritten once with the
//            fixes, and each rewrite passes the fact audit, which lets it add only what a source or a fact note holds.
// Pure: prompts in, cleaned replies and edited sections out. The calls are in writerServer.ts.
import { factAudit, values, type Audit } from "./factAudit.ts";
import { applyEdits, polishLines, sectionMd, type Edit } from "./writerPolish.ts";
import { splitSentences } from "./sentences.ts";
import type { Block, Section, StyleNote } from "./writerDraft.ts";

const S = { type: "string" } as const;
// Lengths kept from a reply: ids, a reason, a rewritten line, a section key, an addition, a "new" line.
const ID_MAX = 40;
const WHY_MAX = 200;
const LINE_MAX = 1200;
const ADD_MAX = 400;
const NEW_MAX = 300;
const NEW_COUNT = 8;
const THIN_COUNT = 12;
const GAIN_TOP = 10;
const ENTITY_ASKS = 6;
const ENTITY_WORD = 3; // words of a name longer than this are matched
const SHORT_RATIO = 0.85; // under this share of the word target, the thinnest sections go deeper
const SHORT_SECTIONS = 2;
const REVISE_MAX_CUT = 0.2; // a revise may drop at most this share of a section's words

// Runs of whitespace: matches "a \n b" (the gap), never "ab".
const SPACES = /\s+/g;
const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(SPACES, " ").trim().slice(0, n) : "");
// A markdown link: matches "[Acme](https://acme.com)", rejects "[Acme]" and "(https://acme.com)".
const LINK = /\[([^\]]+)\]\([^)]+\)/g;
// Bold or italic marks: matches "**fast**" and "*fast*", rejects "fast".
const EMPHASIS = /\*\*?([^*]+)\*\*?/g;
// A link opening inside a line: matches "see [docs](https://x.com)", rejects "see the docs".
const HAS_LINK = /\]\(/;
// Brackets around a section key: matches "[h2-1]" (to "h2-1"), rejects "h2-1".
const KEY_BRACKETS = /^\[|\]$/g;
// A word gap in a name: matches the space in "HubSpot CRM", rejects "HubSpot".
const NAME_GAP = /\s+/;
// Trailing slashes on a URL: matches "https://acme.com/", rejects "https://acme.com".
const TRAILING_SLASH = /\/+$/;
const plain = (t: string) => t.replace(LINK, "$1").replace(EMPHASIS, "$1");
const blockOf = (id: string) => id.split(".").slice(0, 2).join(".");

// ─────────────── flow ───────────────
export const MAX_FLOW_EDITS = 25;
export const MAX_FLOW_CUTS = 12;
export const FLOW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["edits", "cut"],
  properties: {
    edits: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "text", "why"], properties: { id: S, text: S, why: S } } },
    cut: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "why"], properties: { id: S, why: S } } },
  },
};

/** The draft by section, each line with its id, as the flow and gain calls read it. */
function draftLines(sections: Section[]): string {
  const lines = polishLines(sections);
  return sections.map((s, si) => [`## ${s.h2 || "Intro"} [${s.key}]`, ...lines.filter((l) => l.id.startsWith(`${si}.`)).map((l) => `${l.id}: ${l.text}`)].join("\n")).join("\n\n");
}

export function flowPrompt(sections: Section[]): string {
  return `Read this draft from start to end as one piece, the way an editor reads it before the line edits. Each section was written on its own, so look for what that breaks:
- repeat: a point, example, fact, definition or piece of advice made in two places. Cut the weaker copy by its id, or edit it to say something the draft doesn't say yet, from the brief or the fact notes.
- opener: two or more sections that open the same way (the same first words or the same move). Edit one opener.
- seam: a section that starts as if the one before it didn't exist. Edit its first line so it follows on.
- clash: two lines that disagree, or one term used two ways. Edit one so they agree.

Rules:
- text is the whole new line. Keep every number, date, name, quote, link and hedge ("likely", "about", "may", "many") exactly as it is. Links stay as [anchor](url). Never add a fact.
- Follow the house rules. Never add a dash, a "not X, Y" contrast or an exclamation mark.
- Never cut a line with a link in it. Edit it instead.
- At most ${MAX_FLOW_EDITS} edits and ${MAX_FLOW_CUTS} cuts, the most useful first. Leave good lines alone; empty lists are a fine answer.

The draft (id: text):
${draftLines(sections)}`;
}

/** Cut lines by id: sentences and list items. A cut that would empty its block is skipped, so no section loses its body. */
export function cutLines(sections: Section[], ids: Set<string>): { sections: Section[]; cut: string[] } {
  const done: string[] = [];
  const out = sections.map((s, si) => ({
    ...s,
    blocks: s.blocks.map((b, bi): Block => {
      if (b.type === "p" || b.type === "quote") {
        const parts = splitSentences(b.text);
        const kept = parts.filter((_, k) => !ids.has(`${si}.${bi}.${k}`));
        if (!kept.length || kept.length === parts.length) return b;
        parts.forEach((_, k) => ids.has(`${si}.${bi}.${k}`) && done.push(`${si}.${bi}.${k}`));
        return { ...b, text: kept.join(" ") };
      }
      if (b.type === "ul" || b.type === "ol") {
        const kept = b.items.filter((_, k) => !ids.has(`${si}.${bi}.i${k}`));
        if (!kept.length || kept.length === b.items.length) return b;
        b.items.forEach((_, k) => ids.has(`${si}.${bi}.i${k}`) && done.push(`${si}.${bi}.i${k}`));
        return { ...b, items: kept };
      }
      return b;
    }),
  }));
  return { sections: out, cut: done };
}

export type FlowOut = { applied: StyleNote[]; refused: { id: string; why: string }[]; cut: { id: string; why: string }[] };

/**
 * Apply the flow reply: edits first, each through the fact audit and the lint (applyEdits), then the cuts, except in a
 * block an edit changed (its sentence ids moved) and on lines with a link.
 */
export function applyFlow(sections: Section[], raw: unknown, opts: { names?: string[]; allow?: string[] } = {}): { sections: Section[] } & FlowOut {
  const o = (raw && typeof raw === "object" ? raw : {}) as { edits?: unknown; cut?: unknown };
  const lines = new Map(polishLines(sections).map((l) => [l.id, l.text]));
  const rows = (v: unknown) => (Array.isArray(v) ? v : []).map((r) => (r && typeof r === "object" ? (r as Record<string, unknown>) : {}));
  const edits: Edit[] = rows(o.edits)
    .map((r) => ({ id: str(r.id, ID_MAX), kind: "shape" as const, text: str(r.text, LINE_MAX), why: str(r.why, WHY_MAX) }))
    .filter((e, i, all) => lines.has(e.id) && e.text && e.text !== lines.get(e.id) && all.findIndex((x) => x.id === e.id) === i)
    .slice(0, MAX_FLOW_EDITS);
  const done = applyEdits(sections, edits, opts);
  const edited = new Set(done.applied.map((a) => blockOf(a.id)));
  const editIds = new Set(edits.map((e) => e.id));
  const cuts = rows(o.cut)
    .map((r) => ({ id: str(r.id, ID_MAX), why: str(r.why, WHY_MAX) }))
    .filter((c, i, all) => {
      const text = lines.get(c.id);
      return Boolean(text) && !editIds.has(c.id) && !edited.has(blockOf(c.id)) && !HAS_LINK.test(text!) && all.findIndex((x) => x.id === c.id) === i;
    })
    .slice(0, MAX_FLOW_CUTS);
  const why = new Map(cuts.map((c) => [c.id, c.why]));
  const cut = cutLines(done.sections, new Set(why.keys()));
  return { sections: cut.sections, applied: done.applied, refused: done.refused, cut: cut.cut.map((id) => ({ id, why: why.get(id) ?? "" })) };
}

// ─────────────── information gain ───────────────
export const GAIN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["gain", "new", "thin"],
  properties: {
    gain: { type: "integer" },
    new: { type: "array", items: S },
    thin: { type: "array", items: { type: "object", additionalProperties: false, required: ["key", "add"], properties: { key: S, add: S } } },
  },
};
export type Gain = { gain: number; new: string[]; thin: { key: string; add: string }[] };
/** Below this, the sections the gain check names are revised. */
export const GAIN_MIN = 6;

export function gainPrompt(sections: Section[]): string {
  return `Compare this draft with the numbered source pages above: they are what already ranks and what AI already cites. Information gain is what a reader gets here that those pages don't give them: a fact from the fact notes or the brand facts that they lack, a more direct answer, a worked example, a rule for choosing, a step they skip, a comparison they don't make.

- gain: 0 to 10. 0 means the draft restates the pages. 10 means nearly every section gives the reader something the pages don't.
- new: up to 8 things this draft gives that the pages don't, one short line each.
- thin: each section that mostly restates the pages, by the key in its heading's brackets, with add: one concrete addition it should make. Use only facts that the fact notes, the brand facts or the brief hold, and name the note id or the brand fact. Never ask for a fact none of them hold. Leave out sections that are fine.

The draft:
${draftLines(sections)}`;
}

export function cleanGain(raw: unknown, keys: string[]): Gain {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n = Number(o.gain);
  const thin = (Array.isArray(o.thin) ? o.thin : [])
    .map((t) => (t && typeof t === "object" ? (t as Record<string, unknown>) : {}))
    .map((t) => ({ key: str(t.key, ID_MAX).replace(KEY_BRACKETS, ""), add: str(t.add, ADD_MAX) }))
    .filter((t) => keys.includes(t.key) && t.add)
    .slice(0, THIN_COUNT);
  return { gain: Number.isFinite(n) ? Math.max(0, Math.min(GAIN_TOP, Math.round(n))) : 0, new: (Array.isArray(o.new) ? o.new : []).map((x) => str(x, NEW_MAX)).filter(Boolean).slice(0, NEW_COUNT), thin };
}

// ─────────────── revise ───────────────
/** Below this score (draftScore.ts, 0 to 100), the draft gets a revise round before the fact check. */
export const SCORE_MIN = 75;

/** What each section should change, from the score's fixes and the gain check's additions. */
export function reviseAsks(sections: Section[], score: { fixes: string[]; entities: { missing: string[] } | null; words: number; target: number | null }, gain: Gain | null, wordsOf: (s: Section) => number): Map<number, string[]> {
  const fromGain = (gain?.thin ?? []).map((t) => ({ i: sections.findIndex((s) => s.key === t.key), ask: `Add what the top pages miss: ${t.add}` }));
  // Missing names and terms go to the section whose text comes closest to them, one per name.
  const texts = sections.map((s) => (s.key === "faq" ? "" : plain(sectionMd(s)).toLowerCase()));
  const fromNames = (score.entities?.missing.slice(0, ENTITY_ASKS) ?? []).map((name) => {
    const words = name.toLowerCase().split(NAME_GAP).filter((w) => w.length > ENTITY_WORD);
    const hits = texts.map((t) => (t ? words.filter((w) => t.includes(w)).length : 0));
    const top = Math.max(0, ...hits);
    return { i: top > 0 ? hits.indexOf(top) : -1, ask: `Name "${name}" where it fits, with what the notes or the brand facts say about it.` };
  });
  // Short of the target: the thinnest H2 sections get more depth.
  const short = score.target && score.words < score.target * SHORT_RATIO;
  const fromLength = short
    ? sections
        .map((s, i) => ({ i, n: wordsOf(s), h2: s.key.startsWith("h2-") }))
        .filter((x) => x.h2)
        .sort((a, b) => a.n - b.n)
        .slice(0, SHORT_SECTIONS)
        .map((x) => ({ i: x.i, ask: `Go deeper: the article is ${score.words} words against ${score.target}. Add a worked example, a step or a rule for choosing, using only facts the notes or the brand facts hold.` }))
    : [];
  return [...fromGain, ...fromNames, ...fromLength]
    .filter((x) => x.i >= 0)
    .reduce((asks, x) => asks.set(x.i, [...(asks.get(x.i) ?? []), x.ask]), new Map<number, string[]>());
}

export function revisePrompt(s: Section, asks: string[]): string {
  return `Revise the section "${s.h2 || "Intro"}". Make these changes:
${asks.map((a) => `- ${a}`).join("\n")}

Rules:
- Keep every number, date, name, quote, link and hedge already in it. A new fact must come from the fact notes, the brand facts or the source pages above, with its source named in words. Never add a link.
- Keep its blocks, its h3s in order and its voice. Change what the list asks and leave the rest alone.
- Follow every house rule. Plain words, short paragraphs, no dash, no "not X, Y" contrast.

The section now (blocks as JSON):
${JSON.stringify(s.blocks)}

Reply with the whole revised section as blocks.`;
}

/** The audit on a revised section: nothing lost, and only values and links a source or a note holds added. */
export function reviseAudit(before: Section, after: Section, opts: { names: string[]; corpus: string; urls: string[] }): Audit {
  const may = { values: new Set(values(opts.corpus)), links: new Set(opts.urls.map((u) => u.replace(TRAILING_SLASH, ""))) };
  return factAudit(sectionMd(before), sectionMd(after), { names: opts.names, mayAdd: may, maxCut: REVISE_MAX_CUT });
}
