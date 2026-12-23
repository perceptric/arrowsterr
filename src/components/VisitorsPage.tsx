"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { RunAuth } from "@/lib/runner";
import type { View } from "@/lib/view";
import { errorText, httpError } from "@/lib/errors";
import { useStash } from "@/lib/stash";
import {
  avatarOf,
  buildAccounts,
  cameFrom,
  criteriaOf,
  duration,
  formName,
  isIntent,
  pageName,
  relatedVisits,
  sourceName,
  storyOf,
  VISIT_CAP,
  visitDays,
  visitsFrom,
  type Account,
  type Milestone,
  type Stage,
  type Touch,
  type Visit,
} from "@/lib/visitorAccounts";
import { cleanDomain, type Source } from "@/lib/visits";
import { AiCrawlers } from "./AiCrawlers";
import { EmptyScreen } from "./Figure";
import { countryName, Flag } from "./Flag";
import { Copy, PLATFORMS, snippetFor } from "./InstallGuide";
import { NavIcon } from "./NavIcon";
import { Dropdown } from "./Pickers";
import { Sheet, type Col } from "./Sheet";
import { useShownBrand } from "@/lib/shownBrand";
import { VisitorsOverview, type VisitPick } from "./VisitorsOverview";
import { Wizard } from "./Wizard";
import { BrowserPicture, Mark } from "./WizardPictures";
import { Button, buttonClass, Card, Chevron, Chip, ErrorNote, favicon, IconButton, Input, Prop, Seg, SidePanel, StatStrip, Tabs, Tag, Thinking, toast, type TagTone } from "./ui";

// Visibility › Visitors (docs/visitors.md): which companies visit the brand's site and what they read, the way
// Claritia's Visitors works. Before the tag is in, a setup checklist of four steps beside a preview of
// what's coming. After, the key numbers, the top accounts, then two views: Accounts (every company's visits in one
// line, with a score out of 100 and a stage) and Visits (one visitor on one day). A person's name shows only when
// they filled in a form on the site themselves. Nothing moves until a click.

type Site = { domain: string; key: string; seen_at: string | null };
type Feed = { site: Site | null; domain: string; websiteId: string; visits: unknown[] };
type Call = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
type ViewKey = "accounts" | "stages" | "visits";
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
const inPick = (p: VisitPick | null, v: Visit) => !p || (p.kind === "country" ? v.country.toUpperCase() === p.id : sourceName(v) === p.id);
const inShow = (s: Show, v: Visit) =>
  s === "forms" ? !!v.person : s === "companies" ? !!v.company : s === "ai" ? v.source === "AI" : s === "unknown" ? !v.company : true;

const placeOf = (x: { city: string; country: string }) => [x.city, x.country && countryName(x.country)].filter(Boolean).join(", ");
const nameOf = (v: Visit) => v.person?.name ?? v.company?.name ?? "Unknown visitor";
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
const num = (n: number) => n.toLocaleString("en-US");
const initials = (name: string) =>
  name
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("") || "?";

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
      <div className="flex flex-col gap-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="aw-h2">Visitors</h1>
            <p className="aw-small">The companies on your site, what they read and who filled in your forms.</p>
          </div>
          {adding ? (
            <Button variant="secondary" size="sm" onClick={() => setAdding(false)}>
              Go back to visits
            </Button>
          ) : null}
        </header>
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
            <EmptyScreen figure="phone" title="Visitors" fill={false}>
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
      <div className="mt-6">
        <AiCrawlers auth={auth} brand={brand} days={days} />
      </div>
      {tagOpen && feed.site ? <TagPanel feed={feed} site={feed.site} onClose={() => setTagOpen(false)} /> : null}
    </>
  );
}

// ─────────────── small parts ───────────────

