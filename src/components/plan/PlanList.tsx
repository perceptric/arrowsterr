"use client";

// The Content plan's List (docs/content-plan-rebuild.md, section 2): the pieces in one table, a group of rows for each
// cluster. The volume and due headings sort inside each group. Ticked rows can be written or deleted together. Drafts
// (DraftsTable.tsx) is the same table without groups, with each draft's own title, cluster and words.

import { memo, useMemo, useState } from "react";
import { draftGroup, type DraftPreview } from "@/lib/draftList";
import { bulkWrite, clusterShare, clusterTone, listGroups, shownDay, sortsDown, type ListSort, type PlanPiece } from "@/lib/planView";
import { useStash } from "@/lib/stash";
import { Check } from "../research/shared";
import { NavIcon } from "../NavIcon";
import { Button, IconButton, SortTh, Tag, type Sort } from "../ui";
import { Due, NextStep, OwnerMark, PlanIcon, StatusPill, Volume, type People } from "./parts";
import type { PlanData } from "./usePlanData";

const COLUMNS = 6;
/** A heading on the left of its icon's column, as in Notion: the icon, then the name. */
const Head = ({ icon, children }: { icon: string; children: string }) => (
  <span className="aw-plan-list__head">
    <NavIcon name={icon} />
    {children}
  </span>
);
const PLAN_ORDER: Sort = { key: "rank", desc: false };
const NOTHING: ReadonlySet<string> = new Set();

