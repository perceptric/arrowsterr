"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { KEY_ACTIONS, visitsOf, type Label, type SourceKind, type Step, type Visitor } from "@/lib/journey";
import type { RunAuth } from "@/lib/runner";
import type { View } from "@/lib/view";
import { explain, SOURCE_LABEL, type IdentifiedVisitor } from "@/lib/visitorId";
import { Sheet, type Col } from "./Sheet";
import { useStash } from "@/lib/stash";
import { AiCrawlers } from "./AiCrawlers";
import { askConfirm } from "./Dialogs";
import { EmptyScreen } from "./Drawing";
import { Copy, InstallGuide, snippetFor } from "./InstallGuide";
import { Button, Card, ChipsInput, ErrorNote, favicon, Field, Seg, SidePanel, StatStrip, Switch, Tabs, Tag, Thinking, toast, type TagTone } from "./ui";
import { errorText, httpError } from "@/lib/errors";

// Visibility › Visitors: every visitor to the brand's site, with the company and person behind them when
// Visitor ID knows (docs/visitor-id.md). Two views: People (one row per visitor) and Companies (visitors grouped
// by company). Opening a visitor shows their path and, in plain words, how we know who they are.

type Settings = { companies: boolean; people: boolean; teamDomains: string[]; blocked: string[] };
type ListData = { visitors: IdentifiedVisitor[]; detail: string; settings: Settings; websiteId: string; vendor: { ready: boolean; companyData: boolean } };
type Call = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;

const LABEL_TONE: Record<Label, TagTone> = { Hot: "neg", Warm: "warn", Cold: "muted" };
const KIND: Record<SourceKind, string> = { ai: "AI", search: "Search", social: "Social", referral: "Link", direct: "Direct" };
const ACTION_ICON: Record<string, string> = { "Form submit": "📝", "Booking click": "📅", "Email click": "✉️", "Phone click": "📞", "CTA click": "👆", "Outbound click": "↗", "Scrolled 50%": "⇣", "Scrolled 90%": "⇊", Identified: "🪪" };
const HIDDEN_EVENTS = new Set(["Consent"]);

const regionName = (() => {
  try {
    const n = new Intl.DisplayNames(["en"], { type: "region" });
    return (c: string | null) => (c ? (n.of(c.toUpperCase()) ?? c) : "");
  } catch {
    return (c: string | null) => c ?? "";
  }
})();
const flag = (c: string | null) => (c && /^[a-z]{2}$/i.test(c) ? String.fromCodePoint(...[...c.toUpperCase()].map((ch) => 127397 + ch.charCodeAt(0))) : "");
const duration = (sec: number) => {
  if (sec < 1) return "–";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? `${m}m ${s}s` : `${s}s`;
};
const ago = (iso: string) => {
  const d = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(d)) return "–";
  if (d < 3600) return `${Math.max(1, Math.round(d / 60))}m ago`;
  if (d < 86400) return `${Math.round(d / 3600)}h ago`;
  return `${Math.round(d / 86400)}d ago`;
};
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const known = (v: IdentifiedVisitor) => (v.match.state === "linked" || v.match.state === "shared") && Boolean(v.match.person);
const team = (v: IdentifiedVisitor) => v.match.state === "team";
/** The visitor's name: the person's email when we know it, else their fun name. */
const nameOf = (v: IdentifiedVisitor) => (known(v) ? v.match.person!.email : v.name);

/** The visitor's avatar: their emoji on their color. */
export function Avatar({ v, size = 26 }: { v: Pick<Visitor, "emoji" | "color" | "name">; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size, background: `${v.color}1f`, boxShadow: `inset 0 0 0 1px ${v.color}55`, fontSize: size * 0.55 }}
    >
      {v.emoji}
    </span>
  );
}

/** The tag beside a known person: how they were matched, or that a browser was shared. */
function PersonTag({ v }: { v: IdentifiedVisitor }) {
  if (team(v)) return <Tag tone="muted">Your team</Tag>;
  if (!known(v)) return null;
  const p = v.match.person!;
  return (
    <>
      <Tag tone={p.source === "identify_signed" ? "pos" : p.source === "form" ? "brand" : "warn"}>{SOURCE_LABEL[p.source]}</Tag>
      {v.match.state === "shared" ? <Tag tone="warn">Shared</Tag> : null}
    </>
  );
}

