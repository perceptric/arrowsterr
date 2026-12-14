"use client";

import type { Editor } from "@tiptap/react";
import { useEffect, useState } from "react";
import { docWords } from "@/lib/articleGrid";
import type { PmNode } from "@/lib/docHtml";
import { answered, contentScore, countTerm, sameSource, termRanges, termState, type DocSection, type DraftBar, type TermRange, type TermState } from "@/lib/draftTerms";
import type { RunAuth } from "@/lib/runner";
import type { ResearchSource } from "@/lib/writerBrief";
import { post } from "../research/shared";
import { favicon, Seg } from "../ui";
import { grade, textOf, useDoc, walk } from "./ArticleReview";

// The Score panel beside a draft in Drafts, read from the live editor as it changes, against the bar the top pages set
// (draftTerms.ts): the content score next to the top pages' average, the length against their typical length, then
//   Terms: each of the brief's terms with how often the draft uses it against how often the top pages do, and an AI
//     action that works a missing term into the paragraph at the cursor.
//   Questions: the searchers' questions, answered or not, with Add as H3.
//   Sources: the pages the research read, cited or not, with Cite to link the selected words to one.
// The Competitors view grades each top page with the same score.

export type ScoreInput = { briefId: string; bar: DraftBar | null; entities: string[]; questions: string[]; sources: ResearchSource[] };
type Tab = "terms" | "questions" | "sources";
type TermRow = TermRange & { count: number; state: TermState };

const PERCENT = 100;
/** The order terms list in: the ones to work on first. */
const STATE_ORDER: TermState[] = ["missing", "under", "over", "good"];
const DOT: Record<TermState, string> = { missing: "bg-faint", under: "bg-warn", over: "bg-warn", good: "bg-pos" };
const STATE_LABEL: Record<TermState, string> = { missing: "Not used", under: "Use more", over: "Used too often", good: "In range" };
/** By importance, 1 to 3. */
const IMPORTANCE_LABEL = ["", "Low", "Medium", "High"] as const;
const H3 = 3;
const n = (x: number) => x.toLocaleString("en-US");
const times = (x: number) => `${n(x)} time${x === 1 ? "" : "s"}`;
const rangeText = (r: { low: number; high: number }) => (r.low === r.high ? n(r.low) : `${n(r.low)}–${n(r.high)}`);

/**
 * The bar for the draft's brief: the one saved with it, or, for a brief written before bars were saved, read once from
 * its research (api/agentic-writer, action bar). Without research the brief's terms still count, once each.
 */
export function useBar(auth: RunAuth, input: ScoreInput | undefined): DraftBar | null | undefined {
  const [fetched, setFetched] = useState<DraftBar | null | undefined>(undefined);
  const briefId = input?.briefId;
  const saved = input?.bar ?? null;
  useEffect(() => {
    if (!briefId || saved) return;
    let live = true;
    const read = async () => {
      try {
        const out = await post<{ bar: DraftBar | null }>(auth, "/api/agentic-writer", { action: "bar", briefId });
        if (live) setFetched(out.bar);
      } catch {
        if (live) setFetched(null);
      }
    };
    void read();
    return () => {
      live = false;
    };
  }, [auth, briefId, saved]);
  if (!input) return null;
  return saved ?? fetched;
}

/** The terms to score against: the bar's, or the brief's terms once each when there is no bar. */
const rangesOf = (bar: DraftBar | null, entities: string[]): TermRange[] => (bar?.terms.length ? bar.terms : termRanges(entities, []));

/** The article's sections: the intro, then each H2 and H3 with the text under it. */
function sectionsOf(doc: PmNode): DocSection[] {
  const out: DocSection[] = [{ heading: "", text: "" }];
  (doc.content ?? []).forEach((node) => {
    if (node.type === "heading") out.push({ heading: textOf(node).trim(), text: "" });
    else out[out.length - 1].text += ` ${textOf(node)}`;
  });
  return out;
}

/** Every link address in the article. */
function hrefsOf(doc: PmNode): string[] {
  const out: string[] = [];
  walk(doc, (node) => (node.marks ?? []).forEach((m) => m.type === "link" && out.push(String((m as { attrs?: Record<string, unknown> }).attrs?.href ?? ""))));
  return out;
}

const uniqueQuestions = (list: string[]) => list.map((q) => q.trim()).filter((q, i, all) => q && all.findIndex((x) => x.toLowerCase() === q.toLowerCase()) === i);

