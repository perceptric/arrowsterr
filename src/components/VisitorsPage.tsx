"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { RunAuth } from "@/lib/runner";
import type { View } from "@/lib/view";
import { errorText, httpError } from "@/lib/errors";
import { useStash } from "@/lib/stash";
import {
  buildAccounts,
  cameFrom,
  criteriaOf,
  duration,
  formName,
  isIntent,
  pageName,
  relatedVisits,
  storyOf,
  visitsFrom,
  type Account,
  type Milestone,
  type Stage,
  type Touch,
  type Visit,
} from "@/lib/visitorAccounts";
import { cleanDomain } from "@/lib/visits";
import { AiCrawlers } from "./AiCrawlers";
import { EmptyScreen } from "./Drawing";
import { Copy, PLATFORMS, snippetFor } from "./InstallGuide";
import { NavIcon } from "./NavIcon";
import { Sheet, type Col } from "./Sheet";
import { Button, buttonClass, Card, Chip, ErrorNote, favicon, Field, IconButton, Input, Prop, Seg, SidePanel, StatStrip, Tabs, Tag, Thinking, toast, type TagTone } from "./ui";

// Visibility › Visitors (docs/visitors.md): which companies visit the brand's site and what they read, the way
// Claritia's Visitors works. Before the tag is in, a setup wizard with one question per screen. After, two views:
// Accounts (every company's visits in one line, with a score out of 100 and a stage) and Visits (one visitor on one
// day). A person's name shows only when they filled in a form on the site themselves. Nothing moves until a click.

type Site = { domain: string; key: string; seen_at: string | null };
type Feed = { site: Site | null; domain: string; websiteId: string; visits: unknown[] };
type Call = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
type ViewKey = "accounts" | "visits";
type Show = "all" | "forms" | "companies" | "ai" | "unknown";
type StageShow = "all" | Stage;

const STAGE_TONE: Record<Stage, TagTone> = { "Ready to buy": "pos", Engaged: "brand", Aware: "muted" };
const SHOWS: [Show, string][] = [
  ["all", "All"],
  ["forms", "Filled a form"],
  ["companies", "With a company"],
  ["ai", "From AI"],
  ["unknown", "Unknown"],
];
const inShow = (s: Show, v: Visit) =>
  s === "forms" ? !!v.person : s === "companies" ? !!v.company : s === "ai" ? v.source === "AI" : s === "unknown" ? !v.company : true;

const regionName = (() => {
  try {
    const n = new Intl.DisplayNames(["en"], { type: "region" });
    return (c: string) => (c ? (n.of(c.toUpperCase()) ?? c) : "");
  } catch {
    return (c: string) => c;
  }
})();
const placeOf = (x: { city: string; country: string }) => [x.city, regionName(x.country)].filter(Boolean).join(", ");
const nameOf = (v: Visit) => v.person?.name ?? v.company?.name ?? (v.country ? `Unknown, ${regionName(v.country)}` : "Unknown");
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const DAY_MS = 86_400_000;
function dayLabel(ms: number, now: number) {
  const days = Math.floor(now / DAY_MS) - Math.floor(ms / DAY_MS);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}
function ago(ms: number) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
const sourceText = (x: { source: Visit["source"]; referrer: string }) => (x.source === "Direct" ? "Direct" : x.referrer || x.source);