function CompanyCell({ v }: { v: IdentifiedVisitor }) {
  if (!v.company) return <span className="text-muted">Unknown{v.country ? ` · ${regionName(v.country)}` : ""}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={favicon(v.company.domain)} alt="" width={16} height={16} className="shrink-0 rounded-aw-xs" />
      <span className="truncate">{v.company.name}</span>
      {v.company.source !== "email" ? <Tag tone="muted">By network</Tag> : null}
    </span>
  );
}

type Preset = "all" | "company" | "known" | "ai" | "unknown" | "team";
const PRESETS: { id: Preset; label: string }[] = [
  { id: "all", label: "All" },
  { id: "company", label: "With a company" },
  { id: "known", label: "Known people" },
  { id: "ai", label: "From AI" },
  { id: "unknown", label: "Unknown" },
  { id: "team", label: "Your team" },
];
const presetOf: Record<Preset, (v: IdentifiedVisitor) => boolean> = {
  all: (v) => !team(v),
  company: (v) => !team(v) && Boolean(v.company),
  known: (v) => !team(v) && known(v),
  ai: (v) => !team(v) && v.sourceKind === "ai",
  unknown: (v) => !team(v) && !v.company && !known(v),
  team,
};

type CompanyRow = { domain: string; name: string; source: string; visitors: IdentifiedVisitor[]; people: number; visits: number; views: number; best: IdentifiedVisitor; intent: string[]; lastAt: string };
function companiesOf(vs: IdentifiedVisitor[]): CompanyRow[] {
  const by = new Map<string, IdentifiedVisitor[]>();
  for (const v of vs) if (v.company) by.set(v.company.domain, [...(by.get(v.company.domain) ?? []), v]);
  return [...by].map(([domain, list]) => {
    const best = [...list].sort((a, b) => b.score - a.score)[0];
    const fromEmail = list.find((v) => v.company?.source === "email");
    return {
      domain,
      name: (fromEmail ?? best).company!.name,
      source: fromEmail ? "Email" : "Network",
      visitors: list,
      people: new Set(list.filter(known).map((v) => v.match.person!.id)).size,
      visits: list.reduce((n, v) => n + v.visits, 0),
      views: list.reduce((n, v) => n + v.views, 0),
      best,
      intent: [...new Set(list.flatMap((v) => v.intentPages))],
      lastAt: list.map((v) => v.lastAt).sort().pop() ?? "",
    };
  });
}

