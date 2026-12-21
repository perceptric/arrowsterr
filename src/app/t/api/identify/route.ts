import { umamiReady } from "@/lib/umami";
import { recordIdentity } from "@/lib/visitorIdServer";

// Form emails, sign-ins and consent from customer sites (docs/visitor-id.md). The script at /t/i.js sends them,
// only for brands that turned on Visitor ID. Always answers 204, so a site never sees an error or learns
// whether an email matched anything.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  if (!umamiReady()) return new Response(null, { status: 204, headers: CORS });
  const raw = await request.text();
  if (raw.length > 4000) return new Response(null, { status: 204, headers: CORS });
  try {
    const body = JSON.parse(raw);
    if (body && typeof body === "object") await recordIdentity(request.headers, body);
  } catch (e) {
    if (!(e instanceof SyntaxError)) console.error("Visitor ID could not save an identity:", e instanceof Error ? e.message : e);
  }
  return new Response(null, { status: 204, headers: CORS });
}
