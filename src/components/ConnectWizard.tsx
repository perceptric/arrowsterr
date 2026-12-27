"use client";

import { track } from "@/lib/analytics";
import { useEffect, useState } from "react";
import { CmsLogo } from "./CmsLogo";
import { CMS_GUIDE } from "@/lib/cmsGuide";
import { CMS, NO_BLOG, type CmsConnection, type CmsKind } from "@/lib/cmsTypes";
import { authorizeUrl, siteAddress, WP_ANSWER_KEY, type WpAnswer } from "@/lib/wpAuthorize";
import type { RunAuth } from "@/lib/runner";
import { errorText, httpError } from "@/lib/errors";
import { useShownBrand } from "@/lib/shownBrand";
import { Button, buttonClass, ErrorNote, Field, Input } from "./ui";
import { Choice, Wizard } from "./Wizard";
import { iconMark, LinkPicture } from "./WizardPictures";

async function call<T>(auth: RunAuth, body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/cms", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.token()}` },
    body: JSON.stringify({ openBrand: auth.brandId, ...body, workspaceId: auth.workspaceId }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw httpError(res.status, out);
  return out as T;
}

/** Sites that connect with a sign-in window when the server has their app's keys (cmsTokens.ts, webflowAuth.ts). */
type SignIn = "webflow" | "shopify" | "hubspot";
const SIGN_IN: Record<SignIn, { name: string; blurb: string; action: string; manual: string }> = {
  webflow: { name: "Webflow", blurb: "Sign in with Webflow and pick your site. Arrowsterr finds your blog collection and its fields on its own.", action: "Sign in with Webflow", manual: "Use a site token" },
  shopify: { name: "Shopify", blurb: "Type your store address, then approve Arrowsterr in Shopify. Articles go to your store's blog.", action: "Connect with Shopify", manual: "Use an Admin API token" },
  hubspot: { name: "HubSpot", blurb: "Sign in with HubSpot and pick your account. Articles go to its blog.", action: "Sign in with HubSpot", manual: "Use a private app token" },
};
const isSignIn = (k: string): k is SignIn => k in SIGN_IN;
const FORM = "aw-connect-site";
/** A field's example, with the brand's own site in place of a stand-in. */
const own = (example: string, domain: string) => (domain ? example.replace(/example\.com|yoursite\.com/, domain).replace(/your-store(?=\.)|example(?=\.ghost)/, domain.split(".")[0]) : example);

/**
 * Connect a CMS step by step, from Zippie's chat or the Library: pick the platform, follow the numbered steps with a
 * button that opens the right admin screen, paste the keys, and test. WordPress connects in one click instead: the
 * person approves Arrowsterr in a WordPress window (wpAuthorize.ts), then the guide checks for the connector plugin.
 */
export function ConnectWizard({
  auth,
  platform,
  brandId,
  onClose,
  onConnected,
}: {
  auth: RunAuth;
  platform?: CmsKind | null;
  /** The brand the site publishes for. Without it, the server picks the workspace's first brand. */
  brandId?: string;
  onClose: () => void;
  onConnected: (c: CmsConnection) => void;
}) {
  const [kind, pick] = useState<CmsKind | null>(platform ?? null);
  const [list, setList] = useState<CmsConnection[] | null>(null);
  const { domain } = useShownBrand();
  // The brand's own site is nearly always the one to connect, so it starts filled in.
  const [form, setForm] = useState<Record<string, string>>(domain ? { siteUrl: domain } : {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ c: CmsConnection; check: string } | null>(null);
  const [manual, setManual] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [oauth, setOauth] = useState<{ webflow?: boolean; shopify?: boolean; hubspot?: boolean }>({});
  const [signing, setSigning] = useState<SignIn | null>(null);
  const [plugin, setPlugin] = useState<{ checking: boolean; found: { version: string; current: boolean } | null; looked: boolean }>({ checking: false, found: null, looked: false });

  useEffect(() => {
    let live = true;
    call<{ connections: CmsConnection[]; oauth?: { webflow?: boolean; shopify?: boolean; hubspot?: boolean } }>(auth, { action: "list", brandId })
      .then((r) => {
        if (!live) return;
        setList(r.connections);
        setOauth(r.oauth ?? {});
      })
      .catch(() => live && setList([]));
    return () => {
      live = false;
    };
  }, [auth, brandId]);

  const spec = CMS.find((c) => c.id === kind);
  const guide = kind ? CMS_GUIDE[kind] : null;
  const link = guide?.open(form) ?? null;
  const missing = spec ? spec.fields.filter((f) => !f.optional && !(form[f.id] ?? "").trim()) : [];

  async function connect(e: React.FormEvent | null, given?: Record<string, string>) {
    e?.preventDefault();
    if (!spec) return;
    setBusy(true);
    setError("");
    try {
      const { name, ...config } = given ?? form;
      const r = await call<{ connection: CmsConnection; check: string }>(auth, { action: "connect", kind: spec.id, name: name?.trim() || spec.label, config, brandId });
      setDone({ c: r.connection, check: r.check });
      track("cms_connected", { kind: spec.id, one_click: Boolean(given) });
      onConnected(r.connection);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  // WordPress's answer comes back from its window by message, or through storage when that window lost its opener.
  useEffect(() => {
    if (!waiting) return;
    const take = (a: WpAnswer) => {
      setWaiting(false);
      if (!a.ok) return setError(a.error);
      void connect(null, { name: form.name ?? "", siteUrl: a.siteUrl, username: a.username, appPassword: a.appPassword });
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.awWordPress) take(e.data.awWordPress as WpAnswer);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key !== WP_ANSWER_KEY || !e.newValue) return;
      try {
        localStorage.removeItem(WP_ANSWER_KEY);
        take(JSON.parse(e.newValue) as WpAnswer);
      } catch {
        setWaiting(false);
      }
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("storage", onStorage);
    };
    // connect reads the latest form; the listeners only need to change when waiting does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  function approveInWordPress(e: React.FormEvent) {
    e.preventDefault();
    const site = siteAddress(form.siteUrl ?? "");
    if (!site) return setError(`Type your site address, like ${domain || "example.com"}.`);
    setError("");
    const w = window.open(authorizeUrl(site, window.location.origin), "arrowsterr-wordpress", "width=760,height=780");
    if (!w) return setError("Your browser blocked the WordPress window. Allow pop-ups for this site, or use an application password.");
    setWaiting(true);
  }

  // The sign-in window's answer (api/cms/<kind>/callback): the site is saved by then.
  useEffect(() => {
    if (!signing) return;
    const kind = signing;
    const onMessage = async (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== `arrowsterr:${kind}`) return;
      setSigning(null);
      if (!e.data.ok) return setError(String(e.data.reason ?? `Could not connect ${SIGN_IN[kind].name}.`));
      try {
        const r = await call<{ connections: CmsConnection[] }>(auth, { action: "list", brandId });
        setList(r.connections);
        const c = [...r.connections].reverse().find((x) => x.kind === kind);
        if (!c) return setError(`${SIGN_IN[kind].name} connected, but the site didn't show up. Reload, then look in Content plan → Publishing sites.`);
        setDone({ c, check: String(e.data.check ?? "Connected") });
        track("cms_connected", { kind, one_click: true });
        onConnected(c);
      } catch (err) {
        setError(errorText(err));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [signing, auth, brandId, onConnected]);

  async function signIn(kind: SignIn) {
    setError("");
    if (kind === "shopify" && !(form.shop ?? "").trim()) return setError(`Type your store address, like ${own("your-store.myshopify.com", domain)}.`);
    // Open the window first, inside the click, so the browser doesn't block it; then send it to the sign-in.
    const w = window.open("about:blank", `arrowsterr-${kind}`, "width=760,height=820");
    if (!w) return setError(`Your browser blocked the ${SIGN_IN[kind].name} window. Allow pop-ups for this site, or paste the keys.`);
    try {
      const r = await call<{ url: string }>(auth, { action: "oauth_start", kind, brandId, shop: form.shop ?? "" });
      w.location.href = r.url;
      setSigning(kind);
    } catch (err) {
      w.close();
      setError(errorText(err));
    }
  }

  async function checkPlugin(id: string) {
    setPlugin((p) => ({ ...p, checking: true }));
    try {
      const r = await call<{ plugin: { version: string; current: boolean } | null }>(auth, { action: "wp_plugin", connectionId: id });
      setPlugin({ checking: false, found: r.plugin, looked: true });
    } catch {
      setPlugin({ checking: false, found: null, looked: true });
    }
  }

  function setKind(k: CmsKind | null) {
    pick(k);
    setManual(false);
    setError("");
    // A Ghost site sits on its own address, so only WordPress keeps the brand's site filled in.
    setForm(k === "wordpress" && domain ? { siteUrl: domain } : {});
  }

  const name = spec?.label ?? "";
  const typed = (form.siteUrl ?? form.shop ?? form.baseUrl ?? form.url ?? "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const picture = done ? (
    <LinkPicture to={{ icon: <CmsLogo kind={done.c.kind} size={32} />, name: done.c.name, line: "Connected" }} state="on" />
  ) : spec ? (
    <LinkPicture to={{ icon: <CmsLogo kind={spec.id} size={32} />, name, line: typed || "Your website" }} />
  ) : (
    <LinkPicture to={{ icon: iconMark("globe"), name: "Your website", line: "" }} />
  );
  // Picking the platform is a step only when it wasn't picked before this opened.
  const steps = platform ? { step: done ? 2 : 1, of: 2 } : { step: done ? 3 : spec ? 2 : 1, of: 3 };
  const page = { icon: "globe", name: "Connect your website", about: spec ? name : undefined, stage: picture, onClose, ...steps };
  const back = platform ? undefined : () => setKind(null);

  if (done) {
    return (
      <Wizard
        {...page}
        title={`${done.c.name} is connected`}
        sub={done.check === NO_BLOG ? "Zippie can work on your products now. To publish articles too, add a blog in Shopify under Online Store, then Blog posts." : `Arrowsterr can now publish to it. ${done.check}.`}
        footer={
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        }
      >
        {done.c.kind === "wordpress" ? (
          <ol className="zp-wiz-steps">
            <li>
              <span className="text-ink">Download the Arrowsterr Connector plugin.</span>
              <a href="/downloads/arrowsterr-connector.zip" download className={`${buttonClass("secondary", "sm")} mt-2 self-start`}>
                Download the plugin
              </a>
            </li>
            <li>
              <span>In WordPress, open Plugins, then Add New, then Upload Plugin. Pick the file and click Activate.</span>
              <a href={`${siteAddress(form.siteUrl ?? "") || done.c.name}/wp-admin/plugin-install.php?tab=upload`} target="_blank" rel="noopener noreferrer" className={`${buttonClass("secondary", "sm")} mt-2 self-start`}>
                Open WordPress plugins ↗
              </a>
            </li>
            <li>
              <span>It carries interactive modules, SEO titles, meta descriptions and schema to your posts. It works with Yoast SEO and Rank Math.</span>
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" disabled={plugin.checking} onClick={() => void checkPlugin(done.c.id)}>
                  {plugin.checking ? "Checking..." : "Check plugin"}
                </Button>
                {plugin.looked ? (
                  plugin.found ? (
                    <span className={`aw-tag ${plugin.found.current ? "aw-tag--pos" : "aw-tag--warn"}`}>{plugin.found.current ? `Plugin on, version ${plugin.found.version}` : `Version ${plugin.found.version}: update it`}</span>
                  ) : (
                    <span className="aw-tag aw-tag--neg">Not found yet</span>
                  )
                ) : null}
              </span>
            </li>
          </ol>
        ) : null}
      </Wizard>
    );
  }
  if (!spec || !guide) {
    return (
      <Wizard {...page} title="Where is your website built?" sub="Articles go straight to it once it's connected." size="lg">
        <div className="grid gap-2.5 sm:grid-cols-2">
          {CMS.map((c) => (
            <Choice key={c.id} icon={<CmsLogo kind={c.id} size={40} />} title={c.label} sub={list?.some((x) => x.kind === c.id) ? "Connected" : undefined} onPick={() => setKind(c.id)} />
          ))}
        </div>
      </Wizard>
    );
  }
  if (spec.id === "wordpress" && !manual) {
    return (
      <Wizard
        {...page}
        onBack={back}
        title="Connect WordPress"
        sub="Approve Arrowsterr in WordPress. It takes one click, and you can remove it any time under Users, then Profile in WordPress."
        footer={
          <>
            <Button type="submit" form={FORM} variant="primary" disabled={busy || !(form.siteUrl ?? "").trim()}>
              {busy ? "Connecting..." : waiting ? "Open WordPress again" : "Connect with WordPress"}
            </Button>
            <Button variant="ghost" onClick={() => setManual(true)}>
              Use an application password
            </Button>
          </>
        }
      >
        <form id={FORM} onSubmit={approveInWordPress} className="contents">
          <Field label="Site address" htmlFor="aw-site">
            <Input id="aw-site" autoFocus value={form.siteUrl ?? ""} onChange={(e) => setForm({ ...form, siteUrl: e.target.value })} placeholder={domain || "example.com"} />
          </Field>
        </form>
        <ol className="zp-wiz-steps">
          <li>Click Connect with WordPress. In the WordPress window, sign in if asked, then click Yes, I approve of this connection.</li>
          <li>Install the Arrowsterr Connector plugin on the next page, so interactive modules, SEO titles and schema come through.</li>
        </ol>
        {error ? <ErrorNote error={error} /> : null}
      </Wizard>
    );
  }
  if (isSignIn(spec.id) && oauth[spec.id] && !manual) {
    const at = SIGN_IN[spec.id];
    return (
      <Wizard
        {...page}
        onBack={back}
        title={`Connect ${at.name}`}
        sub={at.blurb}
        footer={
          <>
            <Button variant="primary" onClick={() => void signIn(spec.id as SignIn)}>
              {signing === spec.id ? `Open ${at.name} again` : at.action}
            </Button>
            <Button variant="ghost" onClick={() => setManual(true)}>
              {at.manual}
            </Button>
          </>
        }
      >
        {spec.id === "shopify" ? (
          <Field label="Store address" htmlFor="aw-shop">
            <Input id="aw-shop" autoFocus value={form.shop ?? ""} onChange={(e) => setForm({ ...form, shop: e.target.value })} placeholder={own("your-store.myshopify.com", domain)} />
          </Field>
        ) : null}
        {error ? <ErrorNote error={error} /> : null}
      </Wizard>
    );
  }
  return (
    <Wizard
      {...page}
      onBack={manual ? () => setManual(false) : back}
      title={`Connect ${name}`}
      sub={guide.blurb}
      footer={
        <Button type="submit" form={FORM} variant="primary" disabled={busy || missing.length > 0}>
          {busy ? "Testing..." : "Test and connect"}
        </Button>
      }
    >
      <ol className="zp-wiz-steps">
        {guide.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <form id={FORM} onSubmit={connect} className="flex flex-col gap-4">
        {spec.fields.map((f, i) => (
          <Field key={f.id} label={`${f.label}${f.optional ? " (optional)" : ""}`} htmlFor={`aw-cms-${f.id}`}>
            <Input id={`aw-cms-${f.id}`} type={f.secret ? "password" : "text"} autoComplete="off" autoFocus={i === 0} value={form[f.id] ?? ""} onChange={(e) => setForm({ ...form, [f.id]: e.target.value })} placeholder={own(f.placeholder, domain)} />
            {i === 0 && link ? (
              <a href={link.href} target="_blank" rel="noopener noreferrer" className={`${buttonClass("secondary", "sm")} mt-1 self-start`}>
                {link.label} ↗
              </a>
            ) : null}
          </Field>
        ))}
      </form>
      {error ? <ErrorNote error={error} /> : null}
    </Wizard>
  );
}
