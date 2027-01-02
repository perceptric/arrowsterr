"use client";

import { Dropdown } from "../Pickers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";
import { addCalendarItems, type Site } from "@/lib/db";
import { DOMAIN_COUNTRIES, domainCountry, monthRanges, pageKeywords, PAGES_MAX, shareOf, siteVisits, stageFromIntent, type DomainMonth, type DomainPage, type DomainReport, type Keyword } from "@/lib/research";
import type { RunAuth } from "@/lib/runner";
import { countryOf, dbOf, setUrl, urlParams } from "@/lib/researchUrl";
import { scopeOf } from "@/lib/scope";
import { peek, useStash } from "@/lib/stash";
import { BrandLogo } from "../BrandLogo";
import { NavIcon } from "../NavIcon";
import { TrendChart } from "../TrendChart";
import { Sheet, type Col } from "../Sheet";
import { EmptyScreen } from "../Figure";
import { BusyButton, Button, CalendarIcon, Card, ErrorNote, favicon, Seg, Thinking } from "../ui";
import { BulkDomains } from "./Bulk";
import { flag, KdDot, short } from "./KeywordOverview";
import { BAR_BUTTON, BAR_FIELD, BAR_INPUT, downloadCsv, KeywordLink, post } from "./shared";
import { errorText } from "@/lib/errors";

