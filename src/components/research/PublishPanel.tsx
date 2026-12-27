"use client";

import { track } from "@/lib/analytics";
import { DateField, Dropdown } from "../Pickers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { articleSchema } from "@/lib/articleSchema";
import { CMS, type CmsConnection, type Published } from "@/lib/cmsTypes";
import { getDocMeta } from "@/lib/db";
import type { RunAuth } from "@/lib/runner";
import type { DocPublishMeta } from "@/lib/writerAgent";
import { ConnectWizard } from "../ConnectWizard";
import { CmsLogo } from "../CmsLogo";
import { peek, putStash } from "@/lib/stash";
import { Button, buttonClass, ErrorNote, Field, Thinking } from "../ui";
import { Choice, Wizard } from "../Wizard";
import { BrowserPicture } from "../WizardPictures";
import { useShownBrand } from "@/lib/shownBrand";
import { post } from "./shared";
import { errorText } from "@/lib/errors";

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
const pad = (n: number) => String(n).padStart(2, "0");
const TIMES = Array.from({ length: 48 }, (_, i) => `${pad(Math.floor(i / 2))}:${i % 2 ? "30" : "00"}`);
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

type Mode = "draft" | "publish" | "schedule";
/** A WordPress post this draft became, as the server last read it back (wpSyncServer.ts pubView). */
export type Publication = {
  id: string;
  connectionId: string;
  remoteId: string | null;
  url: string | null;
  status: "draft" | "pending" | "private" | "future" | "publish" | "trash" | "deleted" | null;
  modified: string | null;
  edited: boolean;
  mode: Mode | null;
  scheduledFor: string | null;
  options: { slug?: string; categoryId?: number | null; tags?: string[]; metaTitle?: string; metaDescription?: string; image?: string };
  error: string | null;
  pushedAt: string | null;
  syncedAt: string | null;
  syncError?: string;
};
type Defaults = { dueDate?: string | null; slug?: string; metaTitle?: string; metaDescription?: string };
type Site = { categories: { id: number; name: string }[]; plugin: { version: string; current: boolean } | null };

/** Read every WordPress post of a draft back from its site: status, address, last edit, or deleted. For the library and the panel. */
export const syncPublished = (auth: RunAuth, docId: string) => post<{ publications: Publication[]; setup?: string }>(auth, "/api/cms", { action: "sync", docId });

const STATE: Record<NonNullable<Publication["status"]>, { label: string; tone: string }> = {
  publish: { label: "Live", tone: "aw-tag--pos" },
  future: { label: "Scheduled", tone: "aw-tag--warn" },
  draft: { label: "Draft", tone: "aw-tag--muted" },
  pending: { label: "Pending review", tone: "aw-tag--muted" },
  private: { label: "Private", tone: "aw-tag--muted" },
  trash: { label: "In trash", tone: "aw-tag--neg" },
  deleted: { label: "Deleted in WordPress", tone: "aw-tag--neg" },
};

type Fields = { title: string; slug: string; metaTitle: string; description: string; image: string; tags: string };
/** What's kept while it's typed. A schema of null is the one made from the article, which most posts have. */
type Typed = Partial<Fields> & { schema?: string | null };