export function PlanList({
  data,
  pieces,
  brandId,
  canEdit,
  onOpen,
  onCluster,
  onAdd,
  previews,
}: {
  data: PlanData;
  /** The pieces that match the search and the picked cluster. */
  pieces: PlanPiece[];
  brandId: string;
  canEdit: boolean;
  onOpen: (id: string) => void;
  /** Open a cluster's page. Left out on that page, which shows one cluster and needs no groups. */
  onCluster?: (id: string) => void;
  /** Add a piece, from the row under the last one. */
  onAdd?: () => void;
  /** What's written so far, for Drafts. The pieces come in the order to show them. */
  previews?: Map<string, DraftPreview>;
}) {
  const [sort, setSort] = useStash<Sort>(`plan:${brandId}:${previews ? "drafts:" : ""}sort`, PLAN_ORDER);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(NOTHING);
  const drafts = Boolean(previews);
  const groups = useMemo(() => {
    if (drafts && sort.key === PLAN_ORDER.key) return [{ id: "", name: "", pieces }];
    return listGroups(pieces, drafts ? [] : data.clusters, sort.key as ListSort, sort.desc);
  }, [pieces, data.clusters, sort, drafts]);

  // A piece that leaves the list loses its tick, so nothing out of sight is ever written or deleted.
  const picked = canEdit ? pieces.filter((p) => ticked.has(p.id)) : [];
  if (picked.length < ticked.size) setTicked(new Set(picked.map((p) => p.id)));

  /** One way, the other way, then back to the plan's order. */
  const sortBy = (next: Sort) => setSort(sort.key === next.key && sort.desc !== sortsDown(sort.key as ListSort) ? PLAN_ORDER : next);

  const tick = (list: PlanPiece[], on: boolean) =>
    setTicked((now) => {
      const next = new Set(now);
      for (const p of list) if (on) next.add(p.id);
      else next.delete(p.id);
      return next;
    });
  const [tickOne] = useState(() => (p: PlanPiece, on: boolean) => tick([p], on));

  const tickAll = (list: PlanPiece[], label: string, className = "") => {
    const n = list.filter((p) => ticked.has(p.id)).length;
    return (
      <label className={`aw-plan-list__pick ${className}`}>
        <Check label={label} checked={n === list.length} some={n > 0} onChange={(on) => tick(list, on)} />
      </label>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="@container">
        <table className={`aw-plan-list ${picked.length ? "has-ticks" : ""}`}>
          <thead>
            <tr>
              {canEdit ? <th className="aw-plan-list__col w-8 p-0">{tickAll(pieces, "Select all pieces")}</th> : null}
              <th className={`aw-plan-list__col ${canEdit ? "pl-0" : ""}`}>
                <Head icon="doc">Title</Head>
              </th>
              <th className="aw-plan-list__col w-[17%] @max-2xl:hidden">
                <Head icon="spark">Status</Head>
              </th>
              {drafts ? (
                <th className="aw-plan-list__col w-[13%] @max-2xl:hidden">
                  <Head icon="layers">Cluster</Head>
                </th>
              ) : (
                <SortTh id="volume" sort={sort} onSort={sortBy} className="aw-plan-list__col w-[11%] @max-2xl:hidden">
                  <Head icon="search">Volume</Head>
                </SortTh>
              )}
              <th className="aw-plan-list__col w-[9%] @max-2xl:hidden">
                <Head icon="user">Owner</Head>
              </th>
              <SortTh id="due" sort={sort} onSort={sortBy} text ways={["soonest first", "latest first"]} className="aw-plan-list__col w-[10%] @max-2xl:hidden">
                <Head icon="calendar">Due</Head>
              </SortTh>
              {drafts ? <th className="aw-plan-list__col w-[8%] text-right @max-2xl:hidden">Words</th> : null}
              <th className="aw-plan-list__col w-[13%]">
                <span className="sr-only">Next step</span>
              </th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.id}>
              {onCluster ? (
                <tr>
                  <th scope="rowgroup" colSpan={COLUMNS + Number(canEdit)} className={`aw-plan-list__group @max-2xl:pr-0 ${canEdit ? "pl-0" : ""}`}>
                    <span className="flex items-center gap-2">
                      {canEdit ? tickAll(g.pieces, `Select all in ${g.name}`, "aw-plan-list__pick--row -mr-2") : null}
                      <GroupName id={g.id} name={g.name} onOpen={onCluster} />
                      <span className="aw-num">{g.pieces.length}</span>
                      {g.id ? <Live id={g.id} pieces={data.pieces ?? []} /> : null}
                    </span>
                  </th>
                </tr>
              ) : null}
              {g.pieces.map((p) => (
                <Row key={p.id} piece={p} draft={previews ? (previews.get(p.id) ?? NO_PREVIEW) : undefined} cluster={previews && data.clusters.find((c) => c.id === p.cluster_id)?.name} people={data.people} today={data.today} ticked={ticked.has(p.id)} onTick={canEdit ? tickOne : undefined} onAct={data.act} onOpen={onOpen} />
              ))}
            </tbody>
          ))}
        </table>
        {onAdd && canEdit ? (
          <button type="button" className="aw-plan-list__add" onClick={onAdd}>
            <PlanIcon name="plus" />
            Add piece
          </button>
        ) : null}
      </div>
      <span className="sr-only" role="status">
        {picked.length ? `${picked.length} selected` : ""}
      </span>
      {picked.length ? <Bulk picked={picked} data={data} onClear={() => setTicked(NOTHING)} /> : null}
    </div>
  );
}

function GroupName({ id, name, onOpen }: { id: string; name: string; onOpen: (id: string) => void }) {
  if (!id) return <span className="aw-plan-list__name bg-surface-2 text-muted">{name}</span>;
  return (
    <button type="button" className={`aw-plan-list__name aw-tone--${clusterTone(id)}`} title={`Open ${name}`} onClick={() => onOpen(id)}>
      {name}
    </button>
  );
}

/** How much of a cluster is live, counting pieces a search hides. */
function Live({ id, pieces }: { id: string; pieces: PlanPiece[] }) {
  const { live, all } = clusterShare(pieces, id);
  return (
    <span className="ml-auto text-note font-normal text-muted">
      {live} of {all} live
    </span>
  );
}

const NO_PREVIEW: DraftPreview = { title: null, headings: [], words: 0, written: null, at: null };

/** Where a draft stands, in the words of what it needs next (DRAFT_GROUPS). */
function DraftStatus({ piece: p }: { piece: PlanPiece }) {
  if (p.write.kind === "busy")
    return (
      <Tag tone="warn">
        <span className="aw-spin" aria-hidden="true" />
        {p.write.label}
      </Tag>
    );
  if (draftGroup(p) === "outline") return <Tag>Outline to review</Tag>;
  return <StatusPill piece={p} />;
}

