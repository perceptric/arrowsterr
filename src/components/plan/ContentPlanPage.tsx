"use client";

// The Content plan (supabase/109_content_projects.sql): every piece for the brand's site as a task. One page with
// views of the same pieces (Board, Table, Timeline), the Calendar and Drafts one tab away, saved views, a side panel
// for each piece, and a page for each cluster. Zippie is a teammate here: assign a piece to Zippie and it writes it,
// then hands it back In review.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  NO_CLUSTER,
  NO_FILTER,
  STATUSES,
  ZIPPIE,
  filterCount,
  filterItems,
  isoDay,
  memberName,
  type GroupBy,
  type PlanFilter,
  type PlanItem,
  type PlanView,
} from "@/lib/contentPlan";
import { addView, listPlan, listViews, removeView, savePiece, StaleError, type PieceChange, type SavedView } from "@/lib/contentPlanDb";
import { listPlanClusters, saveCluster, type PlanCluster } from "@/lib/planClusters";
import { addCalendarItems, listMembers, type Member, type Site } from "@/lib/db";
import { errorText } from "@/lib/errors";
import type { RunAuth } from "@/lib/runner";
import { useStash } from "@/lib/stash";
import { currentSupabase } from "@/lib/supa";
import type { View } from "@/lib/view";
import { writeState, type WriteState } from "@/lib/writeFlow";
import { writerStates, type BriefLite, type DraftLite } from "@/lib/writerLibrary";
import { EmptyScreen } from "../Figure";
import { DateField, Dropdown } from "../Pickers";
import { post } from "../research/shared";
import { Button, ErrorNote, Input, Tabs, TextArea, Thinking, toast } from "../ui";
import { usePoll, useBrandSite } from "../writer/parts";
import { Avatar, PlanIcon, type People, type PlanIconName } from "./parts";
import { PiecePanel } from "./PiecePanel";
import { Board, Table, Timeline } from "./PlanViews";

export type PlanTab = PlanView | "calendar" | "library";
const TABS: { id: PlanTab; label: string; icon: PlanIconName }[] = [
  { id: "board", label: "Board", icon: "board" },
  { id: "table", label: "Table", icon: "table" },
  { id: "timeline", label: "Timeline", icon: "timeline" },
  { id: "calendar", label: "Calendar", icon: "calendar" },
  { id: "library", label: "Drafts", icon: "drafts" },
];
export const planViewKey = (brandId: string) => `plan:${brandId}:view`;
/** The address part that opens one piece: /plan?task=<Calendar item id>. */
export const TASK_PARAM = "task";
/** Sent on window with a piece's id to open it when the Content plan is already on screen. */
export const OPEN_TASK_EVENT = "arrowsterr:open-task";

const BUSY_POLL_MS = 5000;
const IDLE_POLL_MS = 30_000;
const GROUPS: { id: GroupBy; label: string }[] = [
  { id: "status", label: "Status" },
  { id: "cluster", label: "Cluster" },
  { id: "assignee", label: "Assignee" },
];

/**
 * The view tabs, shown on the Content plan and above the Calendar and Drafts pages, so the five read as one place.
 * Board, Table and Timeline open the Content plan in that view.
 */
export function PlanTabs({ brandId, value, onGo }: { brandId: string; value: PlanTab; onGo: (tab: PlanTab) => void }) {
  const [, setView] = useStash<PlanView>(planViewKey(brandId), "board");
  return (
    <Tabs
      label="Content plan views"
      value={value}
      onChange={(t) => {
        if (t !== "calendar" && t !== "library") setView(t);
        onGo(t);
      }}
      options={TABS.map((t) => ({
        id: t.id,
        label: (
          <span className="flex items-center gap-1.5">
            <PlanIcon name={t.icon} />
            {t.label}
          </span>
        ),
      }))}
    />
  );
}

type Writer = Map<string, { brief: BriefLite | null; draft: DraftLite | null }>;

export function ContentPlanPage({
  view,
  auth,
  canEdit,
  userId,
  workspaceId,
  onGo,
}: {
  view: View;
  auth: RunAuth;
  canEdit: boolean;
  userId: string;
  workspaceId: string;
  onGo: (tab: "calendar" | "library") => void;
}) {
  const [sb] = useState(() => currentSupabase());
  const brand = view.brand;
  const { site, error: siteError } = useBrandSite(sb, brand, canEdit);
  if (site === undefined) return <Thinking text="Opening the content plan" />;
  if (!site)
    return siteError ? (
      <ErrorNote error={siteError} />
    ) : (
      <EmptyScreen figure="dish" title="Add your site first">
        The plan lists the pages for the brand&apos;s website.
      </EmptyScreen>
    );
  return <Plan sb={sb} auth={auth} site={site} brandId={brand.id} canEdit={canEdit} userId={userId} workspaceId={workspaceId} onGo={onGo} />;
}

