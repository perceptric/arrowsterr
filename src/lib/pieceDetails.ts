// The More properties fold of a piece (docs/content-plan-rebuild.md, section 3): which fields it shows, and what its typed ones accept.

import type { PlanItem } from "./contentPlan.ts";

/** The fields every piece shows: where the page lives, then who it's for. */
const BASICS = ["slug", "url", "stage", "secondary"];
/** Fields from the old board and calendar, in order, with what each holds. */
const OLD_FIELDS: { id: string; held: (p: PlanItem) => unknown }[] = [
  // The email the old calendar kept. A teammate's own name stands at the top of the page.
  { id: "owner", held: (p) => (p.assignee_id ? null : p.owner) },
  { id: "reviewer", held: (p) => p.reviewer_id },
  { id: "start", held: (p) => p.start_date },
  { id: "priority", held: (p) => p.priority },
  { id: "labels", held: (p) => p.labels.join("") },
  { id: "waits", held: (p) => p.waits_on },
  { id: "blocked", held: (p) => p.blocked_note },
  { id: "theme", held: (p) => p.theme },
  { id: "page", held: (p) => p.current_url },
];

const holds = (value: unknown) => String(value ?? "").trim() !== "";

/** Every field a piece can have, in order. */
export const fieldIds = (custom: { id: string }[]): string[] => [...BASICS, ...OLD_FIELDS.map((f) => f.id), ...custom.map((c) => c.id)];

/** The ids of the fields to show, in order: the basics, then each old or custom field that holds something. `kept` names
 *  fields that stay even when empty, so one that was just cleared can still be filled again. */
export function detailRows(p: PlanItem, custom: { id: string; name: string }[], kept: ReadonlySet<string> = new Set()): string[] {
  const fields = [...OLD_FIELDS.map((f) => ({ id: f.id, value: f.held(p) })), ...custom.map((c) => ({ id: c.id, value: p.extra[c.id] }))];
  return [...BASICS, ...fields.filter((f) => holds(f.value) || kept.has(f.id)).map((f) => f.id)];
}

// "http://" or "https://" and then no spaces: matches "https://x.com/a"; rejects "x.com/a" and "javascript:alert(1)". https://regex101.com/?flavor=javascript&flags=i&regex=%5Ehttps%3F%3A%5C%2F%5C%2F%5CS%2B%24&testString=https%3A%2F%2Fx.com%2Fa
const WEB_ADDRESS = /^https?:\/\/\S+$/i;

// A name, a dot and a suffix that starts with a letter: matches "x.com" and "a.b.xn--p1ai"; rejects "exa", ".com" and "10.0.0.1". https://regex101.com/?flavor=javascript&flags=i&regex=%5E%5B%5E.%5D%2B%28%5C.%5B%5E.%5D%2B%29*%5C.%5Ba-z%5D%5Ba-z0-9-%5D*%5Ba-z0-9%5D%24&testString=x.com
const PUBLIC_HOST = /^[^.]+(\.[^.]+)*\.[a-z][a-z0-9-]*[a-z0-9]$/i;

/** A full http or https address without the spaces around it, or null for anything else. */
export function webAddress(text: string | null): string | null {
  const address = text?.trim() ?? "";
  return WEB_ADDRESS.test(address) && URL.canParse(address) && PUBLIC_HOST.test(new URL(address).hostname) ? address : null;
}

// A comma or a new line between terms: matches "," and "\n"; rejects " ". https://regex101.com/?flavor=javascript&regex=%5B%2C%5Cn%5D&testString=crm%2C%20best%20crm
const BETWEEN_TERMS = /[,\n]/;

/** The terms in a list typed with commas or new lines, each once whatever its capitals. */
export function termsOf(text: string): string[] {
  const terms = new Map<string, string>();
  for (const part of text.split(BETWEEN_TERMS)) {
    const term = part.trim();
    if (term && !terms.has(term.toLowerCase())) terms.set(term.toLowerCase(), term);
  }
  return [...terms.values()];
}
