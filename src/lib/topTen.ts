import type { KwSerp } from "./research";

// The order Google's results reach the keyword report page: the results as soon as Google answers, then each
// page's traffic. The calls are passed in, so the order is tested without the network.

export type Visits = Record<string, { etv: number; count: number }>;
/** What the results are still waiting for. "refresh": these are saved results, and Google is being read again. */
export type SerpPending = "traffic" | "refresh";

export type TopTenDeps = {
  /** Results saved in the last 30 days. fresh: new enough to show without reading Google again. */
  saved: () => Promise<{ serp: KwSerp; at: number; fresh: boolean } | null>;
  /** Google's first page, read live. hurry: someone is looking at an empty box. */
  read: (hurry: boolean) => Promise<KwSerp>;
  visits: (urls: string[]) => Promise<Visits>;
  /** Traffic numbers already saved for these pages, or nothing. Never a paid call. */
  savedVisits: (urls: string[]) => Promise<Visits | undefined>;
  save: (serp: KwSerp) => Promise<void>;
};

const urlsOf = (serp: KwSerp) => serp.rows.map((r) => r.url);

export const withVisits = (serp: KwSerp, v: Visits | null | undefined): KwSerp =>
  v ? { ...serp, rows: serp.rows.map((r) => ({ ...r, traffic: v[r.url]?.etv ?? null, keywords: v[r.url]?.count ?? null })) } : serp;

/**
 * Ask twice and take the first answer. One live Google read takes anywhere from 4 to 25 seconds, by luck,
 * so the first of two usually lands in half the time (December 2026: 4.9 seconds against 10, over 15 searches).
 * late gets the slower one, whose cost still counts.
 */
export async function firstOfTwo<T>(run: () => Promise<T>, late: (rest: Promise<unknown>) => void): Promise<T> {
  const both = [run(), run()];
  late(Promise.allSettled(both));
  return Promise.any(both).catch((e: AggregateError) => {
    throw e.errors[0];
  });
}

/** Google's results for one keyword. show gets each version worth drawing before the last, which is returned. */
export async function topTen(d: TopTenDeps, show: (serp: KwSerp, pending: SerpPending[]) => void): Promise<KwSerp> {
  const finish = async (serp: KwSerp) => {
    if (!serp.rows.length) return serp;
    show(serp, ["traffic"]);
    return withVisits(serp, await d.visits(urlsOf(serp)).catch(() => null));
  };

  const saved = await d.saved();
  if (saved?.fresh) return finish(saved.serp);
  if (!saved) {
    const now = await d.read(true);
    await d.save(now);
    return finish(now);
  }

  const old = { ...withVisits(saved.serp, await d.savedVisits(urlsOf(saved.serp))), asOf: new Date(saved.at).toISOString() };
  show(old, ["refresh"]);
  let now: KwSerp;
  try {
    now = await d.read(false);
  } catch {
    return old; // still dated, so nobody takes it for today's
  }
  await d.save(now);
  return finish(now);
}