function Plan({
  sb,
  auth,
  site,
  brandId,
  canEdit,
  userId,
  workspaceId,
  onGo,
}: {
  sb: ReturnType<typeof currentSupabase>;
  auth: RunAuth;
  site: Site;
  brandId: string;
  canEdit: boolean;
  userId: string;
  workspaceId: string;
  onGo: (tab: "calendar" | "library") => void;
}) {
  const [items, setItems] = useState<PlanItem[] | null>(null);
  const [ready, setReady] = useState(true);
  const [members, setMembers] = useState<Member[]>([]);
  const [clusterRows, setClusterRows] = useState<PlanCluster[]>([]);
  const [writer, setWriter] = useState<Writer>(new Map());
  const [views, setViews] = useState<SavedView[]>([]);
  const [error, setError] = useState<unknown>(null);

  const [tab, setTab] = useStash<PlanView>(planViewKey(brandId), "board");
  const [filter, setFilter] = useStash<PlanFilter>(`plan:${brandId}:filter`, NO_FILTER);
  const [group, setGroup] = useStash<GroupBy>(`plan:${brandId}:group`, "cluster");
  // A link names one piece: /content-plan?task=<id> from an alert.
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(window.location.search).get(TASK_PARAM));
  const [clusterId, setClusterId] = useState<string | null>(null);
  const [today] = useState(() => isoDay(new Date()));

  const load = useCallback(async () => {
    try {
      const [plan, m, c, w, v] = await Promise.all([listPlan(sb, site.id), listMembers(sb, workspaceId), listPlanClusters(sb, site.id), writerStates(sb, site.id), listViews(sb, site.id)]);
      setItems(plan.items);
      setReady(plan.ready);
      setMembers(m);
      setClusterRows(c);
      setWriter(w);
      setViews(v);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [sb, site.id, workspaceId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read of the plan; state is set after it loads
    load();
  }, [load]);

  // Once the piece named in the address is open, tidy the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has(TASK_PARAM)) return;
    params.delete(TASK_PARAM);
    window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
  }, []);
  useEffect(() => {
    const openTask = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id) setOpenId(id);
    };
    window.addEventListener(OPEN_TASK_EVENT, openTask);
    return () => window.removeEventListener(OPEN_TASK_EVENT, openTask);
  }, []);

  const writeOf = useCallback(
    (i: PlanItem): WriteState => {
      const w = writer.get(i.id);
      return writeState({ item: i, brief: w?.brief ?? null, draft: w?.draft ?? null });
    },
    [writer],
  );
  const busy = useCallback(
    (id: string) => {
      const i = items?.find((x) => x.id === id);
      const s = i ? writeOf(i) : null;
      return s?.kind === "busy" ? s.label : null;
    },
    [items, writeOf],
  );
  const anyBusy = Boolean(items?.some((i) => writeOf(i).kind === "busy"));
  usePoll(true, anyBusy ? BUSY_POLL_MS : IDLE_POLL_MS, load);

  const people: People = useMemo(() => {
    const list = members.map((m) => ({ id: m.user_id, name: memberName(m.email) }));
    return { list, name: (id) => (id ? (list.find((p) => p.id === id)?.name ?? "Teammate") : "Zippie") };
  }, [members]);
  const clusters = useMemo(() => new Map(clusterRows.map((c) => [c.id, c.name])), [clusterRows]);

  const save = useCallback(
    async (item: PlanItem, change: PieceChange) => {
      setItems((list) => (list ?? []).map((i) => (i.id === item.id ? { ...i, ...change } : i)));
      try {
        const saved = await savePiece(sb, item, change);
        setItems((list) => (list ?? []).map((i) => (i.id === saved.id ? saved : i)));
      } catch (e) {
        toast(errorText(e), "error");
        if (e instanceof StaleError) load();
        else setItems((list) => (list ?? []).map((i) => (i.id === item.id ? item : i)));
      }
    },
    [sb, load],
  );

  const assign = useCallback(
    async (item: PlanItem, key: string) => {
      if (key !== ZIPPIE) return save(item, { assignee_id: key || null, assigned_zippie: false });
      await save(item, { assignee_id: null, assigned_zippie: true });
      // Nothing written yet: Zippie starts with the research and the outline, and the draft follows on its own.
      if (writeOf(item).kind !== "outline") return;
      try {
        await post(auth, "/api/agentic-writer", { action: "brief", itemId: item.id });
        toast("Zippie started writing this piece");
        load();
      } catch (e) {
        toast(errorText(e), "error");
      }
    },
    [save, writeOf, auth, load],
  );
  const approve = useCallback((item: PlanItem) => save(item, { task_status: "done", approved_at: new Date().toISOString(), approved_by: userId }), [save, userId]);
  const sendBack = useCallback(
    async (item: PlanItem, briefId: string, note: string) => {
      try {
        await post(auth, "/api/agentic-writer", { action: "draft", briefId, note, confirm: true });
        await save(item, { task_status: "doing" });
        toast("Zippie is writing it again with your note");
        load();
      } catch (e) {
        toast(errorText(e), "error");
      }
    },
    [auth, save, load],
  );
  const openDraft = useCallback(
    (item: PlanItem) => {
      // Drafts opens the piece named by ?item= in the address.
      window.history.replaceState(null, "", `${window.location.pathname}?item=${item.id}`);
      onGo("library");
    },
    [onGo],
  );

  if (error && !items) return <ErrorNote error={error} onRetry={load} />;
  if (!items) return <Thinking text="Opening the content plan" />;

  const shown = filterItems(items, filter);
  const open = openId ? items.find((i) => i.id === openId) : null;
  const cluster = clusterId ? clusterRows.find((c) => c.id === clusterId) : null;
  const viewProps = { people, clusters, busy, today, canEdit, onOpen: setOpenId, onCluster: setClusterId, onSave: save };

  return (
    <div className="flex flex-col gap-5">
      {cluster ? (
        <ClusterView
          sb={sb}
          cluster={cluster}
          items={items.filter((i) => i.cluster_id === cluster.id)}
          people={people}
          canEdit={canEdit}
          viewProps={viewProps}
          onBack={() => setClusterId(null)}
          onSaved={(c) => setClusterRows((rows) => rows.map((r) => (r.id === c.id ? c : r)))}
        />
      ) : (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="aw-h2">Content plan</h1>
              <p className="aw-small">Every piece for {site.domain}: who has it, where it stands and when it&apos;s due.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input type="search" aria-label="Search pieces" placeholder="Search" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} className="w-56" />
              {canEdit ? <NewPiece siteId={site.id} workspaceId={workspaceId} onAdded={load} /> : null}
            </div>
          </header>

          <PlanTabs brandId={brandId} value={tab} onGo={(t) => (t === "calendar" || t === "library" ? onGo(t) : setTab(t))} />

          {!ready ? <p className="aw-callout aw-callout--warn">Statuses, assignees and comments turn on after the next update. The pieces below are read only until then.</p> : null}

          <Toolbar
            filter={filter}
            onFilter={setFilter}
            people={people}
            clusterRows={clusterRows}
            group={tab === "table" ? group : null}
            onGroup={setGroup}
            views={views}
            canEdit={canEdit && ready}
            onApply={(v) => {
              const c = v.config as { view?: PlanView; group?: GroupBy; filter?: PlanFilter };
              if (c.view) setTab(c.view);
              if (c.group) setGroup(c.group);
              setFilter({ ...NO_FILTER, ...c.filter });
            }}
            onSaveView={async (name) => {
              try {
                const v = await addView(sb, { workspaceId, siteId: site.id, name, config: { view: tab, group, filter }, position: views.length });
                setViews([...views, v]);
              } catch (e) {
                toast(errorText(e), "error");
              }
            }}
            onRemoveView={async (id) => {
              try {
                await removeView(sb, id);
                setViews(views.filter((v) => v.id !== id));
              } catch (e) {
                toast(errorText(e), "error");
              }
            }}
          />

          {!items.length ? (
            <EmptyScreen figure="lockers" title="No pieces yet">
              Add a piece, or add keywords from Research.
            </EmptyScreen>
          ) : null}
          {items.length && tab === "board" ? <Board items={shown} {...viewProps} canEdit={canEdit && ready} /> : null}
          {items.length && tab === "table" ? <Table items={shown} {...viewProps} canEdit={canEdit && ready} group={group} /> : null}
          {items.length && tab === "timeline" ? <Timeline items={shown} {...viewProps} onCalendar={() => onGo("calendar")} /> : null}
        </>
      )}

      {open ? (
        <PiecePanel
          key={open.id}
          sb={sb}
          item={open}
          items={items}
          people={people}
          clusters={clusters}
          write={writeOf(open)}
          workspaceId={workspaceId}
          userId={userId}
          canEdit={canEdit && ready}
          onClose={() => setOpenId(null)}
          onSave={save}
          onAssign={assign}
          onApprove={approve}
          onSendBack={sendBack}
          onOpenDraft={openDraft}
          onCluster={(id) => {
            setOpenId(null);
            setClusterId(id);
          }}
        />
      ) : null}
    </div>
  );
}

