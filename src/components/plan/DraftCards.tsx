"use client";

// The Content plan's Drafts: a card for each draft with a first look at the page, the ones that wait on someone first.
// The row on top shows one kind at a time. Ticked cards can be written or deleted together, as in the List.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ago, assigneeKey } from "@/lib/contentPlan";
import { amountWritten, draftGroups, draftPreviews, type DraftGroupId, type DraftPreview } from "@/lib/draftList";
import type { PlanPiece } from "@/lib/planView";
import { Check } from "../research/shared";
import { Chip } from "../ui";
import { usePoll } from "../writer/parts";
import { Avatar, Due, NextStep, StatusMark, type People } from "./parts";
import { Bulk } from "./PlanList";
import type { PlanData } from "./usePlanData";

const WRITING_POLL_MS = 5000;
const NOTHING: ReadonlySet<string> = new Set();
/** The lines drawn under each heading, in percent of the page's width. */
const LINES = [
  [100, 92, 60],
  [96, 74],
  [100, 88, 42],
  [94, 66],
  [98, 50],
];

/** What's written for these pieces, read again when one moves on and while one is being written. */
function usePreviews(sb: SupabaseClient, pieces: PlanPiece[]): Map<string, DraftPreview> {
  const [previews, setPreviews] = useState<Map<string, DraftPreview>>(new Map());
  const at = JSON.stringify(pieces.map((p) => [p.id, p.write]).sort());
  const load = useCallback(async () => {
    const ids = (JSON.parse(at) as [string][]).map(([id]) => id);
    // A card without its first look still says what the piece is, so a failed read shows nothing of its own.
    const read = await draftPreviews(sb, ids).catch(() => null);
    if (read) setPreviews(read);
  }, [sb, at]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the previews; state is set after they load
    void load();
  }, [load]);
  usePoll(pieces.some((p) => p.write.kind === "busy"), WRITING_POLL_MS, () => void load());
  return previews;
}

export function DraftCards({ sb, data, pieces, canEdit, onOpen }: { sb: SupabaseClient; data: PlanData; pieces: PlanPiece[]; canEdit: boolean; onOpen: (id: string) => void }) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(NOTHING);
  const previews = usePreviews(sb, pieces);
  const groups = useMemo(() => draftGroups(pieces), [pieces]);
  const [pick, setPick] = useState<DraftGroupId | null>(null);
  // A group that has just emptied shows every draft again.
  const only = groups.some((g) => g.id === pick) ? pick : null;
  const shown = groups.filter((g) => !only || g.id === only);
  const cards = shown.flatMap((g) => g.pieces);
  // A draft that leaves the page loses its tick, so nothing out of sight is ever written or deleted.
  const picked = canEdit ? cards.filter((p) => ticked.has(p.id)) : [];
  if (picked.length < ticked.size) setTicked(new Set(picked.map((p) => p.id)));
  const tick = (id: string, on: boolean) =>
    setTicked((now) => {
      const next = new Set(now);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <div className="flex flex-col gap-4">
      {groups.length > 1 ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
          <Chip on={!only} onClick={() => setPick(null)}>
            All <span className="aw-num opacity-60">{pieces.length}</span>
          </Chip>
          {groups.map((g) => (
            <Chip key={g.id} on={only === g.id} onClick={() => setPick(only === g.id ? null : g.id)}>
              {g.label} <span className="aw-num opacity-60">{g.pieces.length}</span>
            </Chip>
          ))}
        </div>
      ) : null}
      <ul className={`aw-drafts ${picked.length ? "has-ticks" : ""}`}>
        {shown.flatMap((g) =>
          g.pieces.map((p) => (
            <Card
              key={p.id}
              piece={p}
              needs={g.one}
              preview={previews.get(p.id)}
              people={data.people}
              today={data.today}
              ticked={ticked.has(p.id)}
              onTick={canEdit ? (on) => tick(p.id, on) : undefined}
              onAct={() => data.act(p)}
              onOpen={() => onOpen(p.id)}
            />
          )),
        )}
      </ul>
      {picked.length ? <Bulk picked={picked} data={data} onClear={() => setTicked(NOTHING)} /> : null}
    </div>
  );
}

type CardProps = { piece: PlanPiece; needs: string; preview: DraftPreview | undefined; people: People; today: string; ticked: boolean; onTick?: (on: boolean) => void; onAct: () => void; onOpen: () => void };

/** One draft. A click anywhere but the tick and the next step opens it; its title is the button for the keyboard. */
function Card({ piece: p, needs, preview, people, today, ticked, onTick, onAct, onOpen }: CardProps) {
  const owner = assigneeKey(p);
  const title = preview?.title || p.keyword;
  const busy = p.write.kind === "busy" ? p.write.label : "";
  return (
    <li className="aw-draft">
      <Page title={title} preview={preview} piece={p} />
      {onTick ? (
        <label className="aw-draft__pick">
          <Check label={`Select ${p.keyword}`} checked={ticked} onChange={onTick} />
        </label>
      ) : null}
      <div className="aw-draft__about">
        <p className="flex items-center gap-1.5 text-note text-muted">
          <StatusMark word={p.needs === null ? p.shown : "needs_attention"} />
          {needs}
        </p>
        <button type="button" className="aw-draft__title" title={title} onClick={onOpen}>
          {title}
        </button>
        {p.needs ? (
          <p className="aw-draft__why" title={p.needs}>
            {p.needs}
          </p>
        ) : (
          <p className="aw-plan-meta">
            {busy ? <span className="aw-spin" aria-hidden="true" /> : null}
            {[busy, amountWritten(preview), !busy && preview?.at ? edited(preview.at) : ""].filter(Boolean).join(" · ") || p.keyword}
          </p>
        )}
        <div className="aw-draft__foot">
          {owner ? <Avatar id={owner} people={people} /> : null}
          <Due date={p.due_date} today={today} late={Boolean(p.due_date && p.due_date < today)} />
          <NextStep piece={p} onAct={onAct} className="ml-auto" />
        </div>
      </div>
    </li>
  );
}

const edited = (at: string) => {
  const since = ago(at, Date.now());
  return since === "now" ? "Edited now" : `Edited ${since} ago`;
};

/** The top of the page itself: its title and headings, with lines where there's text. The words are on the card already. */
function Page({ title, preview, piece }: { title: string; preview: DraftPreview | undefined; piece: PlanPiece }) {
  const outline = piece.write.kind === "review" || piece.write.kind === "draft";
  // The intro is the first part, and has no heading of its own.
  const done = preview?.written ?? null;
  const filled = (i: number) => !outline && (done === null ? Boolean(preview?.words) : i < done);
  const now = (i: number) => done !== null && i === done;
  const part = (i: number) => (filled(i) ? LINES[i % LINES.length] : now(i) ? [40] : []).map((width, n) => <i key={n} className={now(i) ? "is-now" : ""} style={{ width: `${width}%` }} />);
  return (
    <div className="aw-draft__art" aria-hidden="true">
      <div className="aw-draft__page">
        <b>{title}</b>
        {part(0)}
        {(preview?.headings ?? []).map((h, i) => (
          <span key={`${i}:${h}`} className={outline || filled(i + 1) || now(i + 1) ? "" : "is-next"}>
            {h}
            {part(i + 1)}
          </span>
        ))}
        {!preview?.headings.length ? [1, 2, 3].map((i) => (
              <span key={i} className={filled(0) ? "" : "is-next"}>
                {LINES[i].map((width, n) => (
                  <i key={n} style={{ width: `${width}%` }} />
                ))}
              </span>
            ))
          : null}
      </div>
    </div>
  );
}
