"use client";

import { useState } from "react";
import { answered, brandStats, cleanTitle, competitorDomains, domainRows, ownsDomain, siteOf, SOURCE_TYPES, typeShares, urlRows, type DomainRow, type SourceType, type UrlRow } from "@/lib/metrics";
import { isGenericTitle, siteName } from "@/lib/linkTitles";
import { siteReach, siteTrend } from "@/lib/sourceStats";
import type { View } from "@/lib/view";
import { BrandLogo } from "./BrandLogo";
import { ENGINE_LOGOS, EngineName } from "./Engines";
import { EmptyScreen } from "./Figure";
import { NavIcon } from "./NavIcon";
import { Dropdown } from "./Pickers";
import { Sheet } from "./Sheet";
import { TrendChart } from "./TrendChart";
import { Button, Card, Delta, favicon, OTHER_COLORS, PageHead, pct, Seg, SidePanel, Tag, TIPS, Tip, YOU_COLOR } from "./ui";

const KIND: Record<SourceType, { label: string; icon: string }> = {
  You: { label: "Your site", icon: "home" },
  Competitor: { label: "Competitors", icon: "competitors" },
  Reviews: { label: "Review sites", icon: "check" },
  UGC: { label: "Communities", icon: "voice" },
  Editorial: { label: "News and blogs", icon: "doc" },
  Reference: { label: "Reference", icon: "book" },
  Corporate: { label: "Company sites", icon: "briefcase" },
};
/** Sites on the chart beside yours. */
const LINES = 4;
const ROWS = 25;
/** A site cited at least this often, in percent of answers, is worth being on. */
const WORTH = 5;

const address = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "");
const titleOf = (u: UrlRow) => (isGenericTitle(u.title, u.url) ? siteName(u.url) : cleanTitle(u.title!));

/** A share as a short bar and its number. */
function Share({ value, children }: { value: number; children?: React.ReactNode }) {
  return (
    <span className="flex items-center justify-end gap-2">
      <span className="aw-meter h-1.5 w-16 shrink-0" aria-hidden="true">
        <span className="block h-full bg-brand" style={{ width: `${value}%` }} />
      </span>
      <span className="min-w-9 text-right">{pct(value)}</span>
      {children}
    </span>
  );
}

const Models = ({ engines }: { engines: string[] }) => (
  <span className="flex items-center gap-1">
    {engines.map((e) => (
      <span key={e} title={e}>
        <BrandLogo src={ENGINE_LOGOS[e] ?? ""} name={e} size={16} />
      </span>
    ))}
  </span>
);

