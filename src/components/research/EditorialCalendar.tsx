"use client";

import { DateField, Dropdown } from "../Pickers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { addCalendarItems, clusterNames, keywordRunResult, listMembers, saveSite, type BankRow, type CalendarItem, type CalendarStatus, type NewCalendarItem, type SheetColumn, type Site } from "@/lib/db";
import { nextMonday, schedulePlan, slots, STAGES, type Stage } from "@/lib/research";
import type { RunAuth } from "@/lib/runner";
import { quietly, recordUndo } from "@/lib/undo";
import { canImport, inWriterAt } from "@/lib/writerImport";
import { isBusy, writeState, type WriteState } from "@/lib/writeFlow";
import { writerStates, type BriefLite, type DraftLite } from "@/lib/writerLibrary";
import { usePoll } from "../writer/parts";
import { useWriteActions, WriteButton } from "../writer/WriteButton";
import { Sheet, type Col, type Edit } from "../Sheet";
import { Confirm } from "../reports/Dialog";
import { BusyButton, Chevron, ErrorNote, SidePanel, Thinking } from "../ui";
import { CalendarGrid, TopicSidebar } from "./CalendarGrid";
import { KeywordDeepDive } from "./KeywordDeepDive";
import { DayPanel } from "./DayPanel";
import { byStage, CalendarViewIcon, Difficulty, downloadCsv, FIELD, ListViewIcon, pageError, post, slugify, slugOf, STAGE_LABEL, StageTag, STATUS_PICK, STATUSES, statusLabel, ViewSwitch, type WriterAccess } from "./shared";
import { isRunning, PlanProgress, planRows } from "./AgenticResearch";
import { EmptyScreen } from "../Drawing";
import { EngineName } from "../Engines";
import { LEVELS } from "@/lib/oppData";
import { usePlan } from "./usePlan";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
const STAGE_ORDER = (s: Stage | null) => (s ? STAGES.findIndex((x) => x.id === s) : 3);
const REFRESH_DAYS = 30;
/** Paid plans can refresh the Content Plan once a month. */
export type Refresh = { paid: boolean; onUpgrade: () => void };
type PlanRow = Omit<BankRow, "id" | "added">;

type CalView = "list" | "month" | "week";
const WeekViewIcon = () => (
  <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x={3.5} y={5} width={17} height={15} rx={2.5} />
    <path d="M9 5v15M15 5v15" />
  </svg>
);
const VIEWS: { id: CalView; label: string; icon: React.ReactNode }[] = [
  { id: "list", label: "List", icon: <ListViewIcon /> },
  { id: "month", label: "Month", icon: <CalendarViewIcon /> },
  { id: "week", label: "Week", icon: <WeekViewIcon /> },
];
const VIEW_KEY = "arrowsterr.editorialView"; // each person's last view, kept in this browser
const readView = (): CalView => {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === "month" || v === "week" ? v : "list";
  } catch {
    return "list";
  }
};

/** A plan row as a Content Plan item. */
export const toItem = (siteId: string, r: PlanRow & { due_date?: string | null }): NewCalendarItem => ({
  site_id: siteId,
  keyword: r.keyword,
  secondary: r.others ?? [],
  stage: r.stage,
  theme: r.theme ?? null,
  volume: r.volume,
  difficulty: r.kd,
  intent: r.intent,
  cpc: r.cpc ?? null,
  source: r.source,
  notes: r.notes,
  due_date: r.due_date ?? null,
  action: r.action ?? "new",
  current_url: r.url ?? null,
  current_rank: r.rank ?? null,
});

const WRITE_LABEL: Record<WriteState["kind"], string> = { outline: "Write outline", busy: "Working", review: "Review outline", draft: "Write draft", publish: "Publish content", view: "View post", retry: "Try again" };

