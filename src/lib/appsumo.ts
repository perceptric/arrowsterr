import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { forgetEntitlement } from "./entitlements";
import { dailyAnswers, isLifetime, limitsFor, type Extras, type LifetimeId, type PlanId } from "./plans";

// Lifetime plans sold on AppSumo (docs/appsumo.md). Needs APPSUMO_PRIVATE_KEY for the webhook, and APPSUMO_CLIENT_ID
// and APPSUMO_CLIENT_SECRET for people arriving from AppSumo.

const env = (k: string) => process.env[k]?.trim() ?? "";
const hmac = (s: string | Buffer) => createHmac("sha256", env("APPSUMO_PRIVATE_KEY")).update(s).digest("hex");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const FIVE_MIN = 300_000;
/** Whether AppSumo signed this body in the last 5 minutes. */
export function signedByAppSumo(raw: Buffer, timestamp: string | null, signature: string | null, now = Date.now()): boolean {
  if (!env("APPSUMO_PRIVATE_KEY") || !signature || !/^[0-9a-f]{64}$/.test(signature) || !/^\d{13}$/.test(timestamp ?? "")) return false;
  if (Math.abs(now - Number(timestamp)) > FIVE_MIN) return false;
  return same(hmac(Buffer.concat([Buffer.from(timestamp!), raw])), signature);
}

/** The tier a license is for. The plan's name wins: AppSumo may give the same number another meaning after a deal changes. */
export function tierOf(e: { tier?: unknown; partner_plan_name?: unknown }): number | null {
  const named = /tier[\s_-]*(\d+)\b/i.exec(String(e.partner_plan_name ?? ""));
  const tier = Number(named ? named[1] : e.tier);
  return Number.isInteger(tier) && tier >= 1 && tier <= 6 ? tier : null;
}

const DAY = 864e5;
/** Proof that this browser came from AppSumo with this license. It lasts a day, to cover making an account. */
export function claimFor(key: string, now = Date.now()): string {
  const until = now + DAY;
  return `${key}.${until}.${hmac(`claim.${key}.${until}`)}`;
}
/** The license a claim is for, or null when it's made up or over. */
export function readClaim(claim: unknown, now = Date.now()): string | null {
  const [key, until, sig, ...rest] = String(claim ?? "").split(".");
  if (!env("APPSUMO_PRIVATE_KEY") || !sig || rest.length || !(Number(until) > now)) return null;
  return same(hmac(`claim.${key}.${until}`), sig) ? key : null;
}

/** Trade the one-time code AppSumo sent someone back with for their license. Null when AppSumo doesn't accept it. */
export async function licenseOfCode(code: string, redirect: string): Promise<{ key: string; status: string } | null> {
  const [id, secret] = [env("APPSUMO_CLIENT_ID"), env("APPSUMO_CLIENT_SECRET")];
  if (!id || !secret || !env("APPSUMO_PRIVATE_KEY")) throw new Error("AppSumo is not set up on the server.");
  const res = await fetch("https://appsumo.com/openid/token/", {
    method: "POST",
    body: new URLSearchParams({ client_id: id, client_secret: secret, redirect_uri: redirect, code, grant_type: "authorization_code" }),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status >= 500) throw new Error(`AppSumo's sign-in answered ${res.status}.`);
  const { access_token } = (await res.json().catch(() => ({}))) as { access_token?: string };
  if (!access_token) return null;
  const got = await fetch(`https://appsumo.com/openid/license_key/?${new URLSearchParams({ access_token })}`, { signal: AbortSignal.timeout(15_000) });
  if (!got.ok) throw new Error(`AppSumo's license lookup answered ${got.status}.`);
  const { license_key, status } = (await got.json()) as { license_key?: string; status?: string };
  return license_key ? { key: license_key, status: status ?? "" } : null;
}

/**
 * Put the workspace on the plan its AppSumo license is for, or stop its lifetime plan when it has no license left.
 * Safe to run any time: a workspace that never had a license stays as it is.
 */
export async function syncLicense(db: SupabaseClient, ws: string) {
  const { data: license, error } = await db
    .from("appsumo_licenses")
    .select("tier")
    .eq("workspace_id", ws)
    .eq("test", false)
    .neq("status", "deactivated")
    .order("event_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const { data: w, error: readError } = await db.from("workspaces").select("plan, extras, billing_anchor").eq("id", ws).maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!w) return;
  let change: Record<string, unknown>;
  if (license) {
    const plan = `lifetime${license.tier}` as LifetimeId;
    const had = isLifetime(w.plan as PlanId);
    // Extras bought with a monthly plan end with it. The picked AIs and our own partner switch stay.
    const { engines, partner } = (w.extras ?? {}) as Extras;
    const extras: Extras = { ...(engines ? { engines } : {}), ...(partner ? { partner } : {}) };
    const limits = limitsFor(plan, extras);
    change = {
      plan,
      extras,
      plan_status: "active",
      trial_ends_at: null,
      period_end: null,
      cancel_at: null,
      billing_interval: null,
      // Tasks reset on the day the license was activated, and a tier change keeps that day.
      billing_anchor: had ? w.billing_anchor : new Date().toISOString(),
      brand_limit: limits.brands,
      prompt_limit: limits.prompts,
      daily_answer_limit: dailyAnswers(limits),
      seat_limit: limits.seats,
    };
  } else if (isLifetime(w.plan as PlanId)) change = { plan_status: "canceled" };
  else return;
  const { error: saveError } = await db.from("workspaces").update(change).eq("id", ws);
  if (saveError) throw new Error(saveError.message);
  forgetEntitlement(ws);
}
