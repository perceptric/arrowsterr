"use client";

// What a published piece has earned (docs/content-plan-rebuild.md, section 3): its clicks a day from Search Console, the AI
// answers that cite it, and the days since it went live against the days before.

import { useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { webAddress } from "@/lib/pieceDetails";
import { citedBy, clickPage, readAnswer, type ClicksAnswer } from "@/lib/pieceResults";
import { dayLabel, type PlanPiece } from "@/lib/planView";
import type { RunAuth } from "@/lib/runner";
import { addDays } from "@/lib/seoAnalytics";
import { currentSupabase } from "@/lib/supa";
import type { View } from "@/lib/view";
import { ArticleResults } from "../analytics/ArticleResults";
import { post } from "../research/shared";
import { Button, ErrorNote } from "../ui";
import { goTo } from "../zippie/Cards";
import { Zippie } from "../Zippie";

/** Where Google is connected and its site picked. */
const GOOGLE_SETUP = "/analytics";
/** A piece that has just gone live can be unknown to the numbers for a moment, so they're asked again this often. */
const MISSING_WAIT_MS = 1500;
const MISSING_TRIES = 4;
/** A page with fewer days of data than this may just be too new for clicks. */
const NEW_PAGE_DAYS = 7;
const ZIPPIE_SIZE = 44;
/** The chart's drawing units. It stretches to its box, so they're only a grid. The top is kept free for the line's peak. */
const CHART_W = 270;
const CHART_H = 100;
const CHART_TOP = 6;
const PERCENT = 100;
/** A day's number sits in the half of the chart its point isn't in, so it never covers it. */
const HALF = 0.5;
/** Up to this many answers show as one square each. */
const PIPS = 5;

const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${n === 1 ? word : `${word}s`}`;

type Clicks = Exclude<ReturnType<typeof readAnswer>, { state: "missing" }> | { state: "failed"; error: unknown };

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Read one piece's clicks. `wanted` turns false once nobody waits for them. */
async function readClicks(auth: RunAuth, brandId: string, id: string, wanted: () => boolean): Promise<Clicks> {
  try {
    for (let tries = 1; ; tries++) {
      const clicks = readAnswer(await post<ClicksAnswer>(auth, "/api/seo-analytics", { action: "clicks", brandId, itemIds: [id] }), id);
      if (clicks.state !== "missing") return clicks;
      if (tries === MISSING_TRIES || !wanted()) return { state: "failed", error: new Error("The clicks couldn't be read. Try again.") };
      await pause(MISSING_WAIT_MS);
    }
  } catch (error) {
    return { state: "failed", error };
  }
}

export function PieceResults({ piece, view, canEdit }: { piece: PlanPiece; view: View; canEdit: boolean }) {
  const { brand } = view;
  const auth = useMemo<RunAuth>(() => ({ workspaceId: brand.workspace_id, token: async () => (await currentSupabase().auth.getSession()).data.session?.access_token ?? "" }), [brand.workspace_id]);
  const link = piece.url || piece.current_url;
  const live = piece.status === "published";
  const page = link?.startsWith("/") || webAddress(link) ? clickPage(link) : null;
  const [read, setRead] = useState<{ page: string; clicks: Clicks } | null>(null);
  const [tries, setTries] = useState(0);

  // The hook shows a change before the database has it, and `rev` moves once it does. Until then the numbers would still
  // be the old page's.
  const [stored, setStored] = useState({ rev: piece.rev, link, live });
  if (stored.rev !== piece.rev) setStored({ rev: piece.rev, link, live });
  const saving = stored.rev === piece.rev && (stored.link !== link || stored.live !== live);

  useEffect(() => {
    if (!live || !page || saving) return;
    let current = true;
    void readClicks(auth, brand.id, piece.id, () => current).then((clicks) => current && setRead({ page, clicks }));
    return () => {
      current = false;
    };
  }, [live, page, saving, auth, brand.id, piece.id, piece.rev, tries]);

  if (!live) return null;
  if (!link || !page) {
    const why = link ? "The live link isn't a full address, so its results can't be found." : "Results need the page's live link, and this piece has none yet.";
    const fix = link ? " Fix it in Details." : " Add it in Details.";
    return (
      <section className="aw-frame aw-piece-tile" aria-label="Results">
        <p className="m-auto text-muted">
          {why}
          {canEdit ? fix : null}
        </p>
      </section>
    );
  }

  const clicks = !saving && read?.page === page ? read.clicks : null;
  const retry = () => {
    setRead(null);
    setTries((n) => n + 1);
  };
  return (
    <section className="flex flex-col gap-3" aria-label="Results">
      <div className="flex flex-wrap gap-3">
        <ClicksTile clicks={clicks} publishedAt={piece.published_at} canEdit={canEdit} onRetry={retry} />
        <Citations view={view} address={link.startsWith("/") ? `https://${brand.domain}${link}` : link} />
      </div>
      {saving ? null : <ArticleResults key={page} itemId={piece.id} brandId={brand.id} auth={auth} />}
    </section>
  );
}

