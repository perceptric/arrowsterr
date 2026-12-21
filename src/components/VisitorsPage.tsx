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
  sourceName,
  storyOf,
  visitsFrom,
  type Account,
  type Milestone,
  type Stage,
  type Touch,
  type Visit,
} from "@/lib/visitorAccounts";
import { cleanDomain, type Source } from "@/lib/visits";
import { AiCrawlers } from "./AiCrawlers";
import { Drawing, EmptyScreen } from "./Drawing";
import { Copy, PLATFORMS, snippetFor } from "./InstallGuide";
import { NavIcon } from "./NavIcon";
import { Sheet, type Col } from "./Sheet";
import { Button, buttonClass, Card, Chevron, ErrorNote, favicon, Field, IconButton, Input, Prop, Seg, SidePanel, StatStrip, Tabs, Tag, Thinking, toast, type TagTone } from "./ui";

// Visibility › Visitors (docs/visitors.md): which companies visit the brand's site and what they read, the way
// Claritia's Visitors works. Before the tag is in, a setup wizard with one question per screen beside a preview of
// what's coming. After, the key numbers, the top accounts, then two views: Accounts (every company's visits in one
// line, with a score out of 100 and a stage) and Visits (one visitor on one day). A person's name shows only when
// they filled in a form on the site themselves. Nothing moves until a click.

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
const num = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string) => `${num(n)} ${one}${n === 1 ? "" : "s"}`;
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
            <EmptyScreen drawing="visitors" title="Visitors" fill={false}>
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

/** A person as their initials on soft blue. */
function Face({ name, size = 24 }: { name: string; size?: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-brand-pale font-semibold text-brand ring-2 ring-paper" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} title={name} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

function Faces({ names, max = 3 }: { names: string[]; max?: number }) {
  return (
    <span className="flex items-center">
      {names.slice(0, max).map((n, i) => (
        <span key={n} className={i ? "-ml-1.5" : ""}>
          <Face name={n} size={22} />
        </span>
      ))}
      {names.length > max ? <span className="aw-num ml-1.5 text-[12px] text-muted">+{names.length - max}</span> : null}
    </span>
  );
}

/** Who a visit is, as a mark: the person, else the company, else a pin for a place. */
function VisitorMark({ v, size = 28 }: { v: Visit; size?: number }) {
  if (v.person) return <Face name={v.person.name} size={size} />;
  if (v.company) return <Logo domain={v.company.domain} name={v.company.name} size={size} />;
  return (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-surface-2 text-faint" style={{ width: size, height: size }} aria-hidden="true">
      <NavIcon name="pin" />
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
          <span className="aw-num leading-none font-semibold tracking-tight text-ink" style={{ fontSize: Math.round(size * 0.28) }}>
            {score}
          </span>
          <span className="aw-num mt-1 text-[11px] text-faint">/100</span>
        </span>
      ) : null}
    </span>
  );
}

function StageTag({ stage }: { stage: Stage }) {
  return (
    <Tag tone={STAGE_TONE[stage]}>
      <span className="mr-1.5 inline-block size-1.5 rounded-full bg-current align-middle" aria-hidden="true" />
      {stage}
    </Tag>
  );
}

function Trend({ a }: { a: Account }) {
  const d = a.score - a.scoreWeekAgo;
  if (!d) return null;
  return (
    <span className={`aw-num text-[12px] ${d > 0 ? "text-pos" : "text-muted"}`} title={`${a.scoreWeekAgo} a week ago`}>
      {`${d > 0 ? "↑" : "↓"} ${Math.abs(d)} this week`}
    </span>
  );
}

