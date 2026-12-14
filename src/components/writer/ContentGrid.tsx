"use client";

import { track } from "@/lib/analytics";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { contentPairs, docToText, docWords, notesFor, pairCount, partNodes, partOfPair, replacePart, type CellSummary, type Pair } from "@/lib/articleGrid";
import type { PmNode } from "@/lib/docHtml";
import { updateCalendarItem, type Site } from "@/lib/db";
import { saveVersion } from "@/lib/docCollab";
import { KEPT_LABEL, saveSectionInto } from "@/lib/docSaver";
import { getGridDoc, listGrid, saveGridDoc, saveGridMeta, startDoc, type GridRow } from "@/lib/gridData";
import { statusChoice, statusPatch } from "@/lib/library";
import { nextMonday } from "@/lib/research";
import type { RunAuth } from "@/lib/runner";
import { useStash } from "@/lib/stash";
import { Pop, SelectPop } from "../Pickers";
import { post, STATUS_PICK } from "../research/shared";
import { libraryGroup, writeState, type WriteState } from "@/lib/writeFlow";
import { ErrorNote, Seg, Thinking } from "../ui";
import { SourceTag, usePoll, type LibraryOpen } from "./parts";
import { ConnectWizard } from "../ConnectWizard";
import { AddContent } from "./AddContent";
import { NewDraft } from "./NewDraft";
import { GenerateDialog } from "./GenerateDialog";
import { SectionPanel } from "./SectionPanel";
import { useWriteActions, WriteButton } from "./WriteButton";
import { errorText } from "@/lib/errors";

// The Library as a grid (docs/content-grid.md): one row per article.
// Metadata: Status (the same Content status as the Keyword Deep Dive), Meta title, Meta description, Slug.
// Write (docs/agentic-writing.md): the same button as the Editorial Calendar, after the keyword. A filter at the top
// shows all pieces, outlines, drafts or published posts.
// Content: H1 and Section 1, H2 and Section 2, as many as the longest article needs plus one spare, and more with +. Write drafts researches,
// outlines and writes each article (docs/drafts-plan.md); there's no brief to review. Each section opens in the side
// panel to edit or write again, and Full view opens the whole article, with Publish.

const W = { check: 36, keyword: 220, write: 200, status: 190, title: 220, description: 280, slug: 170, heading: 200, section: 260, add: 44 };
const ADDED = (siteId: string) => `arrowsterr.grid.pairs.${siteId}`;
const STEP: Record<string, string> = { research: "Researching", writing: "Outlining", sections: "Writing", check: "Checking", modules: "Building modules", save: "Saving" };
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

type Filter = "all" | "outlines" | "drafts" | "published";
const stateOf = (r: GridRow): WriteState => writeState({ item: { status: r.topic.status, url: r.topic.url }, brief: r.topic.brief, draft: r.topic.draft, docId: r.doc?.id ?? null });

// A draft the visual agent is still working on counts too: its Write cell says Adding visuals until it's done.
const making = (r: GridRow) => r.topic.brief?.status === "generating" || r.topic.draft?.status === "generating" || r.topic.draft?.visuals === "running";

/** What the writer is doing on a row right now, if anything, or why it stopped. */
function jobOf(r: GridRow): { label: string; tone: string; error?: string } | null {
  const { brief, draft } = r.topic;
  if (draft?.status === "generating") return { label: STEP[draft.step] ?? "Writing", tone: "tw-tag--orange" };
  if (brief?.status === "generating") return { label: STEP[brief.step] ?? "Outlining", tone: "tw-tag--orange" };
  if (draft?.status === "failed") return { label: "Failed", tone: "tw-tag--red", error: draft.error ?? undefined };
  if (brief?.status === "failed" || (brief?.error && !r.doc)) return { label: "Failed", tone: "tw-tag--red", error: brief.error ?? undefined };
  return null;
}

