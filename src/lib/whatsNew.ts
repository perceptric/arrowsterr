// What's new in Arrowsterr (docs/email-flows-plan.md, section 3.9). Add an entry when something real ships, newest
// first; src/lib/emailJourney.ts emails it once to every workspace that keeps "What's new" on, at most once a month.
// `path` opens the feature inside the app. Keep `text` to one or two short lines, in the warm voice.

import type { WhatsNewItem } from "./journeyEmails.ts";

export type WhatsNew = WhatsNewItem & { shipped: string }; // shipped: YYYY-MM-DD

export const WHATS_NEW: WhatsNew[] = [];

/** The entries worth sending today: shipped in the last 30 days, not yet sent to this workspace, at most two. */
export function freshNews(list: WhatsNew[], sent: ReadonlySet<string>, today: string): WhatsNew[] {
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 864e5).toISOString().slice(0, 10);
  return list.filter((x) => x.shipped >= since && x.shipped <= today && !sent.has(x.id)).slice(0, 2);
}
