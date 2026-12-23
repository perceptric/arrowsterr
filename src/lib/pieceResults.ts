// What a live piece has earned: daily clicks from Search Console and the AI answers that link to it. Pure functions.
import { isAnswered, type Chat } from "./chats.ts";
import { pageKey } from "./metrics.ts";
import { addDays, pagePath } from "./seoAnalytics.ts";
import { UUID } from "./uuid.ts";

export const CLICK_DAYS = 28;
const MAX_ROWS = 1000; // the most rows one Supabase read returns
const BATCH_PAGES = Math.floor(MAX_ROWS / CLICK_DAYS); // one row per page per day
const MAX_IDS = 200;

/** The piece ids to read, from a list the browser sent. Undefined when it sent none, which means every piece. */
export function clickIds(sent: unknown): string[] | undefined {
  if (sent === undefined || sent === null) return undefined;
  return Array.isArray(sent) ? sent.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, MAX_IDS) : [];
}

/** The pages to ask for, without repeats, in groups small enough that no read is cut short. */
export function pageBatches(pages: string[]): string[][] {
  const unique = [...new Set(pages)];
  return Array.from({ length: Math.ceil(unique.length / BATCH_PAGES) }, (_, i) => unique.slice(i * BATCH_PAGES, (i + 1) * BATCH_PAGES));
}

/** The page path Search Console files this address under, or null when it is not a full address or a path. */
export function clickPage(address: string | null): string | null {
  const url = address?.trim() ?? "";
  return url.startsWith("/") || URL.canParse(url) ? pagePath(url) : null;
}

/** One page's clicks for each of the CLICK_DAYS days ending `to`, oldest first. */
export function dailyClicks(rows: { key: string; day: string; clicks: number }[], page: string, to: string): number[] {
  const byDay = new Map<string, number>();
  for (const r of rows) if (r.key === page) byDay.set(r.day, r.clicks);
  return Array.from({ length: CLICK_DAYS }, (_, i) => byDay.get(addDays(to, i - CLICK_DAYS + 1)) ?? 0);
}

/** What the "clicks" action of /api/seo-analytics answers. `site` is false when no Search Console site is picked. `to` is
 *  the last day read from Google, and is left out until something has been read. */
export type ClicksAnswer = { connected: boolean; site?: boolean; clicks: Record<string, number[]>; to?: string };

/** What an answer says about one piece. "missing" means the numbers don't know the piece as published yet. */
export function readAnswer(a: ClicksAnswer, id: string): { state: "off" | "no-site" | "fetching" | "missing" } | { state: "read"; days: number[]; to: string } {
  if (!a.connected) return { state: "off" };
  if (a.site === false) return { state: "no-site" };
  if (!a.to) return { state: "fetching" };
  const days = a.clicks[id];
  return days?.length ? { state: "read", days, to: a.to } : { state: "missing" };
}

/** How many AI answers link to this page, by AI model, most first. */
export function citedBy(chats: Chat[], url: string): { engine: string; answers: number }[] {
  const page = pageKey(url);
  const answers = new Map<string, number>();
  for (const c of chats) if (isAnswered(c) && c.sources.some((s) => pageKey(s.url) === page)) answers.set(c.engine, (answers.get(c.engine) ?? 0) + 1);
  return [...answers].map(([engine, n]) => ({ engine, answers: n })).sort((a, b) => b.answers - a.answers);
}
