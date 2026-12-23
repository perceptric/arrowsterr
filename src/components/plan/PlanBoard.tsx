"use client";

// The Content plan's Board: four columns by status (docs/content-plan-rebuild.md, section 2). Drag a card to move it.

import { Fragment, useState } from "react";
import { isoDay, rankAt } from "@/lib/contentPlan";
import { canMove, PIECE_STATUSES, writerStopped, type PieceStatus } from "@/lib/piece";
import { BOARD_PAGE, boardColumns, type PlanPiece } from "@/lib/planView";
import { Button, Spark } from "../ui";
import { AddPiece } from "./AddPiece";
import { Cover } from "./Cover";
import { Due, OwnerMark, PlanIcon, Sections, StatusPill, StatusWord, Volume, type People } from "./parts";
import type { PlanData } from "./usePlanData";

const HALF = 2;
const labelOf = (status: PieceStatus) => PIECE_STATUSES.find((s) => s.id === status)!.label;
const sum = (days: number[]) => days.reduce((total, n) => total + n, 0);

type Drop = { status: PieceStatus; index: number };

export function PlanBoard({
  data,
  pieces,
  canEdit,
  adding,
  onAdding,
  onAdd,
  onOpen,
}: {
  data: PlanData;
  /** The pieces that match the search and the picked cluster. */
  pieces: PlanPiece[];
  canEdit: boolean;
  adding: boolean;
  onAdding: (open: boolean) => void;
  onAdd: (text: string) => Promise<boolean>;
  onOpen: (id: string) => void;
}) {
  const [today] = useState(() => isoDay(new Date()));
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Drop | null>(null);
  const [limits, setLimits] = useState<Partial<Record<PieceStatus, number>>>({});
  const dragged = dragId ? pieces.find((p) => p.id === dragId) : undefined;

  const endDrag = () => {
    setDragId(null);
    setOver(null);
  };
  const aim = (status: PieceStatus, index: number) => {
    if (over?.status !== status || over.index !== index) setOver({ status, index });
  };

  return (
    <div className="aw-plan-board" role="group" aria-label="Board">
      {boardColumns(pieces).map(({ status, pieces: column }) => {
        const label = labelOf(status);
        const limit = limits[status] ?? BOARD_PAGE;
        const cards = column.slice(0, limit);
        // Places are counted without the card being dragged, which stays where it was until it's dropped.
        const others = cards.filter((p) => p.id !== dragId);
        const takes = Boolean(dragged && canMove(dragged, dragged.write, status));
        const target = takes && over?.status === status ? over.index : null;
        const drop = () => {
          if (dragged && takes) {
            const at = target ?? others.length;
            const rest = column.filter((p) => p.id !== dragged.id);
            if (status !== dragged.shown || at !== column.indexOf(dragged)) void data.move(dragged, status, rankAt(rest, at));
          }
          endDrag();
        };
        return (
          <section
            key={status}
            aria-label={label}
            className={`aw-plan-col aw-plan-col--${status} ${target === null ? "" : "is-over"}`}
            onDragOver={(e) => {
              if (!takes) return;
              e.preventDefault();
              if (target === null) aim(status, others.length);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              drop();
            }}
          >
            <header className="aw-plan-col__head">
              <StatusWord word={status} />
              <span className="aw-num text-muted">{column.length}</span>
            </header>
            <div className="aw-plan-col__cards">
              {status === "planned" && adding ? <AddPiece onAdd={onAdd} onClose={() => onAdding(false)} /> : null}
              {cards.map((p) => {
                const index = others.indexOf(p);
                return (
                  <Fragment key={p.id}>
                    {target !== null && target === index ? <div className="aw-plan-drop" aria-hidden="true" /> : null}
                    <Card
                      piece={p}
                      people={data.people}
                      clicks={data.clicks[p.id]}
                      today={today}
                      draggable={canEdit && status !== "published"}
                      dragging={dragId === p.id}
                      onOpen={() => onOpen(p.id)}
                      onAct={() => void data.act(p)}
                      onDragStart={() => setDragId(p.id)}
                      onDragEnd={endDrag}
                      onDragOver={(e) => {
                        if (!takes || index < 0) return;
                        const box = e.currentTarget.getBoundingClientRect();
                        aim(status, index + Number(e.clientY > box.top + box.height / HALF));
                      }}
                    />
                  </Fragment>
                );
              })}
              {target !== null && target >= others.length ? <div className="aw-plan-drop" aria-hidden="true" /> : null}
            </div>
            {column.length > limit ? (
              <Button variant="ghost" size="sm" className="self-start" onClick={() => setLimits((l) => ({ ...l, [status]: limit + BOARD_PAGE }))}>
                Show more
              </Button>
            ) : null}
            {status === "planned" && canEdit && !adding ? (
              <Button variant="ghost" size="sm" className="self-start" onClick={() => onAdding(true)}>
                <PlanIcon name="plus" />
                New
              </Button>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

/**
 * One piece. Its title is a button that covers the whole card; the next step sits above it as a button of its own.
 * A planned piece is a short row with a square picture, and any other has its cover on top.
 */
function Card({
  piece: p,
  people,
  clicks,
  today,
  draggable,
  dragging,
  onOpen,
  onAct,
  onDragStart,
  onDragEnd,
  onDragOver,
}: {
  piece: PlanPiece;
  people: People;
  clicks: number[] | undefined;
  today: string;
  draggable: boolean;
  dragging: boolean;
  onOpen: () => void;
  onAct: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: (e: React.DragEvent<HTMLElement>) => void;
}) {
  const small = p.shown === "planned";
  // A planned piece keeps its next step out of sight until it's pointed at, unless it needs attention.
  const waits = small && p.needs === null;
  const live = p.shown === "published";
  // A live piece shows the day it went out.
  const date = live && p.published_at ? isoDay(new Date(p.published_at)) : p.due_date;
  const numbers = (
    <>
      <Volume value={p.volume} />
      <Due date={date} late={Boolean(!live && date && date < today)} />
    </>
  );
  const action = p.next ? (
    <Button size="sm" className={`aw-plan-card__act ${p.needs === null ? "" : "text-neg"}`} title={p.needs ?? undefined} aria-label={`${p.next.label}: ${p.keyword}`} onClick={onAct}>
      {p.next.label}
    </Button>
  ) : p.needs === null ? null : (
    <StatusPill piece={p} />
  );
  return (
    <article
      className={`aw-plan-card ${small ? "aw-plan-card--row" : ""} ${dragging ? "is-dragging" : ""}`}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", p.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
    >
      <Cover item={{ id: p.id, cover: p.cover, cluster_id: p.cluster_id ?? null }} image={p.image} size={small ? "thumb" : "card"} />
      {p.shown === "writing" ? <Progress piece={p} /> : null}
      <div className="aw-plan-card__body">
        {/* A double click on the next step can land here once that card has moved away. Its second click opens nothing. */}
        <button type="button" className="aw-plan-card__title" title={p.keyword} onClick={(e) => e.detail <= 1 && onOpen()}>
          {p.keyword}
        </button>
        {live && clicks ? (
          <span className="flex items-end gap-2.5" title="Clicks from Google in 28 days">
            <Spark values={clicks} color="var(--signal-mid)" className="h-[30px] min-w-0 flex-1" />
            <span className="text-note text-muted">
              <span className="aw-num mr-1.5 text-head text-ink">{sum(clicks).toLocaleString("en-US")}</span>
              clicks
            </span>
          </span>
        ) : null}
        <span className="aw-plan-card__foot">
          {numbers}
          <span className="aw-plan-card__end">
            <OwnerMark piece={p} people={people} />
            {waits ? null : action}
          </span>
        </span>
      </div>
      {waits && action ? <span className="aw-plan-card__hover">{action}</span> : null}
    </article>
  );
}

/** How far the draft is. Before its outline there are no sections to count, so one bar stands for all of it. */
function Progress({ piece: p }: { piece: PlanPiece }) {
  const stopped = writerStopped(p, p.write);
  if (!stopped && p.write.kind !== "busy") return null;
  const { total, done } = p.parts?.total ? p.parts : { total: 1, done: 0 };
  return <Sections total={total} done={done} stopped={stopped} />;
}