export function ContentGrid({ sb, auth, site, brandId, canEdit, onOpen }: { sb: SupabaseClient; auth: RunAuth; site: Site; brandId: string; canEdit: boolean; onOpen: (open: LibraryOpen) => void }) {
  // A saved copy from an older grid can have another shape, so only a list counts.
  const [saved, setRows] = useStash<GridRow[] | null>(`library:${site.id}:rows`, null);
  const rows = Array.isArray(saved) ? saved : null;
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<{ itemId: string; key: "metaTitle" | "description" | "slug"; anchor: DOMRect } | null>(null);
  const [statusPick, setStatusPick] = useState<{ itemId: string; anchor: DOMRect } | null>(null);
  const [menu, setMenu] = useState<{ itemId: string; anchor: DOMRect } | null>(null);
  const [panel, setPanel] = useState<{ itemId: string; pair: number } | null>(null);
  const [starting, setStarting] = useState("");
  const [gen, setGen] = useState<{ itemId: string; only: number | null; reopen: boolean } | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [synced, setSynced] = useState<Record<string, { s: "syncing" | "done"; url?: string | null }>>({});
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useStash<Filter>(`library:${site.id}:filter`, "all");
  const [added, setAdded] = useState(() => {
    try {
      return Number(localStorage.getItem(ADDED(site.id))) || 0;
    } catch {
      return 0;
    }
  });
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  });

  const load = useCallback(async () => {
    try {
      setRows(await listGrid(sb, site.id));
      setError("");
    } catch (e) {
      setError(errorText(e));
      setRows((r) => (Array.isArray(r) ? r : []));
    }
  }, [sb, site.id, setRows]);
  useEffect(() => {
    // Loading the grid once the site is known is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);
  usePoll(Boolean(rows?.some(making)), 5000, load);
  const actions = useWriteActions({ sb, auth, brandId, siteId: site.id, canEdit, onChanged: () => void load(), onReview: (id) => onOpen({ kind: "piece", id }) });

  const list = useMemo(() => (rows ?? []).filter((r) => filter === "all" || libraryGroup(stateOf(r)) === filter), [rows, filter]);
  const pairs = useMemo(() => new Map(list.map((r) => [r.topic.id, contentPairs(r.doc, r.plan)])), [list]);
  const count = pairCount(Math.max(0, ...[...pairs.values()].map((p) => p.length)), added);

  const rowOf = (id: string) => rowsRef.current?.find((r) => r.topic.id === id) ?? null;
  // The ref moves at once too, so a save right after (a section generated into a doc just made) sees the change.
  const patchRow = (id: string, fn: (r: GridRow) => GridRow) => {
    if (rowsRef.current) rowsRef.current = rowsRef.current.map((r) => (r.topic.id === id ? fn(r) : r));
    setRows((rs) => (Array.isArray(rs) ? rs.map((r) => (r.topic.id === id ? fn(r) : r)) : rs));
  };
  const run = (p: Promise<unknown>) => p.catch((e) => setError(errorText(e)));

  function addPair() {
    const next = added + 1;
    setAdded(next);
    try {
      localStorage.setItem(ADDED(site.id), String(next));
    } catch {
      // The extra columns stay for this visit.
    }
  }

  async function setStatus(r: GridRow, choice: string) {
    const patch = statusPatch(choice, r.topic.due_date, isoDay(nextMonday()));
    patchRow(r.topic.id, (x) => ({ ...x, topic: { ...x.topic, ...patch } }));
    await updateCalendarItem(sb, r.topic.id, patch);
  }

  async function saveMeta(itemId: string, key: "metaTitle" | "description" | "slug", value: string) {
    const r = rowOf(itemId);
    if (!r?.doc) return;
    const meta = { ...r.doc.meta, [key]: key === "slug" ? value.toLowerCase().replace(/[^a-z0-9/-]+/g, "-").replace(/^-+|-+$/g, "") : value };
    patchRow(itemId, (x) => (x.doc ? { ...x, doc: { ...x.doc, meta } } : x));
    await saveGridMeta(sb, r.doc.id, meta);
  }

  async function generate(ids: string[]) {
    setError("");
    setBusy((b) => new Set([...b, ...ids]));
    try {
      const out = await post<{ results: { itemId: string; ok: boolean; error?: string }[] }>(auth, "/api/agentic-writer/grid", { action: "generate", itemIds: ids });
      const failed = out.results.filter((x) => !x.ok);
      track("drafts_started", { rows: ids.length, failed: failed.length });
      if (failed.length) setError(failed.map((f) => `${rowOf(f.itemId)?.topic.keyword ?? "A row"}: ${errorText(f.error)}`).join(" "));
      setSelected(new Set());
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy((b) => new Set([...b].filter((x) => !ids.includes(x))));
    }
  }
  /** Sync the article to the brand's site: the same post each time, kept a draft unless it's live there. */
  async function syncRow(r: GridRow) {
    if (!r.doc) return;
    setError("");
    setSynced((x) => ({ ...x, [r.topic.id]: { s: "syncing" } }));
    try {
      const out = await post<{ published: { url: string | null } }>(auth, "/api/cms", { action: "push", docId: r.doc.id });
      setSynced((x) => ({ ...x, [r.topic.id]: { s: "done", url: out.published.url } }));
      track("article_synced", { from: "grid" });
    } catch (e) {
      const message = errorText(e);
      setSynced((x) => {
        const n = { ...x };
        delete n[r.topic.id];
        return n;
      });
      if (/connect a publishing site/i.test(message)) setConnecting(true);
      else setError(`${r.topic.keyword}: ${message}`);
    }
  }

  const fullView = (r: GridRow) => (r.doc ? onOpen({ kind: "doc", id: r.doc.id }) : undefined);

  /** The article's doc: the one there, or a new one from the outline, which moves the piece to Writing. */
  async function ensureDoc(itemId: string) {
    const r = rowOf(itemId);
    if (!r) throw new Error("This row is gone. Reload Drafts.");
    if (r.doc) return r.doc;
    if (!r.plan) throw new Error("Write the draft first.");
    const doc = await startDoc(sb, { workspaceId: auth.workspaceId, siteId: site.id, itemId, plan: r.plan });
    track("writing_started", { sections: r.plan.outline.length });
    patchRow(itemId, (x) => ({ ...x, doc }));
    if (["idea", "planned", "brief"].includes(statusChoice(r.topic))) await setStatus(r, "writing");
    return doc;
  }

  /** Open a section in the side panel, making the doc from the outline the first time. */
  async function write(r: GridRow, pair: number) {
    if (r.doc) return setPanel({ itemId: r.topic.id, pair });
    if (!r.plan || !canEdit) return;
    setStarting(r.topic.id);
    try {
      await ensureDoc(r.topic.id);
      setPanel({ itemId: r.topic.id, pair });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStarting("");
    }
  }

  /**
   * Save one section into the latest copy of its doc, never over someone else's newer copy (docSaver.ts). base is the
   * section as the panel's copy began: when the article's own section changed since (visuals went in), nothing is
   * written. Either way the section comes back as the article now holds it. Generate leaves base out.
   */
  async function saveSection(itemId: string, pair: number, nodes: PmNode[], base?: PmNode[]): Promise<{ saved: boolean; nodes: PmNode[] }> {
    const r = rowOf(itemId);
    if (!r?.doc) return { saved: true, nodes };
    const id = r.doc.id;
    const out = await saveSectionInto({ load: () => getGridDoc(sb, id), saveIf: (content, since) => saveGridDoc(sb, id, content, since) }, r.doc, partOfPair(pair), nodes, base);
    // Only the text: a meta edit made while this saved stays.
    const { content, words, updated_at } = out.doc;
    patchRow(itemId, (x) => (x.doc ? { ...x, doc: { ...x.doc, content, words, updated_at } } : x));
    return { saved: out.saved, nodes: out.nodes };
  }

  /** Keep a section's text in History, in the article as it is now, when the article's own section took its place. */
  async function keepSection(itemId: string, pair: number, nodes: PmNode[]) {
    const d = rowOf(itemId)?.doc;
    if (!d) return;
    const content = replacePart(d.content, partOfPair(pair), nodes);
    await saveVersion(sb, { workspaceId: auth.workspaceId, docId: d.id, title: d.title, content: content as Record<string, unknown>, words: docWords(content), label: KEPT_LABEL, me: null });
  }

  if (!rows) return <Thinking text="Opening Drafts..." />;

  const metaCols = [
    { key: "status", name: "Status", width: W.status },
    { key: "metaTitle", name: "Meta title", width: W.title },
    { key: "description", name: "Meta description", width: W.description },
    { key: "slug", name: "Slug", width: W.slug },
  ] as const;
  const contentCols = Array.from({ length: count }, (_, i) => [
    { key: `h${i}`, name: `H${i + 1}`, width: W.heading, pair: i, heading: true },
    { key: `s${i}`, name: `Section ${i + 1}`, width: W.section, pair: i, heading: false },
  ]).flat();
  const width = W.check + W.keyword + W.write + metaCols.reduce((n, c) => n + c.width, 0) + contentCols.reduce((n, c) => n + c.width, 0) + W.add;
  const allOn = list.length > 0 && list.every((r) => selected.has(r.topic.id));
  const picked = [...selected];
  const editRow = edit ? rows.find((r) => r.topic.id === edit.itemId) : null;
  const panelRow = panel ? rows.find((r) => r.topic.id === panel.itemId) : null;
  const panelPairs = panel ? (pairs.get(panel.itemId) ?? []) : [];
  const panelPair = panel ? panelPairs[panel.pair] : undefined;
  const genRow = gen ? rows.find((r) => r.topic.id === gen.itemId) : null;

  const head = "sticky z-20 border-r border-b border-rule bg-[var(--bg-secondary)] px-2 text-left font-medium text-muted";
  const cell = "border-r border-b border-rule bg-white px-2 py-1.5 align-top group-hover:bg-[var(--bg-secondary)]";
  const muted = (t: string) => (t ? <span className="text-muted wrap-break-word">{t}</span> : <span className="text-faint">–</span>);

  function metaCell(r: GridRow, key: "status" | "metaTitle" | "description" | "slug") {
    if (key === "status") {
      const job = jobOf(r);
      const st = STATUS_PICK.find((x) => x.id === statusChoice(r.topic)) ?? STATUS_PICK[0];
      const face = <span className={`aw-status ${st.tone}`}>{st.label}</span>;
      return (
        <span className="flex flex-wrap items-center gap-1.5">
          {canEdit ? (
            <button type="button" className="aw-status-pick" aria-haspopup="listbox" aria-label={`Content status: ${st.label}`} onClick={(e) => setStatusPick({ itemId: r.topic.id, anchor: e.currentTarget.getBoundingClientRect() })}>
              {face}
              <svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor" aria-hidden="true">
                <path d="M6 9h12l-6 7z" />
              </svg>
            </button>
          ) : (
            face
          )}
          {job && job.label !== "Failed" && job.label !== st.label ? (
            <span className="flex items-center gap-1 text-[12px] text-muted" role="status">
              <span className="aw-spin" aria-hidden="true" />
              {job.label}
            </span>
          ) : null}
          {job?.label === "Failed" ? (
            <span className={`tw-tag ${job.tone}`} title={job.error ? errorText(job.error) : undefined}>
              Failed
            </span>
          ) : null}
        </span>
      );
    }
    const value = r.doc ? String(r.doc.meta[key] ?? "") : "";
    const fallback = key === "metaTitle" ? (r.plan?.title ?? "") : key === "description" ? (r.plan?.description ?? "") : (r.plan?.slug ?? "");
    const face = value ? <span className="text-ink wrap-break-word">{value}</span> : muted(fallback);
    return canEdit && r.doc ? (
      <button type="button" className="flex h-full w-full items-start text-left" onClick={(e) => setEdit({ itemId: r.topic.id, key, anchor: e.currentTarget.getBoundingClientRect() })}>
        {face}
      </button>
    ) : (
      face
    );
  }

  function contentCell(r: GridRow, c: (typeof contentCols)[number]) {
    const p: Pair | undefined = pairs.get(r.topic.id)?.[c.pair];
    if (!p) return muted("");
    if (c.heading)
      return r.doc ? (
        <button type="button" className="text-left font-medium text-ink wrap-break-word" onClick={() => setPanel({ itemId: r.topic.id, pair: c.pair })}>
          {p.heading || "–"}
        </button>
      ) : (
        <span className="text-muted wrap-break-word">{p.heading || "–"}</span>
      );
    // A section with words opens as it is; an empty one (or one with no doc yet) offers Write.
    if (p.body && (p.body.words || p.body.has.length)) return <Section body={p.body} onOpen={() => setPanel({ itemId: r.topic.id, pair: c.pair })} />;
    return canEdit && (r.doc || r.plan) ? (
      <button type="button" className="aw-text-link text-[12px]" disabled={starting === r.topic.id} onClick={() => void write(r, c.pair)}>
        {starting === r.topic.id ? "Opening..." : "Write"}
      </button>
    ) : (
      muted("")
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="aw-h2">Drafts</h1>
        <span className="mr-auto pl-2">
          <Seg
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { id: "all", label: "All" },
              { id: "outlines", label: "In progress" },
              { id: "drafts", label: "Ready" },
              { id: "published", label: "Published" },
            ]}
          />
        </span>
        <NewDraft auth={auth} siteId={site.id} canEdit={canEdit} onStarted={(id) => onOpen({ kind: "piece", id })} />
        <AddContent auth={auth} brandId={brandId} siteId={site.id} canEdit={canEdit} onAdded={(id) => (id ? onOpen({ kind: "doc", id }) : void load())} />
        {canEdit && picked.length ? (
          <>
            <span className="text-[13px] font-medium text-ink">{picked.length} selected</span>
            <button type="button" className="aw-btn aw-btn--primary aw-btn--sm" disabled={picked.every((id) => busy.has(id))} onClick={() => void generate(picked)}>
              Write {picked.length === 1 ? "draft" : `${picked.length} drafts`}
            </button>
          </>
        ) : null}
      </div>
      {error ? <ErrorNote error={error} /> : null}
      {actions.error ? <ErrorNote error={actions.error} /> : null}

      {/* Phones get one card per piece: the grid is too wide for a small screen. */}
      <ul className="flex flex-col gap-2 md:hidden">
        {list.map((r) => (
          <li key={r.topic.id} className="flex flex-col gap-2 rounded-aw-lg border border-rule bg-white p-3">
            <div className="flex items-start gap-2">
              <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                {r.doc ? (
                  <button type="button" className="w-full text-left text-[14px] font-medium text-ink wrap-break-word" onClick={() => fullView(r)}>
                    {r.topic.keyword}
                  </button>
                ) : (
                  <span className="w-full text-[14px] font-medium text-ink wrap-break-word">{r.topic.keyword}</span>
                )}
                <SourceTag source={r.doc?.source} url={r.doc?.source_url} />
              </div>
              {canEdit && (r.plan || r.doc) ? (
                <button type="button" className="aw-iconbtn shrink-0" title="More" aria-label={`More for ${r.topic.keyword}`} aria-haspopup="menu" onClick={(e) => setMenu({ itemId: r.topic.id, anchor: e.currentTarget.getBoundingClientRect() })}>
                  <svg className="aw-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="5" cy="12" r="1" />
                    <circle cx="12" cy="12" r="1" />
                    <circle cx="19" cy="12" r="1" />
                  </svg>
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {metaCell(r, "status")}
              <WriteButton state={stateOf(r)} busy={actions.busy.has(r.topic.id)} canEdit={canEdit} onAct={() => void actions.act(r.topic, stateOf(r))} onOpen={() => actions.open(r.topic, stateOf(r))} />
            </div>
          </li>
        ))}
      </ul>

      <div className="aw-frame hidden overflow-auto md:block" style={{ maxHeight: "calc(100vh - 200px)" }}>
        <table className="aw-dgrid border-separate border-spacing-0 text-[13px]" style={{ tableLayout: "fixed", width }}>
          <colgroup>
            <col style={{ width: W.check }} />
            <col style={{ width: W.keyword }} />
            <col style={{ width: W.write }} />
            {metaCols.map((c) => (
              <col key={c.key} style={{ width: c.width }} />
            ))}
            {contentCols.map((c) => (
              <col key={c.key} style={{ width: c.width }} />
            ))}
            <col style={{ width: W.add }} />
          </colgroup>
          <thead>
            <tr>
              <th className={`${head} top-0 left-0 z-30 h-9 px-2`}>
                <input type="checkbox" aria-label="Select all" checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(list.map((r) => r.topic.id)))} />
              </th>
              <th className={`${head} aw-dgrid__key top-0 z-30 h-9`} style={{ left: W.check }}>
                Keyword
              </th>
              <th className={`${head} top-0 h-9`}>Write</th>
              {[...metaCols, ...contentCols].map((c) => (
                <th key={c.key} className={`${head} top-0 h-9`}>
                  {c.name}
                </th>
              ))}
              <th className={`${head} top-0 h-9 px-1`}>
                {canEdit ? (
                  <button type="button" className="aw-iconbtn" title="Add a heading and section" aria-label="Add a heading and section" onClick={addPair}>
                    <svg className="aw-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </button>
                ) : null}
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.topic.id} className="group">
                <td className={`${cell} sticky left-0 z-10`}>
                  <input
                    type="checkbox"
                    className="mt-2"
                    aria-label={`Select ${r.topic.keyword}`}
                    checked={selected.has(r.topic.id)}
                    onChange={() =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (n.has(r.topic.id)) n.delete(r.topic.id);
                        else n.add(r.topic.id);
                        return n;
                      })
                    }
                  />
                </td>
                <td className={`${cell} aw-dgrid__key sticky z-10`} style={{ left: W.check }}>
                  <div className="flex items-start gap-1">
                    <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                      {r.doc ? (
                        <button type="button" className="w-full text-left font-medium text-ink wrap-break-word hover:text-brand hover:underline" title="Open the full draft" onClick={() => fullView(r)}>
                          {r.topic.keyword}
                        </button>
                      ) : (
                        <span className="w-full font-medium text-ink wrap-break-word">{r.topic.keyword}</span>
                      )}
                      <SourceTag source={r.doc?.source} url={r.doc?.source_url} />
                      {synced[r.topic.id]?.s === "syncing" ? <span className="text-[12px] text-muted">Syncing...</span> : null}
                      {synced[r.topic.id]?.s === "done" ? (
                        synced[r.topic.id].url ? (
                          <a href={synced[r.topic.id].url!} target="_blank" rel="noopener noreferrer" className="aw-text-link text-[12px]">
                            Synced ↗
                          </a>
                        ) : (
                          <span className="text-[12px] text-muted">Synced</span>
                        )
                      ) : null}
                    </div>
                    {canEdit && (r.plan || r.doc) ? (
                      <button
                        type="button"
                        className="aw-iconbtn shrink-0"
                        title="More"
                        aria-label={`More for ${r.topic.keyword}`}
                        aria-haspopup="menu"
                        onClick={(e) => setMenu({ itemId: r.topic.id, anchor: e.currentTarget.getBoundingClientRect() })}
                      >
                        <svg className="aw-icon" viewBox="0 0 24 24" aria-hidden="true">
                          <circle cx="5" cy="12" r="1" />
                          <circle cx="12" cy="12" r="1" />
                          <circle cx="19" cy="12" r="1" />
                        </svg>
                      </button>
                    ) : null}
                  </div>
                </td>
                <td className={cell}>
                  <div className="flex items-start pt-1">
                    <WriteButton state={stateOf(r)} busy={actions.busy.has(r.topic.id)} canEdit={canEdit} onAct={() => void actions.act(r.topic, stateOf(r))} onOpen={() => actions.open(r.topic, stateOf(r))} />
                  </div>
                </td>
                {metaCols.map((c) => (
                  <td key={c.key} className={cell}>
                    <div>{metaCell(r, c.key)}</div>
                  </td>
                ))}
                {contentCols.map((c) => (
                  <td key={c.key} className={cell}>
                    <div>{contentCell(r, c)}</div>
                  </td>
                ))}
                <td className={cell} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {edit && editRow?.doc ? (
        <EditPop
          anchor={edit.anchor}
          label={metaCols.find((c) => c.key === edit.key)?.name ?? ""}
          value={String(editRow.doc.meta[edit.key] ?? "")}
          long={edit.key === "description"}
          onSave={(v) => {
            void run(saveMeta(edit.itemId, edit.key, v));
            setEdit(null);
          }}
          onClose={() => setEdit(null)}
        />
      ) : null}
      {statusPick ? (
        <SelectPop
          anchor={statusPick.anchor}
          label="Content status"
          value={statusChoice(rows.find((r) => r.topic.id === statusPick.itemId)?.topic ?? { status: "planned", due_date: null })}
          options={STATUS_PICK.map((x) => ({ id: x.id as string, label: x.label, tone: x.tone }))}
          onPick={(v) => {
            const r = rows.find((x) => x.topic.id === statusPick.itemId);
            if (r && v) void run(setStatus(r, v));
            setStatusPick(null);
          }}
          onClose={() => setStatusPick(null)}
        />
      ) : null}
      {menu ? (
        <RowMenu
          anchor={menu.anchor}
          row={rows.find((r) => r.topic.id === menu.itemId) ?? null}
          syncing={synced[menu.itemId]?.s === "syncing"}
          onFull={(r) => fullView(r)}
          onGenerate={(r) => setGen({ itemId: r.topic.id, only: null, reopen: false })}
          onSync={(r) => void syncRow(r)}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {panel && panelRow?.doc ? (
        <SectionPanel
          key={`${panel.itemId}:${panel.pair}`}
          sb={sb}
          workspaceId={auth.workspaceId}
          docId={panelRow.doc.id}
          part={partOfPair(panel.pair)}
          label={`Section ${panel.pair + 1}${panelPair?.heading ? `, ${panelPair.heading}` : ""}`}
          nodes={partNodes(panelRow.doc.content, partOfPair(panel.pair))}
          notes={notesFor(panelRow.plan, partOfPair(panel.pair), panelPair?.heading ?? "")}
          canEdit={canEdit}
          onSave={(nodes, base) => saveSection(panel.itemId, panel.pair, nodes, base)}
          onKeep={(nodes) => keepSection(panel.itemId, panel.pair, nodes)}
          onMove={(step) => setPanel({ itemId: panel.itemId, pair: panel.pair + step })}
          canBack={panel.pair > 0}
          canNext={panel.pair < panelPairs.length - 1}
          onFull={() => {
            setPanel(null);
            fullView(panelRow);
          }}
          onGenerate={
            canEdit
              ? () => {
                  setGen({ itemId: panel.itemId, only: panel.pair, reopen: true });
                  setPanel(null);
                }
              : null
          }
          onClose={() => setPanel(null)}
        />
      ) : null}
      {connecting ? <ConnectWizard auth={auth} brandId={brandId} onClose={() => setConnecting(false)} onConnected={() => {}} /> : null}
      {actions.overlays}
      {gen && genRow ? (
        <GenerateDialog
          auth={auth}
          itemId={gen.itemId}
          pairs={pairs.get(gen.itemId) ?? []}
          plan={genRow.plan}
          only={gen.only}
          current={(pair) => {
            const d = rowOf(gen.itemId)?.doc;
            if (!d) return "";
            const nodes = partNodes(d.content, partOfPair(pair));
            return docToText({ type: "doc", content: pair === 0 ? nodes : nodes.slice(1) });
          }}
          onSection={async (pair, nodes) => {
            await ensureDoc(gen.itemId);
            await saveSection(gen.itemId, pair, nodes);
          }}
          onClose={() => {
            const g = gen;
            setGen(null);
            if (g.reopen && g.only !== null) setPanel({ itemId: g.itemId, pair: g.only });
          }}
        />
      ) : null}
    </div>
  );
}

