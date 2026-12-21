import { randomBytes } from "node:crypto";
import type { Step } from "@/lib/journey";
import { adminClient, requireRole } from "@/lib/serverAuth";
import { umamiVisitors } from "@/lib/traffic";
import { activity, createWebsite, umamiReady, type Activity } from "@/lib/umami";
import { errorResponse } from "@/lib/errorsServer";
import { cleanDomains } from "@/lib/visitorCheck";
import { companyOf, learnedNetworks, personMatch, type Evidence, type IdentifiedVisitor, type Network } from "@/lib/visitorId";
import { forgetSite, loadIdentity, settingsOf } from "@/lib/visitorIdServer";

// Visitors and buyer journeys for one brand's website, from Umami, with Visitor ID (docs/visitor-id.md).
//   list: every visitor in the period, with a fun name, source, actions, buyer score, company and person.
//         Umami's part is cached 5 minutes; identity is worked out fresh each time, so undo shows at once.
//   journey: one visitor's full path, every visit and step.
//   connect: add the website to Umami and give back the install code. Editors.
//   settings: save Visitor ID's switches, team domains and blocked networks. Editors.
//   block: mark a network "Not this company". Editors.
//   unlink: revoke the evidence that linked a visitor to a person. Editors.
//   erase: delete a person and all their evidence. Editors.
//   secret: read, make or rotate the sign-in secret, or stop the old one. Editors.
const cache = new Map<string, { at: number; data: { detail: string; visitors: IdentifiedVisitor[] } }>();
const EDITOR = new Set(["connect", "settings", "block", "unlink", "erase", "secret"]);

