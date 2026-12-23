"use client";

// The pictures on top of Visitors: visits by day, the countries as flags and where visits came from. Visits sent by
// AI are blue everywhere. Picking a flag or a source filters the visits below.

import { useMemo, useState } from "react";
import { visitCountries, visitDays, visitSources, type SourceShare, type Visit } from "@/lib/visitorAccounts";
import { countryName, FlagImage, Hint } from "./Flag";
import { EmptyNote } from "./Figure";

export type VisitPick = { kind: "country" | "source"; id: string };

const SHOWN = 6;
const n = (v: number) => v.toLocaleString("en-US");
const visitsText = (v: number) => `${n(v)} ${v === 1 ? "visit" : "visits"}`;
const date = (ms: number, weekday = false) => new Date(ms).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(weekday ? { weekday: "short" } : {}) });

export function VisitorsOverview({ visits, picked, onPick, mark }: { visits: Visit[]; picked: VisitPick | null; onPick: (p: VisitPick | null) => void; mark: (s: SourceShare) => React.ReactNode }) {
  const [now] = useState(() => Date.now());
  const days = useMemo(() => visitDays(visits, now), [visits, now]);
  const countries = useMemo(() => visitCountries(visits), [visits]);
  const sources = useMemo(() => visitSources(visits), [visits]);
  const top = Math.max(1, ...days.map((d) => d.visits));
  const ai = days.reduce((s, d) => s + d.ai, 0);
  const best = days.reduce((a, b) => (b.visits > a.visits ? b : a));
  const pick = (p: VisitPick) => onPick(picked?.kind === p.kind && picked.id === p.id ? null : p);

  return (
    <div className="aw-vis">
      <section className="aw-vis__part" aria-label="Visits by day">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="aw-h4">Visits by day</h2>
          <span className="flex items-center gap-3 text-note text-muted">
            <span className="aw-vis__key">From AI</span>
            <span className="aw-vis__key aw-vis__key--rest">Other</span>
          </span>
        </div>
        <div className="aw-vis__days" role="img" aria-label={`${visitsText(days.reduce((s, d) => s + d.visits, 0))} since ${date(days[0].day)}, ${n(ai)} from AI. The busiest day was ${date(best.day)} with ${n(best.visits)}.`}>
          {days.map((d) => (
            <Hint key={d.day} className="aw-vis__day" text={`${date(d.day, true)}: ${visitsText(d.visits)}${d.ai ? `, ${n(d.ai)} from AI` : ""}`}>
              {d.visits ? (
                <span className="aw-vis__bar" style={{ height: `${(d.visits / top) * 100}%` }}>
                  <span style={{ height: `${(d.ai / d.visits) * 100}%` }} />
                </span>
              ) : (
                <span className="aw-vis__none" />
              )}
            </Hint>
          ))}
        </div>
        <div className="flex justify-between text-note text-muted">
          <span>{date(days[0].day)}</span>
          <span>{`Busiest: ${date(best.day)}, ${visitsText(best.visits)}`}</span>
          <span>Today</span>
        </div>
      </section>

      <section className="aw-vis__part" aria-label="Countries">
        <h2 className="aw-h4">Countries</h2>
        {countries.length ? (
          <Shares
            rows={countries.map((c) => ({ id: c.code, name: countryName(c.code), visits: c.visits, mark: <FlagImage code={c.code} width={24} /> }))}
            hideNames
            on={picked?.kind === "country" ? picked.id : null}
            onPick={(id) => pick({ kind: "country", id })}
          />
        ) : (
          <EmptyNote figure="flags">Countries show up with your next visits.</EmptyNote>
        )}
      </section>

      <section className="aw-vis__part" aria-label="Sources">
        <h2 className="aw-h4">Sources</h2>
        <Shares
          rows={sources.map((s) => ({ id: s.name, name: s.name, visits: s.visits, mark: mark(s), ai: s.source === "AI" }))}
          on={picked?.kind === "source" ? picked.id : null}
          onPick={(id) => pick({ kind: "source", id })}
        />
      </section>
    </div>
  );
}

type Share = { id: string; name: string; visits: number; mark: React.ReactNode; ai?: boolean };

/** A ranked list with a picture, a bar and a count on each line. With `hideNames`, the name shows on hover. */
function Shares({ rows, on, onPick, hideNames = false }: { rows: Share[]; on: string | null; onPick: (id: string) => void; hideNames?: boolean }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <div className="flex flex-col">
        {(all ? rows : rows.slice(0, SHOWN)).map((r) => {
          const row = (
            <button type="button" className={`aw-vis__row ${on === r.id ? "is-on" : ""}`} aria-pressed={on === r.id} aria-label={`${r.name}, ${visitsText(r.visits)}`} onClick={() => onPick(r.id)}>
              <span className="flex w-6 shrink-0 justify-center">{r.mark}</span>
              {hideNames ? null : <span className="w-24 shrink-0 truncate">{r.name}</span>}
              <span className="aw-vis__track">
                <span className={r.ai ? "is-ai" : ""} style={{ width: `${(r.visits / rows[0].visits) * 100}%` }} />
              </span>
              <span className="aw-num w-9 shrink-0 text-right text-ink">{n(r.visits)}</span>
            </button>
          );
          return hideNames ? (
            <Hint key={r.id} text={r.name} className="flex">
              {row}
            </Hint>
          ) : (
            <div key={r.id} className="flex" title={r.name}>
              {row}
            </div>
          );
        })}
      </div>
      {rows.length > SHOWN ? (
        <button type="button" className="mt-auto self-start text-note text-muted hover:text-ink" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      ) : null}
    </>
  );
}
