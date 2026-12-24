"use client";

import { EmptyScreen } from "./Figure";
import { askConfirm } from "@/components/Dialogs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Fragment, useEffect, useRef, useState } from "react";
import type { Chat } from "@/lib/chats";
import { flatPrompts, latestAnswers, topicsOf, type Answer, type Brand, type Topic } from "@/lib/db";
import { answered, brandStats, promptDetail, promptRows, rankOf, stability, topicRows, trend, type EngineCell } from "@/lib/metrics";
import type { RunAuth } from "@/lib/runner";
import { MAX_PROMPTS, MAX_TOPICS } from "@/lib/onboarding";
import type { View } from "@/lib/view";
import { BrandLogo } from "./BrandLogo";
import { Gauge } from "./Donut";
import { ENGINE_LOGOS, EngineName } from "./Engines";
import { Markdown } from "./Markdown";
import { NavIcon } from "./NavIcon";
import { BrandButton } from "./BrandButton";
import { cleanAnswer } from "@/lib/answerText";
import { TrendChart } from "./TrendChart";
import { BrandName, Button, Chevron, pct, pos, Delta, favicon, IconButton, OTHER_COLORS, Seg, SkeletonRows, Tip, TIPS, usePanelFocus, YOU_COLOR } from "./ui";

type Props = {
  /** The period, topic and model pickers, under the title. */
  filters?: React.ReactNode;
  sb: SupabaseClient;
  auth: RunAuth;
  view: View;
  readOnly: boolean;
  focusTopic?: string | null;
  paused?: Set<string>;
  /** The first check while it runs: models still answering show as loading. */
  checking?: { engine: string; done: number; total: number }[] | null;
  onChange: (b: Brand) => void;
  onCompetitor: (name: string) => void;
};

/** The home page for AI visibility: your scores and every topic and prompt. Editors change topics and prompts in place. */
export function PromptsPage(p: Props) {
  const { view, readOnly } = p;
  const brand = view.brand;
  const all = topicsOf(brand);
  const [newTopic, setNewTopic] = useState<string | null>(null);
  const shown = view.engines;
  const total = flatPrompts(all).length;

  // Why the topic being typed can't be added, said before they press the button.
  const topicProblem = all.some((t) => t.name.toLowerCase() === newTopic?.trim().toLowerCase()) ? "You already have that topic." : newTopic && total >= MAX_PROMPTS ? `You're tracking ${MAX_PROMPTS} prompts, the most there is. Remove one to add a topic.` : "";

  const save = (next: Topic[]) => p.onChange({ ...brand, topics: next, prompts: flatPrompts(next) });
  const edit: Editing | null = readOnly
    ? null
    : {
        full: total >= MAX_PROMPTS,
        renameTopic: (from, to) => save(all.map((t) => (t.name === from ? { ...t, name: to } : t))),
        removeTopic: async (name) => (await askConfirm({ title: `Remove the topic “${name}”?`, text: "Its prompts are removed too.", action: "Remove", about: { icon: "tag", kind: "Topic", name } })) && save(all.filter((t) => t.name !== name)),
        addPrompt: (topic, text) => total < MAX_PROMPTS && save(all.map((t) => (t.name === topic && !t.prompts.includes(text) ? { ...t, prompts: [...t.prompts, text] } : t))),
        editPrompt: (topic, from, to) => save(all.map((t) => (t.name === topic ? { ...t, prompts: t.prompts.map((x) => (x === from ? to : x)) } : t))),
        removePrompt: async (topic, text) => (await askConfirm({ title: "Remove this prompt?", action: "Remove", about: { icon: "prompts", kind: "Prompt", name: text } })) && save(all.map((t) => (t.name === topic ? { ...t, prompts: t.prompts.filter((x) => x !== text) } : t))),
      };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="aw-h2">Prompts</h1>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {!readOnly ? (
            <Button variant="primary" onClick={() => setNewTopic("")} disabled={all.length >= MAX_TOPICS}>
              <NavIcon name="plus" />
              Add topic
            </Button>
          ) : null}
        </div>
      </div>
      {p.filters}
      {newTopic !== null ? (
        <form
          className="aw-frame flex flex-wrap items-center gap-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const v = newTopic.trim();
            if (!v || topicProblem) return;
            save([...all, { name: v, prompts: [v] }]);
            setNewTopic(null);
          }}
        >
          <input autoFocus value={newTopic} onChange={(e) => setNewTopic(e.target.value)} placeholder="Topic name, like: review management software" aria-label="Topic name" className="aw-input min-w-64 flex-1 py-2 text-lead" />
          <Button type="submit" variant="primary" size="sm" disabled={!newTopic.trim() || Boolean(topicProblem)}>
            Add topic
          </Button>
          <button type="button" className="aw-text-link text-ui" onClick={() => setNewTopic(null)}>
            Cancel
          </button>
          {topicProblem ? (
            <p role="status" className="w-full text-note text-neg">
              {topicProblem}
            </p>
          ) : null}
        </form>
      ) : null}
      <Scores view={view} loading={Boolean(p.checking?.some((c) => c.done < c.total))} />
      <Results
        sb={p.sb}
        view={view}
        engines={shown}
        edit={edit}
        focusTopic={p.focusTopic}
        paused={p.paused}
        loading={new Set((p.checking ?? []).filter((c) => c.done < c.total).map((c) => c.engine))}
        onCompetitor={p.onCompetitor}
      />
    </div>
  );
}


