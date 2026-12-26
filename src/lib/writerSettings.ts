// The Writer's settings for one brand (Settings › Writing, Rules and Knowledge; 115_writer_settings.sql): the team's own
// rules and which Knowledge pages the writer reads. How articles read comes from the brand's samples (styleSamples.ts).
// Pure, shared by the server, the browser and tests.

export type CustomRule = { id: string; label: string; prompt: string; on: boolean };
export type WriterSettings = {
  /** The team's own rules, in their order. */
  custom: CustomRule[];
  /** Workspace Knowledge pages the writer doesn't read, by id. Every other workspace page is read. */
  knowledgeOff: string[];
};

export const EMPTY_SETTINGS: WriterSettings = { custom: [], knowledgeOff: [] };

export const MAX_CUSTOM = 30;
export const MAX_RULE_LABEL = 80;
export const MAX_RULE_PROMPT = 600;
export const MAX_KNOWLEDGE_CHARS = 12_000;

const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const ids = (v: unknown, ok: (id: string) => boolean, max: number) => [...new Set((Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string" && ok(x)))].slice(0, max);
const ruleId = () => `r${Math.random().toString(36).slice(2, 9)}`;

/** Saved settings or a person's edits, made safe: unknown ids dropped and the team's rules trimmed. */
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
  return {
    custom,
    knowledgeOff: ids(o.knowledgeOff, (id) => /^[0-9a-f-]{36}$/i.test(id), 500),
  };
}

/** A new rule of the team's own, ready to edit. */
export const newRule = (label = "", prompt = ""): CustomRule => ({ id: ruleId(), label, prompt, on: true });

/** The team's own rules that are on, as one block for the prompts. */
export function ownRulesText(s: WriterSettings | null | undefined): string {
  const on = (s ?? EMPTY_SETTINGS).custom.filter((r) => r.on);
  return on.length ? `The team asks for this in every article:\n${on.map((r) => `- ${r.prompt}`).join("\n")}` : "";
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
