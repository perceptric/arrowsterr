"use client";

// The Content plan's three views of the same pieces: a Board by status (drag a card to move it), a Table in groups,
// and a Timeline from each piece's start to its due date.

import { useState } from "react";
import {
  assigneeKey,
  addDays,
  daysBetween,
  groupItems,
  isLate,
  rankAt,
  shortDate,
  span,
  timelineRange,
  type GroupBy,
  type PlanItem,
  type TaskStatus,
} from "@/lib/contentPlan";
import type { PieceChange } from "@/lib/contentPlanDb";
import { EmptyNote, EmptyScreen } from "../Figure";
import { Button } from "../ui";
import { Avatar, PriorityTag, StatusPicker, StatusTag, type People } from "./parts";

export type ViewProps = {
  items: PlanItem[];
  people: People;
  clusters: Map<string, string>;
  /** The writer's busy label for a piece, like "Writing", while Zippie works on it. */
  busy: (id: string) => string | null;
  today: string;
  canEdit: boolean;
  onOpen: (id: string) => void;
  onCluster: (id: string) => void;
  onSave: (item: PlanItem, change: PieceChange) => void;
};

const HALF = 2;
const assigneeLabel = (i: PlanItem, people: People) => {
  if (i.assigned_zippie) return "Zippie";
  return i.assignee_id ? people.name(i.assignee_id) : "Nobody";
};

// ─────────────── Board ───────────────

