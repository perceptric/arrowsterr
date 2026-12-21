import { after } from "next/server";
import { umamiReady } from "@/lib/umami";
import { allowVisit } from "@/lib/visitCap";
import { noteVisit, sendToUmami } from "@/lib/visitorIdServer";

// Visit events from customer sites, passed on to Umami with the visitor's IP and browser,
// which Umami needs for country and unique-visitor counts. When the brand has Visitor ID on,
// the visitor's network is noted after the answer goes back (docs/visitor-id.md).
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-umami-cache",
  "Access-Control-Max-Age": "86400",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  if (!umamiReady()) return new Response(null, { status: 204, headers: CORS });
  const body = await request.text();
  // Over the plan's visits for the month: answer OK so the site never sees an error.
  if (!(await allowVisit(body))) return new Response(null, { status: 202, headers: CORS });
  try {
    const res = await sendToUmami(request.headers, body);
    // Shows up in the server logs, so a broken setup is easy to spot.
    if (res.status >= 400) console.error(`Tracking event rejected by Umami (${res.status}): ${res.text.slice(0, 200)}`);
    const website = websiteOf(body);
    if (res.sessionId && website) {
      const { sessionId } = res;
      const headers = new Headers(request.headers);
      after(() => noteVisit({ website, sessionId, headers }));
    }
    return new Response(res.text, { status: res.status, headers: { ...CORS, "Content-Type": res.type } });
  } catch (e) {
    console.error("Tracking event could not reach Umami:", e instanceof Error ? e.message : e);
    return new Response(null, { status: 202, headers: CORS });
  }
}

function websiteOf(body: string): string | null {
  try {
    const w = (JSON.parse(body) as { payload?: { website?: unknown } }).payload?.website;
    return typeof w === "string" ? w : null;
  } catch {
    return null;
  }
}