type Editing = {
  full: boolean;
  renameTopic: (from: string, to: string) => void;
  removeTopic: (name: string) => void;
  addPrompt: (topic: string, text: string) => void;
  editPrompt: (topic: string, from: string, to: string) => void;
  removePrompt: (topic: string, text: string) => void;
};

/** A pen and a bin that show when the row is hovered. They lie over the end of the row, so the words keep its full width. */
function RowTools({ label, className, onEdit, onRemove }: { label: string; className: string; onEdit: () => void; onRemove: () => void }) {
  return (
    <span className={`${className} aw-row-tools print:hidden`}>
      <IconButton
        size="xs"
        label={`Edit ${label}`}
        title="Edit"
        onClick={(e) => {
          e.stopPropagation();
          onEdit();
        }}
      >
        <NavIcon name="pen" />
      </IconButton>
      <IconButton
        size="xs"
        label={`Delete ${label}`}
        title="Delete"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
      >
        <NavIcon name="bin" />
      </IconButton>
    </span>
  );
}

/** Edit text in place. Enter or leaving saves. Escape cancels. */
function InlineInput({ start, label, onSave, onCancel }: { start: string; label: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(start);
  const done = () => {
    const t = v.trim().replace(/\s+/g, " ");
    if (t && t !== start) onSave(t);
    else onCancel();
  };
  return (
    <input
      autoFocus
      value={v}
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setV(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === "Enter") done();
        if (e.key === "Escape") onCancel();
      }}
      className="aw-input min-w-0 flex-1 py-1 text-lead"
    />
  );
}

/** Position as a 0 to 100 score: #1 is 100, and each spot down takes 10 points off. */
const positionScore = (n: number | null) => (n === null ? null : Math.max(0, 110 - n * 10));

