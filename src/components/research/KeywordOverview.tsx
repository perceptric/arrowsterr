"use client";

import { Dropdown } from "../Pickers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useContext, useEffect, useRef, useState } from "react";
import { addCalendarItems, type Site } from "@/lib/db";
import { filterWords, isMatchType, ISO, kdWord, MARKETS, MATCH_TYPES, stageFromIntent, wordGroups, wordList, type KeywordReport, type KwList, type KwSummary, type MatchType } from "@/lib/research";
import type { RunAuth } from "@/lib/runner";
import { countryOf, dbOf, domainHref, keywordHref, plainClick, setUrl, urlParams } from "@/lib/researchUrl";
import { peek, putStash, useStash } from "@/lib/stash";
import { BrandLogo } from "../BrandLogo";
import { Sheet } from "../Sheet";
import { EmptyScreen } from "../Figure";
import { NavIcon } from "../NavIcon";
import { BusyButton, Button, CalendarIcon, Card, ErrorNote, favicon, Seg, Thinking, toast } from "../ui";
import { BulkKeywords } from "./Bulk";
import { OwnRank } from "../analytics/OwnRank";
import { BAR_BUTTON, BAR_FIELD, BAR_INPUT, AnalyzeSeo, downloadCsv, fmtCpc, post, postLines, Sparkline, stopped } from "./shared";
import { errorText } from "@/lib/errors";

