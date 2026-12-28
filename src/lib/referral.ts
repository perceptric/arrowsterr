// The affiliate who sent a new customer (?via=anna). The website carries the name here, the workspace keeps it, and
// checkout writes it on the Stripe subscription, where our affiliate hub reads it. Nothing here may ever stop someone
// signing up or paying: a missing table, name or code means no affiliate.
import type { SupabaseClient } from "@supabase/supabase-js";

const COOKIE = "aff_ref";
const NAME = /^[a-z0-9][a-z0-9-]{1,29}$/;
/** Only a new workspace can be referred: someone who already uses us and clicks a link isn't. */
const NEW_DAYS = 7;

export function cleanRef(v: string | null | undefined): string | null {
  const name = (v ?? "").trim().toLowerCase();
  return NAME.test(name) ? name : null;
}

/** The affiliate in a Cookie header or document.cookie. */
export const refFrom = (cookies: string | null | undefined) => cleanRef(/(?:^|;\s*)aff_ref=([^;]*)/.exec(cookies ?? "")?.[1]);

// The browser

const domain = () => (/(^|\.)arrowsterr\.com$/.test(window.location.hostname) ? "; Domain=.arrowsterr.com" : "");
const setCookie = (name: string, seconds: number) => {
  document.cookie = `${COOKIE}=${name}; Max-Age=${seconds}; Path=/; SameSite=Lax${domain()}${window.location.protocol === "https:" ? "; Secure" : ""}`;
};

/** Keeps ?via= for a day, so it's still there after Google or an email link brings them back. */
export function holdRef() {
  const name = cleanRef(new URLSearchParams(window.location.search).get("via"));
  if (name && name !== refFrom(document.cookie)) setCookie(name, 86400);
}

/** Saves it with the workspace they just made, then forgets it. A failed try is made again on the next visit. */
export async function sendRef(token: string, workspaceId: string) {
  if (!refFrom(document.cookie)) return;
  const res = await fetch("/api/referral", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ workspaceId }) }).catch(() => null);
  if (res?.ok) setCookie("", 0);
}

// The server

/** Saves who sent a new workspace. The first name stays. */
export async function saveRef(db: SupabaseClient, workspaceId: string, name: string | null): Promise<void> {
  if (!name) return;
  const { data, error: unread } = await db.from("workspaces").select("created_at").eq("id", workspaceId).maybeSingle();
  if (unread) throw new Error(unread.message);
  if (!data || Date.now() - Date.parse(data.created_at as string) > NEW_DAYS * 86400_000) return;
  const { error } = await db.from("workspace_referrals").upsert({ workspace_id: workspaceId, affiliate: name }, { onConflict: "workspace_id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export async function refOf(db: SupabaseClient, workspaceId: string): Promise<string | null> {
  try {
    const { data } = await db.from("workspace_referrals").select("affiliate").eq("workspace_id", workspaceId).maybeSingle();
    return cleanRef(data?.affiliate as string | undefined);
  } catch {
    return null;
  }
}

type Codes = { data: { id: string; active: boolean; metadata: Record<string, string> | null }[] };
type Discount = { discounts: { promotion_code: string }[] } | { allow_promotion_codes: true };

/** Opens checkout with the affiliate's code filled in, or with the box to type one. The code is for a first month, so
 *  a yearly plan gets the box. */
export async function withRefCode<T>(name: string | null, monthly: boolean, list: (code: string) => Promise<Codes>, open: (d: Discount) => Promise<T>): Promise<T> {
  let code: string | undefined;
  try {
    if (name && monthly) code = (await list(name.toUpperCase())).data.find((c) => c.active && c.metadata?.affiliate === name)?.id;
  } catch {
    // No code found is no reason to stop someone paying.
  }
  const box = () => open({ allow_promotion_codes: true });
  return code ? open({ discounts: [{ promotion_code: code }] }).catch(box) : box();
}
