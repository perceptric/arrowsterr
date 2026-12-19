"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useState } from "react";
import type { Site } from "@/lib/db";
import type { AnchorRow, BacklinkReport, BacklinkRow, ReferringDomain } from "@/lib/backlinks";
import type { RunAuth } from "@/lib/runner";
import { useStash } from "@/lib/stash";
import { errorText } from "@/lib/errors";
import { BrandLogo } from "../BrandLogo";
import { EmptyScreen } from "../Drawing";
import { Sheet } from "../Sheet";
import { TrendChart } from "../TrendChart";
import { Button, Card, ErrorNote, favicon, Seg, StatStrip, Thinking } from "../ui";
import { short } from "./KeywordOverview";
import { BAR_BUTTON, BAR_INPUT, downloadCsv, post } from "./shared";

type View = "domains" | "links" | "anchors";
type Chart = "domains" | "backlinks";
const CHART_COLOR = "#0943B0";
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const PERCENT = 100;
const DOMAIN_COL = 240; // px
const PAGE_COL = 300; // px
const ANCHOR_COL = 320; // px
// Runs of characters a file name can't hold. Matches "/" in "acme.com/blog"; rejects "acme.com". https://regex101.com/?regex=%5B%5Ea-z0-9.-%5D%2B&testString=acme.com%2Fblog
const NOT_FILENAME = /[^a-z0-9.-]+/gi;

/** "acme.com" for a site, or a page's address without "https://". */
// Matches the "https://" or "http://" at the start of a link; rejects "acme.com". https://regex101.com/?regex=%5Ehttps%3F%3A%5C%2F%5C%2F&testString=https%3A%2F%2Facme.com
const SCHEME = /^https?:\/\//;
const label = (target: string) => target.replace(SCHEME, "");

/** A link shown short and opened in a new tab. */
function Out({ href, text }: { href: string; text?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="block max-w-80 truncate" title={href}>
      {text ?? label(href)}
    </a>
  );
}

const SiteName = ({ domain }: { domain: string }) => (
  <span className="flex items-center gap-2">
    <BrandLogo src={favicon(domain)} name={domain} size={16} />
    {domain}
  </span>
);

const Muted = () => <span className="text-muted">–</span>;

/** Who links to any site or page: totals, the last 12 months, and the best referring domains, links and anchors. */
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
    <div className="flex flex-col gap-5">
      <form
        className="aw-frame flex flex-wrap items-center gap-3 p-3"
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
        <EmptyScreen drawing="link" title="Backlink research" examples={[site.domain, "hubspot.com", "notion.so"]} onExample={canEdit ? analyze : undefined} fill={false}>
          Type a site or page to see who links to it and with what words.
        </EmptyScreen>
      ) : null}
    </div>
  );
}

function Report({ report, view, onView, onOpen }: { report: BacklinkReport; view: View; onView: (v: View) => void; onOpen?: (target: string) => void }) {
  const host = label(report.target).split("/")[0];
  const followed = report.domains ? Math.round((report.followedDomains / report.domains) * PERCENT) : null;
  const last = report.history.at(-1);
  return (
    <>
      <div className="flex items-center gap-3">
        <BrandLogo src={favicon(host)} name={host} size={28} />
        <div className="flex flex-col">
          <h2 className="aw-h3">
            {label(report.target)} <span className="aw-tag ml-1 align-middle">{report.scope === "page" ? "Page" : "Whole site"}</span>
          </h2>
          {report.firstSeen ? <span className="text-[13px] text-muted">First link seen {report.firstSeen}</span> : null}
        </div>
      </div>

      <StatStrip
        stats={[
          { label: "Authority", value: report.rank ?? "–", sub: "0 to 100, from the sites that link here" },
          { label: "Referring domains", value: short(report.domains) },
          { label: "Backlinks", value: short(report.backlinks) },
          { label: "Followed domains", value: followed === null ? "–" : `${followed}%` },
          last
            ? {
                label: "New · lost domains",
                value: (
                  <span>
                    <span className="text-pos">↗ {short(last.newDomains)}</span> <span className="text-neg">↘ {short(last.lostDomains)}</span>
                  </span>
                ),
                sub: "Last month",
              }
            : { label: "Broken backlinks", value: short(report.broken) },
        ]}
      />

      {report.history.length > 1 ? <History report={report} /> : null}

      <Card
        title={
          <Seg
            label="Backlink views"
            value={view}
            onChange={onView}
            options={[
              { id: "domains", label: `Referring domains ${report.referring.length}` },
              { id: "links", label: `Backlinks ${report.links.length}` },
              { id: "anchors", label: `Anchors ${report.anchors.length}` },
            ]}
          />
        }
        action={
          <Button variant="secondary" size="sm" onClick={() => exportCsv(report, view)}>
            Export CSV
          </Button>
        }
      >
        {view === "domains" ? <DomainsTable rows={report.referring} onOpen={onOpen} /> : null}
        {view === "links" ? <LinksTable rows={report.links} /> : null}
        {view === "anchors" ? <AnchorsTable rows={report.anchors} /> : null}
      </Card>
      <p className="aw-small">Shows the top {report.referring.length} referring domains and one backlink from each by authority. Links from spam pages are left out.</p>
    </>
  );
}

