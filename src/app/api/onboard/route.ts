import { researchBrand } from "@/lib/brandResearch";
import { requireRole, takeAnswer } from "@/lib/serverAuth";
import { take } from "@/lib/entitlements";
import { TASK_COST } from "@/lib/plans";
import { normalizeSite } from "@/lib/site";
import { meteredRoute } from "@/lib/meter";
import { errorResponse } from "@/lib/errorsServer";

// Onboarding: research the brand, then return it with its 5 BOFU topics.
async function handle(request: Request) {
  const body = await request.json().catch(() => ({}));
  const site = normalizeSite(String(body.website ?? ""));
  if (!site) return Response.json({ error: "Enter a website, like acme.com." }, { status: 400 });
  // Only editors and up may spend AI credits. Reading a site counts as one answer.
  const auth = await requireRole(request, body.workspaceId, "editor");
  if ("denied" in auth) return auth.denied;
  const took = await take(body.workspaceId, "tasks", TASK_COST.ai);
  if (!took.ok) return took.response;
  const limited = await takeAnswer(auth.sb, body.workspaceId);
  if (limited) return limited;
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: "ANTHROPIC_API_KEY is not set on the server." }, { status: 500 });

  try {
    const { topics, ...brand } = await researchBrand(site);
    if (!topics.length) throw new Error("No topics came back. Try again.");
    return Response.json({ url: site.url, domain: site.domain, ...brand, topics });
  } catch (e) {
    return errorResponse(e, "api/onboard");
  }
}

export const POST = meteredRoute("onboarding", handle);
