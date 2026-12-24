"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cardsFrom, visualsOf, type SectionCard, type VisualChip } from "@/lib/articleNotes";
import type { RunAuth } from "@/lib/runner";
import type { WriterBrief } from "@/lib/writerBrief";
import { getBrief, type FullBrief } from "@/lib/writerLibrary";
import { briefMarkdown } from "@/lib/briefDoc";
import { answered, countTerm, type DocSection } from "@/lib/draftTerms";
import { relevance } from "@/lib/promptCoverage";
import { askConfirm } from "../Dialogs";
import { Wizard } from "../Wizard";
import { DocPicture } from "../WizardPictures";
import { post } from "../research/shared";
import { Button, Chevron, ErrorNote, StatStrip, Thinking } from "../ui";
import { CommandMenu, type Command } from "./CommandMenu";
import { StateTag, usePoll } from "./parts";
import { VisualSketch } from "./VisualSketch";
import { errorText } from "@/lib/errors";

// The outline screen (docs/draft-and-write-build.md, Phase 1), one calm reading column: the title and the piece's goal,
// the Google preview (Edit opens the title, URL and description), then the outline as headings with their H3s. A
// section opens in place under its heading: its heading, goal, the searches it answers, its H3s, what it covers and
// its visuals, each a card with a sketch drawn from the brief's data. J and K move between sections, Esc closes one.
// Above the outline: the plan (searcher intent, format, length against the top pages) and the title options, one in
// use. Sections and their H3s can be added and removed. Under the outline, Coverage says which of the brief's terms and
// the searchers' questions the outline holds, with Add as H2 for a question it misses. Export brief downloads Markdown.
// Write asks once, then starts the draft.
// Every edit saves through the agentic-writer "edit" action (editBrief); sections through its sections list (editSections).

type Patch = Record<string, unknown>;
/** One H2 for editSections: the old section it keeps (null for a new one), its heading and its H3 titles. */
type SectionRow = { from: number | null; h2: string; h3: string[] };
type Live = { h1: string; slug: string; meta: string };

const svg = (d: React.ReactNode, size = 16) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const I = {
  x: () => svg(<path d="M6 6l12 12M18 6L6 18" />),
  down: () => svg(<path d="m6 9 6 6 6-6" />),
  check: () => svg(<path d="M20 6 9 17l-5-5" />, 14),
  alert: () => svg(<path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />, 14),
  plus: () => svg(<path d="M12 5v14M5 12h14" />, 14),
};

const typingIn = (t: EventTarget | null) => t instanceof HTMLElement && Boolean(t.closest("input, textarea, select, [contenteditable='true']"));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const sectionName = (c: SectionCard) => (c.key === "intro" ? "Intro" : c.h2 || "Untitled section");

