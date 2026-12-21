// Spotting good news for the milestone emails (src/lib/emailJourney.ts). Pure, so tests can feed in any history.

import { ownMention, type Run } from "./chats.ts";
import { shares, weekOf, type Metric } from "./visibility.ts";

const DAY = 864e5;
const dayBefore = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10);

/**
 * A question an AI answered with the brand since `since` (a time in ms), where every earlier answer to the same
 * question from the same AI left the brand out. Needs at least one earlier answer, so a brand's very first run
 * never counts as a string of firsts.
 */
export function firstNamedWin(runs: Pick<Run, "at" | "chats">[], brand: string, since: number): { engine: string; prompt: string } | null {
  const seen = new Map<string, { named: boolean; earlier: boolean }>();
  const sorted = [...runs].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const r of sorted) {
    const fresh = Date.parse(r.at) >= since;
    for (const c of r.chats ?? []) {
      if (!c.engine || !c.prompt) continue;
      const key = `${c.engine}\n${c.prompt.trim().toLowerCase()}`;
      const named = Boolean(ownMention(c, brand));
      const was = seen.get(key);
      if (fresh && named && was && was.earlier && !was.named) return { engine: c.engine, prompt: c.prompt.trim() };
      if (!fresh) seen.set(key, { named: Boolean(was?.named) || named, earlier: true });
    }
  }
  return null;
}

/** A competitor that was ahead of the brand last week and behind it this week, both by the weekly share of answers. */
export function passedCompetitor(rows: Metric[], today: string): { competitor: string; you: number; them: number } | null {
  const now = weekOf(rows, today);
  const before = weekOf(rows, dayBefore(today, 7));
  if (!now || !before) return null;
  const nowEngines = new Set(rows.filter((r) => r.named === "" && r.answers > 0 && r.day >= dayBefore(today, 7) && r.day < today).map((r) => r.engine));
  const all = shares(rows.filter((r) => r.day >= dayBefore(today, 7) && r.day < today), nowEngines);
  for (const c of before.top) {
    if (c.visibility <= before.visibility) continue;
    const them = all.find((x) => !x.you && x.name.toLowerCase() === c.name.toLowerCase())?.visibility ?? 0;
    if (now.visibility > them && them > 0) return { competitor: c.name, you: now.visibility, them };
  }
  return null;
}

/** This week is the brand's best so far, with at least four earlier weeks to beat, by half a point or more. */
export function bestWeek(rows: Metric[], today: string): { visibility: number; before: number } | null {
  const now = weekOf(rows, today);
  if (!now) return null;
  const earlier: number[] = [];
  for (let k = 1; k <= 16; k++) {
    const w = weekOf(rows, dayBefore(today, 7 * k));
    if (w) earlier.push(w.visibility);
  }
  if (earlier.length < 4) return null;
  const best = Math.max(...earlier);
  return now.visibility >= best + 0.5 ? { visibility: now.visibility, before: best } : null;
}

/** The brand's share of answers between two days (from inclusive, to exclusive), and how many answers that was. */
export function monthShares(rows: Metric[], from: string, to: string): { visibility: number; answers: number } | null {
  const inside = rows.filter((r) => r.day >= from && r.day < to);
  const engines = new Set(inside.filter((r) => r.named === "" && r.answers > 0).map((r) => r.engine));
  if (!engines.size) return null;
  const answers = inside.filter((r) => r.named === "" && engines.has(r.engine)).reduce((n, r) => n + r.answers, 0);
  return { visibility: shares(inside, engines).find((x) => x.you)?.visibility ?? 0, answers };
}
