import { brandPages } from "@/lib/brandKnowledge";
import { addKnowledge } from "@/lib/knowledgeServer";
import { researchBrand } from "@/lib/brandResearch";
import type { Profile } from "@/lib/db";
import { take } from "@/lib/entitlements";
import { NOT_READY } from "@/lib/errors";
import { errorResponse } from "@/lib/errorsServer";
import { meteredRoute } from "@/lib/meter";
import { TASK_COST } from "@/lib/plans";
import { adminClient, requireRole, takeAnswer } from "@/lib/serverAuth";
import { normalizeSite } from "@/lib/site";

const err = (error: string, status = 400) => Response.json({ error }, { status });

// Fill in Knowledge from a website: what the business is, who buys it and who it competes with (brandKnowledge.ts).
//   { brandId }            from what onboarding just learned. No AI, no tasks.
//   { brandId, website }   reads the website, unless it's the brand's own and onboarding already did.
// A page that's already there is never changed, so nobody's edits are lost.
async function handle(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "editor");
  if ("denied" in auth) return auth.denied;
  const db = adminClient();
  if (!db) return err("Add SUPABASE_SECRET_KEY to the server's settings.", 500);
  const ws = String(body.workspaceId);
  const { data: brand } = await auth.sb.from("brands").select("id, name, domain, url, profile").eq("id", String(body.brandId ?? "")).eq("workspace_id", ws).maybeSingle();
  const typed = typeof body.website === "string" ? body.website : "";
  if (!typed && !brand) return err("That brand is not in this workspace.", 404);
  const site = normalizeSite(typed || brand!.domain);
  if (!site) return err("Enter a website, like acme.com.");

  let known: { name: string; profile: Profile } | null = brand && brand.domain === site.domain && brand.profile?.facts ? { name: brand.name, profile: brand.profile } : null;
  try {
    if (!known && typed) {
      const took = await take(ws, "tasks", TASK_COST.ai);
      if (!took.ok) return took.response;
      const limited = await takeAnswer(auth.sb, ws);
      if (limited) return limited;
      if (!process.env.ANTHROPIC_API_KEY) return err("ANTHROPIC_API_KEY is not set on the server.", 500);
      known = await researchBrand(site);
    }
    const pages = known ? brandPages({ name: known.name, url: site.url }, known.profile) : [];
    if (!pages.length) return typed ? err("Couldn't learn enough from that website. Add a page yourself, or try another address.", 422) : Response.json({ ids: [], added: 0 });

    const had = await db.from("ask_knowledge").select("*").eq("workspace_id", ws).eq("scope", "workspace").is("project_id", null).in("name", pages.map((p) => p.name));
    if (had.error) return err(NOT_READY, 500);
    // The brand's own page or one for every brand. Another brand's page with the same name is left alone.
    const mine = (had.data as { id: string; name: string; brand_id?: string | null }[]).filter((k) => !k.brand_id || k.brand_id === brand?.id);
    const old = new Map(mine.map((k) => [k.name, k.id]));
    const fresh = pages.filter((p) => !old.has(p.name));
    const { data: who } = await auth.sb.auth.getUser();
    const userId = who.user?.id ?? null;
    const made = fresh.length
      ? await addKnowledge(db, fresh.map((p) => ({ workspace_id: ws, brand_id: brand?.id ?? null, kind: "url", name: p.name, source: site.url, content: p.content, chars: p.content.length, scope: "workspace", owner_id: userId, created_by: userId })), "id, name")
      : { data: [], error: null };
    if (made.error) return errorResponse(made.error, "api/knowledge-fill");
    const ids = new Map([...old, ...(made.data as unknown as { id: string; name: string }[]).map((k) => [k.name, k.id] as const)]);
    return Response.json({ ids: pages.map((p) => ids.get(p.name)).filter(Boolean), added: fresh.length });
  } catch (e) {
    return errorResponse(e, "api/knowledge-fill");
  }
}

export const POST = meteredRoute("knowledge fill", handle);