/** Send a draft to a connected CMS: where it goes and when, then its SEO details, then its address. WordPress posts stay in sync; other sites schedule with a cms_publish job. */
export function PublishPanel({ sb, auth, docId, brandId, title, html, onClose }: { sb: SupabaseClient; auth: RunAuth; docId: string; brandId?: string; title: string; html: () => string; onClose: () => void }) {
  const [conns, setConns] = useState<CmsConnection[] | null>(null);
  const [pubs, setPubs] = useState<Publication[]>([]);
  const [meta, setMeta] = useState<(DocPublishMeta & { published?: Published[] }) | null>(null);
  // What's typed here stays until it's sent, so leaving to check something doesn't lose it.
  const kept = `publish:${docId}`;
  const [f, setF] = useState<Fields>({ title, slug: slugify(title), metaTitle: "", description: "", image: "", tags: "" });
  const [ownSchema, setOwnSchema] = useState<string | null>(null);
  // The article can't change while this page covers it.
  const [body] = useState(html);
  const [to, setTo] = useState("");
  const [mode, setMode] = useState<Mode>("draft");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("09:00");
  const [category, setCategory] = useState("");
  const [siteFor, setSiteFor] = useState<{ id: string; site?: Site; error?: string } | null>(null);
  const [now] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [setup, setSetup] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [reload, setReload] = useState(0);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [done, setDone] = useState<Published | null>(null);
  const [step, setStep] = useState(1);
  const brand = useShownBrand();

  const sync = useCallback(async () => {
    setSyncing(true);
    try {
      const r = await syncPublished(auth, docId);
      if (r.setup) setSetup(r.setup);
      setPubs(r.publications);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSyncing(false);
    }
  }, [auth, docId]);

  useEffect(() => {
    let on = true;
    void reload; // a site connected from here loads the list again
    // Only the sites of the draft's own brand.
    Promise.all([
      post<{ connections: CmsConnection[]; publications: Publication[]; defaults: Defaults; setup?: string }>(auth, "/api/cms", { action: "publish_info", docId }).catch((e) => ({ connections: [] as CmsConnection[], publications: [] as Publication[], defaults: {}, setup: errorText(e) })),
      getDocMeta(sb, docId),
    ]).then(([c, m]) => {
      if (!on) return;
      setConns(c.connections);
      setPubs(c.publications);
      setSetup(c.setup ?? "");
      const first = c.connections[0]?.id ?? "";
      setTo(first);
      const pm = m as DocPublishMeta & { published?: Published[] };
      setMeta(pm);
      const d: Defaults = c.defaults ?? {};
      setF((x) => ({ ...x, title: pm.title || x.title, slug: pm.slug || d.slug || x.slug, metaTitle: pm.metaTitle || d.metaTitle || "", description: pm.description || d.metaDescription || "", image: pm.image ?? "", ...peek<Partial<Fields>>(kept) }));
      const typed = peek<Typed>(kept)?.schema;
      setOwnSchema(typed !== undefined ? typed : pm.schemaAuto ? null : pm.schema || null);
      if (d.dueDate) setDay(d.dueDate);
      applyPub(c.publications.find((p) => p.connectionId === first));
      applyRec(pm.published?.find((p) => p.connectionId === first && p.kind !== "wordpress"));
      // Read the posts back from WordPress, so an edit or delete there shows here.
      if (c.publications.some((p) => p.remoteId)) void sync();
    });
    return () => {
      on = false;
    };
    // applyPub reads what was typed from the stash, so it stays right without being listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth, sb, docId, sync, reload]);

  const conn = conns?.find((c) => c.id === to);
  const wp = conn?.kind === "wordpress";
  const pub = pubs.find((p) => p.connectionId === to) ?? null;
  const before = meta?.published?.find((p) => p.connectionId === to);
  const gone = pub?.status === "deleted" || pub?.status === "trash";

  // The WordPress site's categories and plugin.
  useEffect(() => {
    if (!wp || !to) return;
    let on = true;
    post<Site>(auth, "/api/cms", { action: "wp_site", docId, connectionId: to })
      .then((s) => on && setSiteFor({ id: to, site: s }))
      .catch((e) => on && setSiteFor({ id: to, error: errorText(e) }));
    return () => {
      on = false;
    };
  }, [auth, docId, to, wp]);
  const site = siteFor?.id === to ? (siteFor.site ?? null) : null;
  const siteError = siteFor?.id === to ? (siteFor.error ?? "") : "";

  /** Start from what a site's post had last time: its options, and its schedule or live state. */
  function applyPub(p: Publication | undefined) {
    setCategory(p?.options?.categoryId ? String(p.options.categoryId) : "");
    if (!p) return;
    const o = p.options ?? {};
    setF((x) => ({ ...x, slug: o.slug || x.slug, metaTitle: o.metaTitle || x.metaTitle, description: o.metaDescription || x.description, image: o.image || x.image, tags: o.tags?.length ? o.tags.join(", ") : x.tags, ...peek<Partial<Fields>>(kept) }));
    if (p.status === "future" && p.scheduledFor) {
      const d = new Date(p.scheduledFor);
      setMode("schedule");
      setDay(localDay(d));
      setTime(`${pad(d.getHours())}:${d.getMinutes() < 30 ? "00" : "30"}`);
    } else if (p.status === "publish") setMode("publish");
  }
  /** The same for Webflow, Framer and the rest: their schedule, or live. */
  function applyRec(r: Published | undefined) {
    if (!r) return;
    if (r.live) setMode("publish");
    else if (r.scheduledFor) {
      const d = new Date(r.scheduledFor);
      setMode("schedule");
      setDay(localDay(d));
      setTime(`${pad(d.getHours())}:${d.getMinutes() < 30 ? "00" : "30"}`);
    }
  }
  function pickSite(id: string) {
    setTo(id);
    setMode("draft");
    applyPub(pubs.find((p) => p.connectionId === id));
    applyRec(meta?.published?.find((p) => p.connectionId === id && p.kind !== "wordpress"));
  }

  const scheduleAt = useMemo(() => (day ? new Date(`${day}T${time}:00`).toISOString() : ""), [day, time]);
  const [hasModules] = useState(() => /data-aw-module=|data-embed=/.test(body));

  // The page it updates, when it's live already. A post that was deleted there goes out as a new one.
  const livePage = gone ? null : pub?.status === "publish" ? pub : before?.live ? before : null;
  const goesLive = mode === "schedule" ? scheduleAt : mode === "publish" ? new Date(now).toISOString() : "";
  const schema =
    ownSchema ??
    articleSchema({ title: f.title, description: f.description, image: f.image, html: body, brand, at: goesLive || null, ...(livePage ? { url: livePage.url, was: meta?.schema ?? null } : {}) });

  async function publish() {
    setBusy(true);
    setError("");
    setWarnings([]);
    setDone(null);
    try {
      const r = await post<{ published: Published; publication?: Publication; warnings?: string[] }>(auth, "/api/cms", {
        action: "publish",
        docId,
        connectionId: to,
        live: mode === "publish",
        mode,
        scheduleAt: mode === "schedule" ? scheduleAt : null,
        categoryId: category ? Number(category) : null,
        tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean),
        asNew: gone,
        title: f.title,
        slug: f.slug,
        metaTitle: f.metaTitle,
        description: f.description,
        image: f.image,
        schema,
        schemaAuto: ownSchema === null,
        html: body,
      });
      setDone(r.published);
      putStash(kept, {});
      setWarnings(r.warnings ?? []);
      track("article_published", { mode, kind: conns?.find((c) => c.id === to)?.kind ?? "" });
      const p = r.publication;
      if (p) setPubs((l) => [...l.filter((x) => x.connectionId !== to), p]);
      setMeta((m) => ({ ...(m ?? {}), published: [...(m?.published ?? []).filter((x) => x.connectionId !== to), r.published] }));
    } catch (e) {
      setError(errorText(e));
      if (wp) void sync();
    } finally {
      setBusy(false);
    }
  }

  const type = (id: keyof Fields, value: string) => {
    setF({ ...f, [id]: value });
    putStash(kept, { ...peek<Typed>(kept), [id]: value });
  };
  const typeSchema = (value: string | null) => {
    setOwnSchema(value);
    putStash(kept, { ...peek<Typed>(kept), schema: value });
  };
  const field = (id: keyof Fields, label: string, hint: string, area = false) => (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between">
        <span className="aw-label">{label}</span>
        <span className="text-tiny text-muted">{hint}</span>
      </span>
      {area ? (
        <textarea value={f[id]} onChange={(e) => type(id, e.target.value)} rows={3} className="aw-textarea text-ui" />
      ) : (
        <input value={f[id]} onChange={(e) => type(id, e.target.value)} className="aw-input py-2 text-lead" />
      )}
    </label>
  );

  // A live post on Webflow, Framer and the rest can only be updated live: a draft would take it off the site.
  const liveElsewhere = !wp && Boolean(before?.live);
  const modes: { id: Mode; label: string }[] = liveElsewhere
    ? [{ id: "publish", label: "Live" }]
    : [
        { id: "draft", label: "Draft" },
        { id: "publish", label: "Publish now" },
        { id: "schedule", label: "Schedule" },
      ];
  const late = mode === "schedule" && scheduleAt && Date.parse(scheduleAt) < now;
  const live = pub?.status === "publish" || Boolean(before?.live);
  const action = gone
    ? "Publish as new post"
    : pub?.remoteId || before
      ? mode === "schedule"
        ? `Schedule on ${conn?.name}`
        : mode === "publish" && !live
          ? `Publish to ${conn?.name}`
          : `Update on ${conn?.name}`
      : mode === "schedule"
        ? `Schedule on ${conn?.name}`
        : mode === "draft"
          ? `Save draft to ${conn?.name}`
          : `Publish to ${conn?.name}`;
  const state = pub?.status ? STATE[pub.status] : null;
  const sent = Boolean(pub?.remoteId || before);
  // A connection is mostly named by its site's address; the brand's own site stands in for one that isn't.
  const host = conn && /^\S+\.[a-z]{2,}$/i.test(conn.name) ? conn.name : brand.domain;
  const link = done?.url || (gone ? "" : pub?.url || before?.url || "");
  const address = (link || (host ? `${host}/${f.slug}` : "")).replace(/^https?:\/\//, "").replace(/\/$/, "");
  const page = {
    icon: "send",
    name: "Publish",
    about: title,
    onClose,
    stage: <BrowserPicture url={address} title={f.title} lead={f.description || undefined} image={f.image || undefined} shows="post" live={done ? done.live : pub?.status === "publish" || liveElsewhere} />,
  };
  const publishButton = (first: boolean) => (
    <Button variant={first ? "primary" : "ghost"} disabled={busy || !to || !f.title.trim() || (mode === "schedule" && !day)} onClick={publish}>
      {busy ? "Publishing..." : action}
    </Button>
  );

  if (!conns || !meta) {
    return (
      <Wizard {...page} title="Where should it go?">
        <Thinking text="Getting your publishing sites..." />
      </Wizard>
    );
  }
  if (!conns.length) {
    return (
      <>
        <Wizard
          {...page}
          title="Connect a site first"
          sub="Drafts publish to this brand's own sites. It takes a minute, and you only do it once."
          footer={
            <Button variant="primary" onClick={() => setConnecting(true)}>
              Connect a site
            </Button>
          }
        >
          {setup ? <div className="aw-callout">{setup}</div> : null}
          {error ? <ErrorNote error={error} /> : null}
        </Wizard>
        {connecting ? (
          <ConnectWizard
            auth={auth}
            brandId={brandId}
            onClose={() => setConnecting(false)}
            onConnected={() => {
              setConns(null);
              setReload((n) => n + 1);
            }}
          />
        ) : null}
      </>
    );
  }
  if (done) {
    return (
      <Wizard
        {...page}
        step={3}
        of={3}
        title={done.status === "future" || done.scheduledFor ? "It's scheduled" : done.live ? "It's live" : "It's saved as a draft"}
        sub={`${done.scheduledFor ? `${conn?.name} publishes it on ${when(done.scheduledFor)}.` : `It's on ${conn?.name}.`}`}
        footer={
          <>
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
            {done.url ? (
              <a href={done.url} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost")}>
                Open it ↗
              </a>
            ) : null}
          </>
        }
      >
        {done.url ? <p className="text-lead wrap-anywhere text-muted">{done.url}</p> : null}
        {warnings.map((w) => (
          <ErrorNote key={w} error={w} />
        ))}
      </Wizard>
    );
  }
  if (step === 1) {
    return (
      <Wizard
        {...page}
        step={1}
        of={3}
        title="Where should it go?"
        footer={
          <>
            <Button variant="primary" disabled={!to || (mode === "schedule" && !day)} onClick={() => setStep(2)}>
              Continue
            </Button>
            {sent && !gone ? publishButton(false) : null}
          </>
        }
      >
        {setup ? <div className="aw-callout">{setup}</div> : null}
        <div role="radiogroup" aria-label="Publish to" className="flex flex-col gap-2.5">
          {conns.map((c) => (
            <Choice key={c.id} on={c.id === to} onPick={() => pickSite(c.id)} icon={<CmsLogo kind={c.kind} size={32} />} title={c.name} sub={CMS.find((x) => x.id === c.kind)?.label} />
          ))}
        </div>

        {wp && pub?.remoteId ? (
          <div className="flex flex-col gap-2 border-y border-rule-faint py-3">
            <span className="flex flex-wrap items-center gap-2">
              {state ? <span className={`aw-tag ${state.tone}`}>{state.label}</span> : null}
              {pub.status === "future" && pub.scheduledFor ? <span className="text-ui text-ink">{when(pub.scheduledFor)}</span> : null}
              {pub.edited && !gone ? <span className="aw-tag aw-tag--warn">Edited in WordPress</span> : null}
              <Button variant="secondary" size="sm" className="ml-auto" disabled={syncing} onClick={() => void sync()}>
                {syncing ? "Syncing..." : "Sync"}
              </Button>
            </span>
            {pub.url && !gone ? (
              <a href={pub.url} target="_blank" rel="noopener noreferrer" className="text-ui wrap-anywhere">
                {pub.url}
              </a>
            ) : null}
            {pub.syncedAt ? <span className="text-note text-muted">Synced {when(pub.syncedAt)}</span> : null}
            {pub.syncError ? <ErrorNote error={pub.syncError} /> : null}
          </div>
        ) : null}
        {!wp && before ? (
          <div className="flex flex-col gap-2 border-y border-rule-faint py-3">
            <span className="flex flex-wrap items-center gap-2">
              {before.live ? (
                <span className="aw-tag aw-tag--pos">Live</span>
              ) : before.scheduledFor ? (
                <>
                  <span className="aw-tag aw-tag--warn">Scheduled</span>
                  <span className="text-ui text-ink">{when(before.scheduledFor)}</span>
                </>
              ) : (
                <span className="aw-tag aw-tag--muted">Draft</span>
              )}
              <span className="text-note text-muted">Sent {when(before.at)}</span>
            </span>
            {before.url ? (
              <a href={before.url} target="_blank" rel="noopener noreferrer" className="text-ui wrap-anywhere">
                {before.url}
              </a>
            ) : null}
          </div>
        ) : null}

        <Field label="Publish as">
          <Dropdown label="Publish as" className="aw-dropdown--field w-full" value={mode} onChange={setMode} options={modes} />
        </Field>
        {mode === "schedule" ? (
          <div className="flex gap-2">
            <DateField label="Publish date" value={day} onChange={(v) => setDay(v ?? "")} className="aw-dropdown--field flex-1" clearable={false} />
            <Dropdown label="Publish time" value={time} onChange={setTime} className="aw-dropdown--field w-28" options={TIMES.map((t) => ({ id: t, label: t }))} />
          </div>
        ) : null}
        {late ? <ErrorNote error="That time has passed. It publishes now." /> : null}
        {error ? <ErrorNote error={error} /> : null}
      </Wizard>
    );
  }
  return (
    <Wizard {...page} step={2} of={3} onBack={() => setStep(1)} title="Check the details" sub="This is what readers see on your site and in search results." footer={publishButton(true)}>
      {field("title", "Title", `${f.title.length} characters`)}
      {field("slug", "Slug", "")}
      {wp ? field("metaTitle", "Meta title", `${f.metaTitle.length}/60`) : null}
      {field("description", "Meta description", `${f.description.length}/155`, true)}
      {field("image", "Featured image URL", "")}
      {wp ? (
        <>
          <Field label="Category">
            <Dropdown
              label="Category"
              value={category}
              onChange={setCategory}
              disabled={!site}
              placeholder={site ? "No category" : siteError ? "Unavailable" : "Loading..."}
              className="aw-dropdown--field w-full"
              options={[{ id: "", label: "No category" }, ...(site?.categories ?? []).map((c) => ({ id: String(c.id), label: c.name }))]}
            />
          </Field>
          {field("tags", "Tags", "Comma-separated")}
        </>
      ) : null}
      <Field label="Schema" hint={ownSchema === null ? "Made from your article" : undefined}>
        <textarea value={schema} onChange={(e) => typeSchema(e.target.value)} rows={5} className="aw-textarea text-ui" />
      </Field>
      {ownSchema === null ? null : (
        <Button variant="secondary" size="sm" className="self-start" onClick={() => typeSchema(null)}>
          Generate schema
        </Button>
      )}
      {siteError ? <ErrorNote error={siteError} /> : null}
      {wp && site && hasModules && !site.plugin?.current ? (
        <div className="aw-callout flex flex-col gap-2 text-ui">
          <span>{site.plugin ? `Arrowsterr Connector ${site.plugin.version} is out of date.` : "Arrowsterr Connector is not installed."} Modules publish at a fixed height without version 1.1.</span>
          <a href="/downloads/arrowsterr-connector.zip" download className={`${buttonClass("secondary", "sm")} self-start`}>
            Download the plugin
          </a>
        </div>
      ) : null}
      {error ? <ErrorNote error={error} /> : null}
    </Wizard>
  );
}
