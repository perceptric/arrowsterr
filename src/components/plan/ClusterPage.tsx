"use client";

// One cluster of the Content plan as a page: how much of it is live, its owner, launch date and brief, then its pieces.

import { useCallback, useEffect, useRef } from "react";
import { briefState, briefText, type KeptBrief, type PlanCluster } from "@/lib/planClusters";
import { clusterShare } from "@/lib/planView";
import { peek, putStash, useStash } from "@/lib/stash";
import { DateField, Dropdown } from "../Pickers";
import { Button, Prop, TextArea } from "../ui";
import { Avatar, PlanIcon } from "./parts";
import { PlanList } from "./PlanList";
import type { PlanData } from "./usePlanData";

const BRIEF_MAX = 20_000;
const PERCENT = 100;

export function ClusterPage({ cluster, data, brandId, canEdit, onBack, onOpen }: { cluster: PlanCluster; data: PlanData; brandId: string; canEdit: boolean; onBack: () => void; onOpen: (id: string) => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The plan may have been scrolled far down, and the button that opened this page is gone.
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);

  const pieces = (data.pieces ?? []).filter((p) => p.cluster_id === cluster.id);
  const { live, all } = clusterShare(pieces, cluster.id);
  const pct = all ? Math.round((live / all) * PERCENT) : 0;
  const owners = [{ id: "", label: "Nobody" }, ...data.people.list.map((p) => ({ id: p.id, label: p.name }))];
  return (
    <>
      <div className="aw-page-title">
        <button type="button" className="aw-page-title__group flex items-center gap-1 hover:text-ink" onClick={onBack}>
          <PlanIcon name="back" />
          Content plan
        </button>
      </div>
      <header className="aw-plan-cover">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 ref={heading} tabIndex={-1} className="aw-h2 outline-none">
            {cluster.name}
          </h1>
          {cluster.pillar ? <p className="aw-small">Pillar page: {cluster.pillar}</p> : null}
        </div>
        <div className="aw-plan-cover__progress">
          <span className="aw-num text-ink">{pct}%</span>
          <span className="aw-progress">
            <span className="aw-progress__fill" style={{ width: `${pct}%` }} />
          </span>
          <span className="aw-micro">
            {live} of {all} live
          </span>
        </div>
      </header>
      <div>
        <Prop name="Owner">
          {cluster.owner_id ? <Avatar id={cluster.owner_id} people={data.people} /> : null}
          <Dropdown label="Owner" className="aw-dropdown--sm" value={cluster.owner_id ?? ""} options={owners} disabled={!canEdit} onChange={(v) => void data.saveCluster(cluster, { owner_id: v || null })} />
        </Prop>
        <Prop name="Launch">
          <DateField label="Launch" className="aw-dropdown--sm" value={cluster.launch_on ?? ""} disabled={!canEdit} onChange={(v) => void data.saveCluster(cluster, { launch_on: v })} />
        </Prop>
      </div>
      <Brief cluster={cluster} canEdit={canEdit} onSave={data.saveCluster} />
      <section className="flex flex-col gap-2">
        <h2 className="aw-label">Pieces</h2>
        {pieces.length ? <PlanList data={data} pieces={pieces} brandId={brandId} canEdit={canEdit} onOpen={onOpen} /> : <p className="text-muted">No pieces yet.</p>}
      </section>
    </>
  );
}

const briefKey = (id: string) => `plan:cluster:${id}:brief`;

/** The brief saves when the person leaves the box or the page. Until a save goes through, what they typed is kept with the
 *  brief it started from. When that one has changed since, nothing saves by itself and the person picks which to keep. */
function Brief({ cluster, canEdit, onSave }: { cluster: PlanCluster; canEdit: boolean; onSave: PlanData["saveCluster"] }) {
  const key = briefKey(cluster.id);
  const saved = cluster.brief ?? null;
  const [kept, setKept] = useStash<KeptBrief | null>(key, null);
  const changed = briefState(kept, saved) === "changed";
  const box = useRef<HTMLTextAreaElement>(null);

  const send = useCallback(async () => {
    const mine = peek<KeptBrief | null>(key) ?? null;
    const state = briefState(mine, saved);
    if (!mine || state === "changed") return;
    if (state === "saved") return putStash(key, null);
    const brief = briefText(mine.text);
    // While it saves, the page shows this brief as the saved one, so words typed meanwhile start from it.
    putStash(key, { text: mine.text, from: brief });
    const done = await onSave(cluster, { brief }, mine.from);
    const now = peek<KeptBrief | null>(key) ?? null;
    if (!done) putStash(key, { text: (now ?? mine).text, from: mine.from });
    else if (now?.text === mine.text) putStash(key, null);
  }, [key, saved, cluster, onSave]);
  const latest = useRef(send);
  useEffect(() => {
    latest.current = send;
  });
  const turn = useRef<Promise<void>>(Promise.resolve());
  /** One save at a time, each with the words and the saved brief as they are when its turn comes. */
  const save = useCallback(() => {
    turn.current = turn.current.then(() => latest.current());
  }, []);
  // The browser's Back takes the page away without leaving the box first.
  useEffect(() => save, [save]);

  const keepMine = () => {
    putStash(key, { text: kept!.text, from: saved });
    save();
    box.current?.focus();
  };
  const keepTheirs = () => {
    putStash(key, null);
    box.current?.focus();
  };
  return (
    <section className="flex flex-col gap-2">
      <label htmlFor="cluster-brief" className="aw-label">
        Brief
      </label>
      <TextArea
        ref={box}
        id="cluster-brief"
        rows={4}
        maxLength={BRIEF_MAX}
        disabled={!canEdit}
        placeholder="What this cluster is for, who reads it and what each piece should lead to"
        value={kept?.text ?? saved ?? ""}
        onChange={(e) => setKept({ text: e.target.value, from: kept ? kept.from : saved })}
        onBlur={save}
      />
      {changed ? (
        <div className="flex flex-col items-start gap-2">
          <p role="status">{saved ? "Your words aren't saved. The brief changed to this since:" : "Your words aren't saved. The brief was emptied since."}</p>
          {saved ? <p className="aw-plan-theirs">{saved}</p> : null}
          {canEdit ? (
            <div className="flex gap-2">
              <Button size="sm" onClick={keepMine}>
                Save mine
              </Button>
              <Button size="sm" onClick={keepTheirs}>
                {saved ? "Keep this one" : "Keep it empty"}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** Words typed in the brief of a cluster that has gone, so they can still be copied. */
export function UnsavedBrief({ id }: { id: string }) {
  const [kept] = useStash<KeptBrief | null>(briefKey(id), null);
  if (!kept || !briefText(kept.text)) return null;
  return (
    <label className="flex flex-col gap-2">
      <span className="aw-label">Your unsaved brief</span>
      <TextArea rows={4} readOnly value={kept.text} />
    </label>
  );
}
