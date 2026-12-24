"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Site } from "@/lib/db";
import { ago } from "@/lib/docCollab";
import { errorText } from "@/lib/errors";
import type { RunAuth } from "@/lib/runner";
import { useStash } from "@/lib/stash";
import { writeState, type WriteState } from "@/lib/writeFlow";
import { docsForItems, listTopics, type DocLite, type Topic } from "@/lib/writerLibrary";
import { Dropdown } from "../Pickers";
import { Button, Card, ErrorNote, Input, Tag, type TagTone } from "../ui";
import { AddContent } from "./AddContent";
import { NewDraft } from "./NewDraft";
import { usePoll, type LibraryOpen } from "./parts";
import { useWriteActions } from "./WriteButton";

// Drafts (docs/drafts-plan.md): every article for the brand's site, from keyword to live page, in one table. Zippie
// writes each one from start to finish: research, outline and draft run on their own, and a job that fails tries
// again later by itself. So a piece is Planned, Writing, Ready or Published, and the only buttons are Write for a
// planned piece and Publish for a ready one.

export type DraftStatus = "planned" | "writing" | "ready" | "published";
type Filter = "all" | DraftStatus;
type Row = { topic: Topic; doc: DocLite | null; state: WriteState; status: DraftStatus; failed: boolean };

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "planned", label: "Planned" },
  { id: "writing", label: "Writing" },
  { id: "ready", label: "Ready" },
  { id: "published", label: "Published" },
];
const LABEL: Record<DraftStatus, string> = { planned: "Planned", writing: "Writing", ready: "Ready", published: "Published" };
const TONE: Record<DraftStatus, TagTone> = { planned: "muted", writing: "neutral", ready: "brand", published: "pos" };
// A live post and a written outline with no draft yet (an older outline, or one Zippie was asked to stop at) are
// grouped with what the person sees: Published, and Planned with Write.
const statusOf = (s: WriteState): DraftStatus => (s.kind === "view" ? "published" : s.kind === "publish" ? "ready" : s.kind === "busy" || s.kind === "retry" ? "writing" : "planned");
const n = (x: number) => x.toLocaleString("en-US");