const icon = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" width={17} height={17} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const AiIconSmall = () => icon(<path d="M12 3c.6 4.6 1.9 5.9 6.5 6.5-4.6.6-5.9 1.9-6.5 6.5-.6-4.6-1.9-5.9-6.5-6.5C10.1 8.9 11.4 7.6 12 3Z" />);

/**
 * Opportunities (mode "plan") is the Content Plan as a list; Calendar (mode "calendar") adds the month and week.
 * The Editorial Calendar: every piece of the Content Plan as a list (a sheet edited like a spreadsheet), a month or
 * a week. In the calendar views every unscheduled piece waits in the sidebar to be dragged onto a day, and
 * Auto-schedule gives them all dates at a set pace. The Write column takes each piece from outline to draft to a
 * live post (docs/agentic-writing.md); the first outline puts it in the Library.
 */
export function EditorialCalendar({
  sb,
  auth,
  site,
  canEdit,
  writer,
  onSite,
  refresh,
  mode = "calendar",
}: {
  sb: SupabaseClient;
  auth: RunAuth;
  site: Site;
  canEdit: boolean;
  writer?: WriterAccess;
  brandName: string;
  onSite: (s: Site) => void;
  refresh?: Refresh;
  /** "plan" is Opportunities: the list only. "calendar" adds the month and week. */
  mode?: "plan" | "calendar";
}) {
  const { items, runs, error, setError, load, patch, addOn, remove: removeItems, importToWriter, toast } = usePlan({ sb, auth, site });
  const [stored, setViewState] = useState<CalView>(readView);
  const view: CalView = mode === "plan" ? "list" : stored;
  const setView = (v: CalView) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  };
  const [tick, setTick] = useState(0); // reloads the plan progress after a build starts
  const [building, setBuilding] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [panel, setPanel] = useState<{ day: string | null; piece: string | null } | null>(null);
  const [perWeek, setPerWeek] = useState(2);
  const [start, setStart] = useState(() => iso(new Date()));
  const [dropCol, setDropCol] = useState<SheetColumn | null>(null);
  const custom = site.profile.columns ?? [];
  // Each piece's outline and draft, for the Write column. Asked again every 5 seconds while the writer works.
  const [writing, setWriting] = useState<Map<string, { brief: BriefLite | null; draft: DraftLite | null }>>(new Map());
  const loadWriting = useCallback(() => {
    writerStates(sb, site.id)
      .then(setWriting)
      .catch(() => {});
  }, [sb, site.id]);
  useEffect(loadWriting, [loadWriting]);
  // An email's link like /editorial-calendar?item=ID opens that piece once its plan has loaded.
  const [linked, setLinked] = useState<string | null>(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("item")));
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("item")) return;
    params.delete("item");
    window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
  }, []);
  // The plan's cluster names, for the Cluster column.
  const [clusters, setClusters] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    clusterNames(sb, site.id)
      .then(setClusters)
      .catch(() => {});
  }, [sb, site.id, items?.length]);
  // Everyone in the workspace, to pick as a piece's owner.
  const [members, setMembers] = useState<string[]>([]);
  useEffect(() => {
    listMembers(sb, auth.workspaceId)
      .then((m) => setMembers(m.map((x) => x.email).filter((e): e is string => Boolean(e))))
      .catch(() => {});
  }, [sb, auth.workspaceId]);

  // Keywords saved in the old Topic Bank move into the Content Plan as ideas, once.
  const oldBank = site.profile.bank;
  useEffect(() => {
    if (!canEdit || !oldBank?.length) return;
    const s2 = { ...site, profile: { ...site.profile, bank: undefined } };
    addCalendarItems(sb, auth.workspaceId, oldBank.map((b) => toItem(site.id, b)))
      .then(() => saveSite(sb, s2))
      .then(() => {
        onSite(s2);
        load();
      })
      .catch(() => {});
    // Only when old rows are found.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oldBank?.length]);

  // A finished plan lands here: the first one with dates, a monthly refresh as new ideas.
  const onPlan = useCallback(
    (rows: PlanRow[], first: boolean) => {
      const list = first ? schedulePlan(rows, nextMonday()) : rows;
      addCalendarItems(sb, auth.workspaceId, list.map((r) => toItem(site.id, r)))
        .then(load)
        .catch((e) => setError(pageError(e)));
    },
    [sb, auth.workspaceId, site.id, load, setError],
  );

  const stateOf = (i: CalendarItem): WriteState => writeState({ item: { status: i.status, url: i.url ?? null }, brief: writing.get(i.id)?.brief ?? null, draft: writing.get(i.id)?.draft ?? null });
  const anyBusy = Boolean(items?.some((i) => isBusy(stateOf(i))));
  usePoll(anyBusy, 5000, loadWriting);
  // When the writer finishes, it moves the piece's status on: read the plan again once.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !anyBusy) load();
    wasBusy.current = anyBusy;
  }, [anyBusy, load]);
  // The first outline puts a piece in the Library; one already there, or published, is left as it is.
  const actions = useWriteActions({
    sb,
    auth,
    brandId: site.brand_id ?? null,
    siteId: site.id,
    canEdit,
    onUpgrade: writer && !writer.open ? writer.onUpgrade : undefined,
    onChanged: () => {
      loadWriting();
      load();
    },
    beforeOutline: async (id) => {
      const it = items?.find((x) => x.id === id);
      if (it && canImport(it)) await importToWriter([id]);
    },
  });

  if (!items) return <Thinking text="Loading your editorial calendar..." />;

  const remove = (ids: string[]) => removeItems(ids, () => setPicked(new Set()));

  async function build() {
    setBuilding(true);
    setError("");
    try {
      await post(auth, "/api/research/agentic", { siteId: site.id });
      setTick((n) => n + 1);
    } catch (e) {
      setError(pageError(e));
    } finally {
      setBuilding(false);
    }
  }

  /** Put the AI's last plan back, with fresh dates. Pieces still on the plan are skipped. */
  async function restore() {
    const done = (runs ?? []).find((r) => r.status === "done");
    if (!done) return;
    setError("");
    try {
      const result = await keywordRunResult(sb, done.id);
      const rows = schedulePlan(planRows({ ...result, approved: [] }), nextMonday());
      await addCalendarItems(sb, auth.workspaceId, rows.map((r) => toItem(site.id, r)));
      load();
    } catch (e) {
      setError(pageError(e));
    }
  }

  const undated = items.filter((i) => !i.due_date && i.status !== "published");
  /** Give every unscheduled piece a date, BOFU first and then by volume, at the chosen pace. One step for Undo. */
  async function autoSchedule() {
    const todo = [...undated].sort((a, b) => STAGE_ORDER(a.stage) - STAGE_ORDER(b.stage) || (b.volume ?? 0) - (a.volume ?? 0));
    const dates = slots(parse(start), perWeek, todo.length);
    const before = new Map(todo.map((i) => [i.id, i.due_date]));
    recordUndo({
      label: "auto-scheduling",
      undo: () => Promise.all(todo.map((i) => patch(i.id, { due_date: before.get(i.id) ?? null }))),
      redo: () => Promise.all(todo.map((i, n) => patch(i.id, { due_date: dates[n] }))),
    });
    await quietly(() => Promise.all(todo.map((i, n) => patch(i.id, { due_date: dates[n] }))));
  }

  const ordered = [...items].sort(byStage);
  const pickedPieces = () => items.filter((i) => picked.has(i.id)).map((i) => ({ piece: i, state: stateOf(i) }));
  /** Keywords pasted below the last row become new ideas. */
  async function appendRows(list: Record<string, string>[]) {
    const fresh = list.map((r) => (r.keyword ?? Object.values(r)[0] ?? "").trim().replace(/\s+/g, " ")).filter(Boolean);
    if (!fresh.length) return;
    try {
      await addCalendarItems(
        sb,
        auth.workspaceId,
        fresh.map((keyword) => ({ site_id: site.id, keyword, secondary: [], stage: null, theme: null, volume: null, difficulty: null, intent: null, cpc: null, source: "pasted", due_date: null, notes: null })),
      );
      load();
    } catch (e) {
      setError(pageError(e));
    }
  }

  const text = (k: "keyword" | "theme" | "owner" | "notes"): Edit<CalendarItem> => ({
    kind: "text",
    save: (i, v) => (k === "keyword" ? v && patch(i.id, { keyword: v }) : patch(i.id, { [k]: v })),
  });
  const ed = <E,>(x: E) => (canEdit ? x : undefined);
  const writeCell = (i: CalendarItem) => <WriteButton state={stateOf(i)} busy={actions.busy.has(i.id)} canEdit={canEdit} onAct={() => void actions.act(i, stateOf(i))} onOpen={() => actions.open(i, stateOf(i))} />;
  const writeCol: Col<CalendarItem> = {
    id: "write",
    label: "Write",
    type: "list",
    value: (i) => WRITE_LABEL[stateOf(i).kind],
    options: Object.values(WRITE_LABEL),
    width: 200,
    cell: writeCell,
  };
  const owners = [{ id: "", label: "Unassigned" }, ...members.map((m) => ({ id: m, label: m }))];
  const statusTag = (i: CalendarItem) => <span className={`aw-status ${STATUS_PICK.find((s) => s.label === statusLabel(i))?.tone ?? "aw-status--pending"}`}>{statusLabel(i)}</span>;
  const dueText = (i: CalendarItem) => (i.due_date ? parse(i.due_date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : <span className="text-muted">No date</span>);
  const allCols: Col<CalendarItem>[] = [
    { id: "keyword", label: "Keyword", type: "text", value: (i) => i.keyword, width: 240, edit: ed(text("keyword")) },
    writeCol,
    {
      id: "cluster",
      label: "Cluster",
      type: "list",
      value: (i) => (i.cluster_id ? (clusters.get(i.cluster_id) ?? null) : null),
      width: 200,
      cell: (i) => {
        const name = i.cluster_id ? clusters.get(i.cluster_id) : null;
        if (!name) return <span className="text-muted">–</span>;
        return (
          <span className="inline-flex items-center gap-2">
            {name}
            {i.cluster_role === "pillar" ? <span className="aw-badge">Pillar</span> : null}
          </span>
        );
      },
    },
    {
      id: "stage",
      label: "Impact",
      type: "list",
      value: (i) => (i.stage ? STAGE_LABEL[i.stage] : ""),
      options: STAGES.map((x) => STAGE_LABEL[x.id]),
      width: 180,
      cell: (i) => <StageTag stage={i.stage} />,
      edit: ed<Edit<CalendarItem>>({
        kind: "select",
        options: [...STAGES.map((x) => ({ id: x.id, label: STAGE_LABEL[x.id] })), { id: "", label: "None" }],
        value: (i) => i.stage ?? "",
        save: (i, v) => patch(i.id, { stage: (v || null) as Stage | null }),
      }),
    },
    { id: "volume", label: "Volume", type: "number", value: (i) => i.volume, width: 90 },
    { id: "kd", label: "Difficulty", type: "number", value: (i) => i.difficulty, width: 110, cell: (i) => <Difficulty kd={i.difficulty} /> },
    {
      id: "level",
      label: "Chance",
      type: "list",
      options: ["High", "Medium", "Low"],
      value: (i) => (i.level ? LEVELS[i.level].label : null),
      width: 110,
      cell: (i) => (i.level ? <span className={`aw-status ${LEVELS[i.level].tone}`}>{LEVELS[i.level].label}</span> : <span className="text-muted">–</span>),
    },
    { id: "score", label: "Score", type: "number", value: (i) => (i.score === null || i.score === undefined ? null : Math.round(i.score)), width: 90 },
    {
      id: "slug",
      label: "Suggested slug",
      type: "text",
      value: (i) => slugOf(i),
      width: 220,
      cell: (i) => <span className="font-mono text-[12px] text-body">{slugOf(i)}</span>,
      edit: ed<Edit<CalendarItem>>({ kind: "text", value: (i) => slugOf(i), save: (i, v) => patch(i.id, { extra: { ...(i.extra ?? {}), slug: v ? `/${slugify(v)}` : null } }) }),
    },
    {
      id: "status",
      label: "Status",
      type: "list",
      value: (i) => statusLabel(i),
      options: STATUS_PICK.map((s) => s.label),
      width: 140,
      cell: (i) => (
        <span className="aw-cellpick">
          {statusTag(i)}
          {canEdit ? <Chevron size={12} className="aw-cellpick__caret" /> : null}
        </span>
      ),
      edit: ed<Edit<CalendarItem>>({
        kind: "select",
        options: STATUS_PICK,
        value: (i) => (i.status === "planned" && !i.due_date ? "idea" : i.status),
        save: (i, v) => {
          if (!v) return;
          if (v === "idea") return patch(i.id, { status: "planned", due_date: null });
          // Planned means it has a day. An idea picked as Planned gets next Monday until it is moved.
          patch(i.id, v === "planned" && !i.due_date ? { status: "planned", due_date: iso(nextMonday()) } : { status: v as CalendarStatus });
        },
      }),
    },
    {
      id: "due",
      label: "Due",
      type: "date",
      value: (i) => i.due_date,
      width: 140,
      cell: (i) => (
        <span className="aw-cellpick">
          {dueText(i)}
          {canEdit ? <Chevron size={12} className="aw-cellpick__caret" /> : null}
        </span>
      ),
      edit: ed<Edit<CalendarItem>>({ kind: "date", value: (i) => i.due_date ?? "", save: (i, v) => patch(i.id, { due_date: v }) }),
    },
    {
      id: "owner",
      label: "Owner",
      type: "list",
      value: (i) => i.owner,
      width: 170,
      cell: (i) =>
        i.owner ? (
          <span className="aw-cellpick">
            <span className="aw-avatar-xs">{i.owner.slice(0, 1)}</span>
            <span className="truncate">{i.owner.split("@")[0]}</span>
            {canEdit ? <Chevron size={12} className="aw-cellpick__caret" /> : null}
          </span>
        ) : (
          <span className="aw-cellpick text-muted">
            Unassigned{canEdit ? <Chevron size={12} className="aw-cellpick__caret" /> : null}
          </span>
        ),
      edit: ed<Edit<CalendarItem>>({ kind: "select", options: owners, value: (i) => i.owner ?? "", save: (i, v) => patch(i.id, { owner: v }) }),
    },
    { id: "action", label: "Job", type: "list", value: (i) => (i.action === "update" ? "Update page" : "New page"), options: ["New page", "Update page"] },
    { id: "theme", label: "Theme", type: "list", value: (i) => i.theme, edit: ed(text("theme")) },
    {
      id: "url",
      label: "Page URL",
      type: "text",
      value: (i) => i.url ?? i.current_url,
      width: 200,
      edit: ed<Edit<CalendarItem>>({
        kind: "text",
        save: (i, url) => patch(i.id, url && i.action === "new" ? { url, status: "published" } : { url }),
      }),
    },
    { id: "notes", label: "Notes", type: "text", value: (i) => i.notes, width: 180, edit: ed(text("notes")) },
    { id: "rank", label: "Current rank", type: "number", value: (i) => i.current_rank, cell: (i) => (i.current_rank ? `#${i.current_rank}` : <span className="text-muted">–</span>) },
    {
      id: "why",
      label: "Reason",
      type: "text",
      value: (i) => i.reason ?? null,
      width: 280,
      cell: (i) =>
        i.reason ? (
          <span className="inline-flex items-center gap-2">
            {i.reason_engine ? <EngineName engine={i.reason_engine} size={16} /> : null}
            {i.reason_engine && i.reason.startsWith(i.reason_engine) ? i.reason.slice(i.reason_engine.length).trim() : i.reason}
          </span>
        ) : (
          <span className="text-muted">–</span>
        ),
    },
    { id: "also", label: "Secondary keywords", type: "text", value: (i) => i.secondary.join(", "), width: 200, cell: (i) => <span className="block max-w-72 truncate" title={i.secondary.join("\n")}>{i.secondary.join(" · ") || "–"}</span> },
    { id: "source", label: "Source", type: "list", value: (i) => i.source },
    ...custom.map(
      (c): Col<CalendarItem> => ({
        id: `x:${c.id}`,
        label: c.name,
        type: c.type === "number" ? "number" : c.type === "date" ? "date" : "text",
        value: (i) => i.extra?.[c.id] ?? null,
        edit: ed<Edit<CalendarItem>>({
          kind: c.type,
          value: (i) => String(i.extra?.[c.id] ?? ""),
          save: (i, v) => patch(i.id, { extra: { ...(i.extra ?? {}), [c.id]: c.type === "number" && v !== null ? Number(v) : v } }),
        }),
        onRemove: canEdit ? () => setDropCol(c) : undefined,
      }),
    ),
  ];
  // A column with no value in any row is left out, so the ones that matter fit. The main columns, the ones you
  // can edit and the ones you added always stay.
  const MAIN = new Set(["keyword", "write", "status", "due"]);
  const blank = (v: unknown) => v === null || v === undefined || v === "";
  const cols = items.length ? allCols.filter((c) => MAIN.has(c.id) || c.edit || c.onRemove || items.some((i) => !blank(c.value(i)))) : allCols;

  async function saveColumns(next: SheetColumn[]) {
    const s2 = { ...site, profile: { ...site.profile, columns: next } };
    try {
      await saveSite(sb, s2);
      onSite(s2);
    } catch (e) {
      setError(pageError(e));
    }
  }

  // The latest finished plan, and when the next monthly refresh opens.
  const lastDone = (runs ?? []).find((r) => r.status === "done") ?? null;
  const running = isRunning((runs ?? [])[0]);
  const nextRefresh = lastDone ? new Date(new Date(lastDone.created_at).getTime() + REFRESH_DAYS * 864e5) : null;
  const canRefresh = Boolean(refresh?.paid && nextRefresh && nextRefresh <= new Date());
  const short = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  const built = Boolean(items.length || lastDone);
  const exportCsv = () =>
    downloadCsv(
      `editorial-calendar-${site.domain}.csv`,
      ["keyword", "job", "stage", "theme", "volume", "difficulty", "status", "due date", "owner", "page url", "now ranks", "also covers", "in writer"],
      items.map((i) => [i.keyword, i.action, i.stage, i.theme, i.volume, i.difficulty, i.status, i.due_date, i.owner, i.url ?? i.current_url, i.current_rank, i.secondary.join("; "), inWriterAt(i)]),
    );
  const head = (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <span className="flex flex-wrap items-center gap-3">
        <h1 className="aw-h2 mb-0!">{mode === "plan" ? "Opportunities" : "Calendar"}</h1>
        {built && mode !== "plan" ? <ViewSwitch value={view} onChange={setView} options={VIEWS} /> : null}
      </span>
      {built ? (
        <span className="flex flex-wrap items-center gap-2">
          {lastDone && canEdit && !running ? (
            refresh?.paid ? (
              canRefresh ? (
                <button type="button" className="aw-btn aw-btn--secondary aw-btn--sm" onClick={build} disabled={building}>
                  <AiIconSmall />
                  {building ? "Starting..." : "Refresh plan"}
                </button>
              ) : nextRefresh ? (
                <span className="text-[13px] text-muted">Next refresh {short(nextRefresh)}</span>
              ) : null
            ) : (
              <button type="button" className="aw-btn aw-btn--secondary aw-btn--sm" onClick={refresh?.onUpgrade}>
                <AiIconSmall />
                Monthly refresh
              </button>
            )
          ) : null}
          {canEdit ? (
            <>
              <Dropdown label="Posts per week" value={perWeek} onChange={setPerWeek} className={FIELD} options={[1, 2, 3, 4, 5].map((n) => ({ id: n, label: `${n} per week` }))} />
              <DateField label="Start on" value={start} onChange={(v) => v && setStart(v)} className={FIELD} clearable={false} />
              <button
                type="button"
                className="aw-btn aw-btn--primary aw-btn--sm"
                onClick={undated.length ? autoSchedule : undefined}
                aria-disabled={!undated.length}
                title={undated.length ? undefined : "Every item has a date."}
              >
                Auto-schedule
              </button>
            </>
          ) : null}
          <button type="button" className="aw-btn aw-btn--secondary aw-btn--sm" onClick={exportCsv} disabled={!items.length}>
            Export CSV
          </button>
        </span>
      ) : null}
    </header>
  );
  const progress = <PlanProgress sb={sb} site={site} refresh={tick} onRows={onPlan} onStop={canEdit ? (runId) => post(auth, "/api/research/agentic", { action: "stop", runId }).then(() => {}) : undefined} />;

  // Before the first plan: the picture and one button. While the first plan builds, the progress shows and the button goes.
  if (!built)
    return (
      <div className="flex flex-col gap-5">
        {error ? <ErrorNote error={error} /> : null}
        {head}
        {progress}
        <EmptyScreen
          drawing="calendar"
          title="Editorial calendar"
          action={
            canEdit && !running ? (
              <>
                <button type="button" className="aw-btn aw-btn--primary" onClick={build} disabled={building}>
                  {building ? "Starting..." : "Build my plan"}
                </button>
                {refresh && !refresh.paid ? (
                  <button type="button" className="aw-text-link text-[13px]" onClick={refresh.onUpgrade}>
                    Get the full 120-item plan
                  </button>
                ) : null}
              </>
            ) : undefined
          }
        >
          {running ? "Your plan is being built. It lands here when it is done." : canEdit ? "Arrowsterr plans 12 weeks of content. It picks the keywords that bring buyers and gives each a date." : "Ask an editor to build the Content Plan."}
        </EmptyScreen>
        {toast}
      </div>
    );

  const pieceId = panel?.piece ?? (panel ? null : linked);
  const openItem = pieceId ? (items.find((i) => i.id === pieceId) ?? null) : null;
  const move = (id: string, date: string | null) => {
    const was = items.find((i) => i.id === id);
    if (was && was.due_date !== date) patch(id, { due_date: date });
  };
  const openPiece = (id: string) => setPanel({ day: items.find((i) => i.id === id)?.due_date ?? null, piece: id });


  // A keyword opens as its own screen, the Keyword Deep Dive.
  if (openItem) {
    const back = () => {
      setLinked(null);
      setPanel(panel?.day && view !== "list" ? { day: panel.day, piece: null } : null);
    };
    return (
      <>
        <KeywordDeepDive
          key={openItem.id}
          sb={sb}
          auth={auth}
          site={site}
          item={openItem}
          canEdit={canEdit}
          writer={writer}
          onPatch={(p) => patch(openItem.id, p)}
          onRemove={() => removeItems([openItem.id], back)}
          onBack={back}
          onImport={() => importToWriter([openItem.id])}
          onRefresh={load}
        />
        {toast}
      </>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {error ? <ErrorNote error={error} /> : null}
      {actions.error ? <ErrorNote error={actions.error} /> : null}
      {head}
      {progress}
      {!items.length && lastDone && !running ? (
        <section className="aw-frame flex flex-col items-center gap-3 px-6 py-12 text-center">
          <span className="aw-h4">Empty Content Plan</span>
          {canEdit ? (
            <BusyButton className="aw-btn aw-btn--accent" onClick={restore} done={null}>
              Restore the AI&apos;s plan
            </BusyButton>
          ) : null}
        </section>
      ) : null}

      {view === "list" ? (
        <>
          {/* On a phone each row is a card: the keyword opens it, then its status, date and Write button. */}
          <ul className="flex flex-col gap-2 md:hidden" aria-label="Editorial Calendar">
            {ordered.map((i) => (
              <li key={i.id} className="aw-frame flex min-w-0 flex-col">
                <button type="button" onClick={() => setPanel({ day: null, piece: i.id })} className="flex min-w-0 items-center gap-3 px-4 pt-3 pb-2 text-left">
                  <span className="min-w-0 flex-1 text-[15px] font-medium text-ink">{i.keyword}</span>
                  <span className="text-muted" aria-hidden="true">
                    ›
                  </span>
                </button>
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3">
                  <span className="flex flex-wrap items-center gap-2 text-[13px] text-body">
                    {statusTag(i)}
                    <span>{dueText(i)}</span>
                  </span>
                  {writeCell(i)}
                </div>
              </li>
            ))}
          </ul>
          <section className="aw-frame hidden min-w-0 flex-col md:flex">
            {picked.size && canEdit ? (
              <div className="flex flex-wrap items-center gap-3 border-b border-rule-faint bg-brand-pale px-5 py-2.5">
                <button type="button" className="aw-btn aw-btn--primary aw-btn--sm" onClick={() => void actions.actMany(pickedPieces())}>
                  Write drafts
                </button>
                <Dropdown<CalendarStatus | ""> label="Set status" value="" placeholder="Set status" onChange={(st) => st && [...picked].forEach((id) => patch(id, { status: st }))} className={FIELD} options={STATUSES.map((s) => ({ id: s.id, label: s.label }))} />
                <button type="button" className="aw-btn aw-btn--secondary aw-btn--sm" onClick={() => remove([...picked])}>
                  Delete
                </button>
                <button type="button" className="aw-text-link ml-auto text-[13px]" onClick={() => setPicked(new Set())}>
                  Clear
                </button>
              </div>
            ) : null}
            <Sheet
              id={`plan:${site.id}`}
              label="Editorial Calendar"
              height="calc(100vh - 210px)"
              tools={false}
              counts={false}
              rows={ordered}
              cols={cols}
              rowKey={(i) => i.id}
              sort={{ key: "stage", desc: false }}
              onDeleteRows={canEdit ? remove : undefined}
              onAppend={canEdit ? appendRows : undefined}
              selected={canEdit ? picked : undefined}
              onSelect={canEdit ? setPicked : undefined}
              onOpen={(i) => setPanel({ day: null, piece: i.id })}
            />
          </section>
        </>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <CalendarGrid key={view} items={items} mode={view} canEdit={canEdit} onMove={move} onDay={(day) => setPanel({ day, piece: null })} onOpen={openPiece} />
          <TopicSidebar items={items} canEdit={canEdit} onOpen={openPiece} onMove={move} />
        </div>
      )}

      {panel?.day ? (
        <SidePanel title={dayLabel(panel.day)} kicker="Editorial Calendar" onClose={() => setPanel(null)}>
          <DayPanel
            items={items.filter((i) => i.due_date === panel.day)}
            canEdit={canEdit}
            onOpen={(id) => setPanel({ day: panel.day, piece: id })}
            onAdd={(p) => addOn(p.keyword, panel.day, p)}
            writeCell={writeCell}
          />
        </SidePanel>
      ) : null}
      {dropCol ? (
        <Confirm
          title="Delete column"
          text={`"${dropCol.name}" leaves the sheet. Its values stay saved but hidden.`}
          action="Delete"
          onConfirm={() => {
            saveColumns(custom.filter((x) => x.id !== dropCol.id));
            setDropCol(null);
          }}
          onClose={() => setDropCol(null)}
        />
      ) : null}
      {actions.overlays}
      {toast}
    </div>
  );
}
