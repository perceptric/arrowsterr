import type { SupabaseClient } from "@supabase/supabase-js";
import { allRows } from "./allRows";
import type { Metric } from "./visibility";

/** A brand's daily numbers from `since` on, up to but not including `before`. Throws when they can't be read, so nobody works from half of them. */
export async function dailyMetrics(db: SupabaseClient, brandId: string, since: string, before = "9999-12-31"): Promise<Metric[]> {
  const { data, error } = await allRows((from, to) =>
    db.from("daily_metrics").select("day, engine, named, is_you, answers, mentions").eq("brand_id", brandId).gte("day", since).lt("day", before).order("day").order("engine").order("named").range(from, to),
  );
  if (error) throw new Error(error.message);
  return data as Metric[];
}