/** The green live dot. It holds still under reduced motion. */
function Beacon() {
  return (
    <span className="relative flex size-2 shrink-0" aria-hidden="true">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-pos opacity-50 motion-reduce:animate-none" />
      <span className="relative inline-flex size-2 rounded-full bg-pos" />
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
    <span className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[12px]" title={paths.map(pageName).join(" › ")}>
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

/** A small number over its label, for the tops of panels. */
function Mini({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-aw-lg bg-surface-2 px-3.5 py-3">
      <span className="aw-micro text-muted">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-[14px] font-semibold text-ink">{children}</span>
    </div>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="aw-h4 flex items-center gap-2">
        {title}
        {count !== undefined ? <span className="aw-num text-[12px] font-normal text-faint">{count}</span> : null}
      </h3>
      {children}
    </section>
  );
}

function Counted({ label, n }: { label: string; n: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {label}
      <span className="aw-num text-[12px] text-faint">{n}</span>
    </span>
  );
}

// ─────────────── setup ───────────────

// One question per screen under a progress bar, with Back at the top: your site, what it's built with, how the tag
// goes in, then the tag (or the email to a developer), then a check that the tag is live. A preview of the visits to
// come sits beside it, so it's clear what the tag is for.

type Screen = "site" | "built" | "how" | "copy" | "developer" | "live";
const STEP: Record<Screen, number> = { site: 1, built: 2, how: 3, copy: 4, developer: 4, live: 5 };
const BACK: Record<Screen, Screen | null> = { site: null, built: "site", how: "built", copy: "how", developer: "how", live: "how" };
const BUILDER_LOGO: Record<string, string> = {
  wordpress: "/logos/wordpress.png",
  shopify: "/logos/shopify.png",
  webflow: "/logos/webflow.png",
  framer: "/logos/framer.png",
  wix: favicon("wix.com"),
  squarespace: favicon("squarespace.com"),
  gtm: favicon("tagmanager.google.com"),
};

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
  const where = p.id === "other" ? "your site" : p.label;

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
    <div className="grid overflow-hidden rounded-aw-xl bg-paper shadow-aw lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="flex min-h-[460px] flex-col gap-7 p-8 sm:p-10">
        <div className="flex items-center gap-3">
          <span className="flex size-8 items-center">
            {back ? (
              <IconButton label="Go back" size="sm" onClick={() => go(back)}>
                <Chevron dir="left" size={16} className="" />
              </IconButton>
            ) : null}
          </span>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Setup" aria-valuenow={STEP[screen]} aria-valuemin={1} aria-valuemax={5}>
            <div className="h-full rounded-full bg-brand transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${(STEP[screen] / 5) * 100}%` }} />
          </div>
          <span className="aw-micro aw-num w-16 text-right text-muted">{`Step ${STEP[screen]} of 5`}</span>
        </div>

        <div key={screen} className="flex max-w-[480px] animate-[aw-rise_280ms_ease-out] flex-col gap-6 motion-reduce:animate-none">
          {screen === "site" ? (
            <>
              <StepHead title="Your site" sub="Start with the domain your visitors land on. You'll see the companies that come by, the pages they read and who fills in your forms." />
              <Field label="Domain" htmlFor="visitors-domain">
                <span className="relative flex items-center">
                  <span className="pointer-events-none absolute left-2">{typed ? <Logo domain={typed} size={20} /> : <span className="flex size-5 items-center justify-center text-faint [&_svg]:size-4"><NavIcon name="globe" /></span>}</span>
                  <Input id="visitors-domain" className="h-10 pl-10 text-[14px]" value={domain} placeholder="acme.com" autoFocus onChange={(e) => setDomain(e.target.value)} onKeyDown={(e) => e.key === "Enter" && typed && void saveSite()} />
                </span>
              </Field>
              <span>
                <Button variant="primary" size="lg" disabled={!typed || busy} onClick={() => void saveSite()}>
                  Continue
                </Button>
              </span>
            </>
          ) : screen === "built" ? (
            <>
              <StepHead title="Site builder" sub={`What is ${site?.domain ?? "your site"} built with? We'll show the steps for it.`} />
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {PLATFORMS.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    aria-pressed={platform === x.id}
                    onClick={() => {
                      setPlatform(x.id);
                      go("how");
                    }}
                    className={`flex flex-col items-center gap-2.5 rounded-aw-lg px-2 py-4 text-center text-[12px] font-medium transition-colors ${platform === x.id ? "bg-brand-pale text-brand shadow-aw-sm" : "bg-paper text-body shadow-aw-sm hover:bg-surface-2"}`}
                  >
                    {BUILDER_LOGO[x.id] ? (
                      <Logo domain={x.id} name={x.label} size={36} src={BUILDER_LOGO[x.id]} />
                    ) : (
                      <span className="flex size-9 items-center justify-center rounded-aw bg-surface-2 text-muted [&_svg]:size-4">
                        <NavIcon name="code" />
                      </span>
                    )}
                    {x.id === "other" ? "Something else" : x.label}
                  </button>
                ))}
              </div>
            </>
          ) : screen === "how" ? (
            <>
              <StepHead title="Install" sub="The tag is one line of code. Pick whoever has access to the site." />
              <div className="flex flex-col gap-2.5">
                <Choice icon="code" title="Add it yourself" sub={`Copy one line into ${p.id === "other" ? "your site's header" : p.label}. It takes about 2 minutes.`} onClick={() => go("copy")} />
                <Choice icon="send" title="Send it to your developer" sub="We'll email them the tag and where it goes." onClick={() => go("developer")} />
              </div>
            </>
          ) : screen === "copy" ? (
            <>
              <StepHead title={`Tag for ${where}`} sub={feed.websiteId ? "Already have the Arrowsterr tag? Swap it for this one, so analytics and Visitors share one line." : undefined} />
              <div className="overflow-hidden rounded-aw-lg bg-surface-2">
                <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-2">
                  <span className="aw-micro text-muted">{"Paste into <head>"}</span>
                  <Copy text={tag} />
                </div>
                <pre className="m-0 px-4 py-3.5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">{tag}</pre>
              </div>
              <ol className="flex flex-col gap-3">
                {p.steps.map((s, i) => (
                  <li key={s} className="flex gap-3 text-[13px] text-body">
                    <span className="aw-num flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-pale text-[12px] font-semibold text-brand">{i + 1}</span>
                    <span className="pt-0.5">{s}</span>
                  </li>
                ))}
              </ol>
              <span>
                <Button variant="primary" size="lg" onClick={() => go("live")}>
                  Continue
                </Button>
              </span>
            </>
          ) : screen === "developer" ? (
            <>
              <StepHead title="Developer" sub={sentTo ? undefined : "We'll send them the tag, where it goes and a short note on what it does."} />
              {sentTo ? (
                <div className="flex items-center gap-3 rounded-aw-lg bg-pos-bg px-4 py-3.5 text-[13px] text-ink">
                  <span className="flex size-7 items-center justify-center rounded-full bg-paper text-pos shadow-aw-sm [&_svg]:size-4">
                    <NavIcon name="check" />
                  </span>
                  Sent to {sentTo}. Once they&apos;ve added it, check that it&apos;s live.
                </div>
              ) : (
                <Field label="Their email" htmlFor="visitors-dev">
                  <Input id="visitors-dev" className="h-10 text-[14px]" type="email" value={email} placeholder="dev@acme.com" autoFocus onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && email.includes("@") && void sendMail()} />
                </Field>
              )}
              <span>
                {sentTo ? (
                  <Button variant="primary" size="lg" onClick={() => go("live")}>
                    Continue
                  </Button>
                ) : (
                  <Button variant="primary" size="lg" disabled={!email.includes("@") || busy} onClick={() => void sendMail()}>
                    {busy ? "Sending..." : "Send email"}
                  </Button>
                )}
              </span>
            </>
          ) : (
            <>
              <Radar domain={site?.domain ?? ""} />
              <StepHead title="Go live" sub={`Once the tag is published, we'll find it on ${site?.domain}. Your first visitor shows up seconds after that.`} />
              <span className="flex flex-wrap gap-2">
                <Button variant="primary" size="lg" disabled={busy} onClick={() => void check()}>
                  {busy ? "Checking..." : "Check now"}
                </Button>
                <a className={buttonClass("secondary", "lg")} href={`https://${site?.domain}`} target="_blank" rel="noreferrer">
                  Open {site?.domain}
                </a>
              </span>
              {note ? <p className="rounded-aw-lg bg-warn-bg px-4 py-3 text-[13px] text-ink">{note}</p> : null}
            </>
          )}
          {err ? (
            <p className="text-[13px] text-neg" role="alert">
              {err}
            </p>
          ) : null}
        </div>
      </div>
      <Preview />
    </div>
  );
}