function ClicksTile({ clicks, publishedAt, canEdit, onRetry }: { clicks: Clicks | null; publishedAt: string | null; canEdit: boolean; onRetry: () => void }) {
  const tile = (body: ReactNode) => <div className="aw-frame aw-piece-tile aw-piece-tile--clicks">{body}</div>;
  if (!clicks) 
    return tile(
      <p className="m-auto flex items-center gap-2 text-muted" role="status">
        <span className="aw-spin" aria-hidden="true" />
        Reading the clicks
      </p>,
    );
  if (clicks.state === "failed") return tile(<ErrorNote className="my-auto" error={clicks.error} onRetry={onRetry} />);
  if (clicks.state === "fetching") return tile(<p className="m-auto text-center text-muted">The first clicks from Google are still being fetched.</p>);
  if (clicks.state !== "read") {
    const [why, fix] = clicks.state === "off" ? ["Google isn't connected.", "Connect Google to see clicks"] : ["No Search Console site is picked for this brand.", "Pick a site to see clicks"];
    return tile(
      <div className="m-auto flex flex-col items-center gap-3 text-center">
        <p className="text-muted">{why}</p>
        {canEdit ? (
          <Button size="sm" onClick={() => goTo(GOOGLE_SETUP)}>
            {fix}
          </Button>
        ) : null}
      </div>,
    );
  }

  const { days, to } = clicks;
  const from = addDays(to, 1 - days.length);
  const total = days.reduce((a, b) => a + b, 0);
  if (total) return tile(<ClickChart days={days} from={from} to={to} total={total} />);
  const isNew = publishedAt !== null && publishedAt > addDays(to, -NEW_PAGE_DAYS);
  return tile(
    <div className="m-auto flex flex-col items-center gap-3 text-center">
      <Zippie size={ZIPPIE_SIZE} />
      <p className="text-muted">{isNew ? "It's live. Results show here in a few days." : `No clicks recorded from ${dayLabel(from, to)} to ${dayLabel(to, to)}.`}</p>
    </div>,
  );
}