/** Visibility, sentiment and position, with change and rank. */
function Scores({ view, loading }: { view: View; loading?: boolean }) {
  const { brand, current, previous, filter, days } = view;
  const you = { name: brand.name, domain: brand.domain };
  const chats = answered(current, filter);
  if (!chats.length && loading)
    return (
      <section className="aw-frame aw-pending">
        <div className="border-b border-rule px-5 py-3.5 text-read text-ink">Your first check is running. Scores fill in as each AI answers.</div>
        <div className="grid gap-6 px-5 py-6 sm:grid-cols-3">
          {["Visibility", "Sentiment", "Position"].map((x) => (
            <div key={x} className="flex flex-col gap-3">
              <span className="aw-label">{x}</span>
              <span className="aw-shimmer h-14 w-40" />
              <span className="aw-shimmer h-3 w-52" />
            </div>
          ))}
        </div>
      </section>
    );
  if (!chats.length)
    return (
      <EmptyScreen figure="turntable" title="No results yet" fill={false}>
        They show up here after the next daily check.
      </EmptyScreen>
    );
  const prev = answered(previous, filter);
  const stats = brandStats(chats, you);
  const before = brandStats(prev, you);
  const me = stats.find((s) => s.isYou)!;
  const meBefore = before.find((s) => s.isYou);
  const hadBefore = prev.length > 0;
  const change = hadBefore ? me.visibility - (meBefore?.visibility ?? 0) : null;
  const headline =
    change === null
      ? `${brand.name}'s visibility is ${pct(me.visibility)} in the last ${days} days`
      : `${brand.name}'s visibility is ${Math.abs(change) < 0.5 ? "steady" : `trending ${change > 0 ? "up" : "down"} by ${Math.abs(change).toFixed(1)} points`} vs the ${days} days before`;

  return (
    <section className={`aw-frame ${loading ? "aw-pending" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-3.5">
        <span className="text-read text-ink">{headline}</span>
        {loading ? <span className="aw-label aw-label--brand aw-pending__note">First check still running</span> : null}
      </div>
      <div className="grid sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)]">
        {(
          [
            { id: "visibility", lab: "Visibility", tip: TIPS.visibility, now: me.visibility, before: hadBefore ? (meBefore?.visibility ?? 0) : null, help: "Share of AI answers that name you" },
            { id: "sentiment", lab: "Sentiment", tip: TIPS.sentiment, now: me.sentiment, before: hadBefore ? (meBefore?.sentiment ?? null) : null, help: "How well AI talks about you" },
            { id: "position", lab: "Position", tip: TIPS.positionScore, now: positionScore(me.position), before: hadBefore ? positionScore(meBefore?.position ?? null) : null, help: me.position === null ? "Not named yet" : "Average spot when AI names you" },
          ] as const
        ).map((m, i) => {
          const r = rankOf(stats, m.id);
          const rb = hadBefore ? rankOf(before, m.id) : null;
          return (
            <div key={m.id} className={`relative flex flex-col gap-3 px-5 py-5 ${i ? "border-t border-rule sm:border-t-0 sm:border-l" : "aw-lead"}`}>
              <span className="aw-label">
                {m.lab}
                <Tip text={m.tip} />
              </span>
              <span className="flex items-center gap-4">
                <Gauge value={m.now} label={m.lab} />
                <span className="flex items-baseline gap-2">
                  <span className={`aw-num leading-none text-ink text-display`}>{m.id === "position" ? pos(me.position) : m.now === null ? "–" : Math.round(m.now)}</span>
                  {m.id === "position" ? <Delta now={me.position} before={hadBefore ? (meBefore?.position ?? null) : null} lowerIsBetter /> : <Delta now={m.now} before={m.before} digits={0} />}
                </span>
              </span>
              <span className="flex flex-wrap items-center justify-between gap-2 text-ui text-muted">
                {m.help}
                <span className="aw-num">
                  {r ? `Rank ${r.rank} of ${r.of}` : "Not ranked"}
                  {r && rb && r.rank !== rb.rank ? <span className={r.rank < rb.rank ? "text-pos" : "text-neg"}>{r.rank < rb.rank ? " ↑" : " ↓"}</span> : null}
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}


const ENGINE_SHORT: Record<string, string> = { ChatGPT: "ChatGPT", Claude: "Claude", Gemini: "Gemini", Perplexity: "Perplexity", "AI Overview": "AIO", "AI Mode": "AI Mode" };
const shortUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const ago = (iso: string | null) => {
  if (!iso) return "–";
  const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return d <= 0 ? "Today" : d === 1 ? "Yesterday" : `${d} days ago`;
};

/** A share with a thin bar under it. */
function Share({ v }: { v: number | null }) {
  return (
    <span className="flex flex-col gap-1">
      <span className="aw-num text-lead text-ink">{pct(v)}</span>
      <span className="block h-1 w-14 bg-rule-faint">
        <span className="block h-full bg-brand" style={{ width: `${v ?? 0}%` }} />
      </span>
    </span>
  );
}

/** One model's latest answer to a prompt: your spot in the list, that it left you out, or a dash while there's no answer. */
function Cell({ c }: { c: EngineCell }) {
  if (c.status === "missed")
    return (
      <span title={`${c.engine} answered without naming you`} className="text-note whitespace-nowrap text-muted">
        Not named
      </span>
    );
  if (c.status !== "named")
    return (
      <span title={`No answer from ${c.engine} yet`} className="text-muted">
        <span aria-hidden="true">–</span>
        <span className="sr-only">No answer yet</span>
      </span>
    );
  return (
    <span title={`${c.engine} named you at #${c.position}`} className="aw-tag aw-tag--pos px-1.5 py-0.5 text-note">
      #{c.position}
    </span>
  );
}

function Results({
  sb,
  view,
  engines,
  edit,
  focusTopic,
  paused,
  loading,
  onCompetitor,
}: {
  sb: SupabaseClient;
  view: View;
  engines: string[];
  edit: Editing | null;
  focusTopic?: string | null;
  paused?: Set<string>;
  /** Models still answering the first check. */
  loading?: Set<string>;
  onCompetitor: (name: string) => void;
}) {
  const { brand, current, filter, topics } = view;
  const [editing, setEditing] = useState<string | null>(null); // "t:topic" or "p:topic\nprompt"
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [charts, setCharts] = useState<Set<string>>(new Set());
  const focusRef = useRef<HTMLTableRowElement | null>(null);
  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);

  const chats = answered(current, filter);
  const rows = promptRows(current, topics, engines, brand.name, filter, brand.domain);
  const tops = topicRows(chats, topics, engines, brand.name);
  if (!topics.length)
    return (
      <EmptyScreen figure="query" title="No prompts yet" fill={false}>
        Add the questions buyers ask. Arrowsterr asks 6 AIs every day and tracks how they answer.
      </EmptyScreen>
    );
  const flip = (set: Set<string>, k: string) => (set.has(k) ? new Set([...set].filter((x) => x !== k)) : new Set([...set, k]));
  const cols = engines.length + 3;

  return (
    <section className="aw-frame overflow-x-auto">
      <table className="aw-table aw-table--compact aw-table--tight min-w-[880px]">
        <thead>
          <tr>
            <th>Topic and prompt</th>
            <th className="w-24">
              Visibility
              <Tip text={TIPS.visibility} />
            </th>
            {engines.map((e) => (
              <th key={e} className="w-28">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <BrandLogo src={ENGINE_LOGOS[e] ?? ""} name={e} size={14} />
                  {ENGINE_SHORT[e] ?? e}
                  {loading?.has(e) ? <i className="aw-pending__dot" title={`${e} is still answering`} /> : null}
                </span>
              </th>
            ))}
            <th className="w-28">Last checked</th>
          </tr>
        </thead>
        {topics.map((t) => {
          const top = tops.find((x) => x.topic === t.name)!;
          const list = rows.filter((r) => r.topic === t.name);
          const isClosed = closed.has(t.name);
          const last = list.map((r) => r.latestAt).filter(Boolean).sort().pop() ?? null;
          const showChart = charts.has(t.name);
          const inTopic = (c: Chat) => filter(c) && t.prompts.includes(c.prompt);
          const leaders = showChart
            ? brandStats(answered(current, inTopic), { name: brand.name, domain: brand.domain })
                .filter((s) => !s.isYou)
                .slice(0, 3)
                .map((s) => s.name)
            : [];
          const lines = [brand.name, ...leaders].map((n, i) => ({ name: n, isYou: i === 0, color: i === 0 ? YOU_COLOR : OTHER_COLORS[i - 1] }));
          return (
            <tbody key={t.name}>
              <tr ref={focusTopic === t.name ? focusRef : undefined} className={`group bg-surface-2 ${focusTopic === t.name ? "is-you" : ""}`}>
                <td>
                  <span className="relative flex items-center gap-1">
                    {edit && editing === `t:${t.name}` ? (
                      <InlineInput
                        start={t.name}
                        label="Topic name"
                        onSave={(v) => {
                          edit.renameTopic(t.name, v);
                          setEditing(null);
                        }}
                        onCancel={() => setEditing(null)}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setClosed((s) => flip(s, t.name))}
                        aria-expanded={!isClosed}
                        className="flex items-center gap-2 text-left text-read font-medium text-ink"
                      >
                        <span aria-hidden="true" className="text-muted">
                          <Chevron dir={isClosed ? "right" : "down"} />
                        </span>
                        <span>
                          {t.name}
                          <span className="ml-2 text-ui font-normal whitespace-nowrap text-muted">
                            {t.prompts.length} {t.prompts.length === 1 ? "prompt" : "prompts"}
                          </span>
                        </span>
                      </button>
                    )}
                    {edit && editing !== `t:${t.name}` ? <RowTools className="right-20 bg-surface-2" label={`topic ${t.name}`} onEdit={() => setEditing(`t:${t.name}`)} onRemove={() => edit.removeTopic(t.name)} /> : null}
                    <button
                      type="button"
                      className="aw-tool ml-auto shrink-0 gap-1.5 print:hidden"
                      onClick={() => setCharts((s) => flip(s, t.name))}
                      aria-pressed={showChart}
                      title={showChart ? "Hide trend" : "Show trend"}
                    >
                      <NavIcon name="trend" />
                      Trend
                    </button>
                  </span>
                </td>
                <td>
                  <Share v={top.visibility} />
                </td>
                {engines.map((e) => (
                  <td key={e}>{loading?.has(e) && top.byEngine[e] == null ? <span className="aw-shimmer h-3 w-14" aria-label={`${e} is still answering`} /> : <Share v={top.byEngine[e]} />}</td>
                ))}
                <td className="aw-small">{ago(last)}</td>
              </tr>
              {showChart ? (
                <tr>
                  <td colSpan={cols} className="bg-paper">
                    <TrendChart points={trend(current, lines.map((l) => l.name), "visibility", inTopic)} lines={lines} metric="visibility" mode="line" wide legend />
                  </td>
                </tr>
              ) : null}
              {isClosed
                ? null
                : list.map((r) => {
                    const isOpen = open === r.prompt;
                    const key = `p:${t.name}\n${r.prompt}`;
                    return (
                      <Fragment key={r.prompt}>
                        <tr onClick={() => editing !== key && setOpen(r.prompt)} className={`group cursor-pointer hover:bg-paper ${isOpen ? "bg-paper" : ""}`}>
                          <td>
                            <span className="relative flex items-start gap-2 pl-5">
                              <span aria-hidden="true" className="text-muted">
                                <Chevron dir="right" />
                              </span>
                              {edit && editing === key ? (
                                <InlineInput
                                  start={r.prompt}
                                  label="Prompt"
                                  onSave={(v) => {
                                    edit.editPrompt(t.name, r.prompt, v);
                                    setEditing(null);
                                  }}
                                  onCancel={() => setEditing(null)}
                                />
                              ) : (
                                <button type="button" className={`text-left text-lead leading-snug ${paused?.has(r.prompt) ? "text-muted" : "text-ink"}`}>
                                  {r.prompt}
                                  {paused?.has(r.prompt) ? <span className="aw-chip ml-2 align-middle">Paused</span> : null}
                                </button>
                              )}
                              {edit && editing !== key ? <RowTools className="right-0 bg-paper" label="prompt" onEdit={() => setEditing(key)} onRemove={() => edit.removePrompt(t.name, r.prompt)} /> : null}
                            </span>
                          </td>
                          <td className="aw-num">{pct(r.visibility)}</td>
                          {r.latest.filter((c) => engines.includes(c.engine)).map((c) => (
                            <td key={c.engine}>{loading?.has(c.engine) && c.status === "none" ? <span className="aw-shimmer h-3 w-10" aria-label={`${c.engine} is still answering`} /> : <Cell c={c} />}</td>
                          ))}
                          <td className="aw-small">{ago(r.latestAt)}</td>
                        </tr>
                      </Fragment>
                    );
                  })}
              {edit && !isClosed ? (
                <tr className="print:hidden">
                  <td colSpan={cols} className="py-1.5">
                    <input
                      value={drafts[t.name] ?? ""}
                      onChange={(e) => setDrafts({ ...drafts, [t.name]: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        const v = (drafts[t.name] ?? "").trim().replace(/\s+/g, " ");
                        if (!v) return;
                        edit.addPrompt(t.name, v);
                        setDrafts({ ...drafts, [t.name]: "" });
                      }}
                      disabled={edit.full}
                      placeholder={edit.full ? `You have used all ${MAX_PROMPTS} prompts` : "+ Add prompt"}
                      aria-label={`Add a prompt to ${t.name}`}
                      className="aw-bare ml-5 w-[calc(100%-1.25rem)] max-w-xl rounded-aw bg-transparent px-2 py-1 text-lead text-ink outline-none placeholder:text-muted hover:bg-surface-2 focus:bg-surface-2"
                    />
                  </td>
                </tr>
              ) : null}
            </tbody>
          );
        })}
      </table>
      {open && rows.some((r) => r.prompt === open) ? (
        <Detail
          key={open}
          sb={sb}
          view={view}
          prompt={open}
          topic={rows.find((r) => r.prompt === open)!.topic}
          onCompetitor={onCompetitor}
          onClose={() => setOpen(null)}
          onStep={(by) => {
            const i = rows.findIndex((r) => r.prompt === open);
            const next = rows[i + by];
            if (next) setOpen(next.prompt);
          }}
        />
      ) : null}
    </section>
  );
}

