"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useState } from "react";
import type { Site } from "@/lib/db";
import type { AnchorRow, BacklinkReport, BacklinkRow, ReferringDomain, Share } from "@/lib/backlinks";
import type { RunAuth } from "@/lib/runner";
import { useStash } from "@/lib/stash";
import { errorText } from "@/lib/errors";
import { BrandLogo } from "../BrandLogo";
import { EmptyScreen } from "../Figure";
import { Sheet } from "../Sheet";
import { TrendChart } from "../TrendChart";
import { Dropdown } from "../Pickers";
import { Button, Card, ErrorNote, favicon, StatStrip, Tag, Thinking } from "../ui";
import { short } from "./KeywordOverview";
import { BAR_BUTTON, BAR_INPUT, downloadCsv, post } from "./shared";

type View = "domains" | "links" | "anchors";
const PERCENT = 100;
const PAGE_ROWS = 25;
const DOMAIN_COL = 260; // px
const PAGE_COL = 320; // px
const ANCHOR_COL = 340; // px
const LOGO = 16; // px
const HEAD_LOGO = 32; // px
// Chart colors match the --pos and --neg tokens; the chart draws in SVG, which takes plain colors.
const GAINED = "var(--data-3)";
const LOST = "var(--data-4)";
const REGIONAL_A = 127397; // turns "U" into the flag letter for U
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const MONTH_YEAR = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const COUNTRY = new Intl.DisplayNames(["en"], { type: "region" });
// The "https://" or "http://" at the start of a link. Matches "https://acme.com"; rejects "acme.com". https://regex101.com/?regex=%5Ehttps%3F%3A%5C%2F%5C%2F&testString=https%3A%2F%2Facme.com
const SCHEME = /^https?:\/\//;
// Runs of characters a file name can't hold. Matches "/" in "acme.com/blog"; rejects "acme.com". https://regex101.com/?regex=%5B%5Ea-z0-9.-%5D%2B&testString=acme.com%2Fblog
const NOT_FILENAME = /[^a-z0-9.-]+/gi;

/** Names for the kinds of sites DataForSEO sorts links into. */
const SOURCE_NAMES: Record<string, string> = {
  blogs: "Blogs",
  news: "News",
  cms: "Site builders",
  ecommerce: "Online stores",
  "message-boards": "Forums",
  wikis: "Wikis",
  organization: "Company sites",
};

const label = (target: string) => target.replace(SCHEME, "");
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * PERCENT) : 0);
/** "Mar 2022" from "2022-03-14". */
const when = (d: string | null) => (d ? MONTH_YEAR.format(new Date(`${d}T00:00:00Z`)) : "–");
const flagOf = (code: string) => String.fromCodePoint(...[...code.toUpperCase()].map((c) => REGIONAL_A + c.charCodeAt(0)));
const countryName = (code: string) => COUNTRY.of(code.toUpperCase()) ?? code;
/** A link's path, or the whole link when it can't be read. */
const pathOf = (u: string) => {
  try {
    return new URL(u).pathname || "/";
  } catch {
    return u;
  }
};