// ─────────────── toolbar ───────────────

function Toolbar({
  filter,
  onFilter,
  people,
  clusterRows,
  group,
  onGroup,
  views,
  canEdit,
  onApply,
  onSaveView,
  onRemoveView,
}: {
  filter: PlanFilter;
  onFilter: (f: PlanFilter) => void;
  people: People;
  clusterRows: PlanCluster[];
  group: GroupBy | null;
  onGroup: (g: GroupBy) => void;
  views: SavedView[];
  canEdit: boolean;
  onApply: (v: SavedView) => void;
  onSaveView: (name: string) => void;
  onRemoveView: (id: string) => void;
}) {
  const [naming, setNaming] = useState<string | null>(null);
  const clusterOptions = [{ id: "", label: "Every cluster" }, ...clusterRows.map((c) => ({ id: c.id, label: c.name })), { id: NO_CLUSTER, label: "No cluster" }];
  const assigneeOptions = [{ id: "", label: "Anyone" }, { id: ZIPPIE, label: "Zippie" }, ...people.list.map((p) => ({ id: p.id, label: p.name }))];
  const statusOptions = [{ id: "", label: "Every status" }, ...STATUSES.map((s) => ({ id: s.id, label: s.label }))];
  const finish = () => {
    const name = naming?.trim();
    setNaming(null);
    if (name) onSaveView(name);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Dropdown label="Cluster" value={filter.cluster} options={clusterOptions} onChange={(v) => onFilter({ ...filter, cluster: v })} className="aw-dropdown--sm" />
      <Dropdown label="Assignee" value={filter.assignee} options={assigneeOptions} onChange={(v) => onFilter({ ...filter, assignee: v })} className="aw-dropdown--sm" />
      <Dropdown label="Status" value={filter.status} options={statusOptions} onChange={(v) => onFilter({ ...filter, status: v as PlanFilter["status"] })} className="aw-dropdown--sm" />
      {group ? (
        <span className="flex items-center gap-1.5 text-note text-muted">
          Group by
          <Dropdown label="Group by" value={group} options={GROUPS} onChange={onGroup} className="aw-dropdown--sm" />
        </span>
      ) : null}
      {filterCount(filter) || filter.q ? (
        <Button variant="ghost" size="sm" onClick={() => onFilter(NO_FILTER)}>
          Clear filters
        </Button>
      ) : null}
      <span className="ml-auto flex flex-wrap items-center gap-1.5">
        {views.map((v) => (
          <span key={v.id} className="aw-chip aw-chip--btn">
            <button type="button" onClick={() => onApply(v)}>
              {v.name}
            </button>
            {canEdit ? (
              <button type="button" className="aw-chip__x" aria-label={`Delete view ${v.name}`} onClick={() => onRemoveView(v.id)}>
                ×
              </button>
            ) : null}
          </span>
        ))}
        {canEdit && naming !== null ? (
          <Input autoFocus aria-label="View name" placeholder="Name this view" value={naming} maxLength={60} onChange={(e) => setNaming(e.target.value)} onBlur={finish} onKeyDown={(e) => e.key === "Enter" && finish()} className="w-44 h-8" />
        ) : null}
        {canEdit && naming === null ? (
          <Button variant="ghost" size="sm" onClick={() => setNaming("")}>
            Save view
          </Button>
        ) : null}
      </span>
    </div>
  );
}