const toStep = (a: Activity): Step => ({ at: a.at, visitId: a.visitId, path: a.path, query: a.query, referrer: a.referrer, title: a.title, event: a.event });
type Brand = { id: string; name: string; domain: string; umami_website_id: string | null; install_token: string | null };
const NET = /^[0-9a-f.:]+\/(24|48)$/i;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const action = String(body.action ?? "list");
  const auth = await requireRole(request, body.workspaceId, EDITOR.has(action) ? "editor" : "viewer");
  if ("denied" in auth) return auth.denied;
  if (!umamiReady()) return Response.json({ error: "Website tracking is not set up yet." }, { status: 500 });

  const { data: brand, error } = await auth.sb.from("brands").select("id, name, domain, umami_website_id, install_token").eq("id", body.brandId).eq("workspace_id", body.workspaceId).maybeSingle();
  if (error) return errorResponse(error, "api/visitors");
  const b = brand as Brand | null;
  if (!b) return Response.json({ error: "Brand not found." }, { status: 404 });
  const ws = String(body.workspaceId);

  try {
    if (action === "connect") {
      const websiteId = b.umami_website_id ?? (await createWebsite(b.name, b.domain));
      const update = { umami_website_id: websiteId, install_token: b.install_token ?? randomBytes(12).toString("hex") };
      const res = await auth.sb.from("brands").update(update).eq("id", b.id);
      if (res.error) throw new Error(res.error.message);
      return Response.json({ websiteId, domain: b.domain, token: update.install_token });
    }
    if (!b.umami_website_id) return Response.json({ error: "connect", message: "Connect your website first." }, { status: 400 });
    const id = b.umami_website_id;
    const now = Date.now();
    const db = adminClient();
    const readSettings = async () => {
      const { data } = await auth.sb.from("visitor_id_settings").select("companies, people, team_domains, blocked_networks").eq("brand_id", b.id).maybeSingle();
      return { row: data as Record<string, unknown> | null, settings: settingsOf(data, b.domain) };
    };

    if (action === "journey") {
      const sessionId = String(body.sessionId ?? "");
      if (!/^[\w-]{8,64}$/.test(sessionId)) return Response.json({ error: "Unknown visitor." }, { status: 400 });
      const range = { startAt: now - 180 * 864e5, endAt: now };
      const steps = (await activity(id, sessionId, range)).map(toStep);
      return Response.json({ steps });
    }

    if (action === "settings") {
      const { row } = await readSettings();
      const team = cleanDomains(body.teamDomains ?? row?.team_domains ?? []);
      const blocked = (Array.isArray(body.blocked) ? body.blocked : ((row?.blocked_networks as string[]) ?? [])).map(String).filter((n: string) => NET.test(n)).slice(0, 500);
      const next = {
        brand_id: b.id,
        workspace_id: ws,
        companies: typeof body.companies === "boolean" ? body.companies : row?.companies === true,
        people: typeof body.people === "boolean" ? body.people : row?.people === true,
        team_domains: team,
        blocked_networks: blocked,
        updated_at: new Date().toISOString(),
      };
      const res = await auth.sb.from("visitor_id_settings").upsert(next);
      if (res.error) throw new Error(res.error.message);
      forgetSite(id);
      return Response.json({ settings: settingsOf(next, b.domain) });
    }

    if (action === "block") {
      const net = String(body.net ?? "");
      if (!NET.test(net)) return Response.json({ error: "Unknown network." }, { status: 400 });
      const { row } = await readSettings();
      const blocked = [...new Set([...((row?.blocked_networks as string[]) ?? []), net])];
      const res = await auth.sb.from("visitor_id_settings").upsert({ brand_id: b.id, workspace_id: ws, companies: row?.companies === true, people: row?.people === true, team_domains: (row?.team_domains as string[]) ?? [], blocked_networks: blocked, updated_at: new Date().toISOString() });
      if (res.error) throw new Error(res.error.message);
      forgetSite(id);
      return Response.json({ ok: true });
    }

    if (action === "unlink") {
      const sessionId = String(body.sessionId ?? "");
      if (!/^[\w-]{8,64}$/.test(sessionId) || !db) return Response.json({ error: "Unknown visitor." }, { status: 400 });
      const res = await db
        .from("visitor_evidence")
        .update({ revoked_at: new Date().toISOString(), revoked_by: auth.userId, revoke_reason: "unlinked" })
        .eq("brand_id", b.id)
        .eq("session_id", sessionId)
        .is("revoked_at", null);
      if (res.error) throw new Error(res.error.message);
      return Response.json({ ok: true });
    }

    if (action === "erase") {
      const personId = String(body.personId ?? "");
      if (!/^[0-9a-f-]{36}$/.test(personId) || !db) return Response.json({ error: "Unknown person." }, { status: 400 });
      const { data: p } = await db.from("visitor_people").select("email").eq("id", personId).eq("brand_id", b.id).maybeSingle();
      if (!p) return Response.json({ error: "Unknown person." }, { status: 404 });
      // Evidence that names the email without a person (a role inbox) goes too.
      const gone = await db.from("visitor_evidence").delete().eq("brand_id", b.id).eq("email", p.email);
      if (gone.error) throw new Error(gone.error.message);
      const res = await db.from("visitor_people").delete().eq("id", personId).eq("brand_id", b.id);
      if (res.error) throw new Error(res.error.message);
      return Response.json({ ok: true });
    }

    if (action === "secret") {
      if (!db) throw new Error("The server can't reach the database.");
      const { data: cur } = await db.from("visitor_id_secrets").select("secret, old_secret").eq("brand_id", b.id).maybeSingle();
      const op = String(body.op ?? "read");
      if (op === "rotate") {
        const secret = randomBytes(32).toString("base64url");
        const res = await db.from("visitor_id_secrets").upsert({ brand_id: b.id, workspace_id: ws, secret, old_secret: cur?.secret ?? null, updated_at: new Date().toISOString() });
        if (res.error) throw new Error(res.error.message);
        return Response.json({ secret, old: Boolean(cur?.secret), websiteId: id });
      }
      if (op === "drop_old" && cur) {
        const res = await db.from("visitor_id_secrets").update({ old_secret: null, updated_at: new Date().toISOString() }).eq("brand_id", b.id);
        if (res.error) throw new Error(res.error.message);
        return Response.json({ secret: cur.secret, old: false, websiteId: id });
      }
      return Response.json({ secret: cur?.secret ?? null, old: Boolean(cur?.old_secret), websiteId: id });
    }

    // list
    const days = [7, 30, 60, 90].includes(Number(body.days)) ? Number(body.days) : 30;
    const key = `${id}:${days}`;
    let hit = cache.get(key);
    if (!hit || now - hit.at > 5 * 60_000) {
      const { visitors, detail } = await umamiVisitors(id, b.domain, { startAt: now - days * 864e5, endAt: now });
      hit = { at: now, data: { detail, visitors: visitors.map((v) => ({ ...v, company: null, match: personMatch([]), net: null })) } };
      cache.set(key, hit);
    }
    const { settings } = await readSettings();
    const visitors = await identify(auth.sb, b.id, hit.data.visitors, settings);
    const ipinfo = Boolean(process.env.IPINFO_TOKEN?.trim());
    return Response.json({
      days,
      detail: hit.data.detail,
      visitors,
      settings,
      websiteId: id,
      vendor: { ready: ipinfo, companyData: ipinfo && process.env.IPINFO_COMPANY?.trim() === "1" },
    });
  } catch (e) {
    return errorResponse(e, "api/visitors");
  }
}

/** Adds each visitor's company and person, from evidence and networks, by the rules in src/lib/visitorId.ts. */
async function identify(
  sb: Parameters<typeof loadIdentity>[0],
  brandId: string,
  visitors: IdentifiedVisitor[],
  settings: ReturnType<typeof settingsOf>,
): Promise<IdentifiedVisitor[]> {
  if (!visitors.length) return visitors;
  const data = await loadIdentity(sb, brandId, visitors.map((v) => v.id));
  const netOf = new Map(data.sessions.map((s) => [s.session_id, s.net]));
  const networks = new Map<string, Network>(data.networks.map((n) => [n.net, n]));
  const names = new Map<string, string>();
  for (const n of data.networks) if (n.domain && n.name) names.set(n.domain, n.name);
  const evidence = new Map<string, Evidence[]>();
  for (const e of data.evidence) evidence.set(e.sessionId, [...(evidence.get(e.sessionId) ?? []), e]);
  const learned = settings.companies ? learnedNetworks(data.known) : new Map<string, string>();
  return visitors.map((v) => {
    const net = netOf.get(v.id) ?? null;
    const match = personMatch(evidence.get(v.id) ?? []);
    const network = settings.companies && net ? (networks.get(net) ?? null) : null;
    return { ...v, net, match, company: companyOf({ match, network, learned, blocked: settings.blocked, names }) };
  });
}