/** The sites and pages AI answers cite: who they are, how often, and whether the brand is named beside them. */
export function SourcesPage({ view, filters, onSeo }: { view: View; filters?: React.ReactNode; onSeo?: (target: string, scope: "domain" | "url") => void }) {
  const { brand, current, previous, filter, days } = view;
  const [list, setList] = useState<"sites" | "links">("sites");
  const [kind, setKind] = useState<SourceType | "All">("All");
  const [open, setOpen] = useState<string | null>(null);
  const head = <PageHead title="Sources">{filters}</PageHead>;

  const chats = answered(current, filter);
  if (!chats.length)
    return (
      <div className="flex flex-col gap-5">
        {head}
        <EmptyScreen figure="turntable" title="No sources yet" fill={false}>
          They show up here after the next daily check.
        </EmptyScreen>
      </div>
    );
  const you = brand.domain.replace(/^www\./, "");
  const rivals = competitorDomains(brandStats(chats, { name: brand.name, domain: brand.domain }));
  const sites = domainRows(chats, you, rivals);
  const links = urlRows(chats, you, rivals);
  const pages = new Map<string, number>();
  for (const l of links) pages.set(l.domain, (pages.get(l.domain) ?? 0) + 1);
  const before = answered(previous, filter);
  const was = before.length ? new Map(domainRows(before, you, rivals).map((d) => [d.domain, d.used])) : null;
  const reach = siteReach(chats, brand.name);
  const shares = typeShares(sites).filter((s) => s.share > 0).sort((a, b) => b.share - a.share);
  const most = Math.max(1, ...shares.map((s) => s.share));
  const mine = (list: typeof chats) => (list.filter((c) => c.sources.some((s) => ownsDomain(siteOf(s), you))).length / list.length) * 100;
  const missing = sites.filter((s) => s.used >= WORTH && s.type !== "You" && s.type !== "Competitor" && !reach.get(s.domain)?.named);
  const chart = [you, ...sites.filter((s) => s.type !== "You").slice(0, LINES).map((s) => s.domain)];
  const inKind = <T extends { type: SourceType }>(rows: T[]) => (kind === "All" ? rows : rows.filter((r) => r.type === kind));
  const site = sites.find((s) => s.domain === open);

  const stats: { lab: string; tip: string; v: React.ReactNode }[] = [
    { lab: "Your site cited", tip: "Share of AI answers that cite a page on your site.", v: <>{pct(mine(chats))} {before.length ? <Delta now={mine(chats)} before={mine(before)} /> : null}</> },
    { lab: "Sites cited", tip: "Different sites that AI answers link to.", v: sites.length.toLocaleString("en-US") },
    { lab: "Links cited", tip: "Different pages that AI answers link to.", v: links.length.toLocaleString("en-US") },
    { lab: "Sites without you", tip: `Sites cited in ${WORTH}% of answers or more, where none of those answers name you. Competitors are left out.`, v: missing.length.toLocaleString("en-US") },
  ];

  return (
    <div className="flex flex-col gap-5">
      {head}
      <div className="aw-stats aw-stats--tight" style={{ ["--cols" as string]: stats.length }}>
        {stats.map((s) => (
          <div key={s.lab} className="aw-stat">
            <div className="aw-stat__lab">
              {s.lab}
              <Tip text={s.tip} />
            </div>
            <span className="aw-stat__num">{s.v}</span>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card title="Most cited sites">
          <div className="p-4">
            <TrendChart points={siteTrend(current, chart, filter)} lines={chart.map((name, i) => ({ name, isYou: !i, color: i ? OTHER_COLORS[i - 1] : YOU_COLOR }))} metric="visibility" mode="line" legend />
          </div>
        </Card>
        <Card title="Kinds of site">
          <ul className="flex flex-col gap-1 p-3">
            {shares.map((s) => (
              <li key={s.type}>
                <button type="button" className="aw-kindrow" aria-pressed={kind === s.type} onClick={() => setKind(kind === s.type ? "All" : s.type)}>
                  <NavIcon name={KIND[s.type].icon} />
                  <span className="w-28 shrink-0 text-left">{KIND[s.type].label}</span>
                  <span className="aw-meter h-2 flex-1" aria-hidden="true">
                    <span className="block h-full bg-brand" style={{ width: `${(s.share / most) * 100}%` }} />
                  </span>
                  <span className="w-9 shrink-0 text-right tabular-nums text-ink">{pct(s.share)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card
        title={
          <Seg
            label="List"
            value={list}
            onChange={setList}
            options={[
              { id: "sites", label: <><NavIcon name="globe" />Sites <span className="max-sm:hidden">{inKind(sites).length}</span></> },
              { id: "links", label: <><NavIcon name="chain" />Links <span className="max-sm:hidden">{inKind(links).length}</span></> },
            ]}
          />
        }
        action={
          <span className="shrink-0">
          <Dropdown<SourceType | "All">
            label="Kind of site"
            className="aw-dropdown--bar"
            value={kind}
            onChange={setKind}
            options={[{ id: "All", label: "All kinds", icon: <NavIcon name="layers" /> }, ...SOURCE_TYPES.filter((t) => shares.some((s) => s.type === t)).map((t) => ({ id: t, label: KIND[t].label, icon: <NavIcon name={KIND[t].icon} /> }))]}
          />
          </span>
        }
      >
        {list === "sites" ? (
          <Sheet<DomainRow>
            key={`sites-${kind}`}
            label="Sites"
            rows={inKind(sites)}
            rowKey={(r) => r.domain}
            sort={{ key: "used", desc: true }}
            pageSize={ROWS}
            height="none"
            tools={false}
            counts={false}
            cols={[
              {
                id: "domain",
                label: "Site",
                type: "text",
                width: 240,
                value: (r) => r.domain,
                cell: (r) => (
                  <button type="button" className="flex max-w-full items-center gap-2.5 font-medium text-ink hover:text-brand" onClick={() => setOpen(r.domain)}>
                    <BrandLogo src={favicon(r.domain)} name={r.domain} size={18} />
                    <span className="truncate">{r.domain}</span>
                    {r.type === "You" ? <Tag tone="brand">You</Tag> : null}
                  </button>
                ),
              },
              { id: "kind", label: "Kind", type: "list", value: (r) => KIND[r.type].label },
              { id: "used", label: "Answers citing it", type: "number", width: 190, value: (r) => r.used, cell: (r) => <Share value={r.used}>{was ? <span className="min-w-12"><Delta now={r.used} before={was.get(r.domain) ?? 0} /></span> : null}</Share> },
              { id: "named", label: "Names you", type: "number", value: (r) => reach.get(r.domain)?.named ?? 0, cell: (r) => ((n) => (n ? pct(n) : <Tag tone="warn">Never</Tag>))(reach.get(r.domain)?.named) },
              { id: "pages", label: "Pages", type: "number", value: (r) => pages.get(r.domain) ?? 0 },
              { id: "models", label: "Models", type: "text", value: (r) => reach.get(r.domain)?.engines.join(", "), cell: (r) => <Models engines={reach.get(r.domain)?.engines ?? []} /> },
            ]}
          />
        ) : (
          <Sheet<UrlRow>
            key={`links-${kind}`}
            label="Links"
            rows={inKind(links)}
            rowKey={(r) => r.url}
            sort={{ key: "used", desc: true }}
            pageSize={ROWS}
            height="none"
            tools={false}
            counts={false}
            cols={[
              {
                id: "title",
                label: "Page",
                type: "text",
                width: 420,
                value: titleOf,
                cell: (r) => (
                  <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="flex max-w-full items-center gap-2.5 py-1.5">
                    <BrandLogo src={favicon(r.domain)} name={r.domain} size={18} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-medium text-ink">{titleOf(r)}</span>
                      <span className="truncate text-note text-muted">{address(r.url)}</span>
                    </span>
                  </a>
                ),
              },
              { id: "kind", label: "Kind", type: "list", value: (r) => KIND[r.type].label },
              { id: "used", label: "Answers citing it", type: "number", width: 150, value: (r) => r.used, cell: (r) => <Share value={r.used} /> },
              { id: "prompts", label: "Prompts", type: "number", value: (r) => r.prompts.length },
            ]}
          />
        )}
      </Card>

      {site ? (
        <SidePanel title={site.domain} kicker={`${KIND[site.type].label} · last ${days} days`} onClose={() => setOpen(null)}>
          <SitePanel site={site} chats={chats} named={reach.get(site.domain)?.named ?? 0} brand={brand.name} links={links.filter((l) => l.domain === site.domain)} onSeo={onSeo} />
        </SidePanel>
      ) : null}
    </div>
  );
}

/** One site: how often each model cites it, its cited pages and the prompts that bring it up. */
function SitePanel({ site, chats, named, brand, links, onSeo }: { site: DomainRow; chats: ReturnType<typeof answered>; named: number; brand: string; links: UrlRow[]; onSeo?: (target: string, scope: "domain" | "url") => void }) {
  const citing = chats.filter((c) => c.sources.some((s) => siteOf(s) === site.domain));
  const tally = (of: (c: (typeof chats)[number]) => string) => {
    const n = new Map<string, number>();
    for (const c of citing) n.set(of(c), (n.get(of(c)) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  };
  const models = tally((c) => c.engine).map(([engine, n]) => ({ engine, share: (n / chats.filter((c) => c.engine === engine).length) * 100 }));
  return (
    <div className="flex flex-col gap-5">
      <div className="aw-stats aw-stats--tight" style={{ ["--cols" as string]: 4 }}>
        {[
          ["Answers citing it", pct(site.used)],
          [`Names ${brand}`, named ? pct(named) : "Never"],
          ["Pages cited", String(links.length)],
          ["Links per answer", site.avgCitations.toFixed(1)],
        ].map(([lab, v]) => (
          <div key={lab} className="aw-stat">
            <div className="aw-stat__lab">{lab}</div>
            <span className="aw-stat__num">{v}</span>
          </div>
        ))}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card title="Models">
          <ul className="flex flex-col gap-3 p-5">
            {models.map((m) => (
              <li key={m.engine} className="flex items-center justify-between gap-3 text-ui text-ink">
                <EngineName engine={m.engine} size={16} />
                <Share value={m.share} />
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Prompts">
          <ul className="flex flex-col gap-3 p-5">
            {tally((c) => c.prompt).map(([prompt, n]) => (
              <li key={prompt} className="flex items-start justify-between gap-4 text-ui text-ink">
                {prompt}
                <span className="shrink-0 tabular-nums text-muted">{n}×</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Card title="Cited pages" action={onSeo ? <Button size="sm" onClick={() => onSeo(site.domain, "domain")}>Domain research</Button> : undefined}>
        <ul className="flex flex-col">
          {links.map((l) => (
            <li key={l.url} className="flex items-center justify-between gap-4 border-b border-rule-faint px-5 py-3 text-ui last:border-0">
              <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-ink">{titleOf(l)}</span>
                <span className="truncate text-note text-muted">{address(l.url)}</span>
              </a>
              <span className="tabular-nums text-ink" title={TIPS.used}>
                <Share value={l.used} />
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
