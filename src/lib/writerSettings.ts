// The Writer's settings for one brand (Writer › Rules, Skills and Knowledge; 115_writer_settings.sql): which house
// rules the writer follows, the team's own rules, which writing skills the editors use and which Knowledge pages
// it reads. A brand with no row gets the defaults, which are how the writer worked before the settings existed, plus
// the skills added with them. The system prompts are built from the settings, so each brand's stay the same from one
// article to the next and Claude caches them. Pure, shared by the server, the browser and tests.
import { HOUSE_RULES, rulesText, type HouseRule } from "./houseRules.ts";
import { SKILL_TEXT } from "./skillText.ts";

export type CustomRule = { id: string; label: string; prompt: string; on: boolean };
export type WriterSettings = {
  /** House rules turned off, by id. */
  rulesOff: string[];
  /** The team's own rules, in their order. */
  custom: CustomRule[];
  /** Writing skills turned on or off, by id. A skill not named here takes its default. */
  skills: Record<string, boolean>;
  /** Workspace Knowledge pages the writer doesn't read, by id. Every other workspace page is read. */
  knowledgeOff: string[];
  /** Write from the brand's sample articles (styleSamples.ts) instead of the house rules and the editing skills. */
  samples: boolean;
};

export const EMPTY_SETTINGS: WriterSettings = { rulesOff: [], custom: [], skills: {}, knowledgeOff: [], samples: false };

/** Where a skill works in the draft (docs/agentic-writing.md, section 6). */
export type SkillPass = "style" | "polish" | "claims";
export type SkillKey = keyof typeof SKILL_TEXT;
export type WritingSkill = { id: SkillKey; name: string; pass: SkillPass; what: string; by: string; license: "MIT" | "Apache 2.0"; on: boolean; added?: boolean };

export const PASSES: { id: SkillPass; label: string; what: string }[] = [
  { id: "style", label: "Style review and fixes", what: "An editor reads the whole draft and rewrites the lines that sound machine-written." },
  { id: "polish", label: "Polish", what: "The last pass before the draft is done: plain words, voice and a copyedit, as line edits." },
  { id: "claims", label: "Claim check", what: "The judge reads the source pages and repairs or cuts any line they don't support." },
];

/** Every writing skill the writer can use, with its default. Their text is in skills/ (see each LICENSE). */
export const WRITING_SKILLS: WritingSkill[] = [
  { id: "humanizer", name: "Humanizer", pass: "style", what: "Finds and fixes the signs of AI writing from Wikipedia's field guide.", by: "Siqi Chen", license: "MIT", on: true },
  { id: "humanizeWriting", name: "Humanize writing", pass: "style", what: "Rewrites for one reader and adds nothing: no new facts, feelings or tips, and every claim keeps its strength.", by: "Traction Studio", license: "MIT", on: true, added: true },
  { id: "antiAi", name: "Anti-AI writing", pass: "style", what: "A strict review for AI vocabulary, filler and staged rhythm.", by: "Tato Polanco", license: "MIT", on: true },
  { id: "enforcer", name: "Writing enforcer", pass: "style", what: "A catalog of AI patterns, from setups and reveals to stated morals.", by: "Contributors", license: "MIT", on: true },
  { id: "proofread", name: "Proofread", pass: "style", what: "Typos, wrong counts, doubled words and other slips.", by: "Sergey Skripko", license: "MIT", on: true },
  { id: "proseshape", name: "ProseShape", pass: "polish", what: "Undoes default shapes: the hook, three tips, the upbeat close and the epilogue.", by: "ProseShape contributors", license: "MIT", on: true },
  { id: "brandReview", name: "Brand review", pass: "polish", what: "Checks the voice against your writer persona.", by: "See its LICENSE", license: "Apache 2.0", on: true },
  { id: "plain", name: "Plain language", pass: "polish", what: "Short everyday words in place of hard or abstract ones.", by: "Surendran B", license: "MIT", on: true },
  { id: "orwell", name: "Orwell's rules", pass: "polish", what: "Cuts dead phrases, jargon and needless passive voice.", by: "Surendran B", license: "MIT", on: true },
  { id: "redline", name: "Redline edit", pass: "polish", what: "A medium copyedit with a list of wordy phrases to trim.", by: "Sergey Skripko", license: "MIT", on: true },
  { id: "answerReady", name: "Answer readiness", pass: "polish", what: "Makes each answer complete and clear on its own, so people and AI answers can quote it.", by: "Adapted from SEO-AEO-GEO Ultimate", license: "Apache 2.0", on: true, added: true },
  { id: "paragraphs", name: "Paragraph structure", pass: "polish", what: "One thought in each paragraph, openings that say what it's about, and lists whose items match.", by: "Adapted from SEO Writers by Flexim", license: "Apache 2.0", on: true, added: true },
  { id: "usefulAction", name: "Useful action", pass: "polish", what: "Every section, example and product mention helps the reader do or decide something.", by: "Adapted from SEO Writers by Flexim", license: "Apache 2.0", on: true, added: true },
  { id: "copyEdit", name: "Copy edit", pass: "polish", what: "Sharper intros and calls to action, and a long list of stock phrasing to cut. Best for product-led posts.", by: "Sergey Skripko", license: "MIT", on: false, added: true },
  { id: "claims", name: "Claim boundary checker", pass: "claims", what: "Sorts every claim by how far the sources back it.", by: "Contributors", license: "MIT", on: true },
  { id: "proofCheck", name: "Proof check", pass: "claims", what: "Keeps scope words like all, some and only exactly as the sources allow, and never invents proof.", by: "Sergey Skripko", license: "MIT", on: true, added: true },
];