/** Follows the editor's selection, for the buttons that act on the selected words. */
function useSelected(editor: Editor | null): boolean {
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (!editor) return;
    const on = () => setPicked(!editor.state.selection.empty);
    editor.on("selectionUpdate", on);
    return () => {
      editor.off("selectionUpdate", on);
    };
  }, [editor]);
  return picked;
}

export function ScorePanel({ editor, input, bar, canEdit, onWork }: { editor: Editor | null; input: ScoreInput; bar: DraftBar | null | undefined; canEdit: boolean; onWork?: (term: string) => boolean }) {
  const [tab, setTab] = useState<Tab>("terms");
  const doc = useDoc(editor);
  const picked = useSelected(editor);
  if (!doc || bar === undefined) return <p className="px-4 py-4 text-[13px] text-muted">Reading the top pages...</p>;
  const text = textOf(doc);
  const ranges = rangesOf(bar, input.entities);
  const terms: TermRow[] = ranges
    .map((r) => {
      const count = countTerm(text, r.term);
      return { ...r, count, state: termState(count, r) };
    })
    .sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || b.importance - a.importance);
  const score = contentScore(text, ranges);
  const sections = sectionsOf(doc);
  const questions = uniqueQuestions(input.questions).map((q) => ({ q, done: answered(q, sections) }));
  const hrefs = hrefsOf(doc);
  const cited = new Set(input.sources.filter((s) => hrefs.some((h) => sameSource(h, s.url))).map((s) => s.n));
  const words = docWords(doc);
  const used = terms.filter((t) => t.count > 0).length;
  return (
    <div className="flex flex-col">
      <section className="flex flex-col gap-3 border-b border-rule-faint px-4 py-4" aria-label="Content score">
        <ScoreMeter score={score} average={bar?.average ?? null} pages={bar?.pages ?? 0} />
        <dl className="flex flex-col text-[13px]">
          <Stat label="Words">
            {n(words)}
            {bar?.words ? <span className="font-normal text-muted"> · Typical {rangeText(bar.words)}</span> : null}
          </Stat>
          <Stat label="Reading level">Grade {grade(doc)}</Stat>
          <Stat label="Terms used">
            {used} of {terms.length}
          </Stat>
          <Stat label="Questions">
            {questions.filter((x) => x.done).length} of {questions.length}
          </Stat>
          <Stat label="Sources cited">{cited.size}</Stat>
        </dl>
      </section>
      <div className="flex flex-col gap-3 px-4 py-4">
        <Seg
          label="Score"
          value={tab}
          onChange={setTab}
          options={[
            { id: "terms", label: "Terms" },
            { id: "questions", label: "Questions" },
            { id: "sources", label: "Sources" },
          ]}
        />
        {tab === "terms" ? <Terms rows={terms} pages={bar?.pages ?? 0} canWork={canEdit && Boolean(onWork)} onWork={onWork} /> : null}
        {tab === "questions" ? <Questions editor={editor} rows={questions} canEdit={canEdit} /> : null}
        {tab === "sources" ? <Sources editor={editor} sources={input.sources} cited={cited} bar={bar} canEdit={canEdit} picked={picked} /> : null}
      </div>
    </div>
  );
}

/** The score, its bar, and a mark where the top pages' average sits. */
function ScoreMeter({ score, average, pages }: { score: number; average: number | null; pages: number }) {
  const clamp = (x: number) => Math.max(0, Math.min(PERCENT, x));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <span className="aw-num text-[24px] leading-none font-semibold tracking-tight text-ink">{score}</span>
          <span className="text-[13px] text-muted">Content score</span>
        </span>
        {average !== null ? (
          <span className="text-[12px] text-muted">
            Top {pages} average <span className="aw-num font-medium text-ink">{average}</span>
          </span>
        ) : null}
      </div>
      <div className="relative h-2 rounded-full bg-surface-3" role="meter" aria-label="Content score" aria-valuenow={score} aria-valuemin={0} aria-valuemax={PERCENT}>
        <div className="h-full rounded-full bg-brand" style={{ width: `${clamp(score)}%` }} />
        {average !== null ? <span className="absolute -top-1 h-4 w-0.5 rounded-full bg-ink" style={{ left: `${clamp(average)}%` }} aria-hidden="true" /> : null}
      </div>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 not-first:border-t not-first:border-rule-faint">
      <dt className="text-muted">{label}</dt>
      <dd className="aw-num text-right font-medium whitespace-nowrap text-ink">{children}</dd>
    </div>
  );
}