/** Add one piece by its keyword. It starts in To do with nobody on it. */
function NewPiece({ siteId, workspaceId, onAdded }: { siteId: string; workspaceId: string; onAdded: () => void }) {
  const [sb] = useState(() => currentSupabase());
  const [keyword, setKeyword] = useState<string | null>(null);
  const add = async () => {
    const k = keyword?.trim();
    setKeyword(null);
    if (!k) return;
    try {
      const n = await addCalendarItems(sb, workspaceId, [{ site_id: siteId, keyword: k, secondary: [], stage: null, theme: null, volume: null, difficulty: null, intent: null, cpc: null, source: "plan" }]);
      toast(n ? "Piece added" : "That keyword is on the plan already", n ? "ok" : "error");
      onAdded();
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  if (keyword === null)
    return (
      <Button variant="primary" onClick={() => setKeyword("")}>
        <PlanIcon name="plus" />
        Add piece
      </Button>
    );
  return <Input autoFocus aria-label="New piece keyword" placeholder="Keyword for the piece" value={keyword} onChange={(e) => setKeyword(e.target.value)} onBlur={add} onKeyDown={(e) => e.key === "Enter" && add()} className="w-64" />;
}

// ─────────────── cluster page ───────────────

const BRIEF_MAX = 20_000;
const PERCENT = 100;

function ClusterView({
  sb,
  cluster,
  items,
  people,
  canEdit,
  viewProps,
  onBack,
  onSaved,
}: {
  sb: ReturnType<typeof currentSupabase>;
  cluster: PlanCluster;
  items: PlanItem[];
  people: People;
  canEdit: boolean;
  viewProps: Omit<React.ComponentProps<typeof Board>, "items">;
  onBack: () => void;
  onSaved: (c: PlanCluster) => void;
}) {
  const [brief, setBrief] = useState(cluster.brief ?? "");
  const done = items.filter((i) => i.task_status === "done").length;
  const pct = items.length ? Math.round((done / items.length) * PERCENT) : 0;
  const save = async (change: Partial<Pick<PlanCluster, "owner_id" | "launch_on" | "brief">>) => {
    const next = { ...cluster, ...change };
    onSaved(next);
    try {
      await saveCluster(sb, cluster.id, change);
    } catch (e) {
      toast(errorText(e), "error");
      onSaved(cluster);
    }
  };
  const ownerOptions = [{ id: "", label: "Nobody" }, ...people.list.map((p) => ({ id: p.id, label: p.name }))];
  return (
    <>
      <nav className="aw-page-title">
        <button type="button" className="aw-page-title__group flex items-center gap-1 hover:text-ink" onClick={onBack}>
          <PlanIcon name="back" />
          Content plan
        </button>
        <span className="aw-page-title__sep">/</span>
        <span className="truncate">{cluster.name}</span>
      </nav>
      <header className="aw-plan-cover">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="aw-h2">{cluster.name}</h1>
          {cluster.pillar ? <p className="aw-small">Pillar page: {cluster.pillar}</p> : null}
        </div>
        <div className="aw-plan-cover__progress" aria-label={`${done} of ${items.length} pieces done`}>
          <span className="aw-num text-ink">{pct}%</span>
          <span className="aw-progress block">
            <span className="aw-progress__fill block" style={{ width: `${pct}%` }} />
          </span>
          <span className="aw-micro">
            {done} of {items.length} done
          </span>
        </div>
      </header>
      <div className="aw-props-list mb-0">
        <div className="aw-prop">
          <span className="aw-prop__name">Owner</span>
          <span className="aw-prop__value flex-1">
            {cluster.owner_id ? <Avatar id={cluster.owner_id} people={people} /> : null}
            <Dropdown label="Owner" value={cluster.owner_id ?? ""} options={ownerOptions} disabled={!canEdit} onChange={(v) => save({ owner_id: v || null })} />
          </span>
        </div>
        <div className="aw-prop">
          <span className="aw-prop__name">Launch</span>
          <span className="aw-prop__value flex-1">
            <DateField label="Launch" value={cluster.launch_on ?? ""} disabled={!canEdit} onChange={(v) => save({ launch_on: v })} />
          </span>
        </div>
      </div>
      <section className="flex flex-col gap-2">
        <h2 className="aw-label">Brief</h2>
        <TextArea
          rows={4}
          maxLength={BRIEF_MAX}
          disabled={!canEdit}
          placeholder="What this cluster is for, who reads it and what each piece should lead to"
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          onBlur={() => brief !== (cluster.brief ?? "") && save({ brief: brief.trim() || null })}
        />
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="aw-label">Pieces</h2>
        <Table items={items} {...viewProps} group="status" />
      </section>
    </>
  );
}