type RowProps = {
  piece: PlanPiece;
  /** In Drafts only: what's written, and the cluster's name. */
  draft?: DraftPreview;
  cluster?: string;
  people: People;
  today: string;
  ticked: boolean;
  onTick?: (p: PlanPiece, on: boolean) => void;
  onAct: (p: PlanPiece) => void;
  onOpen: (id: string) => void;
};

/** One piece. A click anywhere but the tick and the next step opens it; its title is the button for the keyboard. */
const Row = memo(function Row({ piece: p, draft, cluster, people, today, ticked, onTick, onAct, onOpen }: RowProps) {
  const day = shownDay(p);
  const title = draft?.title || p.keyword;
  const status = draft ? <DraftStatus piece={p} /> : <StatusPill piece={p} />;
  const due = <Due date={day} today={today} late={Boolean(p.shown !== "published" && day && day < today)} />;
  return (
    // The second click of a double click on a next step can land here once rows have moved. It opens nothing.
    <tr className="aw-plan-list__row" onClick={(e) => e.detail <= 1 && onOpen(p.id)}>
      {onTick ? (
        <td className="p-0" onClick={(e) => e.stopPropagation()}>
          <label className="aw-plan-list__pick aw-plan-list__pick--row">
            <Check label={`Select ${p.keyword}`} checked={ticked} onChange={(on) => onTick(p, on)} />
          </label>
        </td>
      ) : null}
      <th scope="row" className={`aw-plan-list__piece ${onTick ? "pl-0" : ""}`}>
        <span className="flex min-w-0 flex-col gap-1 @max-2xl:py-2">
          <button type="button" className="aw-plan-list__title" title={title}>
            <NavIcon name="doc" />
            <span>{title}</span>
          </button>
          <span className="hidden flex-wrap items-center gap-x-2 gap-y-1 @max-2xl:flex">
            {status}
            {due}
          </span>
        </span>
      </th>
      <td className="@max-2xl:hidden">
        <span className="flex" title={p.needs ?? undefined}>
          {status}
        </span>
      </td>
      <td className="@max-2xl:hidden">
        <span className="flex">{draft ? <span className="truncate text-muted">{cluster}</span> : <Volume value={p.volume} />}</span>
      </td>
      <td className="@max-2xl:hidden">
        <span className="flex">
          <OwnerMark piece={p} people={people} />
        </span>
      </td>
      <td className="@max-2xl:hidden">
        <span className="flex">{due}</span>
      </td>
      {draft ? <td className="aw-num text-right text-muted @max-2xl:hidden">{draft.words ? draft.words.toLocaleString("en-US") : "–"}</td> : null}
      <td className="text-right @max-2xl:px-0" onClick={(e) => e.stopPropagation()}>
        <NextStep piece={p} onAct={() => onAct(p)} />
      </td>
    </tr>
  );
});

/** What to do with the ticked pieces. */
function Bulk({ picked, data, onClear }: { picked: PlanPiece[]; data: PlanData; onClear: () => void }) {
  const ids = picked.map((p) => p.id);
  const { start, why } = bulkWrite(picked);
  const none = !start.length;
  return (
    <div className="aw-plan-bulk" role="group" aria-label="Selected pieces">
      <span className="mr-2 whitespace-nowrap font-medium">{picked.length} selected</span>
      <Button size="sm" aria-disabled={none} title={none ? `None can start: ${why}` : undefined} onClick={none ? undefined : async () => (await data.writeMany(ids)) && onClear()}>
        {data.noWriter ? "Upgrade" : "Write"}
      </Button>
      <Button size="sm" className="text-neg" onClick={() => void data.remove(ids)}>
        Delete
      </Button>
      <IconButton label="Clear selection" size="sm" onClick={onClear}>
        <PlanIcon name="close" />
      </IconButton>
    </div>
  );
}