const level = (n: number) => (n >= 80 ? "High" : n >= 50 ? "Medium" : "Low");

/** One prompt, one model at a time: rank, how steady the answers are, the brands, the linked sites and the full answer. */
function Detail({
  sb,
  view,
  prompt,
  topic,
  onCompetitor,
  onClose,
  onStep,
}: {
  sb: SupabaseClient;
  view: View;
  prompt: string;
  topic: string;
  onCompetitor: (name: string) => void;
  onClose: () => void;
  onStep: (by: number) => void;
}) {
  const { brand, current, engines, filter } = view;
  const d = promptDetail(current, prompt, engines, { name: brand.name, domain: brand.domain }, filter);
  const [tab, setTab] = useState(d.engines.find((e) => e.answered)?.engine ?? engines[0]);
  const [scope, setScope] = useState<"latest" | "all">("latest");
  const [allSites, setAllSites] = useState(false);
  const [texts, setTexts] = useState<Answer[] | null>(null);
  useEffect(() => {
    let live = true;
    latestAnswers(sb, brand.id, prompt).then((a) => live && setTexts(a));
    return () => {
      live = false;
    };
  }, [sb, brand.id, prompt]);

  // Escape closes. Up and down arrows move to the prior or next prompt. The page behind does not scroll.
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowDown") onStep(1);
      if (e.key === "ArrowUp") onStep(-1);
    };
    window.addEventListener("keydown", keys);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", keys);
      document.body.style.overflow = overflow;
    };
  }, [onClose, onStep]);

  const box = usePanelFocus();
  const cur = d.engines.find((e) => e.engine === tab) ?? d.engines[0];
  const st = stability(current, prompt, cur.engine, brand.name, filter);
  const last = d.engines.map((e) => e.at).filter(Boolean).sort().pop() ?? null;
  const brands = scope === "latest" ? st.brands.filter((b) => b.latest !== null).sort((a, b) => a.latest! - b.latest!) : st.brands;
  const full = texts?.find((t) => t.engine === cur.engine) ?? null;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return (
    <div className="fixed inset-0 z-50 flex justify-end print:hidden" onClick={onClose}>
    <div
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={prompt}
      onClick={(e) => e.stopPropagation()}
      className="aw-side-panel outline-none"
    >
      <div className="aw-side-panel__bar">
        <span className="flex min-w-0 items-center gap-1.5 text-muted">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M4 5h16v11H8l-4 4z" />
          </svg>
          <span className="truncate">Prompt · {topic}</span>
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          <button type="button" aria-label="Previous prompt" title="Previous prompt (↑)" onClick={() => onStep(-1)} className="aw-iconbtn aw-iconbtn--xs">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
          </button>
          <button type="button" aria-label="Next prompt" title="Next prompt (↓)" onClick={() => onStep(1)} className="aw-iconbtn aw-iconbtn--xs">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          <button type="button" aria-label="Close" title="Close (Esc)" onClick={onClose} className="aw-iconbtn aw-iconbtn--xs">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </span>
      </div>
      <div className="flex flex-col gap-5 px-4 py-4 sm:px-5">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-read leading-snug font-semibold text-ink">{prompt}</h2>
        <span className="aw-small">{last ? `Checked ${new Date(last).toLocaleString()}` : "Not checked yet"}</span>
      </div>

      {/* Rank on each model. Pick one to see its answer. */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-aw-lg border border-rule bg-rule sm:grid-cols-3 xl:grid-cols-[repeat(var(--n),minmax(0,1fr))]" style={{ ["--n" as string]: d.engines.length }} role="tablist" aria-label="Model">
        {d.engines.map((e) => (
          <button
            key={e.engine}
            type="button"
            role="tab"
            aria-selected={tab === e.engine}
            onClick={() => setTab(e.engine)}
            className="aw-tile-pick flex flex-col gap-2 p-3"
          >
            <EngineName engine={e.engine} size={14} />
            <span className="aw-num text-title font-semibold leading-none text-ink">{e.rank !== null ? `#${e.rank}` : "\u00a0"}</span>
            <span className="aw-small">{!e.answered ? "No answer" : e.sentiment !== null ? `Sentiment ${Math.round(e.sentiment)}` : "\u00a0"}</span>
          </button>
        ))}
      </div>

      {!cur.answered ? (
        <p className="aw-small">No answer from {cur.engine} for this prompt in this period.</p>
      ) : (
        <>
          <section className="aw-frame">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-faint px-4 py-3">
              <span className="aw-label">Brand mention stability</span>
              <span className="aw-small">
                Based on {st.runs.length} {st.runs.length === 1 ? "check" : "checks"} on {cur.engine}
              </span>
            </div>
            <div className="grid gap-px bg-rule-faint sm:grid-cols-2 xl:grid-cols-4">
              {[
                { lab: "Mention rate", v: pct(st.mentionRate), sub: `${st.runs.filter((r) => r.named).length} of ${st.runs.length} checks`, help: "How often you show up at all." },
                { lab: "Your stability", v: `${Math.round(st.yourStability)}`, tag: level(st.yourStability), sub: `Changed ${st.flips} ${st.flips === 1 ? "time" : "times"}`, help: "100 means you were always in or always out." },
                { lab: "All brands stability", v: `${Math.round(st.allStability)}`, tag: level(st.allStability), sub: "Across all brands", help: "100 means the same brands showed up every check." },
                { lab: "New brand rate", v: st.newBrandRate.toFixed(st.newBrandRate % 1 ? 1 : 0), sub: "New brands per check", help: `${st.brandsSeen} brands seen, about ${Math.round(st.perAnswer)} per answer.` },
              ].map((m) => (
                <div key={m.lab} className="flex flex-col gap-1.5 bg-paper p-4">
                  <span className="aw-label">{m.lab}</span>
                  <span className="flex items-baseline gap-2">
                    <span className="aw-num text-title font-semibold leading-none text-ink">{m.v}</span>
                    {m.tag ? <span className="aw-tag">{m.tag}</span> : null}
                  </span>
                  <span className="text-ui text-ink">{m.sub}</span>
                  <span className="aw-small">{m.help}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule-faint px-4 py-3">
              <span className="aw-label">Checks</span>
              <span className="flex flex-wrap gap-1">
                {st.runs.map((r) => (
                  <span
                    key={r.at}
                    title={`${day(r.at)}: ${r.named ? `named at #${r.rank}` : "not named"}`}
                    className={`inline-block h-4 w-4 rounded-aw-xs border ${r.named ? "border-brand bg-brand" : "border-rule bg-paper"}`}
                  />
                ))}
              </span>
              {st.runs.length ? (
                <span className="aw-small">
                  {day(st.runs[0].at)} to {day(st.runs[st.runs.length - 1].at)}
                </span>
              ) : null}
              <span className="flex items-center gap-3 text-note text-muted">
                <span className="flex items-center gap-1.5">
                  <i className="inline-block h-3 w-3 rounded-aw-xs border border-brand bg-brand" /> Named
                </span>
                <span className="flex items-center gap-1.5">
                  <i className="inline-block h-3 w-3 rounded-aw-xs border border-rule bg-paper" /> Not named
                </span>
              </span>
            </div>
          </section>

          <div className="grid gap-5 xl:grid-cols-2">
            <section className="aw-frame self-start">
              <div className="flex items-center justify-between gap-3 border-b border-rule-faint px-4 py-2.5">
                <span className="aw-label">Brand mentions</span>
                <Seg
                  label="Checks"
                  value={scope}
                  onChange={setScope}
                  options={[
                    { id: "latest", label: "Latest check" },
                    { id: "all", label: "All checks" },
                  ]}
                />
              </div>
              <table className="aw-table aw-table--compact aw-table--tight">
                <thead>
                  <tr>
                    {scope === "latest" ? <th className="w-10">#</th> : null}
                    <th>Brand</th>
                    <th className="w-32">Track record</th>
                    <th className="w-20">Stability</th>
                  </tr>
                </thead>
                <tbody>
                  {brands.map((b) => (
                    <tr key={b.name} className={b.isYou ? "is-you" : "cursor-pointer"} onClick={() => !b.isYou && onCompetitor(b.name)}>
                      {scope === "latest" ? <td className="aw-num text-muted">{b.latest}</td> : null}
                      <td className="max-w-48">
                        <BrandButton open={!b.isYou}>
                          <BrandName name={b.name} domain={b.isYou ? brand.domain : b.domain} logo={b.isYou ? brand.logo : undefined} isYou={b.isYou} size={16} />
                        </BrandButton>
                      </td>
                      <td className="aw-num whitespace-nowrap">
                        {pct(b.rate)} · {b.seen}/{st.runs.length}
                      </td>
                      <td className="aw-num">{Math.round(b.stability)}</td>
                    </tr>
                  ))}
                  {!brands.length ? (
                    <tr>
                      <td colSpan={4} className="aw-small">
                        No brands named.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </section>

            <section className="aw-frame self-start">
              <div className="flex items-center justify-between gap-3 border-b border-rule-faint px-4 py-3">
                <span className="aw-label">Linked sites</span>
                <span className="aw-small">Latest check</span>
              </div>
              <ol className="divide-y divide-rule-faint">
                {(allSites ? cur.sources : cur.sources.slice(0, 10)).map((x, i) => (
                  <li key={x.url} className={`flex gap-3 px-4 py-2.5 ${x.isYou ? "bg-brand-pale" : ""}`}>
                    <span className="aw-num w-7 shrink-0 text-ui text-muted">#{i + 1}</span>
                    <span className="flex min-w-0 flex-col">
                      <a href={x.url} target="_blank" rel="noopener noreferrer nofollow" className="truncate text-lead" title={x.title ?? x.url}>
                        {x.title || shortUrl(x.url)}
                      </a>
                      <span className="flex min-w-0 items-center gap-1.5 text-note text-muted">
                        <BrandLogo src={favicon(x.domain)} name={x.domain} size={12} />
                        <span className="truncate">{shortUrl(x.url)}</span>
                        {x.isYou ? <span className="aw-tag shrink-0">You</span> : null}
                      </span>
                    </span>
                  </li>
                ))}
                {!cur.sources.length ? <li className="aw-small px-4 py-4">No sites linked.</li> : null}
              </ol>
              {cur.sources.length > 10 ? (
                <button type="button" className="aw-text-link px-4 py-2.5 text-ui" onClick={() => setAllSites(!allSites)}>
                  {allSites ? "Show top 10" : `Show all ${cur.sources.length} linked sites`}
                </button>
              ) : null}
            </section>
          </div>

          {cur.queries.length ? (
            <section className="aw-frame">
              <div className="border-b border-rule-faint px-4 py-3">
                <span className="aw-label">Search queries</span>
              </div>
              <ul className="flex flex-col gap-1.5 px-4 py-3 text-lead text-ink">
                {cur.queries.map((q) => (
                  <li key={q} className="flex gap-2">
                    <span aria-hidden="true" className="text-muted">
                      ⌕
                    </span>
                    {q}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="aw-frame">
            <div className="flex items-center justify-between gap-3 border-b border-rule-faint px-4 py-3">
              <span className="aw-label">Full answer</span>
              {full ? <span className="aw-small">{new Date(full.at).toLocaleString()}</span> : null}
            </div>
            <div className="max-h-[640px] overflow-y-auto px-5 py-4">
              {texts === null ? (
                <SkeletonRows rows={6} cols={1} />
              ) : full ? (
                <Markdown text={cleanAnswer(full.text, full.engine)} />
              ) : (
                <span className="aw-small">No full answer saved yet.</span>
              )}
            </div>
          </section>
        </>
      )}
      </div>
    </div>
    </div>
  );
}
