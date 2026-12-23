"use client";

// One cluster of the Content plan as a page: how much of it is live, its owner, launch date and brief, then its pieces.

import { useCallback, useEffect, useRef } from "react";
import type { PlanCluster } from "@/lib/contentPlanDb";
import { clusterShare } from "@/lib/planView";
import { peek, putStash, useStash } from "@/lib/stash";
import { DateField, Dropdown } from "../Pickers";
import { Prop, TextArea } from "../ui";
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

/** The brief saves when the person leaves the box or the page. Until a save goes through, what they typed is kept. */
function Brief({ cluster, canEdit, onSave }: { cluster: PlanCluster; canEdit: boolean; onSave: PlanData["saveCluster"] }) {
  const key = `plan:cluster:${cluster.id}:brief`;
  const [typed, setTyped] = useStash<string | null>(key, null);
  const sending = useRef<string | null>(null);

  const save = useCallback(async () => {
    const text = peek<string | null>(key) ?? null;
    if (text === null || text === sending.current) return;
    const brief = text.trim() || null;
    sending.current = text;
    const saved = brief === (cluster.brief ?? null) || (await onSave(cluster, { brief }));
    sending.current = null;
    // More may have been typed while it saved.
    if (saved && peek(key) === text) putStash(key, null);
  }, [key, cluster, onSave]);
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  // The browser's Back takes the page away without leaving the box first.
  useEffect(() => () => void latest.current(), []);

  return (
    <section className="flex flex-col gap-2">
      <label htmlFor="cluster-brief" className="aw-label">
        Brief
      </label>
      <TextArea
        id="cluster-brief"
        rows={4}
        maxLength={BRIEF_MAX}
        disabled={!canEdit}
        placeholder="What this cluster is for, who reads it and what each piece should lead to"
        value={typed ?? cluster.brief ?? ""}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => void save()}
      />
    </section>
  );
}
