"use client";

// The pictures on top of Visitors: visits by day, the countries as flags, and where visits came from. Visits sent by
// AI are blue everywhere. Picking a flag or a source filters the visits below.

import { useMemo, useState } from "react";
import { visitCountries, visitDays, visitSources, type SourceShare, type Visit } from "@/lib/visitorAccounts";
import { countryName, FlagImage, Hint } from "./Flag";
import { EmptyNote } from "./Figure";

export type VisitPick = { kind: "country" | "source"; id: string };

const FLAGS = 12;
const SOURCES_SHOWN = 6;
const n = (v: number) => v.toLocaleString("en-US");
const visitsText = (v: number) => `${n(v)} ${v === 1 ? "visit" : "visits"}`;
const date = (ms: number, weekday = false) => new Date(ms).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(weekday ? { weekday: "short" } : {}) });

export function VisitorsOverview({ visits, picked, onPick, mark }: { visits: Visit[]; picked: VisitPick | null; onPick: (p: VisitPick | null) => void; mark: (s: SourceShare) => React.ReactNode }) {
  const [now] = useState(() => Date.now());
  const [all, setAll] = useState(false);
  const [allSources, setAllSources] = useState(false);
  const days = useMemo(() => visitDays(visits, now), [visits, now]);
  const countries = useMemo(() => visitCountries(visits), [visits]);
  const sources = useMemo(() => visitSources(visits), [visits]);
  const top = Math.max(1, ...days.map((d) => d.visits));
  const ai = days.reduce((s, d) => s + d.ai, 0);
  const best = days.reduce((a, b) => (b.visits > a.visits ? b : a));
  const flags = all ? countries : countries.slice(0, FLAGS);
  const pick = (p: VisitPick) => onPick(picked?.kind === p.kind && picked.id === p.id ? null : p);
  const isOn = (kind: VisitPick["kind"], id: string) => picked?.kind === kind && picked.id === id;

  return (
    <div className="aw-vis aw-frame">
      <section className="aw-vis__part" aria-label="Visits by day">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="aw-h4">Visits by day</h2>
          <span className="flex items-center gap-3 text-note text-muted">
            <span className="aw-vis__key">From AI</span>
            <span className="aw-vis__key aw-vis__key--rest">Everything else</span>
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
        <h2 className="aw-h4 flex items-center gap-2">
          Countries
          <span className="aw-num text-note font-normal text-muted">{countries.length || ""}</span>
        </h2>
        {countries.length ? (
          <div className="aw-vis__flags">
            {flags.map((c) => (
              <Hint key={c.code} text={countryName(c.code)}>
                <button type="button" className={`aw-vis__flag ${isOn("country", c.code) ? "is-on" : ""}`} aria-pressed={isOn("country", c.code)} aria-label={`${countryName(c.code)}, ${visitsText(c.visits)}`} onClick={() => pick({ kind: "country", id: c.code })}>
                  {/* The flag's area follows its share of the top country's visits, down to a size that still reads. */}
                  <FlagImage code={c.code} width={Math.round(30 + 42 * Math.sqrt(c.visits / countries[0].visits))} />
                  <span className="aw-num">{n(c.visits)}</span>
                </button>
              </Hint>
            ))}
          </div>
        ) : (
          <EmptyNote figure="flags">Countries show up with your next visits.</EmptyNote>
        )}
        {countries.length > FLAGS ? (
          <button type="button" className="aw-text-link self-start text-ui" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${countries.length}`}
          </button>
        ) : null}
      </section>

      <section className="aw-vis__part" aria-label="Sources">
        <h2 className="aw-h4">Sources</h2>
        <div className="flex flex-col gap-0.5">
          {(allSources ? sources : sources.slice(0, SOURCES_SHOWN)).map((s) => (
            <button key={s.name} type="button" className={`aw-vis__source ${isOn("source", s.name) ? "is-on" : ""}`} aria-pressed={isOn("source", s.name)} aria-label={`${s.name}, ${visitsText(s.visits)}`} onClick={() => pick({ kind: "source", id: s.name })}>
              {mark(s)}
              <span className="min-w-0 flex-1">
                <span className="flex justify-between gap-2">
                  <span className="truncate">{s.name}</span>
                  <span className="aw-num text-ink">{n(s.visits)}</span>
                </span>
                <span className="aw-vis__track">
                  <span className={s.source === "AI" ? "is-ai" : ""} style={{ width: `${(s.visits / sources[0].visits) * 100}%` }} />
                </span>
              </span>
            </button>
          ))}
        </div>
        {sources.length > SOURCES_SHOWN ? (
          <button type="button" className="aw-text-link self-start text-ui" onClick={() => setAllSources(!allSources)}>
            {allSources ? "Show fewer" : `Show all ${sources.length}`}
          </button>
        ) : null}
      </section>
    </div>
  );
}