/** Where a piece stands, in a few words under its status. */
function noteOf(r: Row): string {
  const s = r.state;
  if (s.kind === "busy") return s.label === "Writing" ? "" : s.label;
  if (s.kind === "retry") return s.error;
  if (s.kind === "view") return "Live";
  if (r.status === "planned" && r.topic.due_date) return `Due ${new Date(`${r.topic.due_date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  return "";
}

export function DraftsList({ sb, auth, site, brandId, canEdit, onOpen, tabs }: { sb: SupabaseClient; auth: RunAuth; site: Site; brandId: string; canEdit: boolean; onOpen: (open: LibraryOpen) => void; tabs?: React.ReactNode }) {
  const [topics, setTopics] = useStash<Topic[] | null>(`library:${brandId}:topics`, null);
  const [docs, setDocs] = useState<Map<string, DocLite>>(new Map());
  const [filter, setFilter] = useStash<Filter>(`library:${brandId}:filter`, "all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const t = await listTopics(sb, site.id);
      setTopics(t);
      setDocs(await docsForItems(sb, t.map((x) => x.id)));
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }, [sb, site.id, setTopics]);
  useEffect(() => {
    // Loading the list once the site is known is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const rows: Row[] = useMemo(
    () =>
      (topics ?? []).map((topic) => {
        const doc = docs.get(topic.id) ?? null;
        const state = writeState({ item: { status: topic.status, url: topic.url }, brief: topic.brief, draft: topic.draft, docId: doc?.id ?? null });
        return { topic, doc, state, status: statusOf(state), failed: state.kind === "retry" };
      }),
    [topics, docs],
  );
  usePoll(rows.some((r) => r.state.kind === "busy"), 5000, () => void load());

  const actions = useWriteActions({ sb, auth, brandId, siteId: site.id, canEdit, onChanged: () => void load() });
  const open = (r: Row) => {
    if (r.topic.brief) onOpen({ kind: "piece", id: r.topic.brief.id });
    else if (r.doc) onOpen({ kind: "doc", id: r.doc.id });
  };

  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, f.id === "all" ? rows.length : rows.filter((r) => r.status === f.id).length])) as Record<Filter, number>;
  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => (filter === "all" || r.status === filter) && (!q || `${r.topic.keyword} ${r.doc?.title ?? ""} ${r.topic.brief?.title ?? ""}`.toLowerCase().includes(q)));
  const writing = counts.writing - rows.filter((r) => r.failed).length;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="aw-h2">Content plan</h1>
          <p className="aw-small">Zippie writes every article for {site.domain}. Each one arrives ready to publish.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <Input type="search" aria-label="Search drafts" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className="w-full sm:w-56" />
          <AddContent auth={auth} brandId={brandId} canEdit={canEdit} onAdded={(id) => (id ? onOpen({ kind: "doc", id }) : void load())} />
          <NewDraft auth={auth} siteId={site.id} canEdit={canEdit} primary onStarted={(id) => onOpen({ kind: "piece", id })} />
        </div>
      </header>
      {tabs}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Dropdown
          label="Status"
          className="aw-dropdown--bar"
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((f) => ({
            id: f.id,
            label: `${f.id === "all" ? "All drafts" : f.label} ${counts[f.id]}`,
          }))}
        />
        {writing > 0 ? (
          <span className="flex items-center gap-2 text-note text-muted" role="status">
            <span className="aw-spin" aria-hidden="true" />
            Writing {writing} {writing === 1 ? "article" : "articles"}
          </span>
        ) : null}
      </div>

      {error ? <ErrorNote error={error} onRetry={() => void load()} /> : null}
      {actions.error ? <ErrorNote error={actions.error} onClose={() => actions.setError("")} /> : null}

      <Card>
        {shown.length ? (
          <div className="overflow-x-auto">
            <table className="aw-table min-w-[640px]">
              <thead>
                <tr>
                  <th scope="col" className="w-[46%]">
                    Article
                  </th>
                  <th scope="col" className="w-[22%]">
                    Status
                  </th>
                  <th scope="col" className="w-[10%] text-right">
                    Words
                  </th>
                  <th scope="col" className="w-[12%]">
                    Updated
                  </th>
                  <th scope="col" className="w-[10%]">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const title = r.doc?.title || r.topic.brief?.title || r.topic.keyword;
                  const canOpen = Boolean(r.topic.brief || r.doc);
                  const words = r.doc?.words ?? r.topic.draft?.words ?? 0;
                  const updated = r.doc?.updated_at ?? r.topic.draft?.updated_at ?? r.topic.brief?.updated_at ?? r.topic.added;
                  const note = noteOf(r);
                  const action = !canEdit ? null : r.status === "planned" ? "Write" : r.status === "ready" ? "Publish" : r.failed ? "Try again" : null;
                  return (
                    <tr key={r.topic.id} className={canOpen ? "cursor-pointer" : ""} onClick={canOpen ? () => open(r) : undefined}>
                      <td>
                        <div className="flex min-w-0 flex-col gap-0.5">
                          {canOpen ? (
                            <button
                              type="button"
                              className="truncate text-left font-medium text-ink hover:text-brand"
                              onClick={(e) => {
                                e.stopPropagation();
                                open(r);
                              }}
                            >
                              {title}
                            </button>
                          ) : (
                            <span className="truncate font-medium text-ink">{title}</span>
                          )}
                          {title !== r.topic.keyword ? <span className="aw-micro truncate">{r.topic.keyword}</span> : null}
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-col items-start gap-1">
                          <Tag tone={r.failed ? "neg" : TONE[r.status]}>
                            {r.status === "writing" && !r.failed ? <span className="aw-spin" aria-hidden="true" /> : null}
                            {r.failed ? "Failed" : LABEL[r.status]}
                          </Tag>
                          {note ? (
                            <span className="aw-micro line-clamp-1" title={note}>
                              {note}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="aw-num text-right">{words ? n(words) : "–"}</td>
                      <td className="whitespace-nowrap text-muted">{updated ? ago(updated) : "–"}</td>
                      <td className="text-right">
                        {action ? (
                          <Button
                            size="sm"
                            disabled={actions.busy.has(r.topic.id)}
                            onClick={(e) => {
                              e.stopPropagation();
                              void actions.act({ id: r.topic.id, keyword: r.topic.keyword }, r.state.kind === "review" ? { kind: "draft", briefId: r.state.briefId } : r.state);
                            }}
                          >
                            {actions.busy.has(r.topic.id) ? "Starting" : action}
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1 px-6 py-12 text-center">
            <p className="aw-h4">No articles here</p>
            <p className="aw-small">{q ? "Try other words." : "Pick another status, or start a new draft."}</p>
          </div>
        )}
      </Card>
      {actions.overlays}
    </div>
  );
}