export function OutlineView({
  sb,
  auth,
  id,
  canEdit,
  domain,
  onBack,
  onDraft,
  frame = "page",
  toolsAt,
}: {
  sb: SupabaseClient;
  auth: RunAuth;
  id: string;
  canEdit: boolean;
  /** The brand's website, for the Google preview. */
  domain?: string;
  onBack: () => void;
  onDraft: (draftId: string) => void;
  /** "piece": inside its piece's page, which has the way back and the title. */
  frame?: "page" | "piece";
  /** "piece": the page's bar, which holds the outline's tools. */
  toolsAt?: HTMLElement | null;
}) {
  const [row, setRow] = useState<FullBrief | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  /** Changes whose save failed, for Try again. */
  const [lost, setLost] = useState<Patch[]>([]);
  const turn = useRef<Promise<void>>(Promise.resolve());
  const [writing, setWriting] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    try {
      setRow(await getBrief(sb, id));
    } catch (e) {
      setError(errorText(e));
      setRow((r) => r ?? null);
    }
  }, [sb, id]);
  useEffect(() => {
    // Loading the outline is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);
  usePoll(row?.status === "generating", 4000, load);

  const b = row?.brief ?? null;
  const cards = useMemo(() => (b ? (b.cards?.length ? b.cards : cardsFrom(b)) : []), [b]);
  const at = sel ? cards.findIndex((c) => c.key === sel) : -1;

  // J and K move between sections; Esc closes the open one.
  useEffect(() => {
    if (!cards.length) return;
    const keys = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target) || document.querySelector("[role='dialog']")) return;
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        const i = at < 0 ? (e.key === "j" ? 0 : cards.length - 1) : Math.min(cards.length - 1, Math.max(0, at + (e.key === "j" ? 1 : -1)));
        setSel(cards[i].key);
      } else if (e.key === "Escape" && sel) setSel(null);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [cards, at, sel]);

  /** One save at a time, so an older answer never lands over a newer one. */
  function save(patch: Patch) {
    if (!canEdit) return;
    turn.current = turn.current.then(() => send(patch));
    return turn.current;
  }
  async function send(patch: Patch) {
    setSaving(true);
    try {
      const out = await post<{ brief: WriterBrief }>(auth, "/api/agentic-writer", { action: "edit", briefId: id, patch });
      setRow((r) => (r ? { ...r, brief: out.brief } : r));
      setError("");
    } catch (e) {
      setError(errorText(e));
      setLost((l) => [...l, patch]);
    } finally {
      setSaving(false);
    }
  }
  const saveAgain = () => {
    setLost([]);
    lost.forEach((patch) => void save(patch));
  };

  async function write() {
    setWriting(true);
    setError("");
    try {
      const out = await post<{ draftId: string }>(auth, "/api/agentic-writer", { action: "draft", briefId: id });
      onDraft(out.draftId);
    } catch (e) {
      setError(errorText(e));
      setWriting(false);
      setAsking(false);
    }
  }

  if (row === undefined) return <Thinking text="Opening the outline" />;
  const head = b?.h1 || row?.keyword || "Outline";
  const canWrite = Boolean(b && canEdit && row && (row.status === "ready" || row.status === "approved"));
  const tools = (
    <span className={frame === "page" ? "flex items-center gap-3" : "contents"}>
      {b && canEdit ? (
        <span className="flex items-center gap-1.5 text-note whitespace-nowrap text-muted" aria-live="polite">
          <i className={`inline-block h-1.5 w-1.5 rounded-full ${saving ? "bg-warn" : lost.length ? "bg-neg" : "bg-pos"}`} aria-hidden="true" />
          {saving ? "Saving" : lost.length ? "Not saved" : "Saved"}
          {lost.length && !saving ? (
            <button type="button" className="aw-text-link" onClick={saveAgain}>
              Try again
            </button>
          ) : null}
        </span>
      ) : null}
      {b ? (
        <Button variant="ghost" size="sm" onClick={() => download(`${fileName(b.slug || row?.keyword || "brief")}-brief.md`, briefMarkdown(row?.keyword ?? "", b))}>
          Export brief
        </Button>
      ) : null}
      {canWrite ? (
        <Button variant="primary" size={frame === "page" ? "sm" : undefined} disabled={writing || saving} onClick={() => setAsking(true)}>
          {writing ? "Starting" : "Write draft"}
        </Button>
      ) : null}
    </span>
  );
  const top = frame === "piece" ? (toolsAt ? createPortal(tools, toolsAt) : null) : (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="flex min-w-0 flex-wrap items-center gap-3">
        {frame === "page" ? (
          <button type="button" className="aw-text-link shrink-0 text-ui" onClick={onBack}>
            <Chevron dir="left" size={12} /> Drafts
          </button>
        ) : null}
        {b ? null : <span className="min-w-0 text-read font-medium text-ink [overflow-wrap:anywhere]">{head}</span>}
        {row && frame === "page" ? <StateTag status={row.status} /> : null}
      </span>
      {frame === "page" ? tools : null}
    </div>
  );
  if (!row) return top;
  if (!b)
    return (
      <div className="flex flex-col gap-5">
        {top}
        {row.error ? <ErrorNote error={row.error} /> : null}
        {error ? <ErrorNote error={error} /> : null}
        {row.status === "generating" ? <Thinking text="Writing the outline" /> : null}
      </div>
    );

  const editable = canEdit && row.status !== "generating";
  const cardsEditable = editable && Boolean(b.cards?.length);
  const words = cards.reduce((n, c) => n + c.words, 0) || b.wordTarget;
  // The searches each H2 answers, with their volumes (searchGroups.ts), and its H3s. Older briefs have no searches.
  const volumes = new Map((b.research.searches ?? []).map((q) => [q.keyword, q.volume ?? 0]));
  const partOf = (c: SectionCard) => (c.key === "intro" ? undefined : b.outline[Number(c.key.slice(3))]);
  const searchesOf = (c: SectionCard) => (partOf(c)?.searches ?? []).map((q) => ({ keyword: q, volume: volumes.get(q) ?? 0 }));
  const h3sOf = (c: SectionCard) => (partOf(c)?.h3 ?? []).map((h) => h.title).filter(Boolean);
  const monthly = [...new Set(b.outline.flatMap((p) => p.searches ?? []))].reduce((n, q) => n + (volumes.get(q) ?? 0), 0);
  const h2s = cards.filter((c) => c.key !== "intro").length;
  // The piece page already shows the keyword and Length the words, so those two only show where neither is.
  const facts = [...(frame === "piece" ? [] : [row.keyword]), plural(h2s, "section"), ...(monthly ? [`${compact(monthly)} searches a month across them`] : [])].filter(Boolean);

  // Sections for editSections: each kept by its index, with its H3 titles.
  const rows: SectionRow[] = b.outline.map((o, i) => ({ from: i, h2: o.h2, h3: o.h3.map((h) => h.title) }));
  const addH2 = (h2: string) => void save({ sections: [...rows, { from: null, h2, h3: [] }] });
  const setH3s = (i: number, h3: string[]) => void save({ sections: rows.map((r, k) => (k === i ? { ...r, h3 } : r)) });
  const removeH2 = async (i: number) => {
    const ok = await askConfirm({ title: `Remove “${b.outline[i]?.h2 ?? "this section"}”?`, text: "Its points and the visuals planned under it go too.", action: "Remove", about: { icon: "lines", kind: "Section", name: b.outline[i]?.h2 } });
    if (ok) await save({ sections: rows.filter((_, k) => k !== i) });
  };
  const indexOf = (c: SectionCard) => (c.key === "intro" ? -1 : Number(c.key.slice(H2_KEY.length)));

  const commands = (): Command[] => [
    ...cards.map((c, i) => ({ group: "Sections", label: c.key === "intro" ? "Intro" : `${i}. ${sectionName(c)}`, run: () => setSel(c.key) })),
    ...(canWrite ? [{ group: "Actions", label: "Write draft", run: () => setAsking(true) }] : []),
    { group: "Go to", label: frame === "page" ? "Drafts" : "Content plan", run: onBack },
  ];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
      <CommandMenu
        commands={commands}
        shortcuts={[
          {
            title: "Outline",
            keys: [
              ["Next or previous section", ["J", "K"]],
              ["Close the section", ["Esc"]],
              ["Add a point below", ["Enter"]],
              ["Remove an empty point", ["Backspace"]],
            ],
          },
        ]}
      />
      {top}
      {row.error ? <ErrorNote error={row.error} /> : null}
      {error ? <ErrorNote error={error} /> : null}

      <header className="flex flex-col gap-3">
        {frame === "page" ? <h1 className="text-title text-ink [overflow-wrap:anywhere]">{head}</h1> : null}
        {b.job ? <p className="max-w-3xl text-read leading-relaxed text-muted">{b.job}</p> : null}
        <p className="flex flex-wrap gap-x-2 text-ui text-muted">
          {facts.map((f, i) => (
            <span key={f} className="aw-num">
              {i ? <span aria-hidden="true">· </span> : null}
              {f}
            </span>
          ))}
        </p>
      </header>

      <Plan brief={b} words={words} />
      <Titles brief={b} disabled={!editable} onUse={(h1) => void save({ h1 })} />

      <SearchListing brief={b} keyword={row.keyword} domain={domain} disabled={!editable} onSave={save} />

      <section className="flex flex-col gap-3" aria-label="Outline">
        <h2 className="aw-micro">Outline</h2>
        <ol className="flex flex-col border-y border-rule-faint">
          {cards.map((c, i) => (
            <Section
              key={c.key}
              card={c}
              n={i}
              open={c.key === sel}
              searches={searchesOf(c)}
              h3s={h3sOf(c)}
              visuals={visualsOf(b, c)}
              disabled={!cardsEditable}
              fixed={!editable}
              onToggle={() => setSel((s) => (s === c.key ? null : c.key))}
              onSave={(patch) => save({ cards: [{ key: c.key, ...patch }] })}
              onVisual={(v, edit) => save(edit ? { visuals: [{ kind: v.kind, id: v.id, ...edit }] } : v.kind === "image" ? { removeImages: [v.id] } : { removeModules: [v.id] })}
              onH3s={editable && indexOf(c) >= 0 ? (h3) => setH3s(indexOf(c), h3) : undefined}
              onRemove={editable && indexOf(c) >= 0 && rows.length > 1 ? () => void removeH2(indexOf(c)) : undefined}
            />
          ))}
          {editable ? (
            <li className="border-t border-rule-faint py-4 pr-2 pl-11">
              <AddLine label="Add H2" placeholder="New section heading" onAdd={addH2} />
            </li>
          ) : null}
        </ol>
      </section>

      <Coverage brief={b} cards={cards} onAdd={editable ? addH2 : undefined} />

      {asking ? (
        <WriteDialog
          title={b.h1}
          headings={b.outline.map((o) => o.h2)}
          sections={cards.length}
          words={words}
          monthly={monthly}
          busy={writing}
          onWrite={() => void write()}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </div>
  );
}