/** Each term: a dot for where it stands, its name, and uses against the top pages' range. A click opens the detail. */
function Terms({ rows, pages, canWork, onWork }: { rows: TermRow[]; pages: number; canWork: boolean; onWork?: (term: string) => boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length) return <p className="text-[13px] text-muted">The outline lists no terms for this article.</p>;
  return (
    <ul className="flex flex-col">
      {rows.map((r) => {
        const isOpen = open === r.term;
        return (
          <li key={r.term} className="not-first:border-t not-first:border-rule-faint">
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.term)} className="grid w-full grid-cols-[8px_minmax(0,1fr)_auto] items-center gap-3 rounded-aw-sm py-2 text-left hover:bg-surface-2">
              <i className={`h-2 w-2 rounded-full ${DOT[r.state]}`} aria-hidden="true" />
              <span className="truncate text-[13px] text-ink" title={r.term}>
                {r.term}
              </span>
              <span className="aw-num text-[12px] whitespace-nowrap">
                <b className="font-semibold text-ink">{r.count}</b>
                <span className="text-muted"> / {rangeText(r)}</span>
                <span className="sr-only">. {STATE_LABEL[r.state]}</span>
              </span>
            </button>
            {isOpen ? (
              <div className="mb-3 flex flex-col gap-2 rounded-aw bg-surface-2 p-3 text-[12px]">
                <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 gap-y-1">
                  <dt className="text-muted">Importance</dt>
                  <dd className="text-ink">
                    {IMPORTANCE_LABEL[r.importance]}
                    {pages ? (
                      <span className="text-muted">
                        {" "}
                        · {r.pages} of {pages} top pages
                      </span>
                    ) : null}
                  </dd>
                  <dt className="text-muted">Typical</dt>
                  <dd className="aw-num text-ink">{pages ? `${rangeText(r)} times` : "Once"}</dd>
                  <dt className="text-muted">You</dt>
                  <dd className="aw-num text-ink">
                    {times(r.count)} <span className="text-muted">· {STATE_LABEL[r.state]}</span>
                  </dd>
                </dl>
                {canWork && onWork && r.count < r.low ? (
                  <button type="button" className="aw-btn aw-btn--secondary aw-btn--sm self-start" onMouseDown={(e) => e.preventDefault()} onClick={() => onWork(r.term)}>
                    Work it into the selected paragraph
                  </button>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The searchers' questions, answered by a heading or a section or not yet, with Add as H3 for the rest. */
function Questions({ editor, rows, canEdit }: { editor: Editor | null; rows: { q: string; done: boolean }[]; canEdit: boolean }) {
  if (!rows.length) return <p className="text-[13px] text-muted">The research found no searcher questions for this topic.</p>;
  const add = (q: string) => {
    if (!editor) return;
    const { $from } = editor.state.selection;
    const at = $from.depth >= 1 ? $from.after(1) : editor.state.doc.content.size;
    editor
      .chain()
      .focus()
      .insertContentAt(at, { type: "heading", attrs: { level: H3 }, content: [{ type: "text", text: q }] })
      .scrollIntoView()
      .run();
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-ink">
        <span className="aw-num font-medium">
          {rows.filter((r) => r.done).length} of {rows.length}
        </span>{" "}
        questions answered
      </p>
      <ul className="flex flex-col">
        {rows.map((r) => (
          <li key={r.q} className="flex flex-col gap-1.5 py-2.5 not-first:border-t not-first:border-rule-faint">
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0 text-[13px] text-ink [overflow-wrap:anywhere]">{r.q}</span>
              <span className={`aw-status shrink-0 ${r.done ? "aw-status--ranked" : "aw-status--pending"}`}>{r.done ? "Answered" : "Not yet"}</span>
            </span>
            {!r.done && canEdit && editor?.isEditable ? (
              <button type="button" className="aw-text-link self-start text-[12px]" onMouseDown={(e) => e.preventDefault()} onClick={() => add(r.q)}>
                Add as H3
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Where a source came from: its Google rank, or the AI engines that cite it. */
function originOf(s: ResearchSource, engines: string[]): string {
  const rank = s.kind === "serp" && s.position ? `Google #${s.position}` : "";
  const ai = engines.length ? `Cited by ${engines.join(", ")}` : "";
  return [rank, ai].filter(Boolean).join(" · ") || (s.kind === "ai" ? "Cited by AI" : "Example page");
}

/** The pages the research read: cited in the draft, or Cite to link the selected words to one. */
function Sources({ editor, sources, cited, bar, canEdit, picked }: { editor: Editor | null; sources: ResearchSource[]; cited: Set<number>; bar: DraftBar | null; canEdit: boolean; picked: boolean }) {
  if (!sources.length) return <p className="text-[13px] text-muted">The research read no pages for this topic.</p>;
  const enginesOf = (x: number) => bar?.cites?.find((c) => c.n === x)?.engines ?? [];
  const canCite = canEdit && Boolean(editor?.isEditable);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-ink">
        <span className="aw-num font-medium">
          {cited.size} of {sources.length}
        </span>{" "}
        sources cited
      </p>
      {canCite ? <p className="text-[12px] text-muted">Select words in the article, then Cite links them to the source.</p> : null}
      <ul className="flex flex-col">
        {sources.map((s) => (
          <li key={s.n} className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-3 py-2.5 not-first:border-t not-first:border-rule-faint">
            {/* eslint-disable-next-line @next/next/no-img-element -- a 16px favicon from Google's service, not a page image */}
            <img src={favicon(s.domain)} alt="" width={16} height={16} className="mt-0.5 rounded-aw-xs" />
            <span className="flex min-w-0 flex-col">
              <a href={s.url} target="_blank" rel="noopener noreferrer" className="line-clamp-2 text-[13px] text-ink hover:underline [overflow-wrap:anywhere]">
                {s.title}
              </a>
              <span className="truncate text-[12px] text-muted">
                {s.domain} · {originOf(s, enginesOf(s.n))}
              </span>
            </span>
            {cited.has(s.n) ? <span className="aw-status aw-status--ranked">Cited</span> : null}
            {!cited.has(s.n) && canCite ? (
              <button
                type="button"
                className="aw-btn aw-btn--secondary aw-btn--sm"
                disabled={!picked}
                title={picked ? "Link the selected words to this source" : "Select the words this source backs up"}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor?.chain().focus().setLink({ href: s.url }).run()}
              >
                Cite
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Google's top pages next to the draft: rank, length, the same content score, and which AI engines cite each. */
export function CompetitorsTable({ editor, input, bar }: { editor: Editor | null; input: ScoreInput; bar: DraftBar | null | undefined }) {
  const doc = useDoc(editor);
  if (bar === undefined || !doc) return <p className="text-[13px] text-muted">Reading the top pages...</p>;
  const ranges = rangesOf(bar, input.entities);
  const top = input.sources.filter((s) => s.kind === "serp").sort((a, b) => (a.position ?? PERCENT) - (b.position ?? PERCENT));
  const scoreOf = (x: number) => bar?.scores.find((p) => p.n === x)?.score ?? null;
  const enginesOf = (x: number) => bar?.cites?.find((c) => c.n === x)?.engines ?? [];
  if (!top.length) return <p className="text-[13px] text-muted">The research read no Google results for this topic.</p>;
  const cell = "px-4 py-3 text-right aw-num";
  return (
    <section className="aw-frame min-w-0 overflow-x-auto">
      <table className="w-full min-w-[640px] text-[14px]">
        <thead>
          <tr className="border-b border-rule text-[12px] font-medium text-muted">
            <th className="px-4 py-3 text-left font-medium">Rank</th>
            <th className="px-4 py-3 text-left font-medium">Page</th>
            <th className="px-4 py-3 text-right font-medium">Words</th>
            <th className="px-4 py-3 text-right font-medium">Score</th>
            <th className="px-4 py-3 text-left font-medium">AI answers that cite it</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-rule-faint bg-brand-bg">
            <td className="px-4 py-3 text-left text-muted">You</td>
            <td className="px-4 py-3 font-medium text-ink">This draft</td>
            <td className={cell}>{n(docWords(doc))}</td>
            <td className={`${cell} font-medium text-ink`}>{contentScore(textOf(doc), ranges)}</td>
            <td className="px-4 py-3 text-muted">Not live yet</td>
          </tr>
          {top.map((s) => (
            <tr key={s.n} className="border-b border-rule-faint last:border-0 hover:bg-surface-2">
              <td className="aw-num px-4 py-3 text-left text-muted">{s.position ?? "–"}</td>
              <td className="max-w-[360px] px-4 py-3">
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="block truncate text-ink hover:underline" title={s.title}>
                  {s.title}
                </a>
                <span className="block truncate text-[12px] text-faint">{s.domain}</span>
              </td>
              <td className={cell}>{s.words ? n(s.words) : "–"}</td>
              <td className={cell}>{scoreOf(s.n) ?? "–"}</td>
              <td className="px-4 py-3 text-[13px] text-body">{enginesOf(s.n).join(", ") || <span className="text-muted">None</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
