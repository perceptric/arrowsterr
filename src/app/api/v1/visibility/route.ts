import { dailyMetrics } from "@/lib/dailyMetrics";
import { apiAuth } from "@/lib/integrations";
import { brandById } from "@/lib/keyScope";
import { errorResponse } from "@/lib/errorsServer";
import type { Metric } from "@/lib/visibility";

// AI visibility by day for a brand, with its competitors.  ?brand_id=…&days=30
export async function GET(request: Request) {
  const a = await apiAuth(request, { brandKey: true });
  if ("denied" in a) return a.denied;
  const url = new URL(request.url);
  const brandId = url.searchParams.get("brand_id") || a.brandId || "";
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get("days")) || 30));
  const brand = await brandById<{ id: string; name: string; domain: string }>(a, brandId, "id, name, domain");
  if (!brand) return Response.json({ error: "Brand not found. Get its id from /api/v1/brands." }, { status: 404 });
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  let all: Metric[];
  try {
    all = await dailyMetrics(a.db, brand.id, since);
  } catch (e) {
    return errorResponse(e, "api/v1/visibility");
  }
  const byDay = new Map<string, Metric[]>();
  for (const r of all) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const series = [...byDay.entries()].map(([day, rows]) => {
    const answers = rows.filter((r) => r.named === "").reduce((n, r) => n + r.answers, 0);
    const pct = (m: number) => (answers ? Math.round((m / answers) * 1000) / 10 : 0);
    const named = new Map<string, { name: string; you: boolean; mentions: number }>();
    for (const r of rows) {
      if (!r.named) continue;
      const x = named.get(r.named.toLowerCase()) ?? { name: r.named, you: r.is_you, mentions: 0 };
      x.mentions += r.mentions;
      named.set(r.named.toLowerCase(), x);
    }
    const list = [...named.values()];
    return {
      day,
      answers,
      visibility: pct(list.find((x) => x.you)?.mentions ?? 0),
      engines: [...new Set(rows.map((r) => r.engine))],
      competitors: list.filter((x) => !x.you).map((x) => ({ name: x.name, visibility: pct(x.mentions) })).sort((x, y) => y.visibility - x.visibility).slice(0, 10),
    };
  });
  return Response.json({ brand, days: series });
}