function History({ report }: { report: BacklinkReport }) {
  const [chart, setChart] = useState<Chart>("domains");
  const name = chart === "domains" ? "Referring domains" : "Backlinks";
  const points = report.history.map((m) => ({ label: MONTH.format(new Date(`${m.month}-01T00:00:00Z`)), at: m.month, values: { [name]: m[chart] } }));
  return (
    <Card
      title="Last 12 months"
      action={
        <Seg
          label="Chart"
          value={chart}
          onChange={setChart}
          options={[
            { id: "domains", label: "Referring domains" },
            { id: "backlinks", label: "Backlinks" },
          ]}
        />
      }
    >
      <div className="p-4">
        <TrendChart points={points} lines={[{ name, color: CHART_COLOR, isYou: true }]} metric="count" mode="line" wide />
      </div>
    </Card>
  );
}

function DomainsTable({ rows, onOpen }: { rows: ReferringDomain[]; onOpen?: (target: string) => void }) {
  return (
    <Sheet<ReferringDomain>
      key="rd"
      label="Referring domains"
      rows={rows}
      rowKey={(r) => r.domain}
      sort={{ key: "rank", desc: true }}
      onOpen={onOpen ? (r) => onOpen(r.domain) : undefined}
      height="none"
      tools={false}
      counts={false}
      cols={[
        { id: "domain", label: "Domain", type: "text", value: (r) => r.domain, cell: (r) => <SiteName domain={r.domain} />, width: DOMAIN_COL },
        { id: "rank", label: "Authority", type: "number", value: (r) => r.rank },
        { id: "backlinks", label: "Backlinks", type: "number", value: (r) => r.backlinks },
        { id: "seen", label: "First seen", type: "text", value: (r) => r.firstSeen },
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
      height="none"
      tools={false}
      counts={false}
      cols={[
        {
          id: "from",
          label: "Linking page",
          type: "text",
          value: (r) => r.title ?? r.from,
          cell: (r) => (
            <span className="flex min-w-0 flex-col">
              <span className="truncate">{r.title || r.domain}</span>
              <span className="text-[12px] text-muted">
                <Out href={r.from} />
              </span>
            </span>
          ),
          width: PAGE_COL,
        },
        { id: "rank", label: "Authority", type: "number", value: (r) => r.rank },
        { id: "anchor", label: "Anchor", type: "text", value: (r) => r.anchor || null, cell: (r) => (r.anchor ? <span className="block max-w-60 truncate">{r.anchor}</span> : <Muted />) },
        { id: "follow", label: "Follow", type: "list", value: (r) => (r.follow ? "Follow" : "Nofollow") },
        { id: "to", label: "Links to", type: "text", value: (r) => r.to, cell: (r) => (r.to ? <Out href={r.to} /> : <Muted />) },
        { id: "seen", label: "First seen", type: "text", value: (r) => r.firstSeen },
      ]}
    />
  );
}

function AnchorsTable({ rows }: { rows: AnchorRow[] }) {
  return (
    <Sheet<AnchorRow>
      key="anc"
      label="Anchors"
      rows={rows}
      rowKey={(r) => r.anchor}
      sort={{ key: "domains", desc: true }}
      height="none"
      tools={false}
      counts={false}
      cols={[
        { id: "anchor", label: "Anchor", type: "text", value: (r) => r.anchor, width: ANCHOR_COL },
        { id: "domains", label: "Referring domains", type: "number", value: (r) => r.domains },
        { id: "backlinks", label: "Backlinks", type: "number", value: (r) => r.backlinks },
        { id: "seen", label: "First seen", type: "text", value: (r) => r.firstSeen },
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