export type Scope = NonNullable<DomainReport["scope"]>;
const SCOPES: { id: Scope; label: string; hint: string }[] = [
  { id: "domain", label: "Domain", hint: "competitor.com" },
  { id: "subdomain", label: "Subdomain", hint: "blog.competitor.com" },
  { id: "subfolder", label: "Subfolder", hint: "competitor.com/blog" },
  { id: "url", label: "Exact URL", hint: "competitor.com/pricing" },
];
type Tab = "keywords" | "pages" | "competitors";
const KEYWORDS_FIRST = 100; // keywords a report loads before "Load up to 500"
const PAGE_COL = 240; // px, the narrowest the Page column gets
/** Countries a sentence names with "the": "in the United States". */
const WITH_THE = new Set(["United States", "United Kingdom", "Netherlands", "Philippines", "United Arab Emirates"]);
/** Where a domain's pages rank: "on Google in the United States". */
const onGoogle = (country: string) => `on Google in ${WITH_THE.has(country) ? "the " : ""}${country}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** A link's path, or the link itself when it can't be read. */
const path = (u: string) => {
  try {
    return new URL(u).pathname || "/";
  } catch {
    return u;
  }
};

/** The whole address without https://, so a page on a subdomain is easy to tell apart. */
const address = (u: string) => u.replace(/^https?:\/\//i, "");

/** Any website on Google: how big it is, what it ranks for, its best pages and its competitors. */
export type SeoStart = { target: string; scope: Scope };

export function DomainResearch({ sb, auth, site, canEdit, start, onStarted }: { sb: SupabaseClient; auth: RunAuth; site: Site; canEdit: boolean; start?: SeoStart | null; onStarted?: () => void }) {
  const k = (name: string) => `dom:${site.id}:${name}`;
  const [domain, setDomain] = useStash(k("q"), site.domain);
  const [scope, setScope] = useStash<Scope>(k("scope"), "domain");
  const [stashed, setCountry] = useStash(k("country"), domainCountry(site.profile.country));
  const country = domainCountry(stashed); // Global was a choice here once
  const [report, setReport] = useStash<DomainReport | null>(k("report"), null);
  const [tab, setTab] = useStash<Tab>(k("tab"), "keywords");
  const [mode, setMode] = useStash<"single" | "bulk">(k("mode"), "single");
  // Picked keywords and picked pages (by url), each for its own tab.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pickedPages, setPickedPages] = useState<Set<string>>(new Set());
  const clearPicks = () => {
    setPicked(new Set());
    setPickedPages(new Set());
  };
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadMore() {
    if (!report) return;
    setBusy("Loading up to 500 keywords...");
    try {
      setReport(await post<DomainReport>(auth, "/api/research/domain", { domain: report.domain, scope: report.scope ?? "domain", country: report.country, more: true }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  /**
   * Research one site or page. history "auto" puts it in the address bar (a new Back step when it
   * replaces another search); "none" is for searches the address bar asked for.
   */
  async function analyze(d: string, as: Scope = scope, opts: { country?: string; history?: "auto" | "none" } = {}) {
    if (!d.trim()) return;
    const c = opts.country ?? country;
    if (c !== country) setCountry(c);
    if (opts.history !== "none") {
      const at = urlParams();
      setUrl({ q: d.trim(), scope: as === "domain" ? null : as, db: dbOf(c) }, Boolean(at.get("q") || at.get("mode")));
    }
    setMode("single");
    setDomain(d);
    setScope(as);
    setBusy(`Reading ${d} on Google...`);
    setError("");
    setNotice("");
    clearPicks();
    try {
      setReport(await post<DomainReport>(auth, "/api/research/domain", { domain: d, scope: as, country: c }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  // Opened from another tool with a site or link to analyze: run it once.
  const began = useRef(false);
  useEffect(() => {
    if (!start || began.current) return;
    began.current = true;
    onStarted?.();
    // Running the analysis Sources asked for is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (canEdit) analyze(start.target, start.scope);
    else {
      setDomain(start.target);
      setScope(start.scope);
    }
  }, [start]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Show what the address bar asks for: a site or page, or Bulk analysis. */
  function sync(how: "load" | "pop") {
    const p = urlParams();
    if (p.get("mode") === "bulk" || p.get("bulk")) return setMode("bulk");
    const q = p.get("q");
    if (!q) {
      if (how === "pop") setMode("single");
      else if (mode === "bulk") setUrl({ mode: "bulk", bulk: peek<{ id?: string } | null>(`domb:${site.id}:result`)?.id }, false);
      // Opening the page plainly shows the last search, so put it in the address.
      else if (report) setUrl({ q: report.domain, scope: report.scope && report.scope !== "domain" ? report.scope : null, db: dbOf(report.country) }, false);
      return;
    }
    const as = (["domain", "subdomain", "subfolder", "url"].includes(p.get("scope") ?? "") ? p.get("scope") : (scopeOf(q) ?? "domain")) as Scope;
    const c = domainCountry(countryOf(p.get("db")) ?? country);
    const bare = (x: string) => x.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
    setMode("single");
    if (report && bare(report.domain) === bare(q) && (report.scope ?? "domain") === as && report.country === c) {
      setDomain(q);
      setScope(as);
      return;
    }
    analyze(q, as, { country: c, history: "none" });
  }
  const syncRef = useRef(sync);
  useEffect(() => {
    syncRef.current = sync;
  });
  useEffect(() => {
    // A search sent from another tool runs from the effect above.
    if (!start) syncRef.current("load");
    const pop = () => syncRef.current("pop");
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function switchMode(m: "single" | "bulk") {
    setMode(m);
    if (m === "bulk") setUrl({ mode: "bulk", bulk: peek<{ id?: string } | null>(`domb:${site.id}:result`)?.id }, true);
    else setUrl(report ? { q: report.domain, scope: report.scope && report.scope !== "domain" ? report.scope : null, db: dbOf(report.country) } : {}, true);
  }

  const own = (report?.scope ?? "domain") === "domain" && report?.domain === site.domain.replace(/^www\./, "");
  /** Add keywords to the Content plan. skipped: picked pages left out for having no top keyword. */
  async function addToCalendar(rows: Keyword[], skipped = 0) {
    setError("");
    try {
      const n = await addCalendarItems(
        sb,
        auth.workspaceId,
        rows.map((r) => ({
          site_id: site.id,
          keyword: r.keyword,
          secondary: [],
          stage: stageFromIntent(r.intent),
          theme: null,
          volume: r.volume,
          difficulty: r.kd,
          intent: r.intent,
          cpc: r.cpc,
          source: own ? "domain research" : `competitor: ${report?.domain}`,
          // Your own ranking page gets improved. A competitor's keyword becomes a new page.
          ...(own ? { action: "update" as const, current_url: r.url ?? null, current_rank: r.rank ?? null } : {}),
        })),
      );
      const already = n < rows.length ? ` ${rows.length - n} were already in it.` : "";
      const left = skipped === 1 ? " 1 page has no top keyword, so it was skipped." : "";
      const leftMany = skipped > 1 ? ` ${skipped} pages have no top keyword, so they were skipped.` : "";
      setNotice(`${n} added to the Content plan.${already}${left}${leftMany}`);
      clearPicks();
    } catch (e) {
      setError(errorText(e));
    }
  }

  const o = report?.overview;
  const loadLink =
    report && !report.more && report.keywords.length >= KEYWORDS_FIRST && canEdit ? (
      <BusyButton className="aw-text-link" onClick={loadMore} done={null}>
        Load up to 500
      </BusyButton>
    ) : null;

  const modeBar = (
    <div className="flex">
      <Seg
        label="Mode"
        value={mode}
        onChange={switchMode}
        options={[
          { id: "single", label: <><NavIcon name="globe" />Domain overview</> },
          { id: "bulk", label: <><NavIcon name="layers" />Bulk analysis</> },
        ]}
      />
    </div>
  );
  if (mode === "bulk")
    return (
      <div className="flex flex-col gap-5">
        {modeBar}
        <BulkDomains sb={sb} auth={auth} site={site} canEdit={canEdit} onOpen={(target, as) => analyze(target, as)} />
      </div>
    );

  return (
    <div className="flex flex-col gap-5">
      {modeBar}
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          analyze(domain);
        }}
      >
        <Dropdown<Scope> label="Look at" value={scope} onChange={setScope} className={BAR_FIELD} options={SCOPES.map((x) => ({ id: x.id, label: x.label }))} />
        <input value={domain} onChange={(e) => {
            setDomain(e.target.value);
            const s = scopeOf(e.target.value);
            if (s) setScope(s);
          }}
          placeholder={SCOPES.find((x) => x.id === scope)!.hint} aria-label="Address" className={BAR_INPUT} />
        <Dropdown label="Country" value={country} onChange={setCountry} className={BAR_FIELD} options={DOMAIN_COUNTRIES.map((c) => ({ id: c, label: `${flag(c)} ${c}` }))} />
        <button type="submit" className={BAR_BUTTON} disabled={!canEdit || Boolean(busy) || !domain.trim()}>
          Analyze
        </button>
      </form>

      {error ? <ErrorNote error={error} /> : null}
      {notice ? <div className="aw-callout">{notice}</div> : null}
      {busy ? <Thinking text={busy} /> : null}

      {!busy && report ? (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-center gap-3">
              <BrandLogo src={favicon(report.domain.split("/")[0])} name={report.domain} size={28} />
              <div className="flex flex-col">
                <h2 className="aw-h3">
                  {report.domain} {own ? <span className="aw-tag aw-tag--brand align-middle">You</span> : null}
                  {report.scope && report.scope !== "domain" ? <span className="aw-tag ml-2 align-middle">{SCOPES.find((x) => x.id === report.scope)?.label}</span> : null}
                </h2>
                <span className="text-ui text-muted">
                  {flag(domainCountry(report.country))} {domainCountry(report.country)}
                  {report.updated ? ` · Updated ${day(report.updated)}` : ""}
                </span>
              </div>
            </div>
          </div>

          {o ? (
            <div className="aw-stats aw-stats--tight" style={{ ["--cols" as string]: 5 }}>
              {[
                { lab: "Keywords on Google", v: short(o.keywords) },
                { lab: "Est. visits / month", v: short(o.traffic) },
                { lab: "In top 3", v: short(o.top3) },
                { lab: "In top 10", v: short(o.top10) },
                {
                  lab: "New · lost this month",
                  v: (
                    <span className="text-title">
                      <span className="text-pos">↗ {short(o.newKw)}</span> <span className="text-neg">↘ {short(o.lostKw)}</span>
                    </span>
                  ),
                },
              ].map((x) => (
                <div key={x.lab} className="aw-stat">
                  <div className="aw-stat__lab">{x.lab}</div>
                  <span className="aw-stat__num">{x.v}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="aw-callout">Google has little data for {report.domain} in {domainCountry(report.country)}. Try another country, or a bigger site.</div>
          )}

          {o && report.history && report.history.length > 1 ? <History months={report.history} overview={o} /> : null}

          <Card
            title={
              <Dropdown
                label="Domain views"
                className="aw-dropdown--bar"
                value={tab}
                onChange={(v) => {
                  setTab(v);
                  clearPicks();
                }}
                options={[
                  { id: "keywords", label: `Keywords ${report.keywords.length}`, icon: <NavIcon name="key" /> },
                  { id: "pages", label: `Pages ${report.pages.length}`, icon: <NavIcon name="doc" /> },
                  { id: "competitors", label: `Competitors ${report.competitors.length}`, icon: <NavIcon name="competitors" /> },
                ]}
              />
            }
            action={
              <Button variant="secondary" size="sm" onClick={() => exportCsv(report, tab)}>
                Export CSV
              </Button>
            }
          >
            {tab === "keywords" ? (
              <>
                {picked.size && canEdit ? (
                  <PickedBar count={picked.size} own={own} onAdd={() => addToCalendar(report.keywords.filter((r) => picked.has(r.keyword)))} onClear={clearPicks} />
                ) : null}
                <Sheet<Keyword>
                  key="kw"
                  label="Keywords"
                  rows={report.keywords}
                  rowKey={(r) => r.keyword}
                  sort={{ key: "traffic", desc: true }}
                  selected={canEdit ? picked : undefined}
                  onSelect={canEdit ? setPicked : undefined}
                  pageSize={100}
                  height="none"
                  tools={false}
                  counts={false}
                  cols={[
                    { id: "keyword", label: "Keyword", type: "text", value: (r) => r.keyword, cell: (r) => <KeywordLink keyword={r.keyword} />, width: 220 },
                    { id: "rank", label: "Position", type: "number", value: (r) => r.rank },
                    { id: "volume", label: "Volume", type: "number", value: (r) => r.volume },
                    { id: "traffic", label: "Visits / mo", type: "number", value: (r) => (r.etv === null || r.etv === undefined ? null : Math.round(r.etv)) },
                    { id: "kd", label: "KD %", type: "number", value: (r) => r.kd, cell: (r) => <KdDot kd={r.kd} /> },
                    { id: "intent", label: "Intent", type: "list", value: (r) => r.intent },
                    {
                      id: "url",
                      label: "Ranking page",
                      type: "text",
                      value: (r) => (r.url ? path(r.url) : null),
                      cell: (r) =>
                        r.url ? (
                          <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="block max-w-72 truncate" title={r.url}>
                            {path(r.url)}
                          </a>
                        ) : (
                          <span className="text-muted">–</span>
                        ),
                    },
                  ]}
                />
              </>
            ) : null}
            {tab === "pages" ? (
              <PagesTab
                report={report}
                own={own}
                picked={canEdit ? pickedPages : undefined}
                onPick={setPickedPages}
                onAdd={addToCalendar}
                onClear={clearPicks}
                loadLink={loadLink}
              />
            ) : null}
            {tab === "competitors" ? (
              <Sheet
                key="comp"
                label="Competitors"
                rows={report.competitors}
                rowKey={(c) => c.domain}
                sort={{ key: "shared", desc: true }}
                onOpen={(c) => analyze(c.domain, "domain")}
                tools={false}
                counts={false}
                cols={[
                  {
                    id: "domain",
                    label: "Competitor",
                    type: "text",
                    value: (c) => c.domain,
                    cell: (c) => (
                      <span className="flex items-center gap-2">
                        <BrandLogo src={favicon(c.domain)} name={c.domain} size={16} />
                        {c.domain}
                      </span>
                    ),
                  },
                  { id: "shared", label: "Shared keywords", type: "number", value: (c) => c.shared },
                  { id: "keywords", label: "All keywords", type: "number", value: (c) => c.keywords },
                  { id: "traffic", label: "Visits / mo", type: "number", value: (c) => c.traffic },
                ]}
              />
            ) : null}
          </Card>
          {tab === "pages" ? null : (
            <p className="aw-small">
              Shows the top {report.keywords.length} keywords by search volume. Visits are estimates from Google rankings and search volume. {loadLink}
            </p>
          )}
        </>
      ) : null}

      {!busy && !report ? (
        <EmptyScreen figure="dish" title="Domain research" examples={[site.domain, "hubspot.com", "notion.so"]} onExample={canEdit ? (x) => analyze(x, "domain") : undefined} fill={false}>
          Type a domain to see its keywords, pages and competitors.
        </EmptyScreen>
      ) : null}
    </div>
  );
}

/** The bar over a table with picked rows: how many, Add to Content plan and Clear. */
function PickedBar({ count, own, onAdd, onClear }: { count: number; own: boolean; onAdd: () => Promise<void>; onClear: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-rule-faint bg-brand-pale px-5 py-2.5">
      <span className="text-ui font-medium text-ink">{count} selected</span>
      <BusyButton className="aw-btn aw-btn--primary aw-btn--sm" onClick={onAdd} done={null}>
        <CalendarIcon />
        {own ? "Add to Content plan as page updates" : "Add to Content plan"}
      </BusyButton>
      <button type="button" className="aw-text-link text-ui" onClick={onClear}>
        Clear
      </button>
    </div>
  );
}

/**
 * The Pages tab: every page that ranks with its own totals, or (for a folder or a page) the pages the loaded
 * keywords rank on. A bar shows which pages bring the visits. picked turns on the tick boxes.
 */
function PagesTab({
  report,
  own,
  picked,
  onPick,
  onAdd,
  onClear,
  loadLink,
}: {
  report: DomainReport;
  own: boolean;
  picked?: Set<string>;
  onPick: (urls: Set<string>) => void;
  onAdd: (rows: Keyword[], skipped: number) => Promise<void>;
  onClear: () => void;
  loadLink: React.ReactNode;
}) {
  const all = report.pagesFrom === "all";
  const total = siteVisits(report.pages, report.overview);
  const most = Math.max(1, ...report.pages.map((p) => p.traffic));
  const count = report.pages.length.toLocaleString("en-US");
  const cols: Col<DomainPage>[] = [
    {
      id: "url",
      label: "Page",
      type: "text",
      value: (p) => address(p.url),
      width: PAGE_COL,
      cell: (p) => (
        <a href={p.url} target="_blank" rel="noopener noreferrer nofollow" className="block max-w-60 py-2 whitespace-normal wrap-anywhere 2xl:max-w-72">
          {address(p.url)}
        </a>
      ),
    },
    {
      id: "traffic",
      label: "Visits / mo",
      type: "number",
      value: (p) => p.traffic,
      cell: (p) => (
        <span className="flex items-center justify-end gap-2">
          <span className="aw-meter h-1.5 w-16 shrink-0" aria-hidden="true">
            <span className={`block h-full bg-brand ${p.traffic ? "min-w-1.5" : ""}`} style={{ width: `${shareOf(p.traffic, most) ?? 0}%` }} />
          </span>
          <span className="min-w-12">{p.traffic.toLocaleString("en-US")}</span>
        </span>
      ),
    },
    {
      id: "share",
      label: "Share",
      type: "number",
      value: (p) => shareOf(p.traffic, total),
      cell: (p) => {
        const share = shareOf(p.traffic, total);
        return share === null ? <span className="text-muted">–</span> : `${share.toFixed(1)}%`;
      },
    },
    { id: "keywords", label: "Keywords", type: "number", value: (p) => p.keywords },
    { id: "top10", label: "In top 10", type: "number", value: (p) => p.top10 },
    { id: "top", label: "Top keyword", type: "text", value: (p) => p.top || null, cell: (p) => (p.top ? <KeywordLink keyword={p.top} /> : <span className="text-muted">–</span>) },
    { id: "volume", label: "Searches / mo", type: "number", value: (p) => p.volume },
  ];
  const add = () => {
    const { rows, skipped } = pageKeywords(
      report.pages.filter((p) => picked?.has(p.url)),
      report.keywords,
    );
    return onAdd(rows, skipped);
  };
  return (
    <>
      <p className="border-b border-rule-faint px-5 py-2.5 text-ui text-muted">
        {all ? (
          <>
            <b className="font-semibold text-ink">{report.pages.length >= PAGES_MAX ? `The top ${count} pages` : `All ${count} pages`}</b> that rank{" "}
            {onGoogle(domainCountry(report.country))}, with all their keywords. Visits are monthly estimates.
          </>
        ) : (
          <>
            Pages that rank for <b className="font-semibold text-ink">the top {report.keywords.length} keywords</b>. Visits count those keywords only. {loadLink}
          </>
        )}
      </p>
      {picked?.size ? <PickedBar count={picked.size} own={own} onAdd={add} onClear={onClear} /> : null}
      <Sheet<DomainPage>
        key="pages"
        label="Pages"
        rows={report.pages}
        rowKey={(p) => p.url}
        sort={{ key: "traffic", desc: true }}
        selected={picked}
        onSelect={picked ? onPick : undefined}
        pageSize={100}
        height="none"
        tools={false}
        counts={false}
        cols={all ? cols : cols.filter((c) => c.id !== "top10")}
      />
    </>
  );
}

/** Download the open tab as a CSV file. Pages get the same columns as their table. */
function exportCsv(r: DomainReport, tab: Tab) {
  const total = siteVisits(r.pages, r.overview);
  const all = r.pagesFrom === "all";
  const share = (p: DomainPage) => {
    const s = shareOf(p.traffic, total);
    return s === null ? null : `${s.toFixed(1)}%`;
  };
  const files: Record<Tab, () => void> = {
    keywords: () =>
      downloadCsv(`${r.domain}-keywords.csv`, ["keyword", "position", "volume", "kd", "traffic", "url"], r.keywords.map((k) => [k.keyword, k.rank, k.volume, k.kd, k.etv, k.url])),
    pages: () =>
      downloadCsv(
        `${r.domain}-pages.csv`,
        ["url", "visits", "share", "keywords", ...(all ? ["in top 10"] : []), "top keyword", "searches"],
        r.pages.map((p) => [p.url, p.traffic, share(p), p.keywords, ...(all ? [p.top10] : []), p.top, p.volume]),
      ),
    competitors: () =>
      downloadCsv(`${r.domain}-competitors.csv`, ["domain", "shared keywords", "keywords", "traffic"], r.competitors.map((c) => [c.domain, c.shared, c.keywords, c.traffic])),
  };
  files[tab]();
}

const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });

/** Visits or keywords by month over the picked timeframe, next to where the keywords rank now. */
function History({ months, overview }: { months: DomainMonth[]; overview: NonNullable<DomainReport["overview"]> }) {
  const [metric, setMetric] = useState<"traffic" | "keywords">("traffic");
  const name = metric === "traffic" ? "Visits" : "Keywords";
  const ranges = monthRanges(months.length);
  const [picked, setPicked] = useState(12);
  // A young site has no longer timeframe to show, so it gets its longest.
  const range = ranges.some((r) => r.id === picked) ? picked : ranges[ranges.length - 1].id;
  const points = months.slice(-range).map((m) => ({ label: MONTH.format(new Date(`${m.month}-01T00:00:00Z`)), at: m.month, values: { [name]: m[metric] } }));
  const o = overview;
  const bands = [
    { lab: "1–3", n: o.top3 },
    { lab: "4–10", n: o.top10 - o.top3 },
    { lab: "11–20", n: o.top20 - o.top10 },
    { lab: "21–100", n: o.top100 - o.top20 },
  ];
  const max = Math.max(...bands.map((b) => b.n), 1);
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card
        title="Organic traffic"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Seg
              label="Chart"
              value={metric}
              onChange={setMetric}
              options={[
                { id: "traffic", label: <><NavIcon name="trend" />Visits</> },
                { id: "keywords", label: <><NavIcon name="key" />Keywords</> },
              ]}
            />
            {ranges.length > 1 ? <Dropdown label="Timeframe" className="aw-dropdown--bar" value={range} onChange={setPicked} options={ranges} before={<NavIcon name="calendar" />} /> : null}
          </div>
        }
      >
        <div className="p-4">
          <TrendChart points={points} lines={[{ name, color: "var(--data-1)", isYou: true }]} metric="count" mode="line" />
        </div>
      </Card>
      <Card title="Keyword positions">
        <ul className="flex flex-col gap-4 p-5">
          {bands.map((b) => (
            <li key={b.lab} className="flex items-center gap-3 text-ui">
              <span className="w-14 shrink-0 text-muted">{b.lab}</span>
              <span className="aw-meter h-2 flex-1">
                <span className="block h-full" style={{ width: `${(b.n / max) * 100}%`, background: "var(--data-1)" }} />
              </span>
              <span className="w-14 shrink-0 text-right tabular-nums text-ink">{short(b.n)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
