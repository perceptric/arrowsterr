import { askJson } from "@/lib/claude";
import { requireActive } from "@/lib/entitlements";
import { errorResponse } from "@/lib/errorsServer";
import { metered } from "@/lib/meter";
import { cleanTitles, savedTitle, TITLES_AT_ONCE, TITLES_SCHEMA, titlesPrompt } from "@/lib/planTitles";
import { requireRole } from "@/lib/serverAuth";

// Working titles for the Content plan's pieces that have none (planTitles.ts), a batch a call.
//   { workspaceId, siteId }  ->  { titled, left }

type Row = { id: string; keyword: string; intent: string | null; stage: string | null; rev: number; extra: Record<string, string | number | null> | null };
const SAVE_AT_ONCE = 8;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "editor");
  if ("denied" in auth) return auth.denied;
  const readOnly = await requireActive(body.workspaceId);
  if (readOnly) return readOnly;
  try {
    const site = await auth.sb.from("sites").select("id, name, domain").eq("id", String(body.siteId ?? "")).eq("workspace_id", body.workspaceId).maybeSingle();
    if (site.error) throw new Error(site.error.message);
    if (!site.data) return Response.json({ error: "Website not found." }, { status: 404 });
    const brand = String(site.data.name || site.data.domain);
    const { data, error } = await auth.sb.from("calendar_items").select("id, keyword, intent, stage, rev, extra").eq("site_id", site.data.id).neq("status", "published").is("extra->>title", null).order("rank").limit(TITLES_AT_ONCE + 1);
    if (error) throw new Error(error.message);
    const found = ((data ?? []) as Row[]).filter((r) => !savedTitle({ keyword: r.keyword, extra: r.extra ?? {} }));
    const rows = found.slice(0, TITLES_AT_ONCE);
    if (!rows.length) return Response.json({ titled: 0, left: false });
    const reply = await metered(body.workspaceId, "plan titles", () =>
      askJson(titlesPrompt(brand, rows), TITLES_SCHEMA, { model: process.env.EXTRACT_MODEL || "claude-haiku-5-5", maxTokens: 4000, effort: "low" }),
    );
    const titles = cleanTitles(reply, rows.map((r) => r.keyword));
    let titled = 0;
    for (let i = 0; i < rows.length; i += SAVE_AT_ONCE) {
      const saved = await Promise.all(
        // Only over the copy just read, so a change someone makes meanwhile stays.
        rows.slice(i, i + SAVE_AT_ONCE).map((r, j) => auth.sb.from("calendar_items").update({ extra: { ...r.extra, title: titles[i + j] } }).eq("id", r.id).eq("rev", r.rev).select("id")),
      );
      titled += saved.reduce((n, s) => n + (s.data?.length ?? 0), 0);
    }
    return Response.json({ titled, left: titled > 0 && found.length > rows.length });
  } catch (e) {
    return errorResponse(e, "api/plan-titles");
  }
}