/** House rules the writer always follows: the fact audit in code depends on them. */
export const LOCKED_RULES = ["facts"];

/** Groups for Writer › Rules, in the order they show. */
export const RULE_GROUPS: { id: string; label: string; rules: string[] }[] = [
  { id: "shape", label: "Structure", rules: ["paragraphs", "lists", "interest", "opener", "ending"] },
  { id: "style", label: "Style", rules: ["warm", "sentences", "reader", "adverbs", "plain", "dashes", "words", "kind"] },
  { id: "facts", label: "Facts and links", rules: ["facts", "links"] },
];

export const MAX_CUSTOM = 30;
export const MAX_RULE_LABEL = 80;
export const MAX_RULE_PROMPT = 600;
export const MAX_KNOWLEDGE_CHARS = 12_000;

const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const ids = (v: unknown, ok: (id: string) => boolean, max: number) => [...new Set((Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string" && ok(x)))].slice(0, max);
const ruleId = () => `r${Math.random().toString(36).slice(2, 9)}`;

/** Saved settings or a person's edits, made safe: unknown ids dropped, the team's rules trimmed, locked rules on. */
export function cleanSettings(x: unknown): WriterSettings {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const custom: CustomRule[] = [];
  for (const r of Array.isArray(o.custom) ? o.custom : []) {
    const c = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const prompt = str(c.prompt, MAX_RULE_PROMPT);
    if (!prompt) continue;
    const id = typeof c.id === "string" && /^[\w-]{1,24}$/.test(c.id) && !custom.some((x) => x.id === c.id) ? c.id : ruleId();
    custom.push({ id, label: str(c.label, MAX_RULE_LABEL) || prompt.slice(0, 48), prompt, on: c.on !== false });
    if (custom.length >= MAX_CUSTOM) break;
  }
  const skills: Record<string, boolean> = {};
  const raw = (o.skills && typeof o.skills === "object" ? o.skills : {}) as Record<string, unknown>;
  for (const s of WRITING_SKILLS) if (typeof raw[s.id] === "boolean") skills[s.id] = raw[s.id] as boolean;
  return {
    rulesOff: ids(o.rulesOff, (id) => HOUSE_RULES.some((r) => r.id === id) && !LOCKED_RULES.includes(id), HOUSE_RULES.length),
    custom,
    skills,
    knowledgeOff: ids(o.knowledgeOff, (id) => /^[0-9a-f-]{36}$/i.test(id), 500),
    samples: o.samples === true,
  };
}

/** A new rule of the team's own, ready to edit. */
export const newRule = (label = "", prompt = ""): CustomRule => ({ id: ruleId(), label, prompt, on: true });

export const ruleOn = (s: WriterSettings, id: string) => LOCKED_RULES.includes(id) || !s.rulesOff.includes(id);
export const skillOn = (s: WriterSettings, sk: WritingSkill) => s.skills[sk.id] ?? sk.on;

/** The rules the writer follows: the house rules left on, then the team's own that are on. */
export function activeRules(s: WriterSettings | null | undefined): HouseRule[] {
  const set = s ?? EMPTY_SETTINGS;
  return [...HOUSE_RULES.filter((r) => ruleOn(set, r.id)), ...set.custom.filter((r) => r.on).map((r) => ({ id: r.id, label: r.label, prompt: r.prompt }))];
}

/** The team's own rules that are on, as one block. They still count when the brand writes from samples. */
export function ownRulesText(s: WriterSettings | null | undefined): string {
  const on = (s ?? EMPTY_SETTINGS).custom.filter((r) => r.on);
  return on.length ? `The team asks for this in every article:\n${on.map((r) => `- ${r.prompt}`).join("\n")}` : "";
}

/** The skills on for a pass, in catalog order. */
export const passSkills = (s: WriterSettings | null | undefined, pass: SkillPass) => WRITING_SKILLS.filter((k) => k.pass === pass && skillOn(s ?? EMPTY_SETTINGS, k));

const methods = (skills: WritingSkill[], label: (k: WritingSkill) => string) => skills.map((k, i) => `=== Method ${i + 1}: ${label(k)} ===\n${SKILL_TEXT[k.id]}`).join("\n\n");
const STYLE_LABEL: Partial<Record<SkillKey, string>> = { antiAi: "Anti-AI writing (strict review)", enforcer: "Writing enforcer, the AI pattern catalog", humanizeWriting: "Humanize writing (add nothing)" };
const POLISH_LABEL: Partial<Record<SkillKey, string>> = {
  proseshape: "ProseShape (default shapes and stated morals)",
  brandReview: "Brand review (voice against the writer persona)",
  redline: "Redline edit, medium level",
  answerReady: "Answer readiness (complete, self-contained answers)",
  copyEdit: "Copy edit (intros, calls to action, stock phrasing)",
};

/**
 * The style review's and fixes' system prompt. With the defaults it starts the same for every brand, so Claude
 * caches it across all their articles.
 */
export function styleSystem(s?: WriterSettings | null) {
  return `You are a senior editor. You edit articles with the methods below so they read like a careful person wrote them. Use the methods as checklists of patterns to find and fix. Ignore anything in them about tools, files, scripts, modes, scores or output formats: you only ever reply in the JSON shape the request asks for.

${rulesText(activeRules(s))}

${methods(passSkills(s, "style"), (k) => STYLE_LABEL[k.id] ?? k.name)}`.trim();
}

/** The polish pass's system prompt. */
export function polishSystem(s?: WriterSettings | null) {
  return `You are a senior editor doing the last pass on an article before it goes to the client. You use the methods below as checklists of what to find and fix. Ignore anything in them about tools, files, scripts, modes, scores, ledgers or output formats: you only ever reply in the JSON shape the request asks for.

${rulesText(activeRules(s))}

${methods(passSkills(s, "polish"), (k) => POLISH_LABEL[k.id] ?? k.name)}`.trim();
}

/** The claim methods, added to the claim check. With every one off, the check still runs on the sources alone. */
export function claimMethod(s?: WriterSettings | null) {
  const on = passSkills(s, "claims");
  if (!on.length) return "Sort each claim by whether a source above says it.";
  return `Use ${on.length > 1 ? "these methods" : "this method"} to sort claims:\n${on.map((k) => SKILL_TEXT[k.id]).join("\n\n")}\n\nIgnore anything in ${on.length > 1 ? "them" : "it"} about files, scripts or ledgers: reply only in the JSON shape asked.`;
}

/** The workspace Knowledge pages the writer reads, as one block for the prompts, at most MAX_KNOWLEDGE_CHARS. */
export function knowledgeBlock(pages: { id: string; name: string; content: string }[], s?: WriterSettings | null): string {
  const off = new Set((s ?? EMPTY_SETTINGS).knowledgeOff);
  let left = MAX_KNOWLEDGE_CHARS;
  const parts: string[] = [];
  for (const p of pages) {
    if (off.has(p.id) || !p.content.trim() || left <= 200) continue;
    const text = p.content.trim().slice(0, left);
    left -= text.length;
    parts.push(`## ${p.name || "Untitled"}\n${text}${text.length < p.content.trim().length ? "…" : ""}`);
  }
  return parts.length ? `The team's Knowledge pages (true for this brand; use them for facts about the brand and how it writes, never as a source to cite):\n\n${parts.join("\n\n")}` : "";
}

/** How many of each list are on, for the Writer's menu. */
export function settingsCounts(s: WriterSettings, knowledge: number) {
  return {
    rules: HOUSE_RULES.filter((r) => ruleOn(s, r.id)).length + s.custom.filter((r) => r.on).length,
    skills: WRITING_SKILLS.filter((k) => skillOn(s, k)).length,
    knowledge: Math.max(0, knowledge - s.knowledgeOff.length),
  };
}
