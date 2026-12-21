import { after } from "next/server";
import { adminClient } from "@/lib/serverAuth";
import { cleanPath, hostOf, ipOf, isBot, isPrefetch, isSiteKey, Limiter, PER_IP_MINUTE, PER_KEY_MINUTE } from "@/lib/visits";
import { recordFill, recordTime, recordView } from "@/lib/visitsServer";

// /api/visits/<site key>: what the Visitors beacon in the Arrowsterr tag sends (docs/visitors.md). Anyone may post
// from any site, so it sets no cookies, reads a small JSON body sent as text/plain (no preflight), drops bots,
// prefetches, Do Not Track and Global Privacy Control, and caps each key and each address per minute. Every answer is
// the same empty 204, sent before the work, so the team's page never waits.
//   { k: "view", p: path, r: referrer, us: utm_source, um: utm_medium, pd: paid click }
//   { k: "time", ms: time the page was in front }
//   { k: "fill", e: email, n: name, p: path }   a form filled on the page

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};
const MAX_BYTES = 2_000;
const perKey = new Limiter(PER_KEY_MINUTE);
const perIp = new Limiter(PER_IP_MINUTE);
const done = () => new Response(null, { status: 204, headers: CORS });
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export function OPTIONS() {
  return done();
}

export async function POST(request: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  if (!isSiteKey(key)) return done();
  const h = request.headers;
  const ua = h.get("user-agent") ?? "";
  if (isBot(ua) || isPrefetch(h) || h.get("dnt") === "1" || h.get("sec-gpc") === "1") return done();
  const ip = ipOf(h);
  if (!ip || !perKey.take(key) || !perIp.take(ip)) return done();

  let b: Record<string, unknown> = {};
  try {
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return done();
    const parsed: unknown = JSON.parse(raw || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) b = parsed as Record<string, unknown>;
  } catch {
    return done();
  }
  let host: string | null = null;
  try {
    host = new URL(h.get("origin") || h.get("referer") || "").hostname.toLowerCase();
  } catch {}
  const db = adminClient();
  if (!db || !host) return done();
  const seen = { key, host, ip, ua };
  const country = text(h.get("cf-ipcountry"), 2)?.toUpperCase() ?? null;

  after(async () => {
    try {
      if (b.k === "time") await recordTime(db, { ...seen, ms: Number(b.ms) });
      else if (b.k === "fill") await recordFill(db, { ...seen, email: b.e, name: b.n, page: b.p });
      else {
        const path = cleanPath(b.p);
        if (!path) return;
        await recordView(db, {
          ...seen,
          path,
          referrer: hostOf(b.r),
          utmSource: text(b.us, 100),
          utmMedium: text(b.um, 100),
          paid: b.pd === 1 || b.pd === true,
          country: country && /^[A-Z]{2}$/.test(country) && country !== "XX" && country !== "T1" ? country : null,
          city: text(h.get("cf-ipcity"), 100),
        });
      }
    } catch (e) {
      console.error("[visits]", e instanceof Error ? e.message : e);
    }
  });
  return done();
}