export { ISO };
export const flag = (country: string) => {
  const c = ISO[country];
  return c ? String.fromCodePoint(...[...c].map((ch) => 127397 + ch.charCodeAt(0))) : "🌐";
};
export { kdWord };
export const kdColor = (kd: number) => (kd < 30 ? "var(--pos)" : kd < 50 ? "var(--data-2)" : kd < 70 ? "var(--data-4)" : "var(--neg)");
export const short = (n: number | null | undefined) =>
  n === null || n === undefined ? "–" : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K` : String(n);

export const KdDot = ({ kd }: { kd: number | null }) =>
  kd === null ? (
    <span className="text-muted">–</span>
  ) : (
    <span className="inline-flex items-center gap-1.5" title={kdWord(kd)}>
      <span className="aw-num">{kd}</span>
      <i className="inline-block h-2.5 w-2.5" style={{ background: kdColor(kd), borderRadius: 999 }} aria-hidden="true" />
    </span>
  );

/** One keyword at a glance: its numbers, ideas around it and who ranks. Paste several to compare them. */
export function KeywordOverview({ sb, auth, site, canEdit }: { sb: SupabaseClient; auth: RunAuth; site: Site; canEdit: boolean }) {
  const toDomain = useContext(AnalyzeSeo);
  const top = useRef<HTMLFormElement | null>(null);
  const k = (name: string) => `kw:${site.id}:${name}`;
  const [query, setQuery] = useStash(k("q"), "");
  const [country, setCountry] = useStash(k("country"), site.profile.country && MARKETS[site.profile.country] ? site.profile.country : "United States");
  const [saved, setReport] = useStash<KeywordReport | null>(k("report"), null);
  // A report still coming in, piece by piece. Only the finished one is remembered.
  const [live, setLive] = useState<KeywordReport | null>(null);
  const [waiting, setWaiting] = useState<string[]>([]);
  const report = live ?? saved;
  // The search running now. A new one takes over; the old one still finishes on the server and is saved.
  const running = useRef<AbortController | null>(null);
  const [mode, setMode] = useStash<"single" | "bulk">(k("mode"), "single");
  const [all, setAll] = useStash<{ questions: boolean; match?: MatchType; list: KwList } | null>(k("all"), null);
  // Narrowing the full list: words it must have, words it must not have, and one word group.
  const [include, setInclude] = useState("");
  const [exclude, setExclude] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  /** Show what the address bar asks for: a keyword (and its full list), or Bulk analysis. */
  async function sync(how: "load" | "pop") {
    const p = urlParams();
    if (p.get("mode") === "bulk" || p.get("bulk")) return setMode("bulk");
    const q = p.get("q");
    if (!q) {
      if (how === "pop") {
        setMode("single");
        setAll(null);
      } else if (mode === "bulk") setUrl({ mode: "bulk", bulk: peek<{ id?: string } | null>(`kwb:${site.id}:result`)?.id }, false);
      // Opening the page plainly shows the last search, so put it in the address.
      else if (saved) setUrl({ q: saved.keyword, db: dbOf(saved.country) }, false);
      return;
    }
    setMode("single");
    const c = countryOf(p.get("db")) ?? country;
    const view = p.get("view");
    const match = isMatchType(p.get("match")) ? (p.get("match") as MatchType) : "phrase";
    const same = saved && saved.keyword === q.trim().toLowerCase().replace(/\s+/g, " ") && saved.country === c;
    if (same) {
      running.current?.abort();
      running.current = null;
      setLive(null);
      setWaiting([]);
      setBusy("");
      setQuery(q);
    }
    const r = same ? saved : await analyze(q, { country: c, history: "none" });
    if (r && view) {
      if (!all || all.questions !== (view === "questions") || (all.match ?? "phrase") !== match) viewAll(view === "questions", r, "none", match);
    } else setAll(null);
  }
  const syncRef = useRef(sync);
  useEffect(() => {
    syncRef.current = sync;
  });

  // On first load: a keyword sent from another tool runs; otherwise the address bar decides.
  useEffect(() => {
    const seed = peek<string | null>(k("seed"));
    if (seed) {
      putStash(k("seed"), null);
      if (canEdit) analyze(seed);
      else setQuery(seed);
    } else syncRef.current("load");
    const pop = () => syncRef.current("pop");
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function switchMode(m: "single" | "bulk") {
    setMode(m);
    if (m === "bulk") setUrl({ mode: "bulk", bulk: peek<{ id?: string } | null>(`kwb:${site.id}:result`)?.id }, true);
    else setUrl(saved ? { q: saved.keyword, db: dbOf(saved.country) } : {}, true);
  }

  /** Close the full list. When opening it added a Back step, step back so Back does not reopen it. */
  function closeAll() {
    if (window.history.state?.aw === "view") window.history.back();
    else {
      setAll(null);
      if (report) setUrl({ q: report.keyword, db: dbOf(report.country) }, false);
    }
  }

  // The full list fills the screen. Esc closes it.
  useEffect(() => {
    if (!all) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !(e.target as HTMLElement).closest?.("[role=dialog]") && closeAll();
    window.addEventListener("keydown", esc);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", esc);
      document.body.style.overflow = overflow;
    };
  }, [all, setAll]);

  /** A keyword that researches itself when clicked. Cmd or Ctrl click opens it in a new tab. */
  const kwLink = (keyword: string) =>
    canEdit ? (
      <a
        href={keywordHref(keyword, report?.country ?? country)}
        className="aw-text-link text-left"
        title={`Research "${keyword}"`}
        onClick={(e) => {
          if (!plainClick(e)) return;
          e.preventDefault();
          setAll(null);
          analyze(keyword);
        }}
      >
        {keyword}
      </a>
    ) : (
      keyword
    );

  const many = (q: string) => q.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

  /**
   * Research one keyword. history "auto" puts it in the address bar (a new Back step when it replaces
   * another search); "none" is for searches the address bar asked for. Returns the finished report.
   */
  async function analyze(input: string, opts: { country?: string; history?: "auto" | "none" } = {}): Promise<KeywordReport | null> {
    const list = many(input);
    if (!list.length) return null;
    // Several keywords go to Bulk analysis, ready to run.
    if (list.length > 1) {
      putStash(`kwb:${site.id}:text`, list.join("\n"));
      putStash(`kwb:${site.id}:result`, null);
      setMode("bulk");
      setUrl({ mode: "bulk" }, true);
      return null;
    }
    const c = opts.country ?? country;
    if (c !== country) setCountry(c);
    if (opts.history !== "none") {
      const at = urlParams();
      setUrl({ q: list[0], db: dbOf(c) }, Boolean(at.get("q") || at.get("mode")));
    }
    let done: KeywordReport | null = null;
    running.current?.abort();
    const mine = new AbortController();
    running.current = mine;
    setLive(null);
    setQuery(input);
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    setError("");
    setPicked(new Set());
    setInclude("");
    setExclude("");
    try {
      setBusy(`Analyzing "${list[0]}"...`);
      setAll(null);
      const none: KwList = { total: 0, volume: 0, rows: [] };
      let cur: KeywordReport = {
        keyword: list[0].toLowerCase().replace(/\s+/g, " "),
        country: c,
        device: "desktop",
        overview: null,
        byCountry: [],
        variations: none,
        questions: none,
        clusters: [],
        serp: null,
        cost: 0,
        cached: true,
      };
      let left: string[] = ["overview", "ideas", "serp"];
      setWaiting(left);
      // Each piece shows the moment it lands, so the numbers come up before Google's results.
      await postLines(auth, "/api/research/report", { action: "report", keyword: list[0], country: c, stream: true }, (x) => {
        if (x.part === "error") throw Object.assign(new Error(typeof x.error === "string" ? x.error : ""), { ref: x.ref ?? undefined });
        if (x.part === "done") {
          done = x.report as KeywordReport;
          setReport(done);
          setLive(null);
          return;
        }
        const { part, pending, ...rest } = x;
        cur = { ...cur, ...rest };
        // Google's results come in steps: each one says what is still on its way.
        if (part === "serp") left = left.filter((p) => ["overview", "ideas"].includes(p)).concat(pending as string[]);
        else left = left.filter((p) => p !== part);
        setLive(cur);
        setWaiting(left);
        setBusy("");
      }, mine.signal);
    } catch (e) {
      if (!stopped(e)) setError(errorText(e));
    } finally {
      if (running.current === mine) {
        running.current = null;
        setBusy("");
        setLive(null);
        setWaiting([]);
      }
    }
    return done;
  }

  /**
   * Open the full list of keywords for one match type, all or questions only. It gets its own address,
   * so Back closes it. "replace" switches the match type or questions without adding a Back step.
   */
  async function viewAll(questions: boolean, r: KeywordReport | null = report, history: "push" | "replace" | "none" = "push", match: MatchType = "phrase") {
    if (!r) return;
    const at = { q: r.keyword, db: dbOf(r.country), view: questions ? "questions" : "variations", match: match === "phrase" ? null : match };
    if (history !== "none") setUrl(at, history === "push", "view");
    setBusy("Loading the full list...");
    try {
      setAll({ questions, match, list: await post<KwList>(auth, "/api/research/report", { action: "all", keyword: r.keyword, country: r.country, questions, match }) });
      setPicked(new Set());
      setGroup(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  async function addToCalendar(rows: KwSummary[]) {
    setError("");
    try {
      const n = await addCalendarItems(
        sb,
        auth.workspaceId,
        rows.map((r) => ({ site_id: site.id, keyword: r.keyword, secondary: [], stage: stageFromIntent(r.intent), theme: null, volume: r.volume, difficulty: r.kd, intent: r.intent, cpc: r.cpc, source: "keyword research" })),
      );
      toast(`${n} added to the Content plan.${n < rows.length ? ` ${rows.length - n} were already in it.` : ""}`);
      setPicked(new Set());
    } catch (e) {
      // A toast, as the full list covers the page's own notes.
      toast(errorText(e), "error");
    }
  }


  const sheet = (rows: KwSummary[], label: string) => (
    <>
      {picked.size && canEdit ? (
        <div className="flex flex-wrap items-center gap-3 border-b border-rule-faint bg-brand-pale px-5 py-2.5">
          <span className="text-ui font-medium text-ink">{picked.size} selected</span>
          <BusyButton className="aw-btn aw-btn--primary aw-btn--sm" onClick={() => addToCalendar(rows.filter((r) => picked.has(r.keyword)))} done={null}>
            <CalendarIcon />
            Add to Content plan
          </BusyButton>
          <button type="button" className="aw-text-link text-ui" onClick={() => setPicked(new Set())}>
            Clear
          </button>
        </div>
      ) : null}
      <Sheet
        label={label}
        rows={rows}
        rowKey={(r) => r.keyword}
        sort={{ key: "volume", desc: true }}
        selected={canEdit ? picked : undefined}
        onSelect={canEdit ? setPicked : undefined}
        pageSize={100}
        height="none"
        cols={[
          { id: "keyword", label: "Keyword", type: "text", value: (r) => r.keyword, cell: (r) => kwLink(r.keyword), width: 240 },
          { id: "volume", label: "Volume", type: "number", value: (r) => r.volume },
          { id: "kd", label: "KD %", type: "number", value: (r) => r.kd, cell: (r) => <KdDot kd={r.kd} /> },
          { id: "intent", label: "Intent", type: "list", value: (r) => r.intent },
          { id: "cpc", label: "CPC", type: "number", value: (r) => r.cpc, cell: (r) => fmtCpc(r.cpc) },
          { id: "trend", label: "Trend", type: "number", value: (r) => (r.trend.length > 1 ? r.trend[r.trend.length - 1].volume - r.trend[0].volume : null), cell: (r) => <Sparkline values={r.trend.map((t) => t.volume)} /> },
          { id: "aio", label: "AI Overview", type: "list", value: (r) => (r.serp.includes("ai_overview") ? "Yes" : "No"), options: ["Yes", "No"] },
        ]}
      />
    </>
  );

  /** Variations or questions: the count, the top 5, and a button for the full list. */
  const ideaColumn = (title: string, l: KwList, questions: boolean) => (
    <div className="flex flex-col gap-3 p-5">
      <span className="aw-label">{title}</span>
      <span className="flex items-baseline gap-2">
        <span className="aw-num text-title font-semibold leading-none text-brand">{short(l.total)}</span>
        <span className="aw-small">{l.total === 1 ? "keyword" : "keywords"}</span>
      </span>
      <table className="aw-table aw-table--compact">
        <thead>
          <tr>
            <th>Keyword</th>
            <th className="w-20 text-right">Volume</th>
            <th className="w-16">KD</th>
          </tr>
        </thead>
        <tbody>
          {l.rows.slice(0, 5).map((r) => (
            <tr key={r.keyword}>
              <td>{kwLink(r.keyword)}</td>
              <td className="aw-num text-right">{short(r.volume)}</td>
              <td>
                <KdDot kd={r.kd} />
              </td>
            </tr>
          ))}
          {!l.rows.length ? (
            <tr>
              <td colSpan={3} className="aw-small">
                None found.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
      {canEdit && (l.total > 5 || !questions) ? (
        <Button variant="secondary" size="sm" className="self-start" onClick={() => viewAll(questions)}>
          {l.total > 1000 ? "View top 1,000 keywords" : l.total > 5 ? `View all ${l.total.toLocaleString("en-US")} keywords` : "Broad, exact and related"}
        </Button>
      ) : null}
    </div>
  );

  const o = report?.overview;
  const s = report?.serp;
  // A second click on the search already running would only pay for it again.
  const sameSearch = Boolean(live) && live?.country === country && live?.keyword === query.trim().toLowerCase().replace(/\s+/g, " ");
  const trendChange = o && o.trend.length > 1 && o.trend[0].volume ? Math.round(((o.trend[o.trend.length - 1].volume - o.trend[0].volume) / o.trend[0].volume) * 100) : null;

  /** The full list, like Semrush's Keyword Magic Tool: match types, questions, word filters and word groups. */
  const magic = (r: KeywordReport, a: { questions: boolean; match?: MatchType; list: KwList }) => {
    const match = a.match ?? "phrase";
    const words = filterWords(a.list.rows, wordList(include), wordList(exclude));
    const groups = wordGroups(words, r.keyword);
    const rows = group ? filterWords(words, [group], []) : words;
    const volume = rows.reduce((n, x) => n + (x.volume ?? 0), 0);
    const kds = rows.filter((x) => x.kd !== null);
    const avgKd = kds.length ? Math.round(kds.reduce((n, x) => n + (x.kd ?? 0), 0) / kds.length) : null;
    const switchTo = (m: MatchType, questions: boolean) => canEdit && viewAll(questions, r, "replace", m);
    return (
      <div data-full role="region" aria-label="All keywords" className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-paper">
        <div className="sticky top-0 z-10 flex flex-col gap-3 border-b border-rule bg-paper px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="aw-h3">Keywords for &ldquo;{r.keyword}&rdquo;</h2>
              <span className="text-ui text-muted">
                {flag(r.country)} {r.country} · {rows.length.toLocaleString("en-US")} keywords · {short(volume)} searches a month{avgKd !== null ? ` · average KD ${avgKd}` : ""}
                {a.list.total > a.list.rows.length ? ` · top ${a.list.rows.length.toLocaleString("en-US")} of ${a.list.total.toLocaleString("en-US")}` : ""}
              </span>
            </div>
            <span className="flex items-center gap-2">
              <Button
                variant="secondary" size="sm"
                onClick={() => downloadCsv(`${r.keyword.replace(/\W+/g, "-")}-${match}.csv`, ["keyword", "volume", "kd", "intent", "cpc"], rows.map((x) => [x.keyword, x.volume, x.kd, x.intent, x.cpc]))}
              >
                Export CSV
              </Button>
              <Button variant="secondary" size="sm" onClick={closeAll} title="Close (Esc)">
                Close
              </Button>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Dropdown label="Match type" className="aw-dropdown--bar" value={match} onChange={(m) => switchTo(m, a.questions)} options={MATCH_TYPES.map((m) => ({ id: m.id, label: m.label }))} />
            <Seg
              label="Questions"
              value={a.questions ? "questions" : "all"}
              onChange={(v) => switchTo(match, v === "questions")}
              options={[
                { id: "all", label: "All keywords" },
                { id: "questions", label: "Questions" },
              ]}
            />
            <input value={include} onChange={(e) => setInclude(e.target.value)} placeholder="Include words" aria-label="Include words, separated by commas" className="aw-input w-44" />
            <input value={exclude} onChange={(e) => setExclude(e.target.value)} placeholder="Exclude words" aria-label="Exclude words, separated by commas" className="aw-input w-44" />
            {include || exclude || group ? (
              <button
                type="button"
                className="aw-text-link text-ui"
                onClick={() => {
                  setInclude("");
                  setExclude("");
                  setGroup(null);
                }}
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>
        <div className="flex flex-col gap-4 px-6 py-4 lg:flex-row lg:items-start">
          <nav aria-label="Word groups" className="aw-frame flex shrink-0 flex-col lg:sticky lg:top-40 lg:max-h-[calc(100vh-11rem)] lg:w-60 lg:overflow-y-auto">
            {[{ word: "", count: words.length, volume: 0 }, ...groups].map((g) => {
              const on = (group ?? "") === g.word;
              return (
                <button
                  key={g.word || "all"}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setGroup(g.word || null)}
                  className={`flex items-baseline justify-between gap-3 border-b border-rule-faint px-4 py-2 text-left text-ui last:border-b-0 ${on ? "bg-brand-pale font-medium text-ink" : "text-muted hover:bg-surface-2"}`}
                >
                  <span className="min-w-0 truncate">{g.word || "All keywords"}</span>
                  <span className="aw-num shrink-0 text-muted">{g.count.toLocaleString("en-US")}</span>
                </button>
              );
            })}
          </nav>
          <div className="aw-frame min-w-0 flex-1">{sheet(rows, "All keywords")}</div>
        </div>
      </div>
    );
  };

  if (mode === "bulk")
    return (
      <BulkKeywords
        sb={sb}
        auth={auth}
        site={site}
        canEdit={canEdit}
        onSingle={() => switchMode("single")}
        onResearch={(keyword) => {
          setMode("single");
          analyze(keyword);
        }}
      />
    );

  return (
    <div className="flex flex-col gap-5">
      <form
        ref={top}
        className="flex flex-wrap scroll-mt-6 items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          analyze(query);
        }}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Enter a keyword, or several separated by commas"
          aria-label="Keyword"
          className={BAR_INPUT}
        />
        <Dropdown label="Country" value={country} onChange={setCountry} className={BAR_FIELD} options={Object.keys(MARKETS).map((c) => ({ id: c, label: `${flag(c)} ${c}` }))} />
        <button type="submit" className={BAR_BUTTON} disabled={!canEdit || Boolean(busy) || sameSearch || !query.trim()}>
          Analyze
        </button>
        <Button variant="secondary" size="lg" className="max-md:w-full" onClick={() => switchMode("bulk")}>
          <NavIcon name="list" />
          Paste a list
        </Button>
      </form>

      {error ? <ErrorNote error={error} /> : null}
      {busy ? <Thinking text={busy} /> : null}

      {!busy && report ? (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="aw-h3">{report.keyword}</h2>
              <span className="text-ui text-muted">
                {flag(report.country)} {report.country}{live ? " · Getting the latest numbers..." : ""}
              </span>
              <OwnRank auth={auth} brandId={site.brand_id} keyword={report.keyword} />
            </div>
            {canEdit && o ? (
              <span className="flex flex-wrap gap-2">
                <BusyButton className="aw-btn aw-btn--secondary aw-btn--sm" onClick={() => addToCalendar([o])} done={null}>
                  <CalendarIcon />
                  Add to Content plan
                </BusyButton>
              </span>
            ) : null}
          </div>

          {waiting.includes("overview") ? (
            <div className="aw-frame">
              <Pending text="Getting the numbers..." />
            </div>
          ) : o ? (
            <div className="aw-stats aw-stats--tight" style={{ ["--cols" as string]: 5 }}>
              <div className="aw-stat">
                <div className="aw-stat__lab">Volume</div>
                <span className="aw-stat__num">{short(o.volume)}</span>
                {o.source ? <span className="text-note text-muted">{o.source === "ads" ? "From Google Ads" : "Clickstream estimate"}</span> : null}
              </div>
              <div className="aw-stat">
                <div className="aw-stat__lab">Difficulty</div>
                {o.kd === null ? (
                  <span className="aw-stat__num text-muted">–</span>
                ) : (
                  <div className="flex items-baseline gap-2">
                    <span className="aw-stat__num">{o.kd}</span>
                    <span className="text-ui" style={{ color: kdColor(o.kd) }}>
                      {kdWord(o.kd)}
                    </span>
                  </div>
                )}
              </div>
              <div className="aw-stat">
                <div className="aw-stat__lab">Intent</div>
                <span className="text-title capitalize text-ink">{o.intent ?? "–"}</span>
              </div>
              <div className="aw-stat">
                <div className="aw-stat__lab">CPC</div>
                <span className="aw-stat__num">{fmtCpc(o.cpc)}</span>
              </div>
              <div className="aw-stat">
                <div className="aw-stat__lab">12-month trend</div>
                <div className="flex items-center gap-2">
                  <Sparkline values={o.trend.map((t) => t.volume)} />
                  {trendChange !== null ? <span className={`text-ui ${trendChange >= 0 ? "text-pos" : "text-neg"}`}>{trendChange >= 0 ? `↗ ${trendChange}%` : `↘ ${-trendChange}%`}</span> : null}
                </div>
              </div>
            </div>
          ) : (
            <div className="aw-callout">No search data in {report.country}.</div>
          )}

          <Card title="Keyword ideas">
            {waiting.includes("ideas") ? (
              <Pending text="Finding related keywords..." />
            ) : (
              <div className="grid divide-y divide-rule-faint lg:grid-cols-3 lg:divide-x lg:divide-y-0">
                {ideaColumn("Keyword variations", report.variations, false)}
                {ideaColumn("Questions", report.questions, true)}
                <div className="flex flex-col gap-3 p-5">
                  <span className="aw-label">Topics</span>
                  <span className="aw-small">Groups of keywords one page can cover. Click one to research it.</span>
                  <ul className="flex flex-col gap-2">
                    {report.clusters.map((c) => (
                      <li key={c.name} className="flex items-baseline justify-between gap-3 text-lead">
                        <span className="min-w-0">{kwLink(c.name)}</span>
                        <span className="aw-num shrink-0 text-note text-muted">
                          {c.count} kw · {short(c.volume)}
                        </span>
                      </li>
                    ))}
                    {!report.clusters.length ? <li className="aw-small">Not enough related keywords to group.</li> : null}
                  </ul>
                </div>
              </div>
            )}
          </Card>

          <Card title="Top 10 on Google">
            {waiting.includes("serp") ? (
              <Pending text="Reading Google's top 10 and AI Overview..." />
            ) : !s ? (
              <p className="aw-small p-5">Could not load Google&apos;s results. Try again in a minute.</p>
            ) : (
              <>
                {s.asOf ? (
                  <p className="aw-small px-5 pt-4" role="status">
                    Saved {new Date(s.asOf).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                    {waiting.includes("refresh") ? " · Getting the latest from Google..." : ""}
                  </p>
                ) : null}
                <table className="aw-table">
                  <thead>
                    <tr>
                      <th className="w-12">#</th>
                      <th>URL</th>
                      <th className="w-32 text-right">Visits / mo</th>
                      <th className="w-32 text-right">Keywords</th>
                      <th className="w-12" aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody>
                    {s.aio.shown ? (
                      <tr>
                        <td className="text-muted">✦</td>
                        <td colSpan={4}>
                          <div className="flex flex-wrap items-center gap-2 text-ui">
                            <span className="font-medium text-ink">
                              AI Overview ({s.aio.cites.length} {s.aio.cites.length === 1 ? "link" : "links"})
                            </span>
                            {s.aio.cites.slice(0, 8).map((c) => (
                              <a key={c.url} href={c.url} target="_blank" rel="noopener noreferrer nofollow" title={c.url} className="flex items-center gap-1 rounded-aw-sm border border-rule px-1.5 py-0.5 text-note">
                                <BrandLogo src={favicon(c.domain)} name={c.domain} size={12} />
                                {c.domain}
                              </a>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                    {s.rows.slice(0, 10).map((r) => (
                      <tr key={r.url} className={r.domain === site.domain.replace(/^www\./, "") ? "is-you" : ""}>
                        <td className="aw-num align-top text-muted">{r.rank}</td>
                        <td className="max-w-0">
                          <div className="flex min-w-0 flex-col gap-1">
                            {toDomain ? (
                              <a
                                href={domainHref(r.url, "url", report.country)}
                                className="aw-text-link block truncate text-left"
                                title={`Domain Research for ${r.url}`}
                                onClick={(e) => {
                                  if (!plainClick(e)) return;
                                  e.preventDefault();
                                  toDomain(r.url, "url");
                                }}
                              >
                                {r.url}
                              </a>
                            ) : (
                              <span className="block truncate" title={r.url}>
                                {r.url}
                              </span>
                            )}
                            <span className="flex flex-wrap items-center gap-2 text-ui">
                              <BrandLogo src={favicon(r.domain)} name={r.domain} size={14} />
                              {toDomain ? (
                                <a
                                  href={domainHref(r.domain, "domain", report.country)}
                                  className="font-medium text-ink hover:text-brand hover:underline"
                                  title={`Domain Research for ${r.domain}`}
                                  onClick={(e) => {
                                    if (!plainClick(e)) return;
                                    e.preventDefault();
                                    toDomain(r.domain, "domain");
                                  }}
                                >
                                  {r.domain}
                                </a>
                              ) : (
                                <span className="font-medium text-ink">{r.domain}</span>
                              )}
                              {r.sitelinks ? <span className="text-muted">Sitelinks</span> : null}
                              {r.aiCited ? <span className="aw-tag aw-tag--brand">AI cited</span> : null}
                            </span>
                          </div>
                        </td>
                        <td className="aw-num text-right" title="Est. traffic">
                          {waiting.includes("traffic") ? "…" : short(r.traffic)}
                        </td>
                        <td className="aw-num text-right" title="Ranking keywords">
                          {waiting.includes("traffic") ? "…" : short(r.keywords)}
                        </td>
                        <td>
                          <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Open ${r.url} in a new tab`} title="Open in a new tab" className="inline-flex p-1 text-muted hover:text-brand">
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
                            </svg>
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </Card>

          {all ? magic(report, all) : null}
        </>
      ) : null}

      {!busy && !report ? (
        <EmptyScreen
          figure="loupe"
          title="Keyword research"
          examples={["crm software", "best seo agencies", "how to start a podcast"]}
          onExample={canEdit ? (x) => analyze(x) : undefined}
          fill={false}
        >
          Type a keyword to see how often buyers search it and how hard it is to rank.
        </EmptyScreen>
      ) : null}
    </div>
  );
}

/** A card section still loading. */
function Pending({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 px-5 py-10 text-center" role="status" aria-live="polite">
      <span className="aw-spin" aria-hidden="true" />
      <span className="aw-small">{text}</span>
    </div>
  );
}
