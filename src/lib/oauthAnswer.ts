import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openConfig, sealConfig } from "./cmsSecrets";
import { SITES_SLUG } from "./contentRoutes";

// The page a CMS sign-in window lands on (Webflow, Shopify, HubSpot): it tells the connect wizard how it went and
// closes. Opened on its own (no wizard behind it), it goes back to Content plan › Publishing sites.

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const LABEL: Record<string, string> = { webflow: "Webflow", shopify: "Shopify", hubspot: "HubSpot" };

export function oauthAnswer(base: string, kind: string, msg: { ok: boolean; reason?: string; check?: string }) {
  const name = LABEL[kind] ?? kind;
  const text = msg.ok ? `${name} is connected. You can close this window.` : (msg.reason ?? `Could not connect ${name}.`);
  const payload = JSON.stringify({ type: `arrowsterr:${kind}`, ...msg }).replace(/</g, "\\u003c");
  const back = `${base}${SITES_SLUG}?${new URLSearchParams({ [kind]: msg.ok ? "connected" : "error", ...(msg.reason ? { reason: msg.reason } : {}) })}`;
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(name)}</title><body style="font:14px/1.5 system-ui,sans-serif;padding:32px;color:#171717"><p>${esc(text)}</p><script>(function(){var m=${payload};if(window.opener){try{window.opener.postMessage(m,${JSON.stringify(base)})}catch(e){}setTimeout(function(){window.close()},400)}else{location.replace(${JSON.stringify(back)})}})()</script></body>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export const callbackBase = (request: Request) => {
  const host = request.headers.get("x-forwarded-host");
  return host ? `https://${host}` : new URL(request.url).origin;
};

/** Connecting a site is for admins, as with a pasted key. The person who started must still be one, and the brand still there. */
export async function mayConnect(db: SupabaseClient, s: { workspaceId: string; userId: string; brandId: string }): Promise<string | null> {
  const { data: member } = await db.from("workspace_members").select("role").eq("workspace_id", s.workspaceId).eq("user_id", s.userId).maybeSingle();
  if (!member || !["owner", "admin"].includes(String(member.role))) return "You need admin access to connect a publishing site.";
  const { data: brand } = await db.from("brands").select("id").eq("id", s.brandId).eq("workspace_id", s.workspaceId).maybeSingle();
  return brand ? null : "That brand is gone.";
}

type Site = { workspaceId: string; brandId: string; connection?: string };

/** The site already saved for this store or blog: the one named, else the brand's own that matches. */
export async function savedSite(db: SupabaseClient, s: Site, kind: string, same: (old: Record<string, string>) => boolean): Promise<{ id: string; config: Record<string, string> } | null> {
  const q = db.from("cms_connections").select("id, kind, config").eq("workspace_id", s.workspaceId).eq("kind", kind);
  const { data } = await (s.connection ? q.eq("id", s.connection) : q.eq("brand_id", s.brandId));
  for (const c of data ?? []) {
    try {
      const config = openConfig(c.config);
      if (same(config)) return { id: c.id, config };
    } catch {
      // Keys that can't be read anymore must not stop someone from connecting again.
    }
  }
  return null;
}

/** Save a signed-in site. Signing in again to the same store or blog refreshes that site instead of adding another. */
export async function saveSite(db: SupabaseClient, s: Site, kind: string, name: string, config: Record<string, string>, same: (old: Record<string, string>) => boolean) {
  const old = await savedSite(db, s, kind, same);
  const sealed = sealConfig(config);
  const res = old ? await db.from("cms_connections").update({ name, config: sealed }).eq("id", old.id) : await db.from("cms_connections").insert({ workspace_id: s.workspaceId, brand_id: s.brandId, kind, name, config: sealed });
  if (res.error) throw new Error(res.error.message);
}