/** A section's face: the start of its text, what's inside and its words. Click to view the draft. */
function Section({ body, onOpen }: { body: CellSummary; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="flex h-full w-full flex-col items-start gap-1 text-left">
      <span className="line-clamp-2 w-full text-muted wrap-break-word">{body.preview || "–"}</span>
      <span className="mt-auto flex flex-wrap items-center gap-1">
        {body.has.map((h) => (
          <span key={h} className="tw-tag">
            {h === "html" ? "Interactive" : h[0].toUpperCase() + h.slice(1)}
          </span>
        ))}
        <span className="aw-num text-[11px] text-faint">{body.words} words</span>
      </span>
    </button>
  );
}

/** A row's other actions: Full view, Generate and Sync to CMS. */
function RowMenu({ anchor, row, syncing, onFull, onGenerate, onSync, onClose }: { anchor: DOMRect; row: GridRow | null; syncing: boolean; onFull: (r: GridRow) => void; onGenerate: (r: GridRow) => void; onSync: (r: GridRow) => void; onClose: () => void }) {
  if (!row) return null;
  const item = (label: string, run: () => void, disabled = false) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      className="flex h-8 w-full items-center rounded-aw px-2 text-left text-[13px] text-body hover:bg-surface-2 disabled:opacity-50"
      onClick={() => {
        run();
        onClose();
      }}
    >
      {label}
    </button>
  );
  return (
    <Pop anchor={anchor} onClose={onClose} width={200} label={`Actions for ${row.topic.keyword}`}>
      <div className="px-1" role="menu">
        {row.doc ? item("Full view", () => onFull(row)) : null}
        {row.plan ? item("Generate", () => onGenerate(row)) : null}
        {row.doc ? item(syncing ? "Syncing..." : "Sync to CMS", () => onSync(row), syncing) : null}
      </div>
    </Pop>
  );
}

/** Edit one metadata value in place. Enter saves; Shift+Enter makes a new line in the description. */
function EditPop({ anchor, label, value, long, onSave, onClose }: { anchor: DOMRect; label: string; value: string; long: boolean; onSave: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState(value);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !(long && e.shiftKey)) {
      e.preventDefault();
      onSave(v.trim());
    }
  };
  return (
    <Pop anchor={anchor} onClose={onClose} width={long ? 420 : 320} label={label}>
      <div className="flex flex-col gap-2 p-2">
        {long ? (
          <textarea autoFocus value={v} rows={4} onChange={(e) => setV(e.target.value)} onKeyDown={keys} aria-label={label} className="aw-input min-h-24 py-2" />
        ) : (
          <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={keys} aria-label={label} className="aw-input" />
        )}
        <div className="flex items-center justify-between">
          {label === "Slug" ? <span /> : <span className="aw-num text-[11px] text-faint">{v.length}</span>}
          <button type="button" className="aw-btn aw-btn--primary aw-btn--sm" onClick={() => onSave(v.trim())}>
            Save
          </button>
        </div>
      </div>
    </Pop>
  );
}