function StepHead({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h2 className="aw-h2">{title}</h2>
      {sub ? <p className="text-[14px] leading-relaxed text-muted">{sub}</p> : null}
    </div>
  );
}

function Choice({ icon, title, sub, onClick }: { icon: string; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="group flex items-center gap-4 rounded-aw-lg bg-paper p-4 text-left shadow-aw transition-colors hover:bg-surface-2">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-pale text-brand [&_svg]:size-[18px]">
        <NavIcon name={icon} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[14px] font-semibold text-ink">{title}</span>
        <span className="text-[12px] text-muted">{sub}</span>
      </span>
      <span className="text-faint transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none">
        <Chevron dir="right" size={16} className="" />
      </span>
    </button>
  );
}

// What the page will look like, beside the setup. Made-up companies, so nobody reads it as real data.
const SAMPLE: { name: string; sub: string; score: number; stage: Stage; pages: string[]; from: string; via: Pick<Visit, "source" | "referrer"> }[] = [
  { name: "Northwind Labs", sub: "Jane Cooper booked a demo", score: 82, stage: "Ready to buy", pages: ["/", "/pricing", "/demo"], from: "2 min ago", via: { source: "AI", referrer: "chatgpt.com" } },
  { name: "Globex", sub: "3 people this week", score: 44, stage: "Engaged", pages: ["/blog", "/compare/semrush"], from: "18 min ago", via: { source: "Search", referrer: "google.com" } },
  { name: "Initech", sub: "First visit", score: 12, stage: "Aware", pages: ["/"], from: "1 hr ago", via: { source: "LinkedIn", referrer: "linkedin.com" } },
];