export function Board({ items, people, clusters, busy, today, canEdit, onOpen, onSave }: ViewProps) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ status: TaskStatus; index: number } | null>(null);
  const columns = groupItems(items, "status", { clusters, people: new Map() });

  const drop = (status: TaskStatus, index: number) => {
    const moved = items.find((i) => i.id === drag);
    setDrag(null);
    setOver(null);
    if (!moved) return;
    const column = (columns.find((c) => c.id === status)?.items ?? []).filter((i) => i.id !== moved.id);
    const rank = rankAt(column, index);
    if (moved.task_status === status && moved.rank === rank) return;
    onSave(moved, moved.task_status === status ? { rank } : { rank, task_status: status });
  };

  return (
    <div className="aw-plan-board" role="list" aria-label="Board">
      {columns.map((col) => {
        const status = col.id as TaskStatus;
        const isOver = over?.status === status;
        return (
          <section
            key={col.id}
            className={`aw-plan-col ${isOver ? "is-over" : ""}`}
            aria-label={col.label}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              if (!isOver) setOver({ status, index: col.items.filter((i) => i.id !== drag).length });
            }}
            onDrop={(e) => {
              e.preventDefault();
              drop(status, over?.index ?? col.items.length);
            }}
          >
            <header className="aw-plan-col__head">
              <StatusTag status={status} />
              <span className="aw-num text-faint">{col.items.length}</span>
            </header>
            <div className="aw-plan-col__cards">
              {col.items
                .filter((i) => i.id !== drag || !isOver)
                .map((i, index) => (
                  <div key={i.id} className="contents">
                    {isOver && over?.index === index ? <div className="aw-plan-drop" aria-hidden="true" /> : null}
                    <Card
                      item={i}
                      people={people}
                      cluster={i.cluster_id ? (clusters.get(i.cluster_id) ?? null) : null}
                      busy={busy(i.id)}
                      today={today}
                      draggable={canEdit}
                      dragging={drag === i.id}
                      onOpen={() => onOpen(i.id)}
                      onDragStart={() => setDrag(i.id)}
                      onDragEnd={() => {
                        setDrag(null);
                        setOver(null);
                      }}
                      onDragOver={(e) => {
                        if (!drag) return;
                        const box = e.currentTarget.getBoundingClientRect();
                        const after = e.clientY > box.top + box.height / HALF;
                        const at = index + Number(after);
                        if (over?.status !== status || over.index !== at) setOver({ status, index: at });
                      }}
                    />
                  </div>
                ))}
              {isOver && (over?.index ?? 0) >= col.items.filter((i) => i.id !== drag).length ? <div className="aw-plan-drop" aria-hidden="true" /> : null}
              {!col.items.length && !isOver ? <p className="aw-plan-col__empty">No pieces</p> : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Card({
  item,
  people,
  cluster,
  busy,
  today,
  draggable,
  dragging,
  onOpen,
  onDragStart,
  onDragEnd,
  onDragOver,
}: {
  item: PlanItem;
  people: People;
  cluster: string | null;
  busy: string | null;
  today: string;
  draggable: boolean;
  dragging: boolean;
  onOpen: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: (e: React.DragEvent<HTMLButtonElement>) => void;
}) {
  const late = isLate(item, today);
  return (
    <button
      type="button"
      className={`aw-plan-card ${dragging ? "is-dragging" : ""}`}
      draggable={draggable}
      onClick={onOpen}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", item.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
    >
      {cluster ? <span className="aw-plan-card__cluster">{cluster}</span> : null}
      <span className={`aw-plan-card__title ${item.task_status === "done" ? "is-done" : ""}`}>{item.keyword}</span>
      {item.task_status === "blocked" && item.blocked_note ? <span className="aw-plan-card__note">{item.blocked_note}</span> : null}
      <span className="aw-plan-card__foot">
        <Avatar id={assigneeKey(item)} people={people} />
        {busy ? (
          <span className="aw-plan-card__busy">
            <span className="aw-spin" aria-hidden="true" />
            {busy}
          </span>
        ) : null}
        <PriorityTag value={item.priority} />
        {item.due_date ? <span className={`aw-plan-card__due ${late ? "is-late" : ""}`}>{shortDate(item.due_date, today)}</span> : null}
      </span>
    </button>
  );
}

// ─────────────── Table ───────────────

export function Table({ items, people, clusters, busy, today, canEdit, onOpen, onCluster, onSave, group }: ViewProps & { group: GroupBy }) {
  const [shut, setShut] = useState<Set<string>>(new Set());
  const groups = groupItems(items, group, { clusters, people: new Map(people.list.map((p) => [p.id, p.name])) });
  const toggle = (id: string) =>
    setShut((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <div className="aw-table-wrap">
      <table className="aw-table aw-plan-table min-w-[820px]">
        <thead>
          <tr>
            <th>Piece</th>
            <th className="w-36">Status</th>
            <th className="w-40">Assignee</th>
            <th className="w-28">Due</th>
            <th className="w-24">Priority</th>
            <th className="w-48">Cluster</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.id || "none"}>
            <tr className="aw-plan-table__group">
              <th colSpan={6} scope="rowgroup">
                <button type="button" onClick={() => toggle(g.id)} aria-expanded={!shut.has(g.id)}>
                  <span className={`aw-plan-caret ${shut.has(g.id) ? "is-shut" : ""}`} aria-hidden="true" />
                  {group === "status" ? <StatusTag status={g.id as TaskStatus} /> : <span>{g.label}</span>}
                  <span className="aw-num text-faint">{g.items.length}</span>
                </button>
              </th>
            </tr>
            {shut.has(g.id)
              ? null
              : g.items.map((i) => (
                  <tr key={i.id} className="cursor-pointer" onClick={() => onOpen(i.id)}>
                    <td>
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={`truncate font-medium text-ink ${i.task_status === "done" ? "line-through text-muted" : ""}`}>{i.keyword}</span>
                        {busy(i.id) ? (
                          <span className="aw-plan-card__busy">
                            <span className="aw-spin" aria-hidden="true" />
                            {busy(i.id)}
                          </span>
                        ) : null}
                      </span>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <StatusPicker bare value={i.task_status} disabled={!canEdit} onChange={(v) => onSave(i, { task_status: v })} />
                    </td>
                    <td>
                      <span className="flex items-center gap-2">
                        <Avatar id={assigneeKey(i)} people={people} />
                        <span className={`truncate ${assigneeKey(i) ? "" : "text-faint"}`}>{assigneeLabel(i, people)}</span>
                      </span>
                    </td>
                    <td className={isLate(i, today) ? "text-neg" : ""}>{shortDate(i.due_date, today) || <span className="text-faint">None</span>}</td>
                    <td>
                      <PriorityTag value={i.priority} />
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {i.cluster_id ? (
                        <button type="button" className="aw-text-link truncate" onClick={() => onCluster(i.cluster_id!)}>
                          {clusters.get(i.cluster_id) ?? "Cluster"}
                        </button>
                      ) : (
                        <span className="text-faint">None</span>
                      )}
                    </td>
                  </tr>
                ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

// ─────────────── Timeline ───────────────

const WEEKS = 10;
const DAY_PX = 26;
const WEEK_DAYS = 7;

export function Timeline({ items, people, clusters, today, onOpen, onCalendar }: ViewProps & { onCalendar: () => void }) {
  const dated = items.filter((i) => i.due_date);
  const undated = items.length - dated.length;
  if (!items.length) return <EmptyNote figure="lockers">No pieces match these filters.</EmptyNote>;
  if (!dated.length)
    return (
      <EmptyScreen
        figure="dish"
        title="No due dates yet"
        action={
          <Button variant="secondary" onClick={onCalendar}>
            Open Calendar
          </Button>
        }
      >
        Pieces show here once they have a due date. Auto-schedule on the Calendar can set them for you.
      </EmptyScreen>
    );
  const { from, days } = timelineRange(dated, today, WEEKS);
  const groups = groupItems(dated, "cluster", { clusters, people: new Map() });
  const weeks = Array.from({ length: days / WEEK_DAYS }, (_, w) => addDays(from, w * WEEK_DAYS));
  const x = (day: string) => Math.max(0, Math.min(days, daysBetween(from, day))) * DAY_PX;
  const todayX = x(today);
  return (
    <div className="flex flex-col gap-2">
      <div className="aw-plan-tl" style={{ ["--tl-w" as string]: `${days * DAY_PX}px` }}>
        <div className="aw-plan-tl__head">
          <span className="aw-plan-tl__name" />
          <span className="aw-plan-tl__track">
            {weeks.map((w) => (
              <span key={w} className="aw-plan-tl__week" style={{ left: x(w) }}>
                {shortDate(w, today)}
              </span>
            ))}
          </span>
        </div>
        {groups.map((g) => (
          <div key={g.id || "none"} className="aw-plan-tl__group">
            <div className="aw-plan-tl__groupname">{g.label}</div>
            {g.items.map((i) => {
              const s = span(i)!;
              const left = x(s.from);
              const width = Math.max(DAY_PX, x(s.to) + DAY_PX - left);
              const late = isLate(i, today);
              return (
                <div key={i.id} className="aw-plan-tl__row">
                  <button type="button" className="aw-plan-tl__name truncate" onClick={() => onOpen(i.id)} title={i.keyword}>
                    {i.keyword}
                  </button>
                  <span className="aw-plan-tl__track">
                    <button
                      type="button"
                      className={`aw-plan-tl__bar aw-plan-tl__bar--${i.task_status} ${late ? "is-late" : ""}`}
                      style={{ left, width }}
                      onClick={() => onOpen(i.id)}
                      aria-label={`${i.keyword}: ${shortDate(s.from, today)} to ${shortDate(s.to, today)}`}
                    />
                    <span className="aw-plan-tl__label" style={{ left: left + width + DAY_PX / HALF }}>
                      <Avatar id={assigneeKey(i)} people={people} />
                      {shortDate(s.to, today)}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        ))}
        <span className="aw-plan-tl__today" style={{ left: `calc(var(--tl-name) + ${todayX}px)` }} aria-hidden="true">
          <span>Today</span>
        </span>
      </div>
      {undated ? <p className="aw-micro">{undated === 1 ? "1 piece has" : `${undated} pieces have`} no due date. Find them in the Board or the Table.</p> : null}
    </div>
  );
}
