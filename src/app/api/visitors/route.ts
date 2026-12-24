import { esc, sendEmail, emailReady } from "@/lib/email";
import { errorResponse } from "@/lib/errorsServer";
import { safeFetch } from "@/lib/safeFetch";
import { adminClient, requireRole } from "@/lib/serverAuth";
import { siteLook } from "@/lib/siteLook";
import { VISIT_CAP } from "@/lib/visitorAccounts";
import { cleanDomain, hasTag, Limiter, SHOWN_DAYS, trackerTag } from "@/lib/visits";
import { forgetSites } from "@/lib/visitsServer";

// Visibility › Visitor Identification for one brand (docs/visitors.md):
//   feed: the brand's site and its visits from the last 30 days (members, through row security).
//   site: make the site's key, or move it to a new domain (editors). The key goes in the tag's data-site.
//   look: read a site's home page for its name, what it's built with and whether the tag is there (editors).
//   check: read the live home page and look for the tag with this key.
//   developer: email the tag and where it goes to someone who can add it (editors, 3 a minute each).

type SiteRow = { domain: string; key: string; seen_at: string | null };
const perPerson = new Limiter(3);
/** Sites one person may have read in a minute, as each one typed in setup is a page we open. */
const looks = new Limiter(20);
const appOrigin = () => process.env.APP_URL?.trim().replace(/\/+$/, "") || "https://app.arrowsterr.com";
const EMAIL = /^[^@\s"'<>,;]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const action = String(body.action ?? "feed");
  const auth = await requireRole(request, body.workspaceId, action === "feed" || action === "check" ? "viewer" : "editor");
  if ("denied" in auth) return auth.denied;

  const { data: brand, error } = await auth.sb.from("brands").select("id, domain, umami_website_id").eq("id", body.brandId).eq("workspace_id", body.workspaceId).maybeSingle();
  if (error) return errorResponse(error, "api/visitors");
  if (!brand) return Response.json({ error: "Brand not found." }, { status: 404 });
  const b = brand as { id: string; domain: string | null; umami_website_id: string | null };

  try {
    const site = async () => {
      const { data, error: e } = await auth.sb.from("visitor_sites").select("domain, key, seen_at").eq("brand_id", b.id).maybeSingle();
      if (e) throw e;
      return data as SiteRow | null;
    };

    if (action === "site") {
      const domain = cleanDomain(body.domain ?? b.domain);
      if (!domain) return Response.json({ error: "Enter your site's domain, like acme.com." }, { status: 400 });
      const db = adminClient();
      if (!db) return Response.json({ error: "Visitor Identification isn't set up on this server yet." }, { status: 500 });
      const { error: e } = await db.rpc("visitor_site_key", { p_brand: b.id, p_domain: domain });
      if (e) throw e;
      forgetSites();
      return Response.json({ site: await site() });
    }

    const s = await site();

    if (action === "look") {
      const domain = cleanDomain(body.domain);
      if (!domain) return Response.json({ error: "Enter your site's domain, like acme.com." }, { status: 400 });
      if (!looks.take(auth.userId)) return Response.json({ error: "Too many sites in a minute. Try again shortly." }, { status: 429 });
      const page = await safeFetch(`https://${domain}/`, { timeout: 10_000, maxBytes: 2_000_000 });
      if (!page.ok) return Response.json({ error: `We couldn't open ${domain} (${page.error ?? page.status}).` }, { status: 422 });
      return Response.json({ ...siteLook(page.body, page.url), found: s?.domain === domain && hasTag(page.body, s.key) });
    }

    if (action === "check") {
      if (!s) return Response.json({ found: false });
      const page = await safeFetch(`https://${s.domain}/`, { timeout: 10_000, maxBytes: 2_000_000 });
      if (!page.ok) return Response.json({ found: false, error: `We couldn't open ${s.domain} (${page.error ?? page.status}).` });
      return Response.json({ found: hasTag(page.body, s.key) });
    }

    if (action === "developer") {
      const to = String(body.email ?? "").trim().toLowerCase();
      if (!s) return Response.json({ error: "Add your site first." }, { status: 400 });
      if (!EMAIL.test(to)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
      if (!emailReady()) return Response.json({ error: "Email isn't set up on this server. Copy the tag instead." }, { status: 500 });
      if (!perPerson.take(auth.userId)) return Response.json({ error: "Too many emails in a minute. Try again shortly." }, { status: 429 });
      const tag = trackerTag(appOrigin(), { websiteId: b.umami_website_id, domain: s.domain, siteKey: s.key });
      const html = `<p>Hi,</p>
<p>Could you add this tag to <b>${esc(s.domain)}</b>? It goes in the <code>&lt;head&gt;</code> of every page, or in the site's shared header, and it helps the team see which companies visit the site.</p>
<pre style="white-space:pre-wrap;word-break:break-all;background:#f4f5f7;padding:12px;border-radius:8px;font-size:12px">${esc(tag)}</pre>
<p>It loads after the page, sets no cookies, and sends nothing when a browser asks not to be tracked. If the site uses Google Tag Manager, a Custom HTML tag on All Pages works too.</p>
<p>Thanks so much!</p>`;
      await sendEmail([to], `Please add the Arrowsterr tag to ${s.domain}`, html, undefined, { text: `Please add this tag to the <head> of every page on ${s.domain}:\n\n${tag}\n` });
      return Response.json({ sent: to });
    }

    // feed
    const since = new Date(Date.now() - SHOWN_DAYS * 864e5).toISOString().slice(0, 10);
    const { data: visits, error: e } = s
      ? await auth.sb
          .from("site_visits")
          .select("id, first_seen, last_seen, company_domain, company_name, country, city, source, referrer, pages, active_ms, person_email, person_name, form_page, filled_at")
          .eq("brand_id", b.id)
          .gte("day", since)
          .order("last_seen", { ascending: false })
          .limit(VISIT_CAP)
      : { data: [], error: null };
    if (e) throw e;
    return Response.json({ site: s, domain: b.domain ?? "", websiteId: b.umami_website_id ?? "", visits: visits ?? [] });
  } catch (e) {
    return errorResponse(e, "api/visitors");
  }
}