/** Clicks a day as a line. Pointing at it, or the arrow keys, give one day's number. */
function ClickChart({ days, from, to, total }: { days: number[]; from: string; to: string; total: number }) {
  const [at, setAt] = useState<number | null>(null);
  const last = days.length - 1;
  const max = Math.max(...days);
  const left = (i: number) => (last ? i / last : 1);
  const top = (n: number) => (CHART_TOP + (1 - n / max) * (CHART_H - CHART_TOP)) / CHART_H;
  const place = (i: number) => ({ left: `${left(i) * PERCENT}%`, top: `${top(days[i]) * PERCENT}%` });
  const line = days.map((n, i) => `${i ? "L" : "M"}${(left(i) * CHART_W).toFixed(1)} ${(top(n) * CHART_H).toFixed(1)}`).join("");
  const name = (i: number) => dayLabel(addDays(from, i), to);

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.min(last, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * last))));
  };
  const step = (e: KeyboardEvent) => {
    const now = at ?? last;
    const next = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: last }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setAt(Math.min(last, Math.max(0, next)));
  };
  const shown = at ?? last;
  return (
    <>
      <div className="flex items-baseline gap-2">
        <span className="text-title text-ink">{total.toLocaleString("en-US")}</span>
        <h2 className="text-ui text-muted">
          {total === 1 ? "click" : "clicks"} in {days.length} days
        </h2>
      </div>
      <div className="aw-piece-chart">
        <div className="aw-piece-chart__plot">
          <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} preserveAspectRatio="none" role="img" aria-label={`${plural(total, "click")} from ${name(0)} to ${name(last)}`}>
            <path className="aw-piece-chart__area" d={`${line}V${CHART_H}H0Z`} />
            <path className="aw-piece-chart__line" d={line} />
          </svg>
          {at === null ? null : <i className="aw-piece-chart__day" style={{ left: place(at).left }} />}
          <i className="aw-piece-chart__dot" style={place(shown)} />
          {at === null ? (
            <span className="aw-piece-chart__end" style={{ top: place(last).top }} aria-hidden="true">
              {days[last].toLocaleString("en-US")}
            </span>
          ) : (
            <span className={`aw-tip aw-piece-chart__tip shadow-aw-sm ${top(days[at]) < HALF ? "bottom-2" : "top-0"}`} style={{ left: place(at).left, transform: `translateX(${-left(at) * PERCENT}%)` }} aria-hidden="true">
              <b className="text-ink">{plural(days[at], "click")}</b> {name(at)}
            </span>
          )}
          <div
            className="aw-piece-chart__scrub"
            role="slider"
            tabIndex={0}
            aria-label="Clicks on one day"
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={shown}
            aria-valuetext={`${name(shown)}: ${plural(days[shown], "click")}`}
            onPointerDown={point}
            onPointerMove={point}
            // A finger that lifts leaves too, and the day it picked stays.
            onPointerLeave={(e) => e.pointerType !== "touch" && setAt(null)}
            onKeyDown={step}
            // The keyboard starts on the last day. A click or a tap has picked its own.
            onFocus={(e) => e.currentTarget.matches(":focus-visible") && setAt((now) => now ?? last)}
            onBlur={() => setAt(null)}
          />
        </div>
        <div className="flex justify-between text-note text-muted">
          <span>{name(0)}</span>
          <span>{name(last)}</span>
        </div>
      </div>
    </>
  );
}

/** The AI answers that link to the page, a row for each AI model. They're the answers of the period picked in the app. */
function Citations({ view, address }: { view: View; address: string }) {
  const chats = view.current.flatMap((run) => run.chats);
  const cited = citedBy(chats, address);
  const squares = cited.every((c) => c.answers <= PIPS);
  return (
    <div className="aw-frame aw-piece-tile aw-piece-tile--ai">
      <div>
        <h2 className="text-ui text-muted">AI answers that cite it</h2>
        {chats.length ? <p className="aw-micro">Last {plural(view.days, "day")}</p> : null}
      </div>
      {cited.length ? (
        <ul className="flex flex-1 flex-col justify-evenly gap-2.5">
          {cited.map(({ engine, answers }) => (
            <li key={engine} className="flex items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate font-medium text-ink">{engine}</span>
              {squares ? Array.from({ length: answers }, (_, i) => <i key={i} className="aw-piece-pip" />) : null}
              <span className={squares ? "sr-only" : "aw-num text-ink"}>{squares ? plural(answers, "answer") : answers.toLocaleString("en-US")}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="my-auto text-muted">{chats.length ? "No AI answer cites it yet." : "There are no AI answers to show here."}</p>
      )}
    </div>
  );
}