/** Every visitor to the brand's website, with the company and person behind them when Visitor ID knows. */
export function VisitorsPage({ view, auth, canEdit }: { view: View; auth: RunAuth; canEdit: boolean }) {
  const { brand, days } = view;
  const [saved, setSaved] = useStash<Record<number, ListData>>(`visitors:${brand.id}`, {});
  const data = saved[days] ?? null;
  const [error, setError] = useState("");
  const [needsConnect, setNeedsConnect] = useState(false);
  const [open, setOpen] = useState<IdentifiedVisitor | null>(null);
  const [company, setCompany] = useState<CompanyRow | null>(null);
  const [panel, setPanel] = useState<"settings" | "install" | null>(null);
  const [preset, setPreset] = useState<Preset>("all");
  const [tab, setTab] = useState<"people" | "companies">("people");
  const [tick, setTick] = useState(0);

  const call: Call = useCallback(
    async (body) => {
      const res = await fetch("/api/visitors", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.token()}` },
        body: JSON.stringify({ ...body, workspaceId: auth.workspaceId, brandId: brand.id }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (out.error === "connect") setNeedsConnect(true);
        throw httpError(res.status, out.message ? { ...out, error: out.message } : out);
      }
      return out;
    },
    [auth, brand.id],
  );
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let live = true;
    // Loading from the server when the page or period changes is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    call({ action: "list", days })
      .then((d) => {
        if (!live) return;
        setNeedsConnect(false);
        setSaved((x) => ({ ...x, [days]: d as unknown as ListData }));
        // Keep an open visitor in step with what the server now says about them.
        setOpen((o) => (o ? ((d as unknown as ListData).visitors.find((v) => v.id === o.id) ?? o) : o));
      })
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [call, days, setSaved, tick]);

  const all = useMemo(() => data?.visitors ?? [], [data]);
  const rows = useMemo(() => all.filter(presetOf[preset]), [all, preset]);
  const companies = useMemo(() => companiesOf(rows), [rows]);

  if (needsConnect)
    return (
      <div className="flex flex-col gap-5">
        <h1 className="aw-h2">Visitors</h1>
        <EmptyScreen
          drawing="visitors"
          title="See who visits your site"
          action={
            canEdit ? (
              <Button variant="primary" onClick={() => setPanel("install")}>
                Connect your website
              </Button>
            ) : null
          }
        >
          Add a small code to your site, and you&apos;ll see every visitor&apos;s path, which companies they work at and, when they fill in a form, who they are.
        </EmptyScreen>
        <AiCrawlers auth={auth} brand={brand} days={days} />
        {panel === "install" ? <InstallPanel call={call} domain={brand.domain} onClose={() => setPanel(null)} onDone={reload} /> : null}
      </div>
    );
  if (!data) return error ? <ErrorNote error={error} /> : <Thinking text="Meeting your visitors..." />;

  const counted = all.filter((v) => !team(v));
  const off = !data.settings.companies && !data.settings.people;

  const cols: Col<IdentifiedVisitor>[] = [
    {
      id: "name",
      label: "Visitor",
      type: "text",
      value: nameOf,
      width: 260,
      cell: (v) => (
        <span className="flex min-w-0 items-center gap-2">
          <Avatar v={v} size={22} />
          <span className="truncate">{nameOf(v)}</span>
          <PersonTag v={v} />
        </span>
      ),
    },
    { id: "company", label: "Company", type: "text", value: (v) => v.company?.name ?? "", width: 200, cell: (v) => <CompanyCell v={v} /> },
    {
      id: "score",
      label: "Buyer score",
      type: "number",
      value: (v) => v.score,
      cell: (v) => (
        <span className="flex items-center justify-end gap-2" title={v.reasons.join("\n")}>
          <Tag tone={LABEL_TONE[v.label]}>{v.label}</Tag>
          <span className="aw-num">{v.score}</span>
        </span>
      ),
    },
    {
      id: "source",
      label: "First source",
      type: "text",
      value: (v) => v.source,
      cell: (v) => (
        <span className="flex items-center gap-2">
          {v.source}
          {v.sourceKind === "ai" ? <Tag tone="brand">AI</Tag> : null}
        </span>
      ),
    },
    { id: "kind", label: "Source type", type: "list", value: (v) => KIND[v.sourceKind], options: Object.values(KIND) },
    { id: "country", label: "Country", type: "list", value: (v) => regionName(v.country), cell: (v) => (v.country ? `${flag(v.country)} ${regionName(v.country)}` : <span className="text-muted">–</span>) },
    { id: "city", label: "City", type: "text", value: (v) => v.city },
    { id: "device", label: "Device", type: "list", value: (v) => v.device },
    { id: "visits", label: "Visits", type: "number", value: (v) => v.visits },
    { id: "views", label: "Pages", type: "number", value: (v) => v.views },
    { id: "time", label: "Time on site", type: "number", value: (v) => Math.round(v.seconds), cell: (v) => duration(v.seconds) },
    {
      id: "actions",
      label: "Key actions",
      type: "text",
      value: (v) => v.actions.join(", "),
      cell: (v) =>
        v.actions.length ? (
          <span className="flex gap-1" title={v.actions.join("\n")}>
            {v.actions.map((a) => (
              <span key={a} aria-label={a}>
                {ACTION_ICON[a] ?? "•"}
              </span>
            ))}
            <span className="text-[12px] text-muted">{v.actions.length === 1 ? v.actions[0] : `${v.actions.length} actions`}</span>
          </span>
        ) : (
          <span className="text-muted">–</span>
        ),
    },
    { id: "intent", label: "Buying pages", type: "text", value: (v) => v.intentPages.join(", ") },
    { id: "entry", label: "Landing page", type: "text", value: (v) => v.entry },
    { id: "first", label: "First seen", type: "date", value: (v) => v.firstAt, cell: (v) => when(v.firstAt) },
    { id: "last", label: "Last seen", type: "date", value: (v) => v.lastAt, cell: (v) => ago(v.lastAt) },
  ];

  const companyCols: Col<CompanyRow>[] = [
    {
      id: "name",
      label: "Company",
      type: "text",
      value: (c) => c.name,
      width: 240,
      cell: (c) => (
        <span className="flex min-w-0 items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={favicon(c.domain)} alt="" width={16} height={16} className="shrink-0 rounded-aw-xs" />
          <span className="truncate">{c.name}</span>
          <span className="truncate text-[12px] text-muted">{c.domain}</span>
        </span>
      ),
    },
    {
      id: "score",
      label: "Top buyer score",
      type: "number",
      value: (c) => c.best.score,
      cell: (c) => (
        <span className="flex items-center justify-end gap-2">
          <Tag tone={LABEL_TONE[c.best.label]}>{c.best.label}</Tag>
          <span className="aw-num">{c.best.score}</span>
        </span>
      ),
    },
    { id: "visitors", label: "Visitors", type: "number", value: (c) => c.visitors.length },
    { id: "people", label: "Known people", type: "number", value: (c) => c.people },
    { id: "visits", label: "Visits", type: "number", value: (c) => c.visits },
    { id: "views", label: "Pages", type: "number", value: (c) => c.views },
    { id: "intent", label: "Buying pages", type: "text", value: (c) => c.intent.join(", ") },
    { id: "how", label: "Matched by", type: "list", value: (c) => c.source, options: ["Email", "Network"] },
    { id: "last", label: "Last seen", type: "date", value: (c) => c.lastAt, cell: (c) => ago(c.lastAt) },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="aw-h2">Visitors</h1>
        <span className="flex gap-2">
          {canEdit ? (
            <Button variant="secondary" size="sm" onClick={() => setPanel("install")}>
              Show install code
            </Button>
          ) : null}
          <Button variant="secondary" size="sm" onClick={() => setPanel("settings")}>
            Open Visitor ID settings
          </Button>
        </span>
      </div>
      {error ? <ErrorNote error={error} /> : null}

      {off ? (
        <Card>
          <EmptyScreen
            drawing="visitors"
            title="See which companies visit your site"
            fill={false}
            action={
              <Button variant="primary" onClick={() => setPanel("settings")}>
                Set up Visitor ID
              </Button>
            }
          >
            Visitor ID matches visitors to the company they work at, from the network they browse on. With people on, it also reads the email from forms they send, so you know who
            looked at your pricing page before they asked for a demo. It never uses cookies or fingerprints, and it checks for privacy signals and consent first.
          </EmptyScreen>
        </Card>
      ) : null}

      <StatStrip
        stats={[
          { label: "Visitors", value: counted.length.toLocaleString("en-US") },
          { label: "Companies", value: new Set(counted.map((v) => v.company?.domain).filter(Boolean)).size.toLocaleString("en-US") },
          { label: "Known people", value: new Set(counted.filter(known).map((v) => v.match.person!.id)).size.toLocaleString("en-US") },
          { label: "Hot buyers", value: counted.filter((v) => v.label === "Hot").length.toLocaleString("en-US"), tone: "neg" },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label="View"
          value={tab}
          onChange={setTab}
          options={[
            { id: "people", label: "People" },
            { id: "companies", label: "Companies" },
          ]}
        />
        <Seg label="Show" value={preset} onChange={setPreset} options={PRESETS} />
      </div>

      <Card title={`Last ${days} days`}>
        {tab === "people" ? (
          <Sheet id="visitors-people" label="Visitors" rows={rows} cols={cols} rowKey={(v) => v.id} sort={{ key: "score", desc: true }} onOpen={setOpen} />
        ) : (
          <Sheet id="visitors-companies" label="Companies" rows={companies} cols={companyCols} rowKey={(c) => c.domain} sort={{ key: "score", desc: true }} onOpen={setCompany} />
        )}
      </Card>

      <AiCrawlers auth={auth} brand={brand} days={days} />

      {company ? (
        <CompanyPanel
          c={company}
          onClose={() => setCompany(null)}
          onOpen={(v) => {
            setCompany(null);
            setOpen(v);
          }}
        />
      ) : null}
      {open ? <Journey v={open} domain={brand.domain} canEdit={canEdit} call={call} onChanged={reload} onClose={() => setOpen(null)} /> : null}
      {panel === "settings" ? <SettingsPanel data={data} domain={brand.domain} canEdit={canEdit} call={call} onClose={() => setPanel(null)} onSaved={reload} /> : null}
      {panel === "install" ? <InstallPanel call={call} domain={brand.domain} onClose={() => setPanel(null)} onDone={reload} /> : null}
    </div>
  );
}

/** One company: its visitors, known people first. */
function CompanyPanel({ c, onClose, onOpen }: { c: CompanyRow; onClose: () => void; onOpen: (v: IdentifiedVisitor) => void }) {
  const list = [...c.visitors].sort((a, b) => Number(known(b)) - Number(known(a)) || b.score - a.score);
  const unknown = c.visitors.filter((v) => !known(v)).length;
  return (
    <SidePanel kicker="Company" title={c.name} onClose={onClose} narrow>
      <div className="flex flex-col gap-4">
        <span className="flex items-center gap-2 text-[13px] text-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={favicon(c.domain)} alt="" width={16} height={16} className="rounded-aw-xs" />
          <a href={`https://${c.domain}`} target="_blank" rel="noopener noreferrer">
            {c.domain}
          </a>
          · {c.visits} visits · {c.views} pages
        </span>
        <ul className="flex flex-col">
          {list.map((v) => (
            <li key={v.id}>
              <button type="button" onClick={() => onOpen(v)} className="flex w-full items-center gap-3 border-b border-rule-faint py-2.5 text-left">
                <Avatar v={v} size={26} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2 truncate text-[14px] text-ink">
                    {nameOf(v)}
                    <PersonTag v={v} />
                  </span>
                  <span className="truncate text-[12px] text-muted">
                    {v.visits === 1 ? "1 visit" : `${v.visits} visits`} · {v.intentPages.length ? v.intentPages.join(", ") : v.views === 1 ? "1 page" : `${v.views} pages`} · {ago(v.lastAt)}
                  </span>
                </span>
                <Tag tone={LABEL_TONE[v.label]}>{v.label}</Tag>
              </button>
            </li>
          ))}
        </ul>
        {unknown ? <p className="aw-small">{unknown === 1 ? "1 visitor from this company hasn't told us who they are yet." : `${unknown} visitors from this company haven't told us who they are yet.`}</p> : null}
      </div>
    </SidePanel>
  );
}

/** One visitor's full path: who they are and how we know, then every visit, where it came from, each page and action. */
function Journey({ v, domain, canEdit, call, onChanged, onClose }: { v: IdentifiedVisitor; domain: string; canEdit: boolean; call: Call; onChanged: () => void; onClose: () => void }) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let live = true;
    call({ action: "journey", sessionId: v.id })
      .then((d) => live && setSteps((d as { steps: Step[] }).steps.filter((s) => !s.event || !HIDDEN_EVENTS.has(s.event))))
      .catch((e) => live && setError(errorText(e)));
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => {
      live = false;
      window.removeEventListener("keydown", esc);
    };
  }, [v.id, call, onClose]);

  const act = async (name: string, ask: { title: string; text: string; action: string }, body: Record<string, unknown>, done: string) => {
    if (!(await askConfirm(ask))) return;
    setBusy(name);
    try {
      await call(body);
      toast(done);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };

  const visits = steps ? visitsOf(steps, domain).reverse() : [];
  const how = explain(v, when);
  const person = known(v) ? v.match.person! : null;

  return (
    <>
      <div className="aw-drawer-back" onClick={onClose} aria-hidden="true" />
      <aside className="aw-drawer" role="dialog" aria-modal="true" aria-label={`Journey of ${nameOf(v)}`}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar v={v} size={44} />
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="aw-h3 flex flex-wrap items-center gap-2">
                <span className="truncate">{nameOf(v)}</span>
                <PersonTag v={v} />
              </h2>
              <span className="text-[13px] text-muted">
                {[v.company?.name, [v.city, regionName(v.country)].filter(Boolean).join(", ") || "Unknown place"].filter(Boolean).join(" · ")} · {[v.device, v.browser, v.os].filter(Boolean).join(" · ")}
              </span>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5">
          <StatStrip
            stats={[
              { label: "Buyer score", value: `${v.score} · ${v.label}` },
              { label: "Visits", value: String(v.visits) },
              { label: "Pages", value: String(v.views) },
              { label: "Time on site", value: duration(v.seconds) },
            ]}
          />

          {how.company || how.person ? (
            <section className="mt-5 flex flex-col gap-3 rounded-aw-lg bg-surface-2 p-4" aria-label="How we know">
              <span className="aw-label">How we know</span>
              {v.company ? (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="min-w-0 flex-1 text-[13px] text-ink">
                    <span className="font-medium">{v.company.name}</span> <span className="text-muted">({v.company.domain})</span>. {how.company}
                  </p>
                  {canEdit && v.company.source !== "email" && v.net ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={Boolean(busy)}
                      onClick={() =>
                        act(
                          "block",
                          { title: `Stop matching this network to ${v.company!.name}?`, text: "Visitors from this network will show as unknown, unless they tell you who they are.", action: "Stop matching" },
                          { action: "block", net: v.net },
                          "Network won't be matched again",
                        )
                      }
                    >
                      Mark wrong company
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {how.person ? (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="min-w-0 flex-1 text-[13px] text-ink">{how.person}</p>
                  {canEdit && v.match.state !== "none" && v.match.state !== "team" ? (
                    <span className="flex gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={Boolean(busy)}
                        onClick={() =>
                          act(
                            "unlink",
                            { title: "Unlink this visitor?", text: "Their visits stay, but they'll show as anonymous again. A new form or sign-in links them again.", action: "Unlink" },
                            { action: "unlink", sessionId: v.id },
                            "Visitor unlinked",
                          )
                        }
                      >
                        Unlink person
                      </Button>
                      {person ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            act(
                              "erase",
                              { title: `Erase ${person.email}?`, text: "This deletes the person and every record of them giving their email, on every browser. Use it when someone asks you to delete their data. It can't be undone.", action: "Erase" },
                              { action: "erase", personId: person.id },
                              "Person erased",
                            )
                          }
                        >
                          Erase person
                        </Button>
                      ) : null}
                    </span>
                  ) : null}
                </div>
              ) : null}
              {v.match.people.length > 1 ? (
                <ul className="flex flex-col gap-1 text-[12px] text-muted">
                  {v.match.people.map((p) => (
                    <li key={p.id}>
                      {p.email} · {SOURCE_LABEL[p.source]} · {when(p.at)}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {v.reasons.length ? (
            <p className="my-5 text-[13px] text-muted">
              <span className="aw-label mr-2">Reasons</span>
              {v.reasons.join(" · ")}
            </p>
          ) : (
            <div className="h-5" />
          )}

          {error ? <ErrorNote error={error} /> : null}
          {!steps && !error ? <p className="aw-small">Loading the journey...</p> : null}
          {steps && !steps.length ? <p className="aw-small">No pages recorded for this visitor yet.</p> : null}

          <ol className="flex flex-col gap-5">
            {visits.map((visit, i) => (
              <li key={visit.id} className="overflow-hidden rounded-aw-lg border border-rule">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-surface-2 px-4 py-2.5">
                  <span className="text-[14px] font-medium text-ink">
                    Visit {visits.length - i} · {when(visit.start)}
                  </span>
                  <span className="flex items-center gap-2 text-[13px] text-muted">
                    from {visit.source}
                    {visit.sourceKind === "ai" ? <Tag tone="brand">AI</Tag> : null}
                    <span className="text-muted">· {duration(visit.seconds)}</span>
                  </span>
                </div>
                <ol className="flex flex-col">
                  {visit.steps.map((s, j) => {
                    const action = s.event && (KEY_ACTIONS.includes(s.event) || s.event === "Identified");
                    return (
                      <li key={`${s.at}${j}`} className={`flex items-start gap-3 border-b border-rule-faint px-4 py-2 last:border-b-0 ${action ? "bg-brand-pale" : ""}`}>
                        <span className="aw-num w-16 shrink-0 pt-0.5 text-[11px] text-muted">{new Date(s.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
                        <span aria-hidden="true" className="w-5 shrink-0 text-center">
                          {s.event ? (ACTION_ICON[s.event] ?? "•") : "→"}
                        </span>
                        {s.event ? (
                          <span className={`text-[14px] ${action ? "font-medium text-ink" : "text-muted"}`}>
                            {s.event === "Identified" && person && v.match.people.length === 1 ? `Identified as ${person.email}` : s.event}
                            {s.path ? <span className="text-muted"> on {s.path}</span> : null}
                          </span>
                        ) : (
                          <a href={`https://${domain}${s.path ?? ""}${s.query ? `?${s.query.replace(/^\?/, "")}` : ""}`} target="_blank" rel="noopener noreferrer" className="min-w-0 text-[14px]">
                            <span className="block truncate">{s.title || s.path || "/"}</span>
                            {s.title && s.path ? <span className="block truncate text-[12px] text-muted">{s.path}</span> : null}
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </li>
            ))}
          </ol>
        </div>
      </aside>
    </>
  );
}

const PRIVACY_NOTE = (people: boolean) =>
  `We also use Arrowsterr to see which companies visit this website. It looks up the company that owns the network you browse from. It never stores your full IP address.${
    people
      ? " When you send us a form, Arrowsterr reads the email address you entered (and no other field) so we can connect your visit to your enquiry. You can ask us to delete this at any time."
      : ""
  } Arrowsterr respects Global Privacy Control, and in the EU, the UK and Switzerland it only does this after you agree in our cookie banner.`;

function serverSnippet(websiteId: string) {
  return `// On your server, after someone signs in. Keep the secret out of the browser.
import { createHmac } from "node:crypto";

export function arrowsterrIdentify(userId, email) {
  const iat = Math.floor(Date.now() / 1000);
  const token = createHmac("sha256", process.env.ARROWSTERR_IDENTIFY_SECRET)
    .update(\`v1|${websiteId}|\${userId}|\${email.toLowerCase()}|\${iat}\`)
    .digest("base64url");
  return { userId, email, iat, token };
}

// In the page, with what arrowsterrIdentify returned:
window.arrowsterr = window.arrowsterr || function () { (window.arrowsterr.q = window.arrowsterr.q || []).push(arguments); };
arrowsterr("identify", signed);`;
}

/** One setting: its name and what it does, with the switch on the right. */
function Toggle({ on, onChange, disabled, title, children }: { on: boolean; onChange: (v: boolean) => void; disabled: boolean; title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="flex flex-col gap-0.5">
        <span className="text-[14px] font-medium text-ink">{title}</span>
        <span className="aw-small">{children}</span>
      </span>
      <Switch on={on} onChange={onChange} disabled={disabled} label={`${title}: ${on ? "on" : "off"}`} />
    </div>
  );
}

/** Visitor ID's settings: what it may do, your team's domains, the sign-in secret and the privacy note. */
function SettingsPanel({ data, domain, canEdit, call, onClose, onSaved }: { data: ListData; domain: string; canEdit: boolean; call: Call; onClose: () => void; onSaved: () => void }) {
  const own = domain.toLowerCase().replace(/^www\./, "");
  const [companies, setCompanies] = useState(data.settings.companies);
  const [people, setPeople] = useState(data.settings.people);
  const [teamDomains, setTeam] = useState(data.settings.teamDomains.filter((d) => d !== own));
  const [blocked, setBlocked] = useState(data.settings.blocked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [secret, setSecret] = useState<{ secret: string | null; old: boolean } | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!canEdit) return;
    let live = true;
    call({ action: "secret", op: "read" })
      .then((s) => live && setSecret(s as { secret: string | null; old: boolean }))
      .catch(() => live && setSecret({ secret: null, old: false }));
    return () => {
      live = false;
    };
  }, [call, canEdit]);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await call({ action: "settings", companies, people, teamDomains, blocked });
      toast("Visitor ID saved");
      onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const rotate = async (op: "rotate" | "drop_old") => {
    const ask =
      op === "rotate"
        ? secret?.secret
          ? { title: "Make a new secret?", text: "The old one keeps working until you stop it, so you can update your server first.", action: "Make new secret", danger: false }
          : null
        : { title: "Stop the old secret?", text: "Sign-ins signed with it will count as unverified from now on.", action: "Stop old secret" };
    if (ask && !(await askConfirm(ask))) return;
    try {
      setSecret((await call({ action: "secret", op })) as { secret: string | null; old: boolean });
      setShown(op === "rotate");
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <SidePanel
      kicker="Visitors"
      title="Visitor ID"
      onClose={onClose}
      footer={
        canEdit ? (
          <Button variant="primary" onClick={save} disabled={busy}>
            {busy ? "Saving..." : "Save changes"}
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <Toggle on={companies} onChange={setCompanies} disabled={!canEdit} title="Companies">
            Match visitors to the company that owns their network. Phone, home, VPN and cloud networks are never matched.
          </Toggle>
          {companies && !data.vendor.ready ? <ErrorNote error="Company matching needs IPINFO_TOKEN on the server. Until it's added, only work emails name a company." /> : null}
          {companies && data.vendor.ready && !data.vendor.companyData ? (
            <p className="aw-small">Your IPinfo plan has no company data, so companies come from work emails and from networks your own known visitors use.</p>
          ) : null}
          <Toggle on={people} onChange={setPeople} disabled={!canEdit} title="People">
            Read the email from forms visitors send, and sign-ins your site passes to arrowsterr(&quot;identify&quot;). No other field ever leaves the page.
          </Toggle>
        </div>

        <Field label="Your team's email domains" hint={`${own} always counts as your team. Your team's visits are kept apart, so they never look like buyers.`}>
          <ChipsInput values={teamDomains} onChange={setTeam} label="Team domains" placeholder="Add a domain" empty="agency.com" max={19} disabled={!canEdit} />
        </Field>

        {blocked.length ? (
          <Field label="Networks marked as the wrong company" hint="Remove one to match it again.">
            <ChipsInput values={blocked} onChange={(next) => setBlocked(next.filter((n) => blocked.includes(n)))} label="Blocked networks" disabled={!canEdit} />
          </Field>
        ) : null}

        {canEdit && people ? (
          <Field label="Sign-in secret" hint="Sign your users' emails on your server, so a sign-in counts as Verified. Without a signature it counts as Unverified.">
            <span className="flex flex-wrap items-center gap-2">
              {secret ? secret.secret ? <Tag tone="pos">Set</Tag> : <Tag tone="muted">Not set</Tag> : null}
              {secret?.old ? <Tag tone="warn">Old secret still works</Tag> : null}
              {secret?.secret ? (
                <Button variant="ghost" size="sm" onClick={() => setShown(!shown)}>
                  {shown ? "Hide secret" : "Show secret"}
                </Button>
              ) : null}
              {secret?.old ? (
                <Button variant="ghost" size="sm" onClick={() => rotate("drop_old")}>
                  Stop old secret
                </Button>
              ) : null}
              <Button variant="secondary" size="sm" onClick={() => rotate("rotate")} disabled={!secret}>
                {secret?.secret ? "Make new secret" : "Make secret"}
              </Button>
            </span>
            {secret?.secret && shown ? (
              <div className="mt-2 flex flex-col gap-3">
                <div className="flex items-center gap-3 rounded-aw bg-surface-2 p-3">
                  <code className="min-w-0 flex-1 break-all font-mono text-[12px]">ARROWSTERR_IDENTIFY_SECRET={secret.secret}</code>
                  <Copy text={`ARROWSTERR_IDENTIFY_SECRET=${secret.secret}`} label="Copy secret" />
                </div>
                <div className="flex flex-col gap-2 rounded-aw bg-surface-2 p-3">
                  <pre className="overflow-auto font-mono text-[11.5px] leading-relaxed">{serverSnippet(data.websiteId)}</pre>
                  <span>
                    <Copy text={serverSnippet(data.websiteId)} />
                  </span>
                </div>
              </div>
            ) : null}
          </Field>
        ) : null}

        {companies || people ? (
          <Field label="Privacy policy" hint="Add this to your privacy policy, after the paragraph about Arrowsterr's analytics.">
            <div className="flex flex-col gap-2 rounded-aw bg-surface-2 p-3">
              <p className="text-[13px] text-ink">{PRIVACY_NOTE(people)}</p>
              <span>
                <Copy text={PRIVACY_NOTE(people)} label="Copy text" />
              </span>
            </div>
          </Field>
        ) : null}

        {error ? <ErrorNote error={error} /> : null}
      </div>
    </SidePanel>
  );
}

/** Connect the website: add it to tracking, then the code to paste and the steps for each site builder. */
function InstallPanel({ call, domain, onClose, onDone }: { call: Call; domain: string; onClose: () => void; onDone: () => void }) {
  const [websiteId, setWebsiteId] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    call({ action: "connect" })
      .then((d) => live && setWebsiteId(String(d.websiteId)))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [call]);
  return (
    <SidePanel
      kicker="Visitors"
      title="Install code"
      onClose={onClose}
      footer={
        <Button
          variant="primary"
          onClick={() => {
            onDone();
            onClose();
          }}
        >
          Check for visits
        </Button>
      }
    >
      {error ? <ErrorNote error={error} /> : websiteId ? <InstallGuide snippet={snippetFor(window.location.origin, websiteId, domain)} platform="other" /> : <Thinking text="Getting your code..." />}
    </SidePanel>
  );
}