/** Who links to any site or page: the totals, the last 12 months, where links come from, and the best domains, links and anchors. */
export function BacklinkResearch({ auth, site, canEdit }: { sb: SupabaseClient; auth: RunAuth; site: Site; canEdit: boolean }) {
  const k = (name: string) => `bl:${site.id}:${name}`;
  const [query, setQuery] = useStash(k("q"), site.domain);
  const [report, setReport] = useStash<BacklinkReport | null>(k("report"), null);
  const [view, setView] = useStash<View>(k("view"), "domains");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function analyze(target: string) {
    if (!target.trim()) return;
    setQuery(target);
    setBusy(`Finding links to ${target}...`);
    setError("");
    try {
      setReport(await post<BacklinkReport>(auth, "/api/research/backlinks", { target }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          analyze(query);
        }}
      >
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="A site, like acme.com, or a page, like acme.com/blog/post" aria-label="Site or page" className={BAR_INPUT} />
        <button type="submit" className={BAR_BUTTON} disabled={!canEdit || Boolean(busy) || !query.trim()}>
          Analyze
        </button>
      </form>

      {error ? <ErrorNote error={error} /> : null}
      {busy ? <Thinking text={busy} /> : null}

      {!busy && report ? <Report report={report} view={view} onView={setView} onOpen={canEdit ? analyze : undefined} /> : null}

      {!busy && !report ? (
        <EmptyScreen figure="chain" title="Backlink research" examples={[site.domain, "hubspot.com", "notion.so"]} onExample={canEdit ? analyze : undefined} fill={false}>
          Type a site or page to see who links to it and with what words.
        </EmptyScreen>
      ) : null}
    </div>
  );
}

function Report({ report, view, onView, onOpen }: { report: BacklinkReport; view: View; onView: (v: View) => void; onOpen?: (target: string) => void }) {
  const host = label(report.target).split("/")[0];
  const last = report.history.at(-1);
  const trend = report.history.map((m) => m.domains);
  return (
    <>
      <header className="flex items-center gap-3">
        <BrandLogo src={favicon(host)} name={host} size={HEAD_LOGO} />
        <div className="flex min-w-0 flex-col">
          <h2 className="aw-h3 flex items-center gap-2">
            <span className="truncate">{label(report.target)}</span>
            <Tag>{report.scope === "page" ? "Page" : "Whole site"}</Tag>
          </h2>
          {report.firstSeen ? <span className="aw-small">Linked to since {when(report.firstSeen)}</span> : null}
        </div>
      </header>

      <StatStrip
        spark={trend.length > 1 ? trend : undefined}
        stats={[
          { label: "Authority", value: report.rank ?? "–", sub: "Out of 100", tone: "brand" },
          { label: "Referring domains", value: short(report.domains), sub: `${pct(report.followedDomains, report.domains)}% followed` },
          { label: "Backlinks", value: short(report.backlinks), sub: `${pct(report.followedLinks ?? 0, report.backlinks)}% followed` },
          last
            ? { label: "Domains gained", value: `+${short(last.newDomains)}`, tone: "pos", sub: "Last month" }
            : { label: "Broken backlinks", value: short(report.broken), sub: "Point to missing pages" },
          last ? { label: "Domains lost", value: `−${short(last.lostDomains)}`, tone: "neg", sub: "Last month" } : { label: "Spam score", value: report.spam ?? "–", sub: "Out of 100" },
        ]}
      />

      <div className={report.history.length > 1 ? "grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : "grid gap-5"}>
        {report.history.length > 1 ? <Movement report={report} /> : null}
        <Profile report={report} />
      </div>

      <Card
        title={
          <Dropdown
            label="Backlink lists"
            className="aw-dropdown--bar"
            value={view}
            onChange={onView}
            options={[
              { id: "domains", label: "Referring domains" },
              { id: "links", label: "Backlinks" },
              { id: "anchors", label: "Anchors" },
            ]}
          />
        }
        action={
          <Button variant="ghost" size="sm" onClick={() => exportCsv(report, view)}>
            Export CSV
          </Button>
        }
      >
        {view === "domains" ? <DomainsTable rows={report.referring} onOpen={onOpen} /> : null}
        {view === "links" ? <LinksTable rows={report.links} /> : null}
        {view === "anchors" ? <AnchorsTable rows={report.anchors} total={report.domains} /> : null}
      </Card>
      <p className="aw-small">The top 100 of each list, by authority. Links from spam pages are left out.</p>
    </>
  );
}

/** Domains gained and lost each month, as paired bars. */
function Movement({ report }: { report: BacklinkReport }) {
  const points = report.history.map((m) => ({ label: MONTH.format(new Date(`${m.month}-01T00:00:00Z`)), at: m.month, values: { Gained: m.newDomains, Lost: m.lostDomains } }));
  return (
    <Card title="Domains gained and lost">
      <div className="p-4">
        <TrendChart
          points={points}
          lines={[
            { name: "Gained", color: GAINED, isYou: true },
            { name: "Lost", color: LOST, isYou: true },
          ]}
          metric="count"
          mode="bar"
          legend
        />
      </div>
    </Card>
  );
}

/** Where links come from: followed or not, the kinds of sites, and their countries. */
function Profile({ report }: { report: BacklinkReport }) {
  const followed = pct(report.followedLinks ?? 0, report.backlinks);
  const sources = report.sources ?? [];
  const countries = report.countries ?? [];
  return (
    <Card title="Link profile">
      <div className="flex flex-col gap-6 p-5">
        <section className="flex flex-col gap-2">
          <div className="flex justify-between text-ui">
            <span className="text-ink">Followed {followed}%</span>
            <span className="text-muted">Nofollow {PERCENT - followed}%</span>
          </div>
          <span className="aw-meter flex h-2">
            <span className="block h-full bg-brand" style={{ width: `${followed}%` }} />
          </span>
        </section>
        {sources.length ? <Bars title="Kinds of sites" rows={sources.map((s) => ({ key: s.name, name: SOURCE_NAMES[s.name] ?? s.name, count: s.count }))} /> : null}
        {countries.length ? <Bars title="Countries" rows={countries.map((c: Share) => ({ key: c.name, name: `${flagOf(c.name)} ${countryName(c.name)}`, count: c.count }))} /> : null}
      </div>
    </Card>
  );
}

function Bars({ title, rows }: { title: string; rows: { key: string; name: string; count: number }[] }) {
  const max = Math.max(...rows.map((r) => r.count), 1);
  return (
    <section className="flex flex-col gap-3">
      <h3 className="aw-micro">{title}</h3>
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,7rem)_1fr_3.5rem] items-center gap-3 text-ui">
            <span className="truncate text-ink">{r.name}</span>
            <span className="aw-meter h-1.5">
              <span className="block h-full bg-brand" style={{ width: `${(r.count / max) * PERCENT}%` }} />
            </span>
            <span className="text-right tabular-nums text-muted">{short(r.count)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SiteName = ({ domain }: { domain: string }) => (
  <span className="flex min-w-0 items-center gap-2">
    <BrandLogo src={favicon(domain)} name={domain} size={LOGO} />
    <span className="truncate">{domain}</span>
  </span>
);

/** Authority as a number and a short bar. */
const Authority = ({ n }: { n: number | null }) =>
  n === null ? (
    <span className="text-muted">–</span>
  ) : (
    <span className="inline-flex items-center gap-2">
      <span className="w-6 text-right tabular-nums">{n}</span>
      <span className="aw-meter h-1.5 w-12">
        <span className="block h-full bg-brand" style={{ width: `${n}%` }} />
      </span>
    </span>
  );

const sheetBase = { height: "none" as const, tools: false, counts: false, pageSize: PAGE_ROWS };

function DomainsTable({ rows, onOpen }: { rows: ReferringDomain[]; onOpen?: (target: string) => void }) {
  return (
    <Sheet<ReferringDomain>
      key="rd"
      label="Referring domains"
      rows={rows}
      rowKey={(r) => r.domain}
      sort={{ key: "rank", desc: true }}
      onOpen={onOpen ? (r) => onOpen(r.domain) : undefined}
      {...sheetBase}
      cols={[
        { id: "domain", label: "Domain", type: "text", value: (r) => r.domain, cell: (r) => <SiteName domain={r.domain} />, width: DOMAIN_COL },
        { id: "rank", label: "Authority", type: "number", value: (r) => r.rank, cell: (r) => <Authority n={r.rank} /> },
        { id: "backlinks", label: "Backlinks", type: "number", value: (r) => r.backlinks, cell: (r) => short(r.backlinks) },
        { id: "seen", label: "First seen", type: "text", value: (r) => r.firstSeen, cell: (r) => <span className="text-muted">{when(r.firstSeen)}</span> },
      ]}
    />
  );
}

function LinksTable({ rows }: { rows: BacklinkRow[] }) {
  return (
    <Sheet<BacklinkRow>
      key="bl"
      label="Backlinks"
      rows={rows}
      rowKey={(r) => r.from}
      sort={{ key: "rank", desc: true }}
      {...sheetBase}
      cols={[
        {
          id: "from",
          label: "Linking page",
          type: "text",
          value: (r) => r.title ?? r.from,
          cell: (r) => (
            <a href={r.from} target="_blank" rel="noopener noreferrer nofollow" className="flex min-w-0 max-w-sm items-center gap-2 text-ink" title={r.from}>
              <BrandLogo src={favicon(r.domain)} name={r.domain} size={LOGO} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{r.title || r.domain}</span>
                <span className="truncate text-note text-muted">{r.domain}</span>
              </span>
            </a>
          ),
          width: PAGE_COL,
        },
        { id: "rank", label: "Authority", type: "number", value: (r) => r.rank, cell: (r) => <Authority n={r.rank} /> },
        { id: "anchor", label: "Anchor", type: "text", value: (r) => r.anchor || null, cell: (r) => (r.anchor ? <span className="block max-w-48 truncate">{r.anchor}</span> : <span className="text-muted">Image</span>) },
        { id: "follow", label: "Type", type: "list", value: (r) => (r.follow ? "Followed" : "Nofollow"), cell: (r) => <Tag tone={r.follow ? "pos" : "neutral"}>{r.follow ? "Followed" : "Nofollow"}</Tag> },
        { id: "to", label: "Links to", type: "text", value: (r) => r.to, cell: (r) => (r.to ? <span className="block max-w-40 truncate text-muted" title={r.to}>{pathOf(r.to)}</span> : <span className="text-muted">–</span>) },
        { id: "seen", label: "First seen", type: "text", value: (r) => r.firstSeen, cell: (r) => <span className="text-muted">{when(r.firstSeen)}</span> },
      ]}
    />
  );
}

function AnchorsTable({ rows, total }: { rows: AnchorRow[]; total: number }) {
  return (
    <Sheet<AnchorRow>
      key="anc"
      label="Anchors"
      rows={rows}
      rowKey={(r) => r.anchor}
      sort={{ key: "domains", desc: true }}
      {...sheetBase}
      cols={[
        { id: "anchor", label: "Anchor", type: "text", value: (r) => r.anchor, cell: (r) => <span className="block max-w-md truncate text-ink">{r.anchor}</span>, width: ANCHOR_COL },
        {
          id: "domains",
          label: "Referring domains",
          type: "number",
          value: (r) => r.domains,
          cell: (r) => (
            <span className="inline-flex items-baseline gap-2">
              <span className="w-10 text-right text-note text-muted">{pct(r.domains, total)}%</span>
              <span className="w-12 text-right tabular-nums">{short(r.domains)}</span>
            </span>
          ),
        },
        { id: "backlinks", label: "Backlinks", type: "number", value: (r) => r.backlinks, cell: (r) => short(r.backlinks) },
        { id: "seen", label: "First seen", type: "text", value: (r) => r.firstSeen, cell: (r) => <span className="text-muted">{when(r.firstSeen)}</span> },
      ]}
    />
  );
}

const EXPORTS: Record<View, (r: BacklinkReport) => { head: string[]; rows: (string | number | null)[][] }> = {
  domains: (r) => ({ head: ["Domain", "Authority", "Backlinks", "First seen"], rows: r.referring.map((x) => [x.domain, x.rank, x.backlinks, x.firstSeen]) }),
  links: (r) => ({ head: ["Linking page", "Title", "Authority", "Anchor", "Follow", "Links to", "First seen"], rows: r.links.map((x) => [x.from, x.title, x.rank, x.anchor, x.follow ? "follow" : "nofollow", x.to, x.firstSeen]) }),
  anchors: (r) => ({ head: ["Anchor", "Referring domains", "Backlinks", "First seen"], rows: r.anchors.map((x) => [x.anchor, x.domains, x.backlinks, x.firstSeen]) }),
};

function exportCsv(report: BacklinkReport, view: View) {
  const { head, rows } = EXPORTS[view](report);
  downloadCsv(`${label(report.target).replace(NOT_FILENAME, "-")}-${view}`, head, rows);
}