/** A search an H2 answers, with its volume a month (0 when unknown). */
type Searched = { keyword: string; volume: number };
/** 16,200 as 16.2K, for volumes beside a heading. */
const compact = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "")}K` : String(n));

/** One section: its heading and H3s, and when open, everything to edit about it, right under it. */
function Section({
  card,
  n,
  open,
  searches,
  h3s,
  visuals,
  disabled,
  fixed,
  onToggle,
  onSave,
  onVisual,
  onH3s,
  onRemove,
}: {
  card: SectionCard;
  n: number;
  open: boolean;
  searches: Searched[];
  h3s: string[];
  visuals: VisualChip[];
  /** The card's own fields can't change (an older brief with no cards, or no edit rights). */
  disabled: boolean;
  /** Nothing can change: no edit rights, or the outline is still being written. */
  fixed: boolean;
  onToggle: () => void;
  onSave: (patch: Patch) => void;
  onVisual: OnVisual;
  /** Change the section's H3s. Leave out when they can't change. */
  onH3s?: (h3: string[]) => void;
  /** Remove the section. Leave out when it can't go. */
  onRemove?: () => void;
}) {
  const intro = card.key === "intro";
  const volume = searches.reduce((v, q) => v + q.volume, 0);
  const [h2, setH2] = useState(card.h2);
  const num = <span className="aw-num w-5 shrink-0 pt-0.5 text-lead text-muted">{intro ? "" : n}</span>;
  const vol = volume ? <span className="aw-num shrink-0 pt-0.5 text-ui text-muted">{compact(volume)} / mo</span> : null;
  const chevron = (
    <span className={`shrink-0 pt-0.5 text-muted transition-transform ${open ? "rotate-180" : ""}`}>
      <I.down />
    </span>
  );
  return (
    <li className={`border-rule-faint not-first:border-t ${open ? "bg-[var(--canvas)]" : ""}`}>
      {open && !intro ? (
        // Open: the heading itself is the field to rename it.
        <div className="flex items-start gap-4 px-2 pt-5 pb-2">
          {num}
          <input
            aria-label="Heading"
            value={h2}
            disabled={disabled}
            onChange={(e) => setH2(e.target.value)}
            onBlur={() => (h2.trim() && h2.trim() !== card.h2 ? onSave({ h2: h2.trim() }) : setH2(card.h2))}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="aw-bare -mx-2 -my-1 min-w-0 flex-1 rounded-aw-sm border-0 bg-transparent px-2 py-1 text-read leading-snug font-medium text-ink outline-none hover:bg-paper focus:bg-paper"
          />
          {vol}
          <button type="button" aria-expanded aria-label="Close section" title="Close (Esc)" onClick={onToggle} className="flex">
            {chevron}
          </button>
        </div>
      ) : (
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-start gap-4 px-2 py-5 text-left hover:bg-[var(--canvas)]">
          {num}
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className={`text-read leading-snug [overflow-wrap:anywhere] ${intro ? "text-muted" : "font-medium text-ink"}`}>{sectionName(card)}</span>
            {!open && h3s.length ? <span className="text-lead leading-relaxed text-muted">{h3s.join(" · ")}</span> : null}
          </span>
          {vol}
          {chevron}
        </button>
      )}
      {open ? <SectionDetail key={card.key} card={card} searches={searches} h3s={h3s} visuals={visuals} disabled={disabled} fixed={fixed} onSave={onSave} onVisual={onVisual} onH3s={onH3s} onRemove={onRemove} /> : null}
    </li>
  );
}

/** How the page shows up on Google, with the keyword checks. Edit opens the title, URL and description; each saves on leaving. */
const FIELDS = ["h1", "slug", "meta"] as const;

function SearchListing({ brief, keyword, domain, disabled, onSave }: { brief: WriterBrief; keyword: string; domain?: string; disabled: boolean; onSave: (p: Patch) => void }) {
  const [v, setV] = useState<Live>({ h1: brief.h1, slug: brief.slug, meta: brief.metaDescription });
  const [editing, setEditing] = useState(false);
  // A save coming back fills in the fields it saved. One you're still typing in keeps your words.
  const saved: Live = { h1: brief.h1, slug: brief.slug, meta: brief.metaDescription };
  const [was, setWas] = useState(saved);
  const [sent, setSent] = useState<Partial<Live>>({});
  if (FIELDS.some((k) => was[k] !== saved[k])) {
    setWas(saved);
    setV((x) => {
      const mine = (k: keyof Live) => (x[k] === was[k] || x[k].trim() === sent[k] ? saved[k] : x[k]);
      return { h1: mine("h1"), slug: mine("slug"), meta: mine("meta") };
    });
  }
  const kw = keyword.trim().toLowerCase();
  const done = (k: keyof Live, field: string, saved: string) => {
    const next = v[k].trim();
    if (next && next !== saved) {
      setSent((x) => ({ ...x, [k]: next }));
      onSave({ [field]: next });
    } else setV((x) => ({ ...x, [k]: saved }));
  };
  const checks = kw
    ? [
        { label: "Title", ok: v.h1.toLowerCase().includes(kw) },
        { label: "URL", ok: v.slug.toLowerCase().includes(kw.replace(/\s+/g, "-")) },
        { label: "Description", ok: v.meta.toLowerCase().includes(kw) },
      ]
    : [];
  const host = (domain || "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return (
    <section className="flex flex-col rounded-aw-lg bg-[var(--canvas)]" aria-label="Google preview">
      <div className="flex items-start gap-6 px-6 py-5">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-ui text-muted">{[host || "your-site.com", ...v.slug.split("/").filter(Boolean)].join(" › ")}</span>
          <span className="text-title text-brand [overflow-wrap:anywhere]">{v.h1.length > 60 ? `${v.h1.slice(0, 58).trim()} …` : v.h1 || "Add a title"}</span>
          <span className="text-lead leading-relaxed text-muted">{v.meta.length > 155 ? `${v.meta.slice(0, 152).trim()} …` : v.meta || "Add a meta description."}</span>
        </div>
        {disabled ? null : (
          <Button variant="secondary" size="sm" className="shrink-0" aria-expanded={editing} onClick={() => setEditing((e) => !e)}>
            {editing ? "Done" : "Edit"}
          </Button>
        )}
      </div>
      {checks.length ? (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule-faint px-6 py-3 text-ui">
          <span className="text-muted">Keyword in</span>
          {checks.map((c) => (
            <span key={c.label} className={`inline-flex items-center gap-1 ${c.ok ? "text-pos" : "text-warn"}`}>
              {c.ok ? <I.check /> : <I.alert />}
              {c.label}
            </span>
          ))}
        </p>
      ) : null}
      {editing ? (
        <div className="flex flex-col gap-5 border-t border-rule-faint px-6 py-5">
          <Field label="Title (H1)" id="ol-h1" count={v.h1.length} lo={30} hi={60}>
            <input id="ol-h1" aria-label="Title (H1)" value={v.h1} disabled={disabled} onChange={(e) => setV({ ...v, h1: e.target.value })} onBlur={() => done("h1", "h1", brief.h1)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} className="aw-input" />
          </Field>
          <Field label="URL" id="ol-slug">
            <span className="flex min-w-0 items-stretch">
              {host ? <span className="flex shrink-0 items-center rounded-l-aw bg-[var(--soft)] px-2.5 text-ui text-muted">{host}/</span> : null}
              <input
                id="ol-slug"
                value={v.slug}
                disabled={disabled}
                spellCheck={false}
                onChange={(e) => setV({ ...v, slug: e.target.value.toLowerCase().replace(/[^a-z0-9/-]+/g, "-").replace(/-{2,}/g, "-") })}
                onBlur={() => done("slug", "slug", brief.slug)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className={`aw-input min-w-0 flex-1 ${host ? "rounded-l-none" : ""}`}
              />
            </span>
          </Field>
          <Field label="Meta description" id="ol-meta" count={v.meta.length} lo={120} hi={155}>
            <textarea id="ol-meta" aria-label="Meta description" value={v.meta} rows={2} disabled={disabled} onChange={(e) => setV({ ...v, meta: e.target.value.replace(/\n/g, " ") })} onBlur={() => done("meta", "metaDescription", brief.metaDescription)} className="aw-input min-h-20 py-2" />
          </Field>
        </div>
      ) : null}
    </section>
  );
}

function Field({ label, id, count, lo, hi, children }: { label: string; id: string; count?: number; lo?: number; hi?: number; children: React.ReactNode }) {
  let note = "";
  let tone = "text-pos";
  if (count !== undefined && hi) {
    if (count === 0) [note, tone] = ["Required", "text-neg"];
    else if (lo && count < lo) [note, tone] = ["A bit short", "text-warn"];
    else if (count > hi) [note, tone] = ["Google may cut this off", "text-neg"];
  }
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-ui text-muted">
          {label}
        </label>
        {count !== undefined && hi ? (
          <span className={`aw-num text-note whitespace-nowrap ${tone}`}>
            {note ? `${note} · ` : ""}
            {count} / {hi}
          </span>
        ) : null}
      </span>
      {children}
    </div>
  );
}

/** Saves a visual's new wording, or removes it when there's no edit. */
type OnVisual = (v: VisualChip, edit?: Patch) => void;

/** A part's heading inside an open section: as big as the text under it, and bolder. */
const Label = ({ children }: { children: React.ReactNode }) => <h3 className="text-read leading-snug font-semibold text-ink">{children}</h3>;

/** An open section: goal, the searches it answers, its H3s, what it covers and its visuals. */
function SectionDetail({
  card,
  searches,
  h3s,
  visuals,
  disabled,
  fixed,
  onSave,
  onVisual,
  onH3s,
  onRemove,
}: {
  card: SectionCard;
  searches: Searched[];
  h3s: string[];
  visuals: VisualChip[];
  disabled: boolean;
  fixed: boolean;
  onSave: (patch: Patch) => void;
  onVisual: OnVisual;
  onH3s?: (h3: string[]) => void;
  onRemove?: () => void;
}) {
  const block = (label: string, body: React.ReactNode) => (
    <div className="flex flex-col gap-2.5">
      <Label>{label}</Label>
      {body}
    </div>
  );
  return (
    <div className="flex flex-col gap-7 pt-2 pr-2 pb-7 pl-11">
      {card.job ? <p className="text-read leading-relaxed text-muted">{card.job}</p> : null}

      {searches.length
        ? block(
            "Searches",
            <span className="flex flex-wrap gap-2">
              {searches.map((q) => (
                <span key={q.keyword} className="aw-tag gap-2">
                  {q.keyword}
                  {q.volume ? <span className="aw-num text-muted">{q.volume.toLocaleString("en-US")}</span> : null}
                </span>
              ))}
            </span>,
          )
        : null}

      {h3s.length || onH3s ? block("Subheadings", <SubHeadings h3s={h3s} onChange={onH3s} />) : null}

      <Points points={card.points} disabled={disabled} onSave={(points) => onSave({ points })} />

      {visuals.length
        ? block(
            "Visuals",
            <div className="flex flex-col gap-3">
              {visuals.map((v) => (
                <VisualCard key={`${v.kind}:${v.id}`} visual={v} fixed={fixed} onVisual={onVisual} />
              ))}
            </div>,
          )
        : null}

      {onRemove ? (
        <Button variant="ghost" size="sm" className="self-start" onClick={onRemove}>
          Remove section
        </Button>
      ) : null}
    </div>
  );
}

const MAX_POINTS = 8;
const filled = (list: string[]) => list.map((p) => p.trim()).filter(Boolean);

/** What the section covers, as plain lines. Enter adds a line below, Backspace on an empty line removes it. Saves on leaving. */
function Points({ points, disabled, onSave }: { points: string[]; disabled: boolean; onSave: (points: string[]) => void }) {
  const [list, setList] = useState(points.length ? points : [""]);
  const [focus, setFocus] = useState<number | null>(null);
  useEffect(() => {
    if (focus === null) return;
    document.getElementById(`pt-${focus}`)?.focus();
  }, [focus]);
  // Points saved elsewhere show here, unless you're part way through typing your own.
  const now = points.join("\n");
  const [was, setWas] = useState(now);
  const [sent, setSent] = useState("");
  if (now !== was) {
    setWas(now);
    const mine = filled(list).join("\n");
    if (mine !== now && (mine === was || mine === sent)) setList(points.length ? points : [""]);
  }
  const commit = (next: string[]) => {
    const clean = filled(next);
    if (clean.join("\n") === now) return;
    setSent(clean.join("\n"));
    onSave(clean);
  };
  return (
    <div
      className="flex flex-col gap-2"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commit(list);
      }}
    >
      <Label>Key points</Label>
      <ul className="flex flex-col">
        {list.map((p, i) => (
          <li key={i} className="flex items-start gap-3">
            <span className="mt-4 h-1 w-1 shrink-0 rounded-full bg-ink" aria-hidden="true" />
            <textarea
              id={`pt-${i}`}
              value={p}
              rows={1}
              disabled={disabled}
              aria-label={`Point ${i + 1}`}
              placeholder="What this section covers"
              onFocus={() => setFocus(null)}
              onChange={(e) => setList(list.map((x, j) => (j === i ? e.target.value.replace(/\n/g, " ") : x)))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (list.length >= MAX_POINTS) return;
                  setList([...list.slice(0, i + 1), "", ...list.slice(i + 1)]);
                  setFocus(i + 1);
                } else if (e.key === "Backspace" && !p && list.length > 1) {
                  e.preventDefault();
                  setList(list.filter((_, j) => j !== i));
                  setFocus(Math.max(0, i - 1));
                }
              }}
              ref={(el) => {
                if (!el) return;
                el.style.height = "auto";
                el.style.height = `${el.scrollHeight}px`;
              }}
              onInput={(e) => {
                e.currentTarget.style.height = "auto";
                e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
              }}
              className="aw-bare w-full resize-none overflow-hidden rounded-aw-sm border-0 bg-transparent px-2 py-1.5 text-read leading-relaxed text-ink shadow-none outline-none hover:bg-paper focus:bg-paper focus-visible:outline-none"
            />
          </li>
        ))}
      </ul>
      {disabled || list.length >= MAX_POINTS ? null : (
        <button
          type="button"
          className="aw-text-link inline-flex items-center gap-1 self-start pl-4 text-ui"
          onClick={() => {
            setList([...list, ""]);
            setFocus(list.length);
          }}
        >
          <I.plus />
          Add a line
        </button>
      )}
    </div>
  );
}

/** One planned image or module: its sketch, what it is, and Edit and Remove. Edit rewords it in place. */
function VisualCard({ visual: v, fixed, onVisual }: { visual: VisualChip; fixed: boolean; onVisual: OnVisual }) {
  const image = v.kind === "image";
  const alt = image ? v.note.replace(/^Alt text:\s*/, "") : "";
  // An image's words are what it shows and its alt text; a module's are its title and what it does.
  const [editing, setEditing] = useState(false);
  const [a, setA] = useState(v.title);
  const [z, setZ] = useState(image ? alt : v.shows);
  const ids = { a: `vis-a-${v.kind}-${v.id}`, z: `vis-z-${v.kind}-${v.id}` };
  const done = () => {
    const first = a.trim();
    const second = z.trim();
    setEditing(false);
    if (!first) return;
    if (image ? first !== v.title || second !== alt : first !== v.title || second !== v.shows) onVisual(v, image ? { shows: first, alt: second } : { title: first, purpose: second });
  };
  return (
    <div className="aw-visual">
      <VisualSketch sketch={v.sketch} />
      <div className="aw-visual__body">
        <span className="aw-visual__kind">{v.kindLabel}</span>
        {editing ? (
          <div className="flex flex-col gap-3">
            <Field label={image ? "Description" : "Title"} id={ids.a}>
              <input id={ids.a} aria-label={image ? "Description" : "Title"} value={a} onChange={(e) => setA(e.target.value)} onKeyDown={(e) => e.key === "Enter" && done()} className="aw-input" autoFocus />
            </Field>
            <Field label={image ? "Alt text" : "Purpose"} id={ids.z}>
              {image ? (
                <input id={ids.z} aria-label="Alt text" value={z} onChange={(e) => setZ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && done()} className="aw-input" />
              ) : (
                <textarea id={ids.z} aria-label="Purpose" value={z} rows={2} onChange={(e) => setZ(e.target.value.replace(/\n/g, " "))} className="aw-input min-h-16 py-2" />
              )}
            </Field>
          </div>
        ) : (
          <>
            <span className="aw-visual__title">{v.title}</span>
            {v.shows ? <span className="aw-visual__shows">{v.shows}</span> : null}
            {v.note ? <span className="aw-visual__note">{v.note}</span> : null}
          </>
        )}
        {fixed ? null : (
          <span className="aw-visual__actions">
            {editing ? (
              <>
                <Button variant="secondary" size="sm" onClick={done}>
                  Save
                </Button>
                <Button
                  variant="ghost" size="sm"
                  onClick={() => {
                    setA(v.title);
                    setZ(image ? alt : v.shows);
                    setEditing(false);
                  }}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <>
                <Button variant="secondary" size="sm" aria-label={`Edit ${v.title}`} onClick={() => setEditing(true)}>
                  Edit
                </Button>
                <Button variant="ghost" size="sm" aria-label={`Remove ${v.title}`} onClick={() => onVisual(v)}>
                  Remove
                </Button>
              </>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

/** Write asks once: what the draft is built from. */
function WriteDialog({
  title,
  headings,
  sections,
  words,
  monthly,
  busy,
  onWrite,
  onClose,
}: {
  title: string;
  headings: string[];
  sections: number;
  words: number;
  monthly: number;
  busy: boolean;
  onWrite: () => void;
  onClose: () => void;
}) {
  return (
    <Wizard
      icon="pen"
      name="Draft"
      title="Write the draft?"
      sub="The writer drafts every section from this outline. You can edit the draft afterwards."
      stage={<DocPicture title={title} sections={headings} />}
      onClose={onClose}
      footer={
        <Button variant="primary" disabled={busy} onClick={onWrite}>
          {busy ? "Starting" : "Write"}
        </Button>
      }
    >
      <StatStrip
        stats={[
          { label: "Words", value: `~${words.toLocaleString("en-US")}` },
          { label: "Sections", value: String(sections) },
          { label: "Searches a month", value: monthly ? monthly.toLocaleString("en-US") : "–" },
        ]}
      />
    </Wizard>
  );
}

/** A section card's key is "h2-" and the section's index. */
const H2_KEY = "h2-";
// Runs of characters that don't belong in a file name: matches " & " in "crm & sales", rejects "crm-sales".
// https://regex101.com/?regex=%5CW%2B&testString=crm%20%26%20sales&flags=g
const NOT_FILE = /\W+/g;
const fileName = (s: string) => s.replace(NOT_FILE, "-").toLowerCase();

/** Save a file from the browser. */
function download(file: string, body: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type: "text/markdown" }));
  a.download = file;
  a.click();
  URL.revokeObjectURL(a.href);
}

const num = (x: number) => x.toLocaleString("en-US");

/** What the piece is for and how it's built: the searchers' intent, the format the top pages use, and the length. */
function Plan({ brief, words }: { brief: WriterBrief; words: number }) {
  const shape = brief.shape;
  const typical = brief.bar?.words;
  return (
    <section className="aw-props -mx-4" aria-label="Plan">
      {brief.searchIntent ? (
        <div className="aw-props__row py-2">
          <span className="aw-props__label self-start pt-0.5">Searcher intent</span>
          <span className="min-w-0 flex-1 self-start text-lead leading-relaxed text-ink">{brief.searchIntent}</span>
        </div>
      ) : null}
      {shape?.picked ? (
        <div className="aw-props__row py-2">
          <span className="aw-props__label self-start pt-0.5">Format</span>
          <span className="flex min-w-0 flex-1 self-start flex-col gap-1 text-lead text-ink">
            <span className="flex flex-wrap items-center gap-2">
              {shape.picked}
              {shape.picked === shape.usual ? <span className="aw-tag aw-tag--pos">Best match</span> : <span className="text-ui text-muted">Most top pages: {shape.usual}</span>}
            </span>
            {shape.why ? <span className="text-ui leading-relaxed text-muted">{shape.why}</span> : null}
          </span>
        </div>
      ) : null}
      <div className="aw-props__row py-2">
        <span className="aw-props__label">Length</span>
        <span className="aw-num min-w-0 flex-1 text-lead text-ink">
          About {num(words)} words
          {typical ? (
            <span className="text-muted">
              {" "}
              · Top pages run {num(typical.low)}–{num(typical.high)}
            </span>
          ) : null}
        </span>
      </div>
      {brief.reader ? (
        <div className="aw-props__row py-2">
          <span className="aw-props__label self-start pt-0.5">Reader</span>
          <span className="min-w-0 flex-1 self-start text-lead leading-relaxed text-ink">{brief.reader}</span>
        </div>
      ) : null}
    </section>
  );
}

/** The brief's title options: the one in use, and Use on the others to make it the H1. */
function Titles({ brief, disabled, onUse }: { brief: WriterBrief; disabled: boolean; onUse: (h1: string) => void }) {
  const titles = [...new Set(brief.titles.map((t) => t.trim()).filter(Boolean))];
  if (titles.length <= 1 && titles[0] === brief.h1) return null;
  return (
    <section className="flex flex-col gap-3" aria-label="Titles">
      <h2 className="aw-micro">Titles</h2>
      <ul className="flex flex-col border-y border-rule-faint">
        {titles.map((t) => (
          <li key={t} className="flex items-center justify-between gap-3 py-3 not-first:border-t not-first:border-rule-faint">
            <span className="min-w-0 text-read text-ink [overflow-wrap:anywhere]">{t}</span>
            {t === brief.h1 ? <span className="aw-tag aw-tag--pos shrink-0">In use</span> : null}
            {t !== brief.h1 && !disabled ? (
              <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onUse(t)}>
                Use
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A section's H3s, each with Remove when they can change, and Add H3. */
function SubHeadings({ h3s, onChange }: { h3s: string[]; onChange?: (h3: string[]) => void }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {h3s.map((h, i) => (
        <li key={`${i}:${h}`} className="flex items-center gap-2 text-read text-ink">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{h}</span>
          {onChange ? (
            <button type="button" className="aw-iconbtn aw-iconbtn--xs flex h-7 w-7 shrink-0 items-center justify-center text-muted" aria-label={`Remove “${h}”`} title="Remove" onClick={() => onChange(h3s.filter((_, k) => k !== i))}>
              <I.x />
            </button>
          ) : null}
        </li>
      ))}
      {onChange ? (
        <li>
          <AddLine label="Add H3" placeholder="New subheading" onAdd={(t) => onChange([...h3s, t])} />
        </li>
      ) : null}
    </ul>
  );
}

/** A link that opens one line to type a heading into. Enter or leaving adds it; Esc drops it. */
function AddLine({ label, placeholder, onAdd }: { label: string; placeholder: string; onAdd: (text: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const drop = useRef(false);
  if (text === null)
    return (
      <button type="button" className="aw-text-link inline-flex items-center gap-1.5 text-ui" onClick={() => setText("")}>
        <I.plus />
        {label}
      </button>
    );
  return (
    <input
      autoFocus
      aria-label={label}
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const t = text.trim();
        setText(null);
        if (t && !drop.current) onAdd(t);
        drop.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.stopPropagation();
          drop.current = true;
          e.currentTarget.blur();
        }
      }}
      className="aw-input h-9 w-full max-w-md text-lead"
    />
  );
}

/** A heading this close to a question asks the same thing. */
const SAME_QUESTION = 0.6;

/** Which of the brief's terms and the searchers' questions the outline holds, with Add as H2 for a missed question. */
function Coverage({ brief, cards, onAdd }: { brief: WriterBrief; cards: SectionCard[]; onAdd?: (h2: string) => void }) {
  const parts: DocSection[] = brief.outline.flatMap((o) => [{ heading: o.h2, text: o.points.join(" ") }, ...o.h3.map((h) => ({ heading: h.title, text: h.points.join(" ") }))]);
  const text = [brief.h1, ...parts.map((x) => `${x.heading}. ${x.text}`), ...cards.flatMap((c) => c.points)].join(". ");
  const terms = (brief.bar?.terms.length ? brief.bar.terms.map((t) => t.term) : brief.entities).map((t) => ({ t, ok: countTerm(text, t) > 0 }));
  const faqs = brief.faqs.map((f) => f.question);
  const asked = [...new Set(brief.research.questions.map((q) => q.trim()).filter(Boolean))];
  const questions = asked.map((q) => ({ q, ok: answered(q, parts) || faqs.some((f) => relevance(q, f) >= SAME_QUESTION) }));
  if (!terms.length && !questions.length) return null;
  const missingTerms = terms.filter((x) => !x.ok);
  const missingQs = questions.filter((x) => !x.ok);
  return (
    <section className="flex flex-col gap-3" aria-label="Coverage">
      <h2 className="aw-micro">Coverage</h2>
      <div className="flex flex-col">
        {terms.length ? (
          <div className="flex flex-col gap-2.5 pb-4">
            <p className="text-lead text-ink">
              <span className="aw-num font-semibold">
                {terms.length - missingTerms.length} of {terms.length}
              </span>{" "}
              terms in the outline
            </p>
            {missingTerms.length ? (
              <span className="flex flex-wrap gap-2">
                {missingTerms.map((x) => (
                  <span key={x.t} className="aw-tag">
                    {x.t}
                  </span>
                ))}
              </span>
            ) : null}
          </div>
        ) : null}
        {questions.length ? (
          <div className="flex flex-col gap-2.5 border-t border-rule-faint py-4 first:border-t-0">
            <p className="text-lead text-ink">
              <span className="aw-num font-semibold">
                {questions.length - missingQs.length} of {questions.length}
              </span>{" "}
              searcher questions answered
            </p>
            {missingQs.length ? (
              <ul className="flex flex-col">
                {missingQs.map((x) => (
                  <li key={x.q} className="flex items-center justify-between gap-3 py-2 not-first:border-t not-first:border-rule-faint">
                    <span className="min-w-0 text-lead text-muted [overflow-wrap:anywhere]">{x.q}</span>
                    {onAdd ? (
                      <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onAdd(x.q)}>
                        Add as H2
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