function Preview() {
  return (
    <aside className="relative flex flex-col gap-4 overflow-hidden border-t border-rule bg-surface-2 p-8 lg:border-t-0 lg:border-l" aria-label="Preview">
      <div className="flex items-center justify-between">
        <span className="aw-micro text-muted">Preview</span>
        <span className="flex items-center gap-1.5 text-[12px] text-muted">
          <Beacon />
          Live
        </span>
      </div>
      <div className="flex justify-center opacity-90">
        <Drawing kind="visitors" size={180} />
      </div>
      <ul className="flex flex-col gap-2.5">
        {SAMPLE.map((s, i) => (
          <li key={s.name} className="flex animate-[aw-rise_400ms_ease-out_both] flex-col gap-2 rounded-aw-lg bg-paper p-3.5 shadow-aw motion-reduce:animate-none" style={{ animationDelay: `${150 + i * 140}ms` }}>
            <div className="flex items-center gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-aw bg-surface-2 text-[12px] font-semibold text-muted">{s.name.charAt(0)}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[13px] font-semibold text-ink">{s.name}</span>
                <span className="text-[12px] text-muted">{s.sub}</span>
              </span>
              <Ring score={s.score} size={26} />
              <span className="aw-num w-6 text-right text-[13px] font-semibold text-ink">{s.score}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <PagePath paths={s.pages} max={3} />
              <span className="flex shrink-0 items-center gap-1.5 text-[12px] text-faint">
                <SourceMark v={s.via} size={14} />
                {s.from}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}

function TagPanel({ feed, site, onClose }: { feed: Feed; site: Site; onClose: () => void }) {
  const tag = snippetFor(window.location.origin, feed.websiteId, site.domain, site.key);
  return (
    <SidePanel title="Arrowsterr tag" kicker={site.domain} onClose={onClose} narrow>
      <div className="flex flex-col gap-4">
        <p className="aw-small">This one line runs analytics and Visitors. It goes in the head of every page.</p>
        <div className="overflow-hidden rounded-aw-lg bg-surface-2">
          <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-2">
            <span className="aw-micro text-muted">{"Paste into <head>"}</span>
            <Copy text={tag} />
          </div>
          <pre className="m-0 px-4 py-3.5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">{tag}</pre>
        </div>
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
  const [q, setQ] = useState("");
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
  // Visits a day over the last 14 days, oldest first, for the trend line.
  const spark = Array.from({ length: 14 }, (_, i) => {
    const day = Math.floor(newest / DAY_MS) - 13 + i;
    return visits.filter((v) => Math.floor(v.at / DAY_MS) === day).length;
  });
  const top = accounts.filter((a) => a.score > 0).slice(0, 3);

  const head = (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1.5">
        <h1 className="aw-h2">Visitors</h1>
        {site ? (
          <span className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
            <Beacon />
            <span>
              Live on{" "}
              <a href={`https://${site.domain}`} target="_blank" rel="noreferrer" className="font-medium text-ink hover:underline">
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
        {head}
        <Card>
          <div className="flex flex-col items-center gap-4 py-14 text-center" role="status">
            <Radar domain={site?.domain ?? ""} />
            <div className="flex flex-col gap-1">
              <span className="aw-h4">Listening for visits</span>
              <span className="aw-small">Your first visitor shows up here a few seconds after they land.</span>
            </div>
          </div>
        </Card>
      </div>
    );

  const term = q.trim().toLowerCase();
  const fits = (...parts: (string | null | undefined)[]) => !term || parts.filter(Boolean).join(" ").toLowerCase().includes(term);
  const visitRows = visits.filter((v) => inShow(show, v) && fits(nameOf(v), v.company?.domain, v.person?.email, v.city, v.referrer, ...v.pages.map((p) => pageName(p.path))));
  const accountRows = accounts.filter((a) => (stage === "all" || a.stage === stage) && fits(a.name, a.domain, a.city, ...a.people.map((p) => p.name)));

  const visitCols: Col<Visit>[] = [
    {
      id: "visitor",
      label: "Visitor",
      type: "text",
      value: nameOf,
      width: 300,
      cell: (v) => (
        <span className="flex min-w-0 items-center gap-2.5 py-1">
          <VisitorMark v={v} size={28} />
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-2">
              <span className={`font-medium ${v.company || v.person ? "text-ink" : "text-muted"}`}>{nameOf(v)}</span>
              {v.person ? <Tag tone="pos">Form</Tag> : null}
            </span>
            <span className="text-[12px] text-muted">{v.person ? [v.company?.name, placeOf(v)].filter(Boolean).join(" · ") || v.person.email : v.company ? [v.company.domain, placeOf(v)].filter(Boolean).join(" · ") : "Home or phone network"}</span>
          </span>
        </span>
      ),
    },
    { id: "pages", label: "Pages", type: "text", value: (v) => v.pages.map((p) => pageName(p.path)).join(", "), width: 340, cell: (v) => <PagePath paths={v.pages.map((p) => p.path)} max={4} /> },
    { id: "source", label: "Source", type: "list", value: (v) => sourceName(v), cell: (v) => <SourceCell v={v} /> },
    { id: "active", label: "Active", type: "number", value: (v) => v.active, cell: (v) => <span className="text-muted">{duration(v.active)}</span> },
    { id: "when", label: "When", type: "date", value: (v) => new Date(v.last).toISOString(), cell: (v) => <span className="text-muted">{ago(v.last)}</span> },
  ];
  const accountCols: Col<Account>[] = [
    {
      id: "account",
      label: "Account",
      type: "text",
      value: (a) => a.name,
      width: 280,
      cell: (a) => (
        <span className="flex min-w-0 items-center gap-2.5 py-1">
          <Logo domain={a.domain} name={a.name} size={28} />
          <span className="flex min-w-0 flex-col">
            <span className="font-medium text-ink">{a.name}</span>
            <span className="text-[12px] text-muted">{[a.domain, placeOf(a)].filter(Boolean).join(" · ")}</span>
          </span>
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
          <Ring score={a.score} size={20} stroke={3} />
          <span className="aw-num w-6 text-right font-semibold text-ink">{a.score}</span>
        </span>
      ),
    },
    { id: "stage", label: "Stage", type: "list", value: (a) => a.stage, options: ["Ready to buy", "Engaged", "Aware"], cell: (a) => <StageTag stage={a.stage} /> },
    {
      id: "people",
      label: "People",
      type: "text",
      value: (a) => a.people.map((p) => p.name).join(", "),
      cell: (a) =>
        a.people.length ? (
          <span className="flex items-center gap-2">
            <Faces names={a.people.map((p) => p.name)} />
            <span className="text-body">{a.people.length === 1 ? a.people[0].name : plural(a.people.length, "person").replace("persons", "people")}</span>
          </span>
        ) : (
          <span className="text-faint">{plural(a.unnamed, "unnamed visit")}</span>
        ),
    },
    {
      id: "journey",
      label: "Journey",
      type: "number",
      value: (a) => a.touches.length,
      cell: (a) => (
        <span className="flex items-center gap-1" title={plural(a.touches.length, "touch").replace("touchs", "touches")}>
          {a.touches.slice(-6).map((t) => (
            <TouchDot key={t.id} t={t} />
          ))}
        </span>
      ),
    },
    { id: "last", label: "Last seen", type: "date", value: (a) => new Date(a.lastSeen).toISOString(), cell: (a) => <span className="text-muted">{ago(a.lastSeen)}</span> },
  ];

  return (
    <div className="flex flex-col gap-6">
      {head}
      {error ? <ErrorNote error={error} /> : null}
      <StatStrip
        spark={spark}
        stats={[
          { label: "Visits", value: num(visits.length), sub: fromAi ? `${num(fromAi)} from AI assistants` : "Last 30 days" },
          { label: "Accounts", value: num(accounts.length), sub: "Companies named" },
          { label: "Known people", value: num(people), sub: "From your forms" },
          { label: "Ready to buy", value: num(countStage("Ready to buy")), tone: "pos", sub: "Score of 60 or more" },
        ]}
      />

      {top.length ? (
        <section className="flex flex-col gap-3" aria-labelledby="visitors-top">
          <h2 id="visitors-top" className="aw-h4">
            Top accounts
          </h2>
          <div className="grid gap-3 md:grid-cols-3">
            {top.map((a) => (
              <TopCard key={a.domain} a={a} onOpen={() => setOpenDomain(a.domain)} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <Tabs
          label="View"
          value={viewKey}
          onChange={(v) => {
            setViewKey(v);
            setQ("");
          }}
          options={[
            { id: "accounts", label: <Counted label="Accounts" n={accounts.length} /> },
            { id: "visits", label: <Counted label="Visits" n={visits.length} /> },
          ]}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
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
          <span className="relative w-full sm:w-64">
            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint [&_svg]:size-3.5">
              <NavIcon name="search" />
            </span>
            <Input aria-label={viewKey === "accounts" ? "Search accounts" : "Search visits"} className="pl-8" value={q} placeholder={viewKey === "accounts" ? "Search accounts" : "Search visits"} onChange={(e) => setQ(e.target.value)} />
          </span>
        </div>
        <Card>
          {viewKey === "accounts" ? (
            accountRows.length ? (
              <Sheet id="visitors-accounts" label="Accounts" rows={accountRows} cols={accountCols} rowKey={(a) => a.domain} sort={{ key: "score", desc: true }} onOpen={(a) => setOpenDomain(a.domain)} />
            ) : (
              <NoRows text={term ? `Nothing matches “${q.trim()}”.` : accounts.length ? "No accounts at this stage yet." : "No companies yet. Visits from home and phone networks show under Visits."} onClear={term || stage !== "all" ? () => (setQ(""), setStage("all")) : undefined} />
            )
          ) : visitRows.length ? (
            <Sheet id="visitors-visits" label="Visits" rows={visitRows} cols={visitCols} rowKey={(v) => v.id} sort={{ key: "when", desc: true }} onOpen={(v) => setOpenId(v.id)} />
          ) : (
            <NoRows text={term ? `Nothing matches “${q.trim()}”.` : "None here yet."} onClear={term || show !== "all" ? () => (setQ(""), setShow("all")) : undefined} />
          )}
        </Card>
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
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <p className="aw-small">{text}</p>
      {onClear ? (
        <Button variant="secondary" size="sm" onClick={onClear}>
          Clear filters
        </Button>
      ) : null}
    </div>
  );
}

/** One of the highest-scoring accounts, as a card: who, how hot, and the two biggest reasons. */
function TopCard({ a, onOpen }: { a: Account; onOpen: () => void }) {
  const named = a.people.map((p) => p.name);
  return (
    <button type="button" onClick={onOpen} className="group flex min-w-0 flex-col gap-3.5 rounded-aw-lg bg-paper p-4 text-left shadow-aw transition-colors hover:bg-surface-2">
      <span className="flex items-center gap-3">
        <Logo domain={a.domain} name={a.name} size={36} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[14px] font-semibold text-ink">{a.name}</span>
          <span className="text-[12px] text-muted">{a.domain}</span>
        </span>
        <span className="relative flex items-center justify-center">
          <Ring score={a.score} size={44} stroke={4} />
          <span className="aw-num absolute text-[13px] font-semibold text-ink">{a.score}</span>
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <StageTag stage={a.stage} />
        <Trend a={a} />
      </span>
      <span className="flex flex-wrap gap-1.5">
        {a.reasons.slice(0, 2).map((r) => (
          <span key={r.rule} className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[12px] text-body">
            {r.label}
            <span className="aw-num font-semibold text-ink">{`+${r.points}`}</span>
          </span>
        ))}
      </span>
      <span className="mt-auto flex items-center justify-between gap-2 border-t border-rule-faint pt-3 text-[12px] text-muted">
        <span className="flex min-w-0 items-center gap-2">
          {named.length ? <Faces names={named} max={3} /> : null}
          {named.length ? (named.length === 1 ? named[0] : `${named.length} people`) : plural(a.visits, "visit")}
        </span>
        <span>{ago(a.lastSeen)}</span>
      </span>
    </button>
  );
}

/** One touch as a small dot in the journey column: the source's logo for a visit, a blue form mark for a fill. */
function TouchDot({ t }: { t: Touch }) {
  const label = touchText(t);
  if (t.kind === "form")
    return (
      <span className="flex size-[18px] items-center justify-center rounded-full bg-brand text-white [&_svg]:size-2.5" title={label}>
        <NavIcon name="note" />
      </span>
    );
  return (
    <span className={t.pages?.some(isIntent) ? "" : "opacity-60 grayscale"} title={label}>
      <SourceMark v={{ source: t.source ?? "Direct", referrer: t.referrer ?? "" }} size={18} />
    </span>
  );
}

// ─────────────── one visit ───────────────

function VisitPanel({ v, visits, account, onOpen, onAccount, onClose }: { v: Visit; visits: Visit[]; account?: Account; onOpen: (id: string) => void; onAccount: (domain: string) => void; onClose: () => void }) {
  const related = relatedVisits(v, visits);
  const now = visits.reduce((m, x) => Math.max(m, x.last), v.last);
  return (
    <SidePanel title={nameOf(v)} kicker={v.person ? (v.company?.name ?? "Visit") : `Visit · ${dayLabel(v.at, now)}`} onClose={onClose}>
      <div className="flex flex-col gap-8">
        <div className="flex items-start gap-4">
          <VisitorMark v={v} size={48} />
          <p className="flex-1 pt-1 text-[15px] leading-relaxed text-ink">{storyOf(v)}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Mini label="Pages">{num(v.pages.length)}</Mini>
          <Mini label="Active">{duration(v.active)}</Mini>
          <Mini label="Source">
            <SourceMark v={v} size={16} />
            <span className="min-w-0 break-words">{sourceName(v)}</span>
          </Mini>
          <Mini label="When">{clock(v.at)}</Mini>
        </div>
        {account ? <LeadScore a={account} onOpen={() => onAccount(account.domain)} /> : null}
        <Section title="Pages" count={v.pages.length}>
          <PageTrail v={v} />
        </Section>
        <Section title="About">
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
                <a href={`https://${v.company.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 hover:underline">
                  <Logo domain={v.company.domain} name={v.company.name} size={18} />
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
            <Prop name="Visited" icon="clock">
              {`${dayLabel(v.at, now)}, ${clock(v.at)}`}
            </Prop>
          </div>
        </Section>
        {related.length ? (
          <Section title={v.company ? `Other visits from ${v.company.name}` : "Other visits"} count={related.length}>
            <ul className="flex flex-col gap-2">
              {related.map((x) => (
                <li key={x.id}>
                  <button type="button" onClick={() => onOpen(x.id)} className="flex w-full items-start gap-3 rounded-aw-lg bg-paper p-3 text-left shadow-aw-sm transition-colors hover:bg-surface-2">
                    <SourceMark v={x} size={20} />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-[13px] text-ink">
                        <span className="font-medium">{x.person?.name ?? "Someone"}</span>
                        <span className="ml-1.5 text-muted">{x.source === "Direct" ? "came directly" : `from ${cameFrom(x) || x.source}`}</span>
                      </span>
                      <PagePath paths={x.pages.map((p) => p.path)} max={4} />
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

type TrailStep = { kind: "page"; path: string; at: number; stay: number | null } | { kind: "form"; page: string; at: number };

/** The visit in order on a line: each page with the time spent on it, and the form fill where it happened. */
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
          <li key={`${x.kind}${x.at}${i}`} className="relative flex items-start gap-3.5 pb-5 last:pb-0">
            {i < steps.length - 1 ? <span className="absolute top-7 bottom-0 left-[13px] w-px bg-rule-strong" aria-hidden="true" /> : null}
            <span
              className={`relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full [&_svg]:size-3.5 ${x.kind === "form" ? "bg-brand text-white" : intent ? "bg-brand-pale text-brand" : "bg-paper text-faint shadow-aw-sm"}`}
              aria-hidden="true"
            >
              <NavIcon name={x.kind === "form" ? "note" : intent ? "target" : "doc"} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 pt-1">
              {x.kind === "form" ? (
                <span className="text-[13px] font-semibold text-ink">Filled {formName(x.page)}</span>
              ) : (
                <>
                  <span className={`text-[13px] text-ink ${intent ? "font-semibold" : ""}`}>{pageName(x.path)}</span>
                  {x.path === "/" ? null : <span className="font-mono text-[11px] [overflow-wrap:anywhere] text-faint">{x.path}</span>}
                </>
              )}
            </span>
            <span className="aw-num flex shrink-0 flex-col items-end gap-0.5 pt-1 text-[12px]">
              <span className="text-muted">{clock(x.at)}</span>
              {x.kind === "page" && x.stay !== null ? <span className="text-faint">{duration(x.stay)}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ─────────────── accounts ───────────────

const RULE_ICON: Record<string, string> = { demoForm: "calendar", form: "note", demo: "target", pricing: "dollar", people: "user", compare: "swap", return: "clock", ai: "spark", read: "doc" };

/** Lead scoring: the ring on top, then every rule with what it gave, so the number explains itself. */
function LeadScore({ a, onOpen, named = true }: { a: Account; onOpen?: () => void; named?: boolean }) {
  return (
    <Section title="Lead score">
      <div className="overflow-hidden rounded-aw-lg bg-paper shadow-aw">
        <div className="flex flex-wrap items-center gap-6 bg-surface-2 p-5">
          <Ring score={a.score} size={104} />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2.5">
            {named ? (
              <span className="flex min-w-0 items-center gap-2.5">
                <Logo domain={a.domain} name={a.name} size={24} />
                <span className="text-[15px] font-semibold break-words text-ink">{a.name}</span>
              </span>
            ) : null}
            <span className="flex flex-wrap items-center gap-2">
              <StageTag stage={a.stage} />
              <Trend a={a} />
            </span>
            {onOpen ? (
              <Button variant="secondary" size="sm" onClick={onOpen}>
                Open account
              </Button>
            ) : null}
          </div>
        </div>
        <ul className="flex flex-col px-5 py-1.5">
          {criteriaOf(a.reasons).map((r) => {
            const on = r.points > 0;
            return (
              <li key={r.rule} className="flex min-h-10 items-center gap-3 border-b border-rule-faint last:border-0">
                <span className={`flex size-7 shrink-0 items-center justify-center rounded-full [&_svg]:size-3.5 ${on ? "bg-brand-pale text-brand" : "bg-surface-2 text-faint"}`} aria-hidden="true">
                  <NavIcon name={RULE_ICON[r.rule]} />
                </span>
                <span className={`min-w-0 flex-1 text-[13px] ${on ? "text-ink" : "text-faint"}`}>
                  {r.label}
                  {r.count > 1 ? <span className="aw-num ml-2 text-[12px] text-muted">{`${r.count} times`}</span> : null}
                </span>
                {on ? (
                  <span className="hidden h-1 w-16 overflow-hidden rounded-full bg-surface-2 sm:block" aria-hidden="true">
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (r.points / 30) * 100)}%` }} />
                  </span>
                ) : null}
                <span className={`aw-num w-9 text-right text-[13px] ${on ? "font-semibold text-ink" : "text-faint"}`}>{on ? `+${r.points}` : "0"}</span>
              </li>
            );
          })}
          {a.capped ? <li className="py-2.5 text-[12px] text-muted">Capped at 100</li> : null}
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
  const channels = [...new Map(a.touches.filter((t) => t.kind === "visit").map((t) => [sourceName({ source: t.source ?? "Direct", referrer: t.referrer ?? "" }), t] as const)).entries()];
  const touch = (t: Touch | null) =>
    t ? (
      <span className="inline-flex flex-wrap items-center gap-2">
        {t.kind === "visit" ? <SourceMark v={{ source: t.source ?? "Direct", referrer: t.referrer ?? "" }} /> : null}
        {touchText(t)}
        <span className="text-muted">{dayLabel(t.at, now)}</span>
      </span>
    ) : (
      <span className="text-muted">Not a lead yet</span>
    );
  return (
    <SidePanel title={a.name} kicker="Account" onClose={onClose}>
      <div className="flex flex-col gap-6">
        <div className="flex items-center gap-4">
          <Logo domain={a.domain} name={a.name} size={48} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
              <a href={`https://${a.domain}`} target="_blank" rel="noreferrer" className="font-medium text-ink hover:underline">
                {a.domain}
              </a>
              {placeOf(a) ? <span>{placeOf(a)}</span> : null}
            </span>
            <span className="flex flex-wrap items-center gap-2">
              <StageTag stage={a.stage} />
              <Trend a={a} />
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Mini label="Score">
            <Ring score={a.score} size={18} stroke={3} />
            {a.score}
          </Mini>
          <Mini label="Visits">{num(a.visits)}</Mini>
          <Mini label="People">{num(a.people.length)}</Mini>
          <Mini label="Last seen">{ago(a.lastSeen)}</Mini>
        </div>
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
            <Prop name="People" icon="user">
              {a.people.length ? (
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  {a.people.map((p) => (
                    <span key={p.email} className="inline-flex items-center gap-1.5">
                      <Face name={p.name} size={20} />
                      {p.name}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-muted">No names yet</span>
              )}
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
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {channels.map(([name, t]) => (
                  <span key={name} className="inline-flex items-center gap-1.5">
                    <SourceMark v={{ source: t.source ?? "Direct", referrer: t.referrer ?? "" }} />
                    {name}
                  </span>
                ))}
              </span>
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

/** Every touch in order on a line, with a marker where the account crossed a stage. A touch opens its visit. */
function Journey({ a, onVisit }: { a: Account; onVisit: (id: string) => void }) {
  const now = a.lastSeen;
  const rows: Row[] = [...a.touches.map((t) => ({ kind: "touch" as const, t })), ...a.milestones.filter((m) => m.label !== "First visit").map((m) => ({ kind: "milestone" as const, m }))].sort(
    (x, y) => (x.kind === "touch" ? x.t.at : x.m.at) - (y.kind === "touch" ? y.t.at : y.m.at) || (x.kind === "milestone" ? 1 : -1),
  );
  return (
    <ol className="flex flex-col">
      {rows.map((r, i) => {
        const line = i < rows.length - 1 ? <span className="absolute top-7 bottom-0 left-[13px] w-px bg-rule-strong" aria-hidden="true" /> : null;
        if (r.kind === "milestone")
          return (
            <li key={`m-${r.m.label}`} className="relative flex items-center gap-3.5 pb-5">
              {line}
              <span className="relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full bg-pos-bg text-pos [&_svg]:size-3.5" aria-hidden="true">
                <NavIcon name="check" />
              </span>
              <span className="text-[13px] font-semibold text-ink">{r.m.label}</span>
              <span className="text-[12px] text-muted">{dayLabel(r.m.at, now)}</span>
            </li>
          );
        const t = r.t;
        return (
          <li key={t.id} className="relative pb-5 last:pb-0">
            {line}
            <button type="button" onClick={() => onVisit(t.visitId)} className="relative flex w-full items-start gap-3.5 rounded-aw text-left hover:bg-surface-2">
              {t.kind === "form" ? (
                <span className="relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-white [&_svg]:size-3.5" aria-hidden="true">
                  <NavIcon name="note" />
                </span>
              ) : (
                <span className="relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full bg-paper shadow-aw-sm">
                  <SourceMark v={{ source: t.source ?? "Direct", referrer: t.referrer ?? "" }} size={16} />
                </span>
              )}
              <span className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
                <span className="text-[13px] text-ink">
                  <span className="font-medium">{touchText(t)}</span>
                  <span className="ml-1.5 text-muted">{t.who ?? "Someone unnamed"}</span>
                </span>
                {t.pages?.length ? <PagePath paths={t.pages} max={5} /> : null}
              </span>
              <span className="aw-num shrink-0 pt-1 text-right text-[12px] text-muted">
                {dayLabel(t.at, now)}
                <br />
                <span className="text-faint">{clock(t.at)}</span>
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
  if (!a.people.length) return <p className="aw-small">No names yet. A name shows once someone from {a.name} fills in a form on your site.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {a.people.map((p) => {
        const theirs = a.touches.filter((t) => t.who === p.name);
        return (
          <li key={p.email} className="flex items-center gap-3 rounded-aw-lg bg-paper p-3 shadow-aw-sm">
            <Face name={p.name} size={32} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[13px] font-semibold text-ink">{p.name}</span>
              <a href={`mailto:${p.email}`} className="text-[12px] [overflow-wrap:anywhere] text-muted hover:underline">
                {p.email}
              </a>
            </span>
            <span className="flex shrink-0 flex-col items-end text-[12px]">
              <span className="aw-num text-ink">{plural(theirs.length, "touch").replace("touchs", "touches")}</span>
              <span className="text-muted">{theirs.length ? ago(theirs.at(-1)!.at) : ""}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