export function VisitorsPage({ view, auth, canEdit }: { view: View; auth: RunAuth; canEdit: boolean }) {
  const { brand, days } = view;
  const [feed, setFeed] = useStash<Feed | null>(`visitors:${brand.id}`, null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);

  const call: Call = useCallback(
    async (body) => {
      const res = await fetch("/api/visitors", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.token()}` },
        body: JSON.stringify({ ...body, workspaceId: auth.workspaceId, brandId: brand.id }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw httpError(res.status, out);
      return out;
    },
    [auth, brand.id],
  );
  const load = useCallback(async () => {
    setBusy(true);
    try {
      setFeed((await call({ action: "feed" })) as unknown as Feed);
      setError("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }, [call, setFeed]);
  useEffect(() => {
    // Reading the brand's visits when the page opens is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!feed) return error ? <ErrorNote error={error} onRetry={() => void load()} /> : <Thinking text="Reading your visitors..." />;
  const live = !!feed.site?.seen_at || feed.visits.length > 0;

  if (!live || adding)
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="aw-h2">Visitors</h1>
          {adding ? (
            <Button variant="secondary" size="sm" onClick={() => setAdding(false)}>
              Go back to visits
            </Button>
          ) : null}
        </div>
        {error ? <ErrorNote error={error} /> : null}
        {canEdit ? (
          <Setup
            feed={feed}
            brandDomain={brand.domain}
            call={call}
            onSite={(site) => setFeed({ ...feed, site })}
            onLive={() => {
              setAdding(false);
              void load();
            }}
          />
        ) : (
          <Card>
            <EmptyScreen drawing="visitors" title="See which companies visit your site" fill={false}>
              An editor on your team can add the tag, then you&apos;ll see the companies that visit.
            </EmptyScreen>
          </Card>
        )}
        <AiCrawlers auth={auth} brand={brand} days={days} />
      </div>
    );

  return (
    <>
      <Visits
        visits={visitsFrom(feed.visits)}
        site={feed.site}
        busy={busy}
        error={error}
        canEdit={canEdit}
        onRefresh={() => void load()}
        onShowTag={() => setTagOpen(true)}
        onChangeSite={() => setAdding(true)}
      />
      <div className="mt-5">
        <AiCrawlers auth={auth} brand={brand} days={days} />
      </div>
      {tagOpen && feed.site ? <TagPanel feed={feed} site={feed.site} onClose={() => setTagOpen(false)} /> : null}
    </>
  );
}

// ─────────────── setup ───────────────

// One question per screen under a progress bar, with Back at the top: your site, what it's built with, how the tag
// goes in, then the tag (or the email to a developer), then a check that the tag is live.

type Screen = "site" | "built" | "how" | "copy" | "developer" | "live";
const PROGRESS: Record<Screen, number> = { site: 15, built: 35, how: 55, copy: 75, developer: 75, live: 95 };
const BACK: Record<Screen, Screen | null> = { site: null, built: "site", how: "built", copy: "how", developer: "how", live: "how" };

function Setup({ feed, brandDomain, call, onSite, onLive }: { feed: Feed; brandDomain: string; call: Call; onSite: (s: Site) => void; onLive: () => void }) {
  const [screen, setScreen] = useState<Screen>(feed.site ? "built" : "site");
  const [domain, setDomain] = useState(feed.site?.domain ?? brandDomain ?? "");
  const [platform, setPlatform] = useState("other");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const typed = cleanDomain(domain);
  const site = feed.site;
  const tag = site ? snippetFor(window.location.origin, feed.websiteId, site.domain, site.key) : "";
  const p = PLATFORMS.find((x) => x.id === platform) ?? PLATFORMS[PLATFORMS.length - 1];

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const go = (s: Screen) => {
    setErr("");
    setNote("");
    setScreen(s);
  };
  const back = BACK[screen];

  const saveSite = () =>
    run(async () => {
      const out = await call({ action: "site", domain: typed });
      onSite(out.site as Site);
      go("built");
    });
  const check = () =>
    run(async () => {
      const out = await call({ action: "check" });
      if (out.found) {
        toast(`The tag is live on ${site?.domain}`);
        onLive();
      } else setNote(typeof out.error === "string" ? out.error : `We didn't find the tag on ${site?.domain} yet. Publishing can take a few minutes, so try again shortly.`);
    });
  const sendMail = () =>
    run(async () => {
      const out = await call({ action: "developer", email });
      setSentTo(String(out.sent ?? email));
    });

  return (
    <Card>
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-6 py-4">
        <div className="flex items-center gap-3">
          {back ? (
            <IconButton label="Go back" onClick={() => go(back)}>
              ←
            </IconButton>
          ) : null}
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Setup" aria-valuenow={PROGRESS[screen]} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-brand transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${PROGRESS[screen]}%` }} />
          </div>
        </div>

        {screen === "site" ? (
          <Step title="What's your site?" sub="You'll see every company that visits it, the pages they read and who filled in your forms.">
            <Field label="Domain" htmlFor="visitors-domain">
              <span className="flex items-center gap-2">
                {typed ? <Logo domain={typed} size={20} /> : null}
                <Input id="visitors-domain" value={domain} placeholder="acme.com" onChange={(e) => setDomain(e.target.value)} onKeyDown={(e) => e.key === "Enter" && typed && void saveSite()} />
              </span>
            </Field>
            <span>
              <Button variant="primary" disabled={!typed || busy} onClick={() => void saveSite()}>
                Continue
              </Button>
            </span>
          </Step>
        ) : screen === "built" ? (
          <Step title={`What's ${site?.domain ?? "your site"} built with?`}>
            <div className="flex flex-wrap gap-2">
              {PLATFORMS.map((x) => (
                <Chip key={x.id} on={platform === x.id} onClick={() => setPlatform(x.id)}>
                  {x.label}
                </Chip>
              ))}
            </div>
            <span>
              <Button variant="primary" onClick={() => go("how")}>
                Continue
              </Button>
            </span>
          </Step>
        ) : screen === "how" ? (
          <Step title="How should the tag go in?">
            <Choice icon="code" title="Add it yourself" sub={`Copy one line into ${p.id === "other" ? "your site's header" : p.label}.`} onClick={() => go("copy")} />
            <Choice icon="send" title="Send it to your developer" sub="We'll email them the tag and where it goes." onClick={() => go("developer")} />
          </Step>
        ) : screen === "copy" ? (
          <Step title={`Add the tag to ${p.id === "other" ? "your site" : p.label}`}>
            <div className="flex flex-col gap-3 rounded-aw-lg bg-surface-2 p-4 sm:flex-row sm:items-center">
              <code className="min-w-0 flex-1 font-mono text-[12px] leading-relaxed [overflow-wrap:anywhere] text-ink">{tag}</code>
              <Copy text={tag} />
            </div>
            {feed.websiteId ? <p className="aw-small">Already have the Arrowsterr tag? Swap it for this one, so analytics and Visitors share one line.</p> : null}
            <ol className="flex flex-col gap-2.5">
              {p.steps.map((s, i) => (
                <li key={s} className="flex gap-3 text-[13px] text-body">
                  <span className="aw-num flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[12px] text-ink">{i + 1}</span>
                  <span className="pt-0.5">{s}</span>
                </li>
              ))}
            </ol>
            <span>
              <Button variant="primary" onClick={() => go("live")}>
                Continue
              </Button>
            </span>
          </Step>
        ) : screen === "developer" ? (
          <Step title="Who adds code to your site?">
            {sentTo ? (
              <p className="text-[13px] text-body">Sent to {sentTo}. Once they&apos;ve added it, check that it&apos;s live.</p>
            ) : (
              <Field label="Their email" htmlFor="visitors-dev">
                <Input id="visitors-dev" type="email" value={email} placeholder="dev@acme.com" onChange={(e) => setEmail(e.target.value)} />
              </Field>
            )}
            <span>
              {sentTo ? (
                <Button variant="primary" onClick={() => go("live")}>
                  Continue
                </Button>
              ) : (
                <Button variant="primary" disabled={!email.includes("@") || busy} onClick={() => void sendMail()}>
                  Send email
                </Button>
              )}
            </span>
          </Step>
        ) : (
          <Step title="Check the tag is live">
            <p className="flex items-center gap-2 text-[13px] text-body">
              <Beacon />
              {site?.domain}
            </p>
            <span className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={busy} onClick={() => void check()}>
                {busy ? "Checking..." : "Check now"}
              </Button>
              <a className={buttonClass("secondary")} href={`https://${site?.domain}`} target="_blank" rel="noreferrer">
                Open {site?.domain}
              </a>
            </span>
            {note ? <p className="text-[13px] text-muted">{note}</p> : null}
          </Step>
        )}
        {err ? (
          <p className="text-[13px] text-neg" role="alert">
            {err}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

function Step({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="aw-h3">{title}</h2>
        {sub ? <p className="text-[13px] text-muted">{sub}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Choice({ icon, title, sub, onClick }: { icon: string; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-3 rounded-aw-lg bg-paper p-4 text-left shadow-aw hover:bg-surface-2">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-aw bg-surface-2 text-ink">
        <NavIcon name={icon} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13px] font-medium text-ink">{title}</span>
        <span className="text-[12px] text-muted">{sub}</span>
      </span>
    </button>
  );
}

/** The green live dot. It holds still under reduced motion. */
function Beacon() {
  return (
    <span className="relative flex size-2" aria-hidden="true">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-pos opacity-60 motion-reduce:animate-none" />
      <span className="relative inline-flex size-2 rounded-full bg-pos" />
    </span>
  );
}

function TagPanel({ feed, site, onClose }: { feed: Feed; site: Site; onClose: () => void }) {
  const tag = snippetFor(window.location.origin, feed.websiteId, site.domain, site.key);
  return (
    <SidePanel title="Arrowsterr tag" kicker={site.domain} onClose={onClose} narrow>
      <div className="flex flex-col gap-3">
        <code className="rounded-aw-lg bg-surface-2 p-4 font-mono text-[12px] leading-relaxed [overflow-wrap:anywhere] text-ink">{tag}</code>
        <span>
          <Copy text={tag} />
        </span>
      </div>
    </SidePanel>
  );
}

// ─────────────── the visits ───────────────

function Visits({
  visits,
  site,
  busy,
  error,
  canEdit,
  onRefresh,
  onShowTag,
  onChangeSite,
}: {
  visits: Visit[];
  site: Site | null;
  busy: boolean;
  error: string;
  canEdit: boolean;
  onRefresh: () => void;
  onShowTag: () => void;
  onChangeSite: () => void;
}) {
  const [viewKey, setViewKey] = useState<ViewKey>("accounts");
  const [show, setShow] = useState<Show>("all");
  const [stage, setStage] = useState<StageShow>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [openDomain, setOpenDomain] = useState<string | null>(null);

  // Scores are worked out at the newest moment on screen, so they move only when a visit or a form fill lands.
  const accounts = useMemo(() => {
    const now = visits.reduce((m, v) => Math.max(m, v.last, v.person?.at ?? 0), 0);
    return now ? buildAccounts(visits, now) : [];
  }, [visits]);
  const open = visits.find((v) => v.id === openId) ?? null;
  const openAccount = accounts.find((a) => a.domain === openDomain) ?? null;
  const countStage = (s: Stage) => accounts.filter((a) => a.stage === s).length;
  const people = new Set(visits.filter((v) => v.person).map((v) => v.person!.email)).size;

  const head = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="flex flex-wrap items-center gap-3">
        <h1 className="aw-h2">Visitors</h1>
        {site ? (
          <span className="flex items-center gap-2 text-[12px] text-muted">
            <Beacon />
            {site.domain}
          </span>
        ) : null}
      </span>
      <span className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={busy} onClick={onRefresh}>
          {busy ? "Refreshing..." : "Refresh"}
        </Button>
        {canEdit ? (
          <>
            <Button variant="secondary" size="sm" onClick={onShowTag}>
              Show the tag
            </Button>
            <Button variant="ghost" size="sm" onClick={onChangeSite}>
              Change site
            </Button>
          </>
        ) : null}
      </span>
    </div>
  );

  if (!visits.length)
    return (
      <div className="flex flex-col gap-5">
        {head}
        <Card>
          <div className="flex flex-col items-center gap-2 py-16 text-center" role="status">
            <span className="flex items-center gap-2 text-[14px] font-medium text-ink">
              <Beacon />
              Listening for visits
            </span>
            <p className="text-[12px] text-muted">{site?.domain}</p>
          </div>
        </Card>
      </div>
    );

  const visitCols: Col<Visit>[] = [
    {
      id: "visitor",
      label: "Visitor",
      type: "text",
      value: nameOf,
      width: 280,
      cell: (v) => (
        <span className="flex min-w-0 items-center gap-2">
          <VisitorMark v={v} />
          <span className={`min-w-0 break-words ${v.company || v.person ? "text-ink" : "text-muted"}`}>{nameOf(v)}</span>
          {v.person ? <Tag tone="pos">Form</Tag> : null}
        </span>
      ),
    },
    { id: "company", label: "Company", type: "text", value: (v) => v.company?.name ?? "", cell: (v) => (v.person && v.company ? v.company.name : <span className="text-muted">{v.company?.domain ?? "–"}</span>) },
    { id: "pages", label: "Pages", type: "text", value: (v) => v.pages.map((p) => pageName(p.path)).join(", "), width: 320, cell: (v) => <PagePath paths={v.pages.map((p) => p.path)} /> },
    { id: "active", label: "Active", type: "number", value: (v) => v.active, cell: (v) => duration(v.active) },
    { id: "source", label: "Source", type: "list", value: (v) => v.source, cell: (v) => (v.source === "AI" ? <Tag tone="brand">{sourceText(v)}</Tag> : sourceText(v)) },
    { id: "place", label: "Place", type: "text", value: placeOf },
    { id: "when", label: "When", type: "date", value: (v) => new Date(v.last).toISOString(), cell: (v) => ago(v.last) },
  ];
  const accountCols: Col<Account>[] = [
    {
      id: "account",
      label: "Account",
      type: "text",
      value: (a) => a.name,
      width: 260,
      cell: (a) => (
        <span className="flex min-w-0 items-center gap-2">
          <Logo domain={a.domain} size={18} />
          <span className="min-w-0 break-words text-ink">{a.name}</span>
          <span className="text-[12px] text-muted">{a.domain}</span>
        </span>
      ),
    },
    {
      id: "score",
      label: "Score",
      type: "number",
      value: (a) => a.score,
      cell: (a) => (
        <span className="flex items-center justify-end gap-2">
          <span className="aw-num text-ink">{a.score}</span>
          <ScoreBar score={a.score} />
        </span>
      ),
    },
    { id: "stage", label: "Stage", type: "list", value: (a) => a.stage, options: ["Ready to buy", "Engaged", "Aware"], cell: (a) => <Tag tone={STAGE_TONE[a.stage]}>{a.stage}</Tag> },
    {
      id: "people",
      label: "People",
      type: "text",
      value: (a) => a.people.map((p) => p.name).join(", "),
      cell: (a) => (a.people.length ? a.people.map((p) => p.name).join(", ") : <span className="text-muted">{`${a.unnamed} unnamed`}</span>),
    },
    { id: "visits", label: "Visits", type: "number", value: (a) => a.visits },
    { id: "last", label: "Last seen", type: "date", value: (a) => new Date(a.lastSeen).toISOString(), cell: (a) => ago(a.lastSeen) },
  ];

  const visitRows = visits.filter((v) => inShow(show, v));
  const accountRows = accounts.filter((a) => stage === "all" || a.stage === stage);

  return (
    <div className="flex flex-col gap-5">
      {head}
      {error ? <ErrorNote error={error} /> : null}
      <StatStrip
        stats={[
          { label: "Accounts", value: accounts.length.toLocaleString("en-US") },
          { label: "Visits", value: visits.length.toLocaleString("en-US") },
          { label: "Known people", value: people.toLocaleString("en-US") },
          { label: "Ready to buy", value: countStage("Ready to buy").toLocaleString("en-US"), tone: "pos" },
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label="View"
          value={viewKey}
          onChange={setViewKey}
          options={[
            { id: "accounts", label: <Counted label="Accounts" n={accounts.length} /> },
            { id: "visits", label: <Counted label="Visits" n={visits.length} /> },
          ]}
        />
        {viewKey === "accounts" ? (
          <Seg
            label="Stage"
            value={stage}
            onChange={setStage}
            options={(["all", "Ready to buy", "Engaged", "Aware"] as StageShow[]).map((s) => ({ id: s, label: <Counted label={s === "all" ? "All" : s} n={s === "all" ? accounts.length : countStage(s)} /> }))}
          />
        ) : (
          <Seg label="Show" value={show} onChange={setShow} options={SHOWS.map(([id, label]) => ({ id, label: <Counted label={label} n={visits.filter((v) => inShow(id, v)).length} /> }))} />
        )}
      </div>
      <Card title="Last 30 days">
        {viewKey === "accounts" ? (
          accountRows.length ? (
            <Sheet id="visitors-accounts" label="Accounts" rows={accountRows} cols={accountCols} rowKey={(a) => a.domain} sort={{ key: "score", desc: true }} onOpen={(a) => setOpenDomain(a.domain)} />
          ) : (
            <p className="py-6 text-center text-[13px] text-muted">{accounts.length ? "No accounts at this stage." : "No companies yet. Visits from home and phone networks show under Visits."}</p>
          )
        ) : visitRows.length ? (
          <Sheet id="visitors-visits" label="Visits" rows={visitRows} cols={visitCols} rowKey={(v) => v.id} sort={{ key: "when", desc: true }} onOpen={(v) => setOpenId(v.id)} />
        ) : (
          <p className="py-6 text-center text-[13px] text-muted">None here yet.</p>
        )}
      </Card>
      {open ? (
        <VisitPanel
          key={open.id}
          v={open}
          visits={visits}
          account={accounts.find((a) => a.domain === open.company?.domain)}
          onOpen={setOpenId}
          onAccount={(d) => {
            setOpenId(null);
            setOpenDomain(d);
          }}
          onClose={() => setOpenId(null)}
        />
      ) : null}
      {openAccount ? (
        <AccountPanel
          key={openAccount.domain}
          a={openAccount}
          onVisit={(id) => {
            setOpenDomain(null);
            setOpenId(id);
          }}
          onClose={() => setOpenDomain(null)}
        />
      ) : null}
    </div>
  );
}

function Counted({ label, n }: { label: string; n: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {label}
      <span className="aw-num text-[12px] text-muted">{n}</span>
    </span>
  );
}

function Logo({ domain, size }: { domain: string; size: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={favicon(domain)} alt="" width={size} height={size} className="shrink-0 rounded-aw-xs" />;
}

function VisitorMark({ v }: { v: Visit }) {
  if (v.company) return <Logo domain={v.company.domain} size={18} />;
  return (
    <span className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted" aria-hidden="true">
      <NavIcon name={v.person ? "user" : "pin"} />
    </span>
  );
}

function ScoreBar({ score }: { score: number }) {
  return (
    <span className="inline-block h-1 w-12 shrink-0 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
      <span className="block h-full rounded-full bg-ink" style={{ width: `${score}%` }} />
    </span>
  );
}

/** Pages as names with arrows between; buying pages (pricing, demo, compare) in full ink with a target. */
function PagePath({ paths }: { paths: string[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[12px]" title={paths.map(pageName).join(", ")}>
      {paths.map((p, i) => (
        <span key={`${p}${i}`} className="inline-flex items-center gap-1">
          {i ? <span className="text-faint">›</span> : null}
          <span className={isIntent(p) ? "font-medium text-ink" : "text-muted"}>
            {isIntent(p) ? "◎ " : ""}
            {pageName(p)}
          </span>
        </span>
      ))}
    </span>
  );
}

// ─────────────── one visit ───────────────

function VisitPanel({ v, visits, account, onOpen, onAccount, onClose }: { v: Visit; visits: Visit[]; account?: Account; onOpen: (id: string) => void; onAccount: (domain: string) => void; onClose: () => void }) {
  const related = relatedVisits(v, visits);
  const now = visits.reduce((m, x) => Math.max(m, x.last), v.last);
  return (
    <SidePanel title={nameOf(v)} kicker={v.person ? (v.company?.name ?? "Visit") : "Visit"} onClose={onClose}>
      <div className="flex flex-col gap-8">
        {account ? <LeadScore a={account} onOpen={() => onAccount(account.domain)} /> : null}
        <p className="rounded-aw-lg bg-surface-2 p-5 text-[14px] leading-6 text-ink">{storyOf(v)}</p>
        <Section title="About">
          {v.person ? (
            <Prop name="Email" icon="send">
              {v.person.email}
            </Prop>
          ) : null}
          <Prop name="Company" icon="briefcase">
            {v.company ? (
              <a href={`https://${v.company.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 hover:underline">
                <Logo domain={v.company.domain} size={16} />
                {v.company.name}
              </a>
            ) : (
              <span className="text-muted">Not known</span>
            )}
          </Prop>
          {placeOf(v) ? (
            <Prop name="Place" icon="pin">
              {placeOf(v)}
            </Prop>
          ) : null}
          <Prop name="Source" icon="compass">
            {v.source === "Direct" ? "Came straight to the site" : cameFrom(v) || v.source}
          </Prop>
          <Prop name="Visited" icon="clock">
            {`${dayLabel(v.at, now)}, ${clock(v.at)}`}
          </Prop>
        </Section>
        <Section title="Pages" count={v.pages.length}>
          <PageTrail v={v} />
        </Section>
        {related.length ? (
          <Section title={v.company ? `Other visits from ${v.company.name}` : "Other visits"} count={related.length}>
            <ul className="flex flex-col">
              {related.map((x) => (
                <li key={x.id} className="border-b border-rule-faint last:border-0">
                  <button type="button" onClick={() => onOpen(x.id)} className="flex w-full items-start justify-between gap-4 py-3 text-left hover:bg-surface-2">
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="text-[13px] text-ink">
                        {x.person?.name ?? "Someone"}
                        <span className="ml-1.5 text-muted">{x.source === "Direct" ? "came directly" : `from ${cameFrom(x) || x.source}`}</span>
                      </span>
                      <PagePath paths={x.pages.slice(0, 4).map((p) => p.path)} />
                    </span>
                    <span className="aw-num shrink-0 text-[12px] text-muted">{dayLabel(x.at, now)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
    </SidePanel>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="aw-label flex items-center gap-2">
        {title}
        {count !== undefined ? <span className="aw-num text-faint">{count}</span> : null}
      </h3>
      {children}
    </section>
  );
}

type TrailStep = { kind: "page"; path: string; at: number; stay: number | null } | { kind: "form"; page: string; at: number };

/** The visit in order: each page with the time spent on it, and the form fill where it happened. */
function PageTrail({ v }: { v: Visit }) {
  const steps: TrailStep[] = v.pages.map((p, i) => {
    const next = v.pages[i + 1];
    return { kind: "page" as const, path: p.path, at: p.at, stay: next ? Math.max(0, Math.round((next.at - p.at) / 1000)) : null };
  });
  if (v.person) {
    const filled = v.person.at;
    const at = steps.findIndex((x) => x.at > filled);
    steps.splice(at < 0 ? steps.length : at, 0, { kind: "form", page: v.person.page, at: filled });
  }
  return (
    <ol className="flex flex-col">
      {steps.map((x, i) => (
        <li key={`${x.kind}${x.at}${i}`} className="flex items-start gap-3 border-b border-rule-faint py-2.5 last:border-0">
          <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ${x.kind === "form" ? "bg-brand text-white" : "bg-surface-2 text-muted"}`} aria-hidden="true">
            <NavIcon name={x.kind === "form" ? "note" : isIntent(x.path) ? "target" : "doc"} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            {x.kind === "form" ? (
              <span className="text-[13px] font-medium text-ink">Filled {formName(x.page)}</span>
            ) : (
              <>
                <span className={`text-[13px] text-ink ${isIntent(x.path) ? "font-medium" : ""}`}>{pageName(x.path)}</span>
                {x.path === "/" ? null : <span className="text-[12px] [overflow-wrap:anywhere] text-faint">{x.path}</span>}
              </>
            )}
          </span>
          <span className="aw-num flex shrink-0 flex-col items-end gap-0.5 text-[12px]">
            <span className="text-muted">{clock(x.at)}</span>
            {x.kind === "page" && x.stay !== null ? <span className="text-faint">{duration(x.stay)}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

// ─────────────── accounts ───────────────

/** A score out of 100 as a ring, with the number inside. */
function ScoreRing({ score, size = 96 }: { score: number; size?: number }) {
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} role="img" aria-label={`Score ${score} out of 100`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-surface-2" />
        {score > 0 ? <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(Math.min(100, score) / 100) * c} ${c}`} className="stroke-ink" /> : null}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="aw-num text-[26px] leading-none font-semibold text-ink">{score}</span>
        <span className="aw-num mt-1 text-[11px] text-faint">/100</span>
      </span>
    </span>
  );
}

const RULE_ICON: Record<string, string> = { demoForm: "calendar", form: "note", demo: "target", pricing: "dollar", people: "user", compare: "swap", return: "clock", ai: "spark", read: "doc" };

/** Lead scoring: the ring on top, then every rule with what it gave, so the number explains itself. */
function LeadScore({ a, onOpen, named = true }: { a: Account; onOpen?: () => void; named?: boolean }) {
  const diff = a.score - a.scoreWeekAgo;
  return (
    <Section title="Lead scoring">
      <div className="rounded-aw-lg shadow-aw">
        <div className="flex flex-wrap items-center gap-6 p-5">
          <ScoreRing score={a.score} />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
            {named ? (
              <span className="flex min-w-0 items-center gap-2">
                <Logo domain={a.domain} size={20} />
                <span className="text-[15px] font-semibold break-words text-ink">{a.name}</span>
              </span>
            ) : null}
            <span className="flex flex-wrap items-center gap-2">
              <Tag tone={STAGE_TONE[a.stage]}>{a.stage}</Tag>
              {diff ? (
                <span className="aw-num text-[12px] text-muted" title={`${a.scoreWeekAgo} a week ago`}>
                  {`${diff > 0 ? "↑" : "↓"} ${Math.abs(diff)} this week`}
                </span>
              ) : null}
            </span>
            {onOpen ? (
              <Button variant="ghost" size="sm" onClick={onOpen}>
                Open account
              </Button>
            ) : null}
          </div>
        </div>
        <ul className="flex flex-col border-t border-rule-faint px-5 py-1">
          {criteriaOf(a.reasons).map((r) => {
            const on = r.points > 0;
            return (
              <li key={r.rule} className="flex min-h-10 items-center gap-3 border-b border-rule-faint last:border-0">
                <span className={`flex size-6 shrink-0 items-center justify-center rounded-aw ${on ? "bg-surface-2 text-ink" : "text-faint"}`} aria-hidden="true">
                  <NavIcon name={RULE_ICON[r.rule]} />
                </span>
                <span className={`min-w-0 flex-1 text-[13px] ${on ? "text-ink" : "text-faint"}`}>
                  {r.label}
                  {r.count > 1 ? <span className="aw-num ml-2 text-muted">{`${r.count} times`}</span> : null}
                </span>
                <span className={`aw-num text-[13px] ${on ? "font-semibold text-ink" : "text-faint"}`}>{on ? `+${r.points}` : "0"}</span>
              </li>
            );
          })}
          {a.capped ? <li className="py-2 text-[12px] text-muted">Capped at 100</li> : null}
        </ul>
      </div>
    </Section>
  );
}

const touchText = (t: Touch) =>
  t.kind === "form" ? `Filled ${formName(t.page ?? "/")}` : t.source === "Direct" || !t.source ? "Visited directly" : `Visited from ${cameFrom({ source: t.source, referrer: t.referrer ?? "" }) || t.source}`;

type AccountTab = "overview" | "score" | "journey" | "people";

function AccountPanel({ a, onVisit, onClose }: { a: Account; onVisit: (id: string) => void; onClose: () => void }) {
  const [tab, setTab] = useState<AccountTab>("overview");
  const now = a.lastSeen;
  const channels = [...new Set(a.touches.filter((t) => t.kind === "visit").map((t) => sourceText({ source: t.source ?? "Direct", referrer: t.referrer ?? "" })))];
  const touch = (t: Touch | null) => (t ? `${touchText(t)}, ${dayLabel(t.at, now)}` : <span className="text-muted">Not a lead yet</span>);
  return (
    <SidePanel title={a.name} kicker={[a.domain, placeOf(a)].filter(Boolean).join(", ")} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <span className="flex items-center gap-2">
          <Logo domain={a.domain} size={20} />
          <Tag tone={STAGE_TONE[a.stage]}>{a.stage}</Tag>
        </span>
        <Tabs
          label="Account"
          value={tab}
          onChange={setTab}
          options={[
            { id: "overview", label: "Overview" },
            { id: "score", label: "Score" },
            { id: "journey", label: <Counted label="Journey" n={a.touches.length} /> },
            { id: "people", label: <Counted label="People" n={a.people.length} /> },
          ]}
        />
        {tab === "overview" ? (
          <div className="flex flex-col">
            <Prop name="Score" icon="gauge">
              <span className="aw-num font-medium">{a.score}</span>
            </Prop>
            <Prop name="People" icon="user">
              {a.people.length ? a.people.map((p) => p.name).join(", ") : <span className="text-muted">No names yet</span>}
            </Prop>
            <Prop name="Visits" icon="eye">
              <span>
                {a.visits}
                {a.unnamed ? <span className="text-muted">{a.unnamed === a.visits ? ", all unnamed" : `, ${a.unnamed} unnamed`}</span> : null}
              </span>
            </Prop>
            <Prop name="First touch" icon="compass">
              {touch(a.firstTouch)}
            </Prop>
            <Prop name="Lead from" icon="note">
              {touch(a.leadFrom)}
            </Prop>
            <Prop name="Channels" icon="chain">
              {channels.join(", ")}
            </Prop>
            <Prop name="Last seen" icon="clock">
              {ago(a.lastSeen)}
            </Prop>
          </div>
        ) : tab === "score" ? (
          <LeadScore a={a} named={false} />
        ) : tab === "journey" ? (
          <Journey a={a} onVisit={onVisit} />
        ) : (
          <People a={a} />
        )}
      </div>
    </SidePanel>
  );
}

type Row = { kind: "touch"; t: Touch } | { kind: "milestone"; m: Milestone };

/** Every touch in order, one row each, with a row where the account crossed a line. A touch opens its visit. */
function Journey({ a, onVisit }: { a: Account; onVisit: (id: string) => void }) {
  const now = a.lastSeen;
  const rows: Row[] = [...a.touches.map((t) => ({ kind: "touch" as const, t })), ...a.milestones.filter((m) => m.label !== "First visit").map((m) => ({ kind: "milestone" as const, m }))].sort(
    (x, y) => (x.kind === "touch" ? x.t.at : x.m.at) - (y.kind === "touch" ? y.t.at : y.m.at) || (x.kind === "milestone" ? 1 : -1),
  );
  return (
    <table className="aw-table">
      <thead>
        <tr>
          <th>When</th>
          <th>Touch</th>
          <th>Who</th>
          <th>Pages</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) =>
          r.kind === "milestone" ? (
            <tr key={`m-${r.m.label}`} className="bg-surface-2">
              <td className="text-[12px] text-muted">{dayLabel(r.m.at, now)}</td>
              <td className="font-medium text-ink" colSpan={3}>
                {r.m.label}
              </td>
            </tr>
          ) : (
            <tr key={r.t.id} className="cursor-pointer hover:bg-surface-2" onClick={() => onVisit(r.t.visitId)}>
              <td className="aw-num text-[12px] whitespace-nowrap text-muted">{`${dayLabel(r.t.at, now)}, ${clock(r.t.at)}`}</td>
              <td className="text-ink">{touchText(r.t)}</td>
              <td className={r.t.who ? "text-body" : "text-muted"}>{r.t.who ?? "Unnamed"}</td>
              <td>{r.t.pages?.length ? <PagePath paths={r.t.pages} /> : null}</td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}

/** The people at the account who gave their email, and what each did. */
function People({ a }: { a: Account }) {
  if (!a.people.length) return <p className="text-[13px] text-muted">No names yet. A name shows once someone from {a.name} fills in a form on your site.</p>;
  return (
    <table className="aw-table">
      <thead>
        <tr>
          <th>Name</th>
          <th>Email</th>
          <th className="text-right">Touches</th>
          <th className="text-right">Last seen</th>
        </tr>
      </thead>
      <tbody>
        {a.people.map((p) => {
          const theirs = a.touches.filter((t) => t.who === p.name);
          return (
            <tr key={p.email}>
              <td className="font-medium text-ink">{p.name}</td>
              <td className="[overflow-wrap:anywhere] text-body">{p.email}</td>
              <td className="aw-num text-right">{theirs.length}</td>
              <td className="text-right text-[12px] whitespace-nowrap text-muted">{theirs.length ? ago(theirs.at(-1)!.at) : ""}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