function Svg({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const REFRESH = "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7";

/** A company's own icon on a white tile; its first letter when the icon won't load. */
function Logo({ domain, name, size = 28, src }: { domain: string; name?: string; size?: number; src?: string }) {
  const [bad, setBad] = useState(false);
  const small = size <= 22;
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden bg-paper shadow-aw-sm ${small ? "rounded-aw-xs" : "rounded-aw"}`} style={{ width: size, height: size }} aria-hidden="true">
      {bad ? (
        <span className="font-semibold text-muted" style={{ fontSize: Math.round(size * 0.42) }}>
          {(name || domain).charAt(0).toUpperCase()}
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src ?? favicon(domain)} alt="" width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} referrerPolicy="no-referrer" onError={() => setBad(true)} />
      )}
    </span>
  );
}

/** A person as their picture, or their initials on soft blue. */
function Face({ name, size = 24, src }: { name: string; size?: number; src?: string }) {
  return (
    <span className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-pale font-semibold text-brand ring-2 ring-paper" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} title={name} aria-hidden="true">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={size} height={size} />
      ) : (
        initials(name)
      )}
    </span>
  );
}

function Faces({ people, max = 3 }: { people: { name: string; email: string }[]; max?: number }) {
  return (
    <span className="flex items-center">
      {people.slice(0, max).map((p, i) => (
        <span key={p.email} className={i ? "-ml-1.5" : ""}>
          <Face name={p.name} size={22} src={avatarOf(p.email)} />
        </span>
      ))}
      {people.length > max ? <span className="aw-num ml-1.5 text-note text-muted">+{people.length - max}</span> : null}
    </span>
  );
}

/** Where someone is: the flag, with the country's name on hover, then the city. */
function Place({ x }: { x: { city: string; country: string } }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <Flag code={x.country} />
      <span className="truncate">{x.city}</span>
    </span>
  );
}

/** An account's visits as one small bar a day over the last 30 days, then the count. */
function Activity({ a, now }: { a: Account; now: number }) {
  const days = visitDays(a.touches.filter((t) => t.kind === "visit").map((t) => ({ at: t.at, source: t.source ?? "Direct" })), now);
  const top = Math.max(1, ...days.map((d) => d.visits));
  return (
    <span className="inline-flex items-center gap-3">
      <span className="aw-num w-5 text-right">{a.visits}</span>
      <svg width={90} height={18} viewBox={`0 0 ${days.length * 3} 18`} preserveAspectRatio="none" aria-hidden="true">
        {days.map((d, i) => {
          const h = d.visits ? Math.max(4, (d.visits / top) * 18) : 1;
          return <rect key={d.day} x={i * 3} y={18 - h} width={2} height={h} fill={d.visits ? "var(--signal)" : "var(--line-strong)"} />;
        })}
      </svg>
    </span>
  );
}

/** Who a visit is, as a mark: the person, else the company, else a plain figure. */
function VisitorMark({ v, size = 28 }: { v: Visit; size?: number }) {
  if (v.person) return <Face name={v.person.name} size={size} src={avatarOf(v.person.email)} />;
  if (v.company) return <Logo domain={v.company.domain} name={v.company.name} size={size} />;
  return (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-surface-2 text-faint" style={{ width: size, height: size }} aria-hidden="true">
      <NavIcon name="user" />
    </span>
  );
}

const SOURCE_ICON: Record<Source, string> = { Search: "search", AI: "spark", LinkedIn: "user", Direct: "compass", Email: "send", Ads: "megaphone", Social: "chain", Referral: "chain" };

/** Where a visit came from: the referring site's own logo, or a plain icon for Direct, Email and Ads. */
function SourceMark({ v, size = 16 }: { v: Pick<Visit, "source" | "referrer">; size?: number }) {
  if (v.referrer && v.source !== "Direct") return <Logo domain={v.referrer} name={sourceName(v)} size={size} />;
  return (
    <span className="flex shrink-0 items-center justify-center text-muted [&_svg]:size-3.5" style={{ width: size, height: size }} aria-hidden="true">
      <NavIcon name={SOURCE_ICON[v.source]} />
    </span>
  );
}

function SourceCell({ v }: { v: Pick<Visit, "source" | "referrer"> }) {
  return (
    <span className="inline-flex items-center gap-2">
      <SourceMark v={v} />
      <span className={v.source === "AI" ? "font-medium text-ink" : "text-body"}>{sourceName(v)}</span>
    </span>
  );
}

/** A score out of 100 as a ring in Signal Blue. Big rings carry the number inside. */
function Ring({ score, size = 104, stroke }: { score: number; size?: number; stroke?: number }) {
  const w = stroke ?? Math.max(3, Math.round(size / 12));
  const r = (size - w) / 2;
  const c = 2 * Math.PI * r;
  const big = size >= 56;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} role={big ? "img" : undefined} aria-label={big ? `Score ${score} out of 100` : undefined} aria-hidden={big ? undefined : true}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={w} className="stroke-surface-2" />
        {score > 0 ? <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={w} strokeLinecap="round" strokeDasharray={`${(Math.min(100, score) / 100) * c} ${c}`} className="stroke-brand" /> : null}
      </svg>
      {big ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="aw-num leading-none font-semibold text-ink" style={{ fontSize: Math.round(size * 0.28) }}>
            {score}
          </span>
          <span className="aw-num mt-1 text-tiny text-faint">/100</span>
        </span>
      ) : null}
    </span>
  );
}

function StageTag({ stage }: { stage: Stage }) {
  return <Tag tone={STAGE_TONE[stage]}>{stage}</Tag>;
}

function Trend({ a }: { a: Account }) {
  const d = a.score - a.scoreWeekAgo;
  if (!d) return null;
  return (
    <span className={`aw-num text-note ${d > 0 ? "text-pos" : "text-muted"}`} title={`${a.scoreWeekAgo} a week ago`}>
      {`${d > 0 ? "↑" : "↓"} ${Math.abs(d)} this week`}
    </span>
  );
}

/** Waiting for visits: the site's icon with soft rings going out from it. */
function Radar({ domain }: { domain: string }) {
  return (
    <span className="relative flex size-28 shrink-0 items-center justify-center" aria-hidden="true">
      <span className="absolute inset-0 animate-ping rounded-full bg-brand-pale opacity-60 [animation-duration:2.4s] motion-reduce:animate-none" />
      <span className="absolute inset-4 rounded-full bg-brand-pale" />
      <span className="absolute inset-8 rounded-full bg-paper shadow-aw" />
      <span className="relative">
        <Logo domain={domain} size={32} />
      </span>
    </span>
  );
}

/** Pages as names with chevrons between; buying pages (pricing, demo, compare) in ink with a target. */
function PagePath({ paths, max = 5 }: { paths: string[]; max?: number }) {
  const shown = paths.slice(0, max);
  return (
    <span className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-note" title={paths.map(pageName).join(" › ")}>
      {shown.map((p, i) => (
        <span key={`${p}${i}`} className="inline-flex items-center gap-1">
          {i ? <Chevron dir="right" size={11} className="text-faint" /> : null}
          {isIntent(p) ? (
            <span className="inline-flex items-center gap-1 rounded-aw-xs bg-brand-pale px-1.5 font-medium text-brand">
              <span className="[&_svg]:size-3" aria-hidden="true">
                <NavIcon name="target" />
              </span>
              {pageName(p)}
            </span>
          ) : (
            <span className="text-muted">{pageName(p)}</span>
          )}
        </span>
      ))}
      {paths.length > max ? <span className="text-faint">{`+${paths.length - max}`}</span> : null}
    </span>
  );
}

// ─────────────── setup ───────────────

// Setup as one checklist, as a Notion getting-started page: every step shows with its number, a finished step folds
// to one line with a check, what was picked and Change, and only the step you're on opens. Your site, what it's
// built with, adding the tag (yourself or by email to a developer), then a check that the tag is live. An example of
// the visits to come sits beside it, so it's clear what the tag is for.

type Step = "site" | "builder" | "tag" | "live";
const STEPS: { id: Step; title: string }[] = [
  { id: "site", title: "Your site" },
  { id: "builder", title: "Site builder" },
  { id: "tag", title: "Add the tag" },
  { id: "live", title: "Go live" },
];
const BUILDER_LOGO: Record<string, string> = {
  wordpress: "/logos/wordpress.png",
  shopify: "/logos/shopify.png",
  webflow: "/logos/webflow.png",
  framer: "/logos/framer.png",
  wix: favicon("wix.com"),
  squarespace: favicon("squarespace.com"),
  gtm: favicon("tagmanager.google.com"),
};
type Method = "self" | "developer";

function BuilderMark({ id, label, size = 18 }: { id: string; label: string; size?: number }) {
  if (BUILDER_LOGO[id]) return <Logo domain={id} name={label} size={size} src={BUILDER_LOGO[id]} />;
  return (
    <span className="flex shrink-0 items-center justify-center rounded-aw-xs bg-surface-2 text-muted [&_svg]:size-3" style={{ width: size, height: size }} aria-hidden="true">
      <NavIcon name="code" />
    </span>
  );
}

/** A plain check mark, for a finished step. */
function Tick() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function Setup({ feed, brandDomain, call, onSite, onLive }: { feed: Feed; brandDomain: string; call: Call; onSite: (s: Site) => void; onLive: () => void }) {
  const [step, setStep] = useState<Step>(feed.site ? "builder" : "site");
  const [domain, setDomain] = useState(feed.site?.domain ?? brandDomain ?? "");
  const [platform, setPlatform] = useState("");
  const [builderDone, setBuilderDone] = useState(false);
  const [method, setMethod] = useState<Method>("self");
  const [tagDone, setTagDone] = useState(false);
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const typed = cleanDomain(domain);
  const site = feed.site;
  const tag = site ? snippetFor(window.location.origin, feed.websiteId, site.domain, site.key) : "";
  const p = PLATFORMS.find((x) => x.id === platform) ?? PLATFORMS[PLATFORMS.length - 1];
  const where = p.id === "other" ? "your site's <head>" : p.label;

  const done: Record<Step, boolean> = { site: !!site, builder: builderDone, tag: tagDone, live: false };
  const doneCount = STEPS.filter((s) => done[s.id]).length;
  const summary: Record<Step, React.ReactNode> = {
    site: site ? (
      <span className="inline-flex items-center gap-2">
        <Logo domain={site.domain} size={16} />
        {site.domain}
      </span>
    ) : null,
    builder: builderDone ? (
      <span className="inline-flex items-center gap-2">
        <BuilderMark id={p.id} label={p.label} size={16} />
        {p.id === "other" ? "Something else" : p.label}
      </span>
    ) : null,
    tag: tagDone ? (method === "developer" && sentTo ? `Emailed to ${sentTo}` : "Added") : null,
    live: null,
  };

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
  const go = (s: Step) => {
    setErr("");
    setNote("");
    setStep(s);
  };
  // After a step, open the first one that isn't finished yet.
  const next = (after: Partial<Record<Step, boolean>> = {}) => {
    const d = { ...done, ...after };
    go(STEPS.find((s) => !d[s.id])?.id ?? "live");
  };

  const saveSite = () =>
    run(async () => {
      const out = await call({ action: "site", domain: typed });
      onSite(out.site as Site);
      next({ site: true });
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

  const body = (s: Step) =>
    s === "site" ? (
      <div className="flex flex-col gap-3">
        <p className="aw-small">The domain your visitors land on.</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="relative flex min-w-0 flex-1 items-center">
            <span className="pointer-events-none absolute left-2.5">
              {typed ? (
                <Logo domain={typed} size={18} />
              ) : (
                <span className="flex size-[18px] items-center justify-center text-faint [&_svg]:size-4">
                  <NavIcon name="globe" />
                </span>
              )}
            </span>
            <Input aria-label="Domain" className="h-9 pl-10" value={domain} placeholder="acme.com" autoFocus onChange={(e) => setDomain(e.target.value)} onKeyDown={(e) => e.key === "Enter" && typed && void saveSite()} />
          </span>
          <Button variant="primary" disabled={!typed || busy} onClick={() => void saveSite()}>
            {busy ? "Saving..." : "Continue"}
          </Button>
        </div>
      </div>
    ) : s === "builder" ? (
      <div className="flex flex-col gap-3">
        <p className="aw-small">{`What is ${site?.domain ?? "your site"} built with? We'll show the steps for it.`}</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 rounded-aw shadow-aw-sm">
            <Dropdown
              label="Site builder"
              value={platform}
              onChange={setPlatform}
              placeholder="Choose a site builder"
              className="aw-dropdown--field h-9 w-full"
              options={PLATFORMS.map((x) => ({ id: x.id, label: x.id === "other" ? "Something else" : x.label, icon: BUILDER_LOGO[x.id] }))}
            />
          </span>
          <Button
            variant="primary"
            disabled={!platform}
            onClick={() => {
              setBuilderDone(true);
              next({ builder: true });
            }}
          >
            Continue
          </Button>
        </div>
      </div>
    ) : s === "tag" ? (
      <div className="flex flex-col gap-4">
        <div>
          <Seg
            label="Who adds the tag"
            value={method}
            onChange={setMethod}
            options={[
              { id: "self", label: "Add it myself" },
              { id: "developer", label: "Email my developer" },
            ]}
          />
        </div>
        {method === "self" ? (
          <>
            {feed.websiteId ? <p className="aw-small">Already have the Arrowsterr tag? Swap it for this one, so analytics and Visitors share one line.</p> : null}
            <div className="overflow-hidden rounded-aw-lg bg-surface-2">
              <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-2">
                <span className="aw-micro text-muted">{`Paste into ${where}`}</span>
                <Copy text={tag} />
              </div>
              <pre className="m-0 px-4 py-3 font-mono text-note leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">{tag}</pre>
            </div>
            <ol className="flex flex-col gap-2.5">
              {p.steps.map((x, i) => (
                <li key={x} className="flex gap-3 text-ui text-body">
                  <span className="aw-num flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-2 text-tiny font-semibold text-muted">{i + 1}</span>
                  <span>{x}</span>
                </li>
              ))}
            </ol>
            <span>
              <Button
                variant="secondary"
                onClick={() => {
                  setTagDone(true);
                  next({ tag: true });
                }}
              >
                Continue
              </Button>
            </span>
          </>
        ) : sentTo ? (
          <>
            <p className="flex items-center gap-2 text-ui text-ink">
              <span className="flex text-pos [&_svg]:size-4" aria-hidden="true">
                <Tick />
              </span>
              Sent to {sentTo}. Once they&apos;ve added it, check that it&apos;s live.
            </p>
            <span>
              <Button
                variant="primary"
                onClick={() => {
                  setTagDone(true);
                  next({ tag: true });
                }}
              >
                Continue
              </Button>
            </span>
          </>
        ) : (
          <>
            <p className="aw-small">We&apos;ll email them the tag, where it goes and a short note on what it does.</p>
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label="Developer's email" type="email" className="h-9 min-w-0 flex-1" value={email} placeholder="dev@acme.com" onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && email.includes("@") && void sendMail()} />
              <Button variant="primary" disabled={!email.includes("@") || busy} onClick={() => void sendMail()}>
                {busy ? "Sending..." : "Send email"}
              </Button>
            </div>
          </>
        )}
      </div>
    ) : (
      <div className="flex flex-col gap-4">
        <p className="aw-small">{`Once the tag is published, we'll find it on ${site?.domain}. Your first visitor shows up seconds after that.`}</p>
        <span className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy} onClick={() => void check()}>
            {busy ? "Checking..." : "Check now"}
          </Button>
          <a className={buttonClass("secondary")} href={`https://${site?.domain}`} target="_blank" rel="noreferrer">
            Open {site?.domain}
          </a>
        </span>
        {note ? <p className="aw-callout aw-callout--warn text-ui">{note}</p> : null}
      </div>
    );

  return (
    <div className="grid overflow-hidden rounded-aw-xl bg-paper shadow-aw lg:grid-cols-[minmax(0,1fr)_420px]">
      <div className="flex flex-col gap-7 p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="aw-h3">Set up Visitors</h2>
            <p className="aw-small">It takes about 5 minutes, with access to your site&apos;s code or someone who has it.</p>
          </div>
          <span className="aw-num flex items-center gap-2 pt-1 text-note text-muted">
            <span className="h-1 w-16 overflow-hidden rounded-full bg-rule" aria-hidden="true">
              <span className="block h-full rounded-full bg-brand transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(doneCount / STEPS.length) * 100}%` }} />
            </span>
            {`${doneCount} of ${STEPS.length} done`}
          </span>
        </div>

        <ol className="flex flex-col">
          {STEPS.map((s, i) => {
            const open = step === s.id;
            const isDone = done[s.id] && !open;
            const reachable = i === 0 || STEPS.slice(0, i).every((x) => done[x.id]);
            const last = i === STEPS.length - 1;
            return (
              <li key={s.id} className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-4">
                <span
                  className={`aw-num flex size-7 items-center justify-center rounded-full text-note font-semibold [&_svg]:size-3.5 ${
                    isDone ? "bg-pos-bg text-pos" : open ? "bg-brand text-white" : "bg-surface-2 text-faint"
                  }`}
                  aria-hidden="true"
                >
                  {isDone ? <Tick /> : i + 1}
                </span>
                <div className="flex h-7 min-w-0 items-center justify-between gap-3">
                  <span className={`shrink-0 text-lead font-semibold ${open || isDone ? "text-ink" : "text-faint"}`}>{s.title}</span>
                  {isDone ? (
                    <span className="flex min-w-0 items-center gap-1 text-ui text-muted">
                      <span className="truncate">{summary[s.id]}</span>
                      <Button variant="ghost" size="sm" className="-mr-3" onClick={() => go(s.id)}>
                        Change
                      </Button>
                    </span>
                  ) : !open && reachable ? (
                    <Button variant="ghost" size="sm" className="-mr-3" onClick={() => go(s.id)}>
                      Open
                    </Button>
                  ) : null}
                </div>
                <span className="flex justify-center" aria-hidden="true">
                  {last ? null : <span className="my-1 w-px bg-rule" />}
                </span>
                <div className={open ? "pt-2 pb-7" : last ? "" : "h-5"}>
                  {open ? (
                    <div key={s.id} className="animate-[aw-rise_240ms_ease-out] motion-reduce:animate-none">
                      {body(s.id)}
                      {err ? (
                        <p className="mt-3 text-ui text-neg" role="alert">
                          {err}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
        <ul className="mt-auto flex flex-wrap gap-x-6 gap-y-2 border-t border-rule pt-5 text-note text-muted">
          <li className="flex items-center gap-2">
            <span className="flex text-faint [&_svg]:size-3.5" aria-hidden="true">
              <NavIcon name="user" />
            </span>
            A name shows only after someone fills in a form on your site.
          </li>
          <li className="flex items-center gap-2">
            <span className="flex text-faint [&_svg]:size-3.5" aria-hidden="true">
              <NavIcon name="lock" />
            </span>
            No cookies, and visits are deleted after 90 days.
          </li>
        </ul>
      </div>
      <Preview />
    </div>
  );
}

// What the page will look like, beside the setup: a few accounts as they'd show up, under an Example tag so nobody
// reads them as their own data. The logos are real (public/logos); the people are drawings from the CC0 Notionists
// set (public/avatars), so no real person's face or name is shown.
type SamplePerson = { name: string; src: string };
const SAMPLE: { name: string; logo: string; score: number; stage: Stage; people: SamplePerson[]; via: { name: string; logo?: string }; did: string; when: string }[] = [
  {
    name: "Shopify",
    logo: "/logos/shopify.png",
    score: 86,
    stage: "Ready to buy",
    people: [
      { name: "Alex Rivera", src: "/avatars/notionists-1.svg" },
      { name: "Sam Patel", src: "/avatars/notionists-2.svg" },
    ],
    via: { name: "Perplexity", logo: "/logos/perplexity.svg" },
    did: "Alex booked a demo",
    when: "2m",
  },
  { name: "Slack", logo: "/logos/slack.png", score: 54, stage: "Engaged", people: [{ name: "Jordan Lee", src: "/avatars/notionists-3.svg" }], via: { name: "Google", logo: "/logos/google.svg" }, did: "Read pricing twice", when: "18m" },
  { name: "Zapier", logo: "/logos/zapier.png", score: 38, stage: "Engaged", people: [{ name: "Riley Chen", src: "/avatars/notionists-4.svg" }], via: { name: "Claude", logo: "/logos/claude.svg" }, did: "Compared you with a rival", when: "1h" },
  { name: "Webflow", logo: "/logos/webflow.png", score: 12, stage: "Aware", people: [], via: { name: "Direct" }, did: "Read 3 blog posts", when: "3h" },
];

function Preview() {
  const brand = useShownBrand();
  return (
    <aside className="flex flex-col gap-5 border-t border-rule bg-mist p-7 lg:border-t-0 lg:border-l" aria-label="Example">
      <div className="flex flex-col gap-1">
        <span className="aw-h4">What you&apos;ll see</span>
        <span className="aw-small">Every company that visits, what it read and how close it is to buying.</span>
      </div>
      <div className="overflow-hidden rounded-aw-lg bg-paper shadow-aw">
        <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-2.5 text-note text-muted">
          <span className="flex min-w-0 items-center gap-2">
            <Mark brand={brand} size={24} />
            <b className="font-semibold wrap-anywhere text-ink">{brand.name}</b>
            Accounts
          </span>
          <Tag tone="muted">Example</Tag>
        </div>
        <ul className="flex flex-col">
          {SAMPLE.map((s, i) => (
            <li
              key={s.name}
              className="grid animate-[aw-rise_420ms_ease-out_both] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-rule-faint px-4 py-3 last:border-0 motion-reduce:animate-none"
              style={{ animationDelay: `${120 + i * 110}ms` }}
            >
              <Logo domain={s.name} name={s.name} size={32} src={s.logo} />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-ui font-semibold text-ink">{s.name}</span>
                  <StageTag stage={s.stage} />
                </span>
                <span className="flex min-w-0 items-center gap-1.5 text-note text-muted">
                  {s.via.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.via.logo} alt="" width={12} height={12} className="shrink-0" />
                  ) : (
                    <span className="flex shrink-0 text-faint [&_svg]:size-3" aria-hidden="true">
                      <NavIcon name="compass" />
                    </span>
                  )}
                  <span className="truncate">{`${s.via.name} · ${s.did}`}</span>
                </span>
              </span>
              <span className="flex flex-col items-end gap-1.5">
                <ScoreValue a={s} />
                <span className="flex h-5 items-center gap-1.5">
                  <span className="flex items-center">
                    {s.people.map((p, j) => (
                      <span key={p.name} className={j ? "-ml-1.5" : ""}>
                        <Face name={p.name} size={20} src={p.src} />
                      </span>
                    ))}
                  </span>
                  <span className="aw-num text-tiny text-faint">{s.when}</span>
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

function TagPanel({ feed, site, onClose }: { feed: Feed; site: Site; onClose: () => void }) {
  const tag = snippetFor(window.location.origin, feed.websiteId, site.domain, site.key);
  return (
    <Wizard
      icon="code"
      name="Visitors"
      about={site.domain}
      title="Arrowsterr tag"
      sub="This one line runs analytics and Visitors. It goes in the head of every page."
      stage={<BrowserPicture url={site.domain} live />}
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="overflow-hidden rounded-aw-lg bg-surface-2">
        <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-2">
          <span className="aw-micro text-muted">{"Paste into <head>"}</span>
          <Copy text={tag} />
        </div>
        <pre className="m-0 px-4 py-3.5 font-mono text-note leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">{tag}</pre>
      </div>
    </Wizard>
  );
}

// ─────────────── the visits ───────────────

/** A column or property name with its type icon in front, as in a Notion database. */
function head(icon: string, label: string) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="flex text-faint [&_svg]:size-3.5" aria-hidden="true">
        <NavIcon name={icon} />
      </span>
      {label}
    </span>
  );
}

const VIEWS: { id: ViewKey; label: string; icon: string }[] = [
  { id: "accounts", label: "Accounts", icon: "list" },
  { id: "stages", label: "Stages", icon: "layers" },
  { id: "visits", label: "Visits", icon: "eye" },
];
const count = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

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
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<VisitPick | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [openDomain, setOpenDomain] = useState<string | null>(null);

  // Scores are worked out at the newest moment on screen, so they move only when a visit or a form fill lands.
  const newest = visits.reduce((m, v) => Math.max(m, v.last, v.person?.at ?? 0), 0);
  const accounts = useMemo(() => (newest ? buildAccounts(visits, newest) : []), [visits, newest]);
  const open = visits.find((v) => v.id === openId) ?? null;
  const openAccount = accounts.find((a) => a.domain === openDomain) ?? null;
  const countStage = (s: Stage) => accounts.filter((a) => a.stage === s).length;
  const people = new Set(visits.filter((v) => v.person).map((v) => v.person!.email)).size;
  const fromAi = visits.filter((v) => v.source === "AI").length;
  const ready = countStage("Ready to buy");

  const header = (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex max-w-[720px] flex-col gap-2">
        <h1 className="aw-h2">Visitors</h1>
        {site ? (
          <span className="flex flex-wrap items-center gap-2 text-note text-muted">
            <span>
              Live on{" "}
              <a href={`https://${site.domain}`} target="_blank" rel="noreferrer" className="text-ink hover:underline">
                {site.domain}
              </a>
            </span>
            <span className="text-faint">·</span>
            <span>Last 30 days</span>
          </span>
        ) : null}
      </div>
      <span className="flex items-center gap-1">
        <IconButton label={busy ? "Refreshing" : "Refresh"} disabled={busy} onClick={onRefresh}>
          <span className={busy ? "animate-spin motion-reduce:animate-none" : ""}>
            <Svg d={REFRESH} />
          </span>
        </IconButton>
        {canEdit ? (
          <>
            <IconButton label="Show the tag" onClick={onShowTag}>
              <NavIcon name="code" />
            </IconButton>
            <IconButton label="Change site" onClick={onChangeSite}>
              <NavIcon name="gear" />
            </IconButton>
          </>
        ) : null}
      </span>
    </header>
  );

  if (!visits.length)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="flex flex-col items-center gap-4 rounded-aw-lg bg-surface-2 py-14 text-center" role="status">
          <Radar domain={site?.domain ?? ""} />
          <div className="flex flex-col gap-1">
            <span className="aw-h4">Listening for visits</span>
            <span className="aw-small">Your first visitor shows up here a few seconds after they land.</span>
          </div>
        </div>
      </div>
    );

  const term = q.trim().toLowerCase();
  const fits = (...parts: (string | null | undefined)[]) => !term || parts.filter(Boolean).join(" ").toLowerCase().includes(term);
  const visitRows = visits.filter((v) => inShow(show, v) && inPick(picked, v) && fits(nameOf(v), v.company?.name, v.company?.domain, v.person?.email, v.city, v.country && countryName(v.country), v.referrer, ...v.pages.map((p) => pageName(p.path))));
  const accountsFound = accounts.filter((a) => fits(a.name, a.domain, a.city, a.country && countryName(a.country), ...a.people.map((p) => p.name)));
  const accountRows = accountsFound.filter((a) => stage === "all" || a.stage === stage);

  const visitCols: Col<Visit>[] = [
    {
      id: "visitor",
      label: "Visitor",
      head: head("user", "Visitor"),
      type: "text",
      value: nameOf,
      width: 220,
      cell: (v) => (
        <span className="flex min-w-0 items-center gap-2">
          <VisitorMark v={v} size={20} />
          <span className={`truncate font-medium ${v.company || v.person ? "text-ink" : "text-muted"}`}>{nameOf(v)}</span>
        </span>
      ),
    },
    {
      id: "company",
      label: "Company",
      head: head("briefcase", "Company"),
      type: "text",
      value: (v) => v.company?.name ?? "",
      width: 160,
      cell: (v) =>
        v.company ? (
          <span className="flex min-w-0 items-center gap-2">
            <Logo domain={v.company.domain} name={v.company.name} size={16} />
            <span className="truncate">{v.company.name}</span>
          </span>
        ) : null,
    },
    { id: "place", label: "Place", head: head("pin", "Place"), type: "text", value: placeOf, cell: (v) => <Place x={v} /> },
    { id: "pages", label: "Pages", head: head("doc", "Pages"), type: "text", value: (v) => v.pages.map((p) => pageName(p.path)).join(", "), width: 300, cell: (v) => <PagePath paths={v.pages.map((p) => p.path)} max={4} /> },
    { id: "source", label: "Source", head: head("compass", "Source"), type: "list", value: (v) => sourceName(v), cell: (v) => <SourceCell v={v} /> },
    { id: "form", label: "Form", head: head("note", "Form"), type: "list", value: (v) => (v.person ? pageName(v.person.page) : ""), cell: (v) => (v.person ? <Tag tone="pos">{pageName(v.person.page)}</Tag> : null) },
    { id: "active", label: "Active", head: head("clock", "Active"), type: "number", value: (v) => v.active, cell: (v) => <span className="text-body">{duration(v.active)}</span> },
    { id: "when", label: "When", head: head("calendar", "When"), type: "date", value: (v) => new Date(v.last).toISOString(), cell: (v) => <span className="text-muted">{ago(v.last)}</span> },
  ];
  const accountCols: Col<Account>[] = [
    {
      id: "account",
      label: "Account",
      head: head("briefcase", "Account"),
      type: "text",
      value: (a) => a.name,
      width: 220,
      cell: (a) => (
        <span className="flex min-w-0 items-center gap-2">
          <Logo domain={a.domain} name={a.name} size={20} />
          <span className="truncate font-medium text-ink">{a.name}</span>
        </span>
      ),
    },
    { id: "score", label: "Score", head: head("gauge", "Score"), type: "number", value: (a) => a.score, cell: (a) => <ScoreValue a={a} /> },
    { id: "stage", label: "Stage", head: head("tag", "Stage"), type: "list", value: (a) => a.stage, options: ["Ready to buy", "Engaged", "Aware"], cell: (a) => <StageTag stage={a.stage} /> },
    {
      id: "people",
      label: "People",
      head: head("user", "People"),
      type: "text",
      value: (a) => a.people.map((p) => p.name).join(", "),
      width: 200,
      cell: (a) =>
        a.people.length ? (
          <span className="flex min-w-0 items-center gap-2">
            <Faces people={a.people} />
            <span className="truncate">{a.people.map((p) => p.name).join(", ")}</span>
          </span>
        ) : null,
    },
    { id: "country", label: "Country", head: head("pin", "Country"), type: "text", value: (a) => a.country && countryName(a.country), cell: (a) => <Flag code={a.country} width={24} /> },
    { id: "visits", label: "Visits", head: head("eye", "Visits"), type: "number", value: (a) => a.visits, width: 160, cell: (a) => <Activity a={a} now={newest} /> },
    {
      id: "first",
      label: "First touch",
      head: head("compass", "First touch"),
      type: "list",
      value: (a) => (a.firstTouch ? touchSource(a.firstTouch) : ""),
      cell: (a) =>
        a.firstTouch?.kind === "visit" ? (
          <span className="inline-flex items-center gap-2">
            <SourceMark v={{ source: a.firstTouch.source ?? "Direct", referrer: a.firstTouch.referrer ?? "" }} />
            {touchSource(a.firstTouch)}
          </span>
        ) : null,
    },
    { id: "domain", label: "Domain", head: head("globe", "Domain"), type: "text", value: (a) => a.domain, cell: (a) => <span className="text-muted">{a.domain}</span> },
    { id: "last", label: "Last seen", head: head("calendar", "Last seen"), type: "date", value: (a) => new Date(a.lastSeen).toISOString(), cell: (a) => <span className="text-muted">{ago(a.lastSeen)}</span> },
  ];

  const search = (
    <span className="relative w-full sm:w-56">
      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint [&_svg]:size-3.5">
        <NavIcon name="search" />
      </span>
      <Input aria-label={viewKey === "visits" ? "Search visits" : "Search accounts"} className="h-8 pl-8" value={q} placeholder="Search" onChange={(e) => setQ(e.target.value)} />
    </span>
  );
  const filter =
    viewKey === "accounts" ? (
      <Dropdown
        label="Stage"
        value={stage}
        onChange={setStage}
        className="aw-ctl"
        options={(["all", "Ready to buy", "Engaged", "Aware"] as StageShow[]).map((s) => ({ id: s, label: s === "all" ? `All stages · ${accounts.length}` : `${s} · ${countStage(s)}` }))}
      />
    ) : viewKey === "visits" ? (
      <>
      <Dropdown label="Show" value={show} onChange={setShow} className="aw-ctl" options={SHOWS.map(([id, label]) => ({ id, label: `${label} · ${visits.filter((v) => inShow(id, v) && inPick(picked, v)).length}` }))} />
        {picked ? (
          <Chip on onClick={() => setPicked(null)} title="Clear">
            {picked.kind === "country" ? <Flag code={picked.id} width={18} /> : picked.id}
            <NavIcon name="x" />
          </Chip>
        ) : null}
      </>
    ) : null;

  return (
    <div className="flex flex-col gap-6">
      {header}
      {error ? <ErrorNote error={error} /> : null}

      <div className="flex flex-col gap-3">
        <StatStrip
          stats={[
            { label: "Visits", value: num(visits.length), sub: visits.length >= VISIT_CAP ? "The newest ones" : "Last 30 days" },
            { label: "Companies", value: num(accounts.length) },
            { label: "Sent by AI", value: num(fromAi), sub: `${Math.round((fromAi / visits.length) * 100)}% of visits` },
            { label: "Filled a form", value: num(people) },
            { label: "Ready to buy", value: num(ready) },
          ]}
        />
        <VisitorsOverview
          visits={visits}
          picked={picked}
          mark={(x) => <SourceMark v={x} size={20} />}
          onPick={(p) => {
            setPicked(p);
            if (!p) return;
            setViewKey("visits");
            setShow("all");
            setQ("");
          }}
        />
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-rule">
          <Tabs
            label="View"
            className="border-0"
            value={viewKey}
            onChange={(v) => {
              setViewKey(v);
              setQ("");
              setPicked(null);
            }}
            options={VIEWS.map((x) => ({ id: x.id, label: head(x.icon, x.label) }))}
          />
        </div>
        {viewKey === "stages" ? (
          <>
            <div className="flex flex-wrap items-center justify-end gap-2">{search}</div>
            <Board accounts={accountsFound} onOpen={setOpenDomain} />
          </>
        ) : viewKey === "accounts" ? (
          accountRows.length ? (
            <Sheet
              id="visitors-accounts"
              label="Accounts"
              rows={accountRows}
              cols={accountCols}
              rowKey={(a) => a.domain}
              sort={{ key: "score", desc: true }}
              onOpen={(a) => setOpenDomain(a.domain)}
              toolbar={
                <span className="flex flex-wrap items-center gap-2">
                  {filter}
                  {search}
                </span>
              }
            />
          ) : (
            <>
              <span className="flex flex-wrap items-center gap-2">
                {filter}
                {search}
              </span>
              <NoRows text={term ? `Nothing matches “${q.trim()}”.` : accounts.length ? "No accounts at this stage yet." : "No companies yet. Visits from home and phone networks show under Visits."} onClear={term || stage !== "all" ? () => (setQ(""), setStage("all")) : undefined} />
            </>
          )
        ) : visitRows.length ? (
          <Sheet
            id="visitors-visits"
            label="Visits"
            rows={visitRows}
            cols={visitCols}
            rowKey={(v) => v.id}
            sort={{ key: "when", desc: true }}
            onOpen={(v) => setOpenId(v.id)}
            toolbar={
              <span className="flex flex-wrap items-center gap-2">
                {filter}
                {search}
              </span>
            }
          />
        ) : (
          <>
            <span className="flex flex-wrap items-center gap-2">
              {filter}
              {search}
            </span>
            <NoRows text={term ? `Nothing matches “${q.trim()}”.` : "None here yet."} onClear={term || picked || show !== "all" ? () => (setQ(""), setShow("all"), setPicked(null)) : undefined} />
          </>
        )}
      </section>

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

function NoRows({ text, onClear }: { text: string; onClear?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-aw-lg bg-surface-2 py-10 text-center">
      <p className="aw-small">{text}</p>
      {onClear ? (
        <Button variant="secondary" size="sm" onClick={onClear}>
          Clear filters
        </Button>
      ) : null}
    </div>
  );
}

/** A score as Notion shows a number property as a ring: the small ring, then the number. */
function ScoreValue({ a }: { a: Pick<Account, "score"> }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Ring score={a.score} size={14} stroke={2.5} />
      <span className="aw-num text-ink">{a.score}</span>
    </span>
  );
}

/** Accounts in a column per stage, as a Notion board grouped by a select. A card opens the account. */
function Board({ accounts, onOpen }: { accounts: Account[]; onOpen: (domain: string) => void }) {
  const stages: Stage[] = ["Ready to buy", "Engaged", "Aware"];
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {stages.map((s) => {
        const list = accounts.filter((a) => a.stage === s);
        return (
          <div key={s} className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center gap-2 px-1 py-1">
              <StageTag stage={s} />
              <span className="aw-num text-note text-faint">{list.length}</span>
            </div>
            <div className="flex min-h-24 flex-col gap-2 rounded-aw-lg bg-surface-2 p-2">
              {list.map((a) => (
                <button key={a.domain} type="button" onClick={() => onOpen(a.domain)} className="flex flex-col gap-2 rounded-aw bg-paper p-3 text-left shadow-aw-sm transition-colors hover:bg-surface-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <Logo domain={a.domain} name={a.name} size={20} />
                    <span className="min-w-0 flex-1 truncate text-ui font-medium text-ink">{a.name}</span>
                    <Flag code={a.country} />
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-note text-muted">
                    <ScoreValue a={a} />
                    <Trend a={a} />
                  </span>
                  {a.reasons[0] ? <span className="text-note text-body">{a.reasons[0].label}</span> : null}
                  <span className="flex items-center justify-between gap-2 text-note text-muted">
                    {a.people.length ? <Faces people={a.people} /> : <span>{count(a.visits, "visit", "visits")}</span>}
                    <span>{ago(a.lastSeen)}</span>
                  </span>
                </button>
              ))}
              {list.length ? null : <span className="px-1 py-2 text-note text-faint">No accounts</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─────────────── one visit ───────────────

/** A heading over a block of a panel, as a Notion page's heading. */
function Section({ title, count: n, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="aw-h4 flex items-center gap-2 pb-1">
        {title}
        {n !== undefined ? <span className="aw-num text-note font-normal text-faint">{n}</span> : null}
      </h3>
      {children}
    </section>
  );
}

/** A plain list row, like a line in a Notion page: hairline under it, soft gray on hover. */
const ROW = "flex min-h-[36px] items-center gap-3 border-b border-rule-faint py-1.5 last:border-0";

function VisitPanel({ v, visits, account, onOpen, onAccount, onClose }: { v: Visit; visits: Visit[]; account?: Account; onOpen: (id: string) => void; onAccount: (domain: string) => void; onClose: () => void }) {
  const related = relatedVisits(v, visits);
  const now = visits.reduce((m, x) => Math.max(m, x.last), v.last);
  return (
    <SidePanel title={nameOf(v)} kicker={v.person ? (v.company?.name ?? "Visit") : `Visit · ${dayLabel(v.at, now)}`} onClose={onClose}>
      <div className="flex flex-col gap-7">
        <div className="aw-callout flex items-start gap-3">
          <span className="pt-0.5">
            <VisitorMark v={v} size={24} />
          </span>
          <span className="text-ink">{storyOf(v)}</span>
        </div>
        <div className="flex flex-col">
          {v.person ? (
            <Prop name="Email" icon="send">
              <a href={`mailto:${v.person.email}`} className="[overflow-wrap:anywhere] hover:underline">
                {v.person.email}
              </a>
            </Prop>
          ) : null}
          <Prop name="Company" icon="briefcase">
            {v.company ? (
              account ? (
                <button type="button" onClick={() => onAccount(account.domain)} className="inline-flex items-center gap-2 hover:underline">
                  <Logo domain={v.company.domain} name={v.company.name} size={18} />
                  {v.company.name}
                </button>
              ) : (
                <span className="inline-flex items-center gap-2">
                  <Logo domain={v.company.domain} name={v.company.name} size={18} />
                  {v.company.name}
                </span>
              )
            ) : (
              <span className="text-faint">Not known</span>
            )}
          </Prop>
          {account ? (
            <Prop name="Score" icon="gauge">
              <ScoreValue a={account} />
              <StageTag stage={account.stage} />
            </Prop>
          ) : null}
          <Prop name="Source" icon="compass">
            <SourceCell v={v} />
          </Prop>
          {v.person ? (
            <Prop name="Form" icon="note">
              <Tag tone="pos">{pageName(v.person.page)}</Tag>
            </Prop>
          ) : null}
          <Prop name="Active" icon="clock">
            {`${duration(v.active)} over ${count(v.pages.length, "page", "pages")}`}
          </Prop>
          {placeOf(v) ? (
            <Prop name="Place" icon="pin">
              <Place x={v} />
            </Prop>
          ) : null}
          <Prop name="Visited" icon="calendar">
            {`${dayLabel(v.at, now)}, ${clock(v.at)}`}
          </Prop>
        </div>
        <Section title="Pages" count={v.pages.length}>
          <PageTrail v={v} />
        </Section>
        {related.length ? (
          <Section title={v.company ? `Other visits from ${v.company.name}` : "Other visits"} count={related.length}>
            <ul className="flex flex-col">
              {related.map((x) => (
                <li key={x.id} className="border-b border-rule-faint last:border-0">
                  <button type="button" onClick={() => onOpen(x.id)} className="-mx-1.5 flex w-[calc(100%+12px)] items-start gap-3 rounded-aw-xs px-1.5 py-2.5 text-left hover:bg-surface-2">
                    <span className="aw-num w-20 shrink-0 pt-0.5 text-note text-muted">{dayLabel(x.at, now)}</span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex items-center gap-2 text-ui text-ink">
                        <SourceMark v={x} size={14} />
                        <span className="font-medium">{x.person?.name ?? "Someone"}</span>
                        <span className="text-muted">{x.source === "Direct" ? "came directly" : `from ${cameFrom(x) || x.source}`}</span>
                      </span>
                      <PagePath paths={x.pages.map((p) => p.path)} max={4} />
                    </span>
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

type TrailStep = { kind: "page"; path: string; at: number; stay: number | null } | { kind: "form"; page: string; at: number };

/** The visit in order, one line a page: the time, the page, how long they stayed. The form fill sits where it happened. */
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
      {steps.map((x, i) => {
        const intent = x.kind === "page" && isIntent(x.path);
        return (
          <li key={`${x.kind}${x.at}${i}`} className={ROW}>
            <span className="aw-num w-16 shrink-0 text-note text-muted">{clock(x.at)}</span>
            <span className={`flex shrink-0 [&_svg]:size-3.5 ${x.kind === "form" ? "text-pos" : intent ? "text-brand" : "text-faint"}`} aria-hidden="true">
              <NavIcon name={x.kind === "form" ? "note" : intent ? "target" : "doc"} />
            </span>
            {x.kind === "form" ? (
              <span className="flex-1 text-ui font-medium text-ink">Filled {formName(x.page)}</span>
            ) : (
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                <span className={`text-ui text-ink ${intent ? "font-medium" : ""}`}>{pageName(x.path)}</span>
                {x.path === "/" ? null : <span className="truncate text-tiny text-faint">{x.path}</span>}
              </span>
            )}
            <span className="aw-num shrink-0 text-note text-faint">{x.kind === "page" && x.stay !== null ? duration(x.stay) : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

// ─────────────── accounts ───────────────

const RULE_ICON: Record<string, string> = { demoForm: "calendar", form: "note", demo: "target", pricing: "dollar", people: "user", compare: "swap", return: "clock", ai: "spark", read: "doc" };

/** Every scoring rule on its own line with what it gave, so the score explains itself. */
function ScoreRules({ a }: { a: Account }) {
  return (
    <ul className="flex flex-col">
      {criteriaOf(a.reasons).map((r) => {
        const on = r.points > 0;
        return (
          <li key={r.rule} className={ROW}>
            <span className={`flex shrink-0 [&_svg]:size-3.5 ${on ? "text-brand" : "text-faint"}`} aria-hidden="true">
              <NavIcon name={RULE_ICON[r.rule]} />
            </span>
            <span className={`min-w-0 flex-1 text-ui ${on ? "text-ink" : "text-faint"}`}>
              {r.label}
              {r.count > 1 ? <span className="aw-num ml-2 text-note text-muted">{`${r.count} times`}</span> : null}
            </span>
            {on ? (
              <span className="hidden h-1 w-16 overflow-hidden rounded-full bg-surface-2 sm:block" aria-hidden="true">
                <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (r.points / 30) * 100)}%` }} />
              </span>
            ) : null}
            <span className={`aw-num w-9 text-right text-ui ${on ? "font-medium text-ink" : "text-faint"}`}>{on ? `+${r.points}` : "0"}</span>
          </li>
        );
      })}
      {a.capped ? <li className="py-2 text-note text-muted">Capped at 100</li> : null}
    </ul>
  );
}

const touchSource = (t: Touch) => (t.kind === "form" ? "Form" : sourceName({ source: t.source ?? "Direct", referrer: t.referrer ?? "" }));
const touchText = (t: Touch) =>
  t.kind === "form" ? `Filled ${formName(t.page ?? "/")}` : t.source === "Direct" || !t.source ? "Visited directly" : `Visited from ${cameFrom({ source: t.source, referrer: t.referrer ?? "" }) || t.source}`;

function AccountPanel({ a, onVisit, onClose }: { a: Account; onVisit: (id: string) => void; onClose: () => void }) {
  const now = a.lastSeen;
  const channels = [...new Map(a.touches.filter((t) => t.kind === "visit").map((t) => [touchSource(t), t] as const)).entries()];
  const touch = (t: Touch | null) =>
    t ? (
      <span className="inline-flex flex-wrap items-center gap-2">
        {t.kind === "visit" ? <SourceMark v={{ source: t.source ?? "Direct", referrer: t.referrer ?? "" }} /> : null}
        {touchText(t)}
        <span className="text-muted">{dayLabel(t.at, now)}</span>
      </span>
    ) : (
      <span className="text-faint">Not a lead yet</span>
    );
  return (
    <SidePanel title={a.name} kicker="Account" onClose={onClose}>
      <div className="flex flex-col gap-7">
        <div className="flex flex-col">
          <Prop name="Domain" icon="globe">
            <a href={`https://${a.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 hover:underline">
              <Logo domain={a.domain} name={a.name} size={18} />
              {a.domain}
            </a>
          </Prop>
          <Prop name="Score" icon="gauge">
            <ScoreValue a={a} />
            <Trend a={a} />
          </Prop>
          <Prop name="Stage" icon="tag">
            <StageTag stage={a.stage} />
          </Prop>
          <Prop name="People" icon="user" top={a.people.length > 2}>
            {a.people.length ? (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-1.5">
                {a.people.map((p) => (
                  <span key={p.email} className="inline-flex items-center gap-1.5">
                    <Face name={p.name} size={20} src={avatarOf(p.email)} />
                    {p.name}
                  </span>
                ))}
              </span>
            ) : (
              <span className="text-faint">No names yet</span>
            )}
          </Prop>
          <Prop name="Visits" icon="eye">
            <span>
              {a.visits}
              {a.unnamed ? <span className="text-muted">{a.unnamed === a.visits ? ", all unnamed" : `, ${a.unnamed} unnamed`}</span> : null}
            </span>
          </Prop>
          {placeOf(a) ? (
            <Prop name="Place" icon="pin">
              <Place x={a} />
            </Prop>
          ) : null}
          <Prop name="First touch" icon="compass">
            {touch(a.firstTouch)}
          </Prop>
          <Prop name="Lead from" icon="note">
            {touch(a.leadFrom)}
          </Prop>
          <Prop name="Channels" icon="chain">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {channels.map(([name, t]) => (
                <span key={name} className="inline-flex items-center gap-1.5">
                  <SourceMark v={{ source: t.source ?? "Direct", referrer: t.referrer ?? "" }} />
                  {name}
                </span>
              ))}
            </span>
          </Prop>
          <Prop name="Last seen" icon="calendar">
            {`${dayLabel(a.lastSeen, now)}, ${clock(a.lastSeen)}`}
          </Prop>
        </div>
        <Section title="Score">
          <ScoreRules a={a} />
        </Section>
        <Section title="Journey" count={a.touches.length}>
          <Journey a={a} onVisit={onVisit} />
        </Section>
        <Section title="People" count={a.people.length}>
          <People a={a} />
        </Section>
      </div>
    </SidePanel>
  );
}

type Row = { kind: "touch"; t: Touch } | { kind: "milestone"; m: Milestone };

/** Every touch in order, one line each, with a marker where the account crossed a stage. A touch opens its visit. */
function Journey({ a, onVisit }: { a: Account; onVisit: (id: string) => void }) {
  const now = a.lastSeen;
  const rows: Row[] = [...a.touches.map((t) => ({ kind: "touch" as const, t })), ...a.milestones.filter((m) => m.label !== "First visit").map((m) => ({ kind: "milestone" as const, m }))].sort(
    (x, y) => (x.kind === "touch" ? x.t.at : x.m.at) - (y.kind === "touch" ? y.t.at : y.m.at) || (x.kind === "milestone" ? 1 : -1),
  );
  return (
    <ol className="flex flex-col">
      {rows.map((r) => {
        if (r.kind === "milestone")
          return (
            <li key={`m-${r.m.label}`} className={ROW}>
              <span className="aw-num w-20 shrink-0 text-note text-muted">{dayLabel(r.m.at, now)}</span>
              <span className="flex shrink-0 text-pos [&_svg]:size-3.5" aria-hidden="true">
                <NavIcon name="check" />
              </span>
              {r.m.label in STAGE_TONE ? (
                <span className="flex items-center gap-2 text-ui text-muted">
                  Moved to <StageTag stage={r.m.label as Stage} />
                </span>
              ) : (
                <span className="text-ui font-medium text-ink">{r.m.label}</span>
              )}
            </li>
          );
        const t = r.t;
        return (
          <li key={t.id} className="border-b border-rule-faint last:border-0">
            <button type="button" onClick={() => onVisit(t.visitId)} className="-mx-1.5 flex w-[calc(100%+12px)] items-start gap-3 rounded-aw-xs px-1.5 py-2.5 text-left hover:bg-surface-2">
              <span className="aw-num w-20 shrink-0 pt-0.5 text-note text-muted">{dayLabel(t.at, now)}</span>
              <span className="flex shrink-0 pt-0.5">
                {t.kind === "form" ? (
                  <span className="flex size-4 items-center justify-center text-pos [&_svg]:size-3.5" aria-hidden="true">
                    <NavIcon name="note" />
                  </span>
                ) : (
                  <SourceMark v={{ source: t.source ?? "Direct", referrer: t.referrer ?? "" }} size={16} />
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-ui text-ink">
                  <span className={t.kind === "form" ? "font-medium" : ""}>{touchText(t)}</span>
                  <span className="ml-1.5 text-muted">{t.who ?? "Someone unnamed"}</span>
                </span>
                {t.pages?.length ? <PagePath paths={t.pages} max={5} /> : null}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** The people at the account who gave their email, and what each did. */
function People({ a }: { a: Account }) {
  if (!a.people.length) return <p className="aw-small py-1.5">No names yet. A name shows once someone from {a.name} fills in a form on your site.</p>;
  return (
    <ul className="flex flex-col">
      {a.people.map((p) => {
        const theirs = a.touches.filter((t) => t.who === p.name);
        return (
          <li key={p.email} className={ROW}>
            <Face name={p.name} size={24} src={avatarOf(p.email)} />
            <span className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="text-ui font-medium text-ink">{p.name}</span>
              <a href={`mailto:${p.email}`} className="truncate text-note text-muted hover:underline">
                {p.email}
              </a>
            </span>
            <span className="aw-num shrink-0 text-note text-muted">{`${count(theirs.length, "touch", "touches")}${theirs.length ? ` · ${ago(theirs.at(-1)!.at)}` : ""}`}</span>
          </li>
        );
      })}
    </ul>
  );
}
