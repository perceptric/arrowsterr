import { fromClaritia } from "@/lib/claritia";

export const dynamic = "force-dynamic";

// Claritia calls this when an email bounced, was marked as spam or couldn't be sent. Only its id is logged; the address
// is in Claritia's Logs.
export async function POST(request: Request) {
  const body = await request.text();
  if (!fromClaritia(body, request.headers.get("claritia-signature"), process.env.CLARITIA_WEBHOOK_SECRET)) return Response.json({ error: "Bad signature" }, { status: 401 });
  try {
    const e = JSON.parse(body) as { type?: string; data?: { id?: string } };
    if (/^email\.(bounced|complained|suppressed|failed)$/.test(e.type ?? "")) console.error(`mail: ${e.type}, Claritia id ${e.data?.id ?? "unknown"}`);
  } catch {
    return Response.json({ error: "Bad event" }, { status: 400 });
  }
  return Response.json({ received: true });
}
