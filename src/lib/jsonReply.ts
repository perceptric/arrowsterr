// Structured replies: reading the JSON out of one, and asking for it in the prompt when the API can't compile a schema
// into a grammar. Pure, so tests cover it with no network.
import { jsonrepair } from "jsonrepair";
import { UnreadableReply } from "./claudeRequest.ts";

/** True when the API refused a schema because its compiled grammar is too large or complex. */
export function isGrammarError(e: unknown): boolean {
  const o = (e && typeof e === "object" ? e : {}) as { status?: number; message?: string };
  if (o.status !== undefined && o.status !== 400) return false;
  const text = `${o.message ?? ""} ${e instanceof Error ? e.message : String(e)}`;
  return /compiled grammar is too large|grammar is too (large|complex)|schema is too (large|complex)|simplify your (tool )?schemas?/i.test(text);
}

/** The prompt with the schema written out, for a reply with no enforced format. */
export function schemaPrompt(prompt: string, schema: Record<string, unknown>): string {
  return `${prompt}\n\nReply with only one JSON object, no other text, that matches this JSON Schema. Fill every required field.\n${JSON.stringify(schema)}`;
}

// A code fence around JSON: matches "```json" and "```", rejects "`a`".
// https://regex101.com/?regex=%60%60%60(%3F%3Ajson)%3F&testString=%60%60%60json%20%60a%60&flags=g
const FENCE = /```(?:json)?/g;

/** Every whole {...} in a text, outermost only. A brace inside a string doesn't count. */
function objectsIn(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = depth > 0;
    else if (c === "{") {
      if (!depth) start = i;
      depth++;
    } else if (c === "}" && depth) {
      depth--;
      if (!depth) out.push(text.slice(start, i + 1));
    }
  }
  return out;
}

const parsed = (raw: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/**
 * The JSON object in a reply. Claude sometimes answers twice in a row ('{"edits":[]} {"edits":[...]}') or writes around
 * the answer: the longest object that reads is the answer. A reply with small mistakes, like a missing comma, is fixed.
 */
export function parseJson(text: string): Record<string, unknown> {
  const t = text.replace(FENCE, "");
  const raw = t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1);
  const whole = parsed(raw);
  if (whole) return whole;
  const longest = objectsIn(t).sort((a, b) => b.length - a.length)[0] ?? "";
  const answer = parsed(longest);
  if (answer) return answer;
  let why: unknown = new Error("No JSON object in the reply.");
  for (const one of [raw, longest]) {
    try {
      const fixed: unknown = JSON.parse(jsonrepair(one));
      if (fixed && typeof fixed === "object" && !Array.isArray(fixed)) return fixed as Record<string, unknown>;
    } catch (e) {
      why = e;
    }
  }
  throw new UnreadableReply(why);
}
