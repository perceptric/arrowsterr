"use client";

// The Content plan (docs/content-plan-rebuild.md): everything a brand plans, writes and publishes, on one page. The
// title, search and Add piece sit on top, then the screens and the clusters, each a ring that fills as its pieces go live.

import { useCallback, useEffect, useState } from "react";
import { clusterTone } from "@/lib/covers";
import type { PlanCluster } from "@/lib/contentPlanDb";
import type { Site } from "@/lib/db";
import { clusterShare, matches, type PlanPiece } from "@/lib/planView";
import type { RunAuth } from "@/lib/runner";
import { useStash } from "@/lib/stash";
import { currentSupabase } from "@/lib/supa";
import type { View } from "@/lib/view";
import { EmptyNote, EmptyScreen } from "../Figure";
import { Dropdown } from "../Pickers";
import type { Refresh } from "../research/EditorialCalendar";
import type { WriterAccess } from "../research/shared";
import { Button, ErrorNote, Seg, Thinking } from "../ui";
import { useBrandSite } from "../writer/parts";
import { OPEN_TASK_EVENT, TASK_PARAM } from "./ContentPlanPage";
import { PlanIcon, type PlanIconName } from "./parts";
import { PlanBoard } from "./PlanBoard";
import { openPiece, PlanNotReady, usePlanData } from "./usePlanData";

export type PlanScreen = "board" | "list" | "calendar";
/** The screens there are so far, in order. */
const SCREENS: { id: PlanScreen; label: string; icon: PlanIconName }[] = [{ id: "board", label: "Board", icon: "board" }];

/** How many clusters show as rings before the rest go in a menu. */
const RINGS = 6;

type Props = {
  view: View;
  auth: RunAuth;
  canEdit: boolean;
  refresh?: Refresh;
  writer?: WriterAccess;
};

export function PlanPage({ view, auth, canEdit, writer }: Props) {
  const [sb] = useState(() => currentSupabase());
  const { site, error } = useBrandSite(sb, view.brand, canEdit);
  usePieceLinks();
  if (site === undefined) return <Thinking text="Opening the content plan" />;
  if (!site)
    return error ? (
      <ErrorNote error={error} />
    ) : (
      <EmptyScreen figure="dish" title="Add your site first">
        The plan lists the pages for the brand&apos;s website.
      </EmptyScreen>
    );
  return <Plan sb={sb} auth={auth} site={site} brandId={view.brand.id} canEdit={canEdit} writer={writer} />;
}

/** Links that name a piece open it: /content-plan?task=<id> from an email, and an Inbox alert while the plan is open. */
function usePieceLinks() {
  const follow = useCallback((id: string | null) => {
    // Tidy the address first, so Back comes to the plan and not to the link again.
    const params = new URLSearchParams(window.location.search);
    if (params.has(TASK_PARAM)) {
      params.delete(TASK_PARAM);
      window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
    }
    if (id) openPiece(id);
  }, []);
  useEffect(() => {
    follow(new URLSearchParams(window.location.search).get(TASK_PARAM));
    const onAlert = (e: Event) => follow((e as CustomEvent<string>).detail);
    window.addEventListener(OPEN_TASK_EVENT, onAlert);
    return () => window.removeEventListener(OPEN_TASK_EVENT, onAlert);
  }, [follow]);
}

function Plan({ sb, auth, site, brandId, canEdit, writer }: { sb: ReturnType<typeof currentSupabase>; auth: RunAuth; site: Site; brandId: string; canEdit: boolean; writer?: WriterAccess }) {
  const data = usePlanData({ sb, auth, site, brandId, canEdit, writer });
  const [lastScreen, setScreen] = useStash<PlanScreen>(`plan:${brandId}:screen`, "board");
  const [filter, setFilter] = useStash(`plan:${brandId}:find`, { q: "", cluster: "" });
  const [adding, setAdding] = useState(false);

  if (!data.pieces) return data.error ? <ErrorNote error={data.error} onRetry={data.reload} /> : <Thinking text="Opening the content plan" />;

  const waiting = data.error instanceof PlanNotReady;
  const editable = canEdit && !waiting;
  if (adding && !editable) setAdding(false);
  const screen = SCREENS.some((s) => s.id === lastScreen) ? lastScreen : SCREENS[0].id;
  const used = data.clusters.filter((c) => clusterShare(data.pieces!, c.id).all > 0);
  // A cluster that has gone since the last visit filters nothing.
  const cluster = used.some((c) => c.id === filter.cluster) ? filter.cluster : "";
  const nameOf = (id: string | null) => data.clusters.find((c) => c.id === id)?.name ?? "";
  const shown = data.pieces.filter((p) => matches(p, { q: filter.q, cluster }, nameOf));
  const empty = !data.pieces.length && !adding;

  const startAdding = () => {
    // A search would hide the new piece.
    setFilter({ q: "", cluster });
    setScreen("board");
    setAdding(true);
  };
  const add = (text: string) => data.add(text, { cluster_id: cluster || null });

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="aw-h2">Content plan</h1>
        {empty ? null : (
          <div className="flex items-center gap-2 max-md:w-full">
            <label className="aw-plan-search max-md:flex-1">
              <PlanIcon name="search" />
              <input type="search" className="aw-bare w-full" aria-label="Search pieces" placeholder="Search" value={filter.q} onChange={(e) => setFilter({ q: e.target.value, cluster })} />
            </label>
            {editable ? (
              <Button variant="primary" onClick={startAdding}>
                <PlanIcon name="plus" />
                Add piece
              </Button>
            ) : null}
          </div>
        )}
      </header>

      {waiting ? <EmptyNote figure="slow">The new Content plan turns on in a few minutes.</EmptyNote> : null}

      {empty ? (
        <EmptyScreen
          figure="lockers"
          title="No pieces yet"
          action={
            editable ? (
              <Button variant="primary" onClick={startAdding}>
                Add piece
              </Button>
            ) : null
          }
        >
          Each piece is one page for your site, from its keyword to its clicks.
        </EmptyScreen>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <Seg
              label="Screen"
              value={screen}
              onChange={setScreen}
              options={SCREENS.map((s) => ({
                id: s.id,
                label: (
                  <>
                    <PlanIcon name={s.icon} />
                    {s.label}
                  </>
                ),
              }))}
            />
            <Clusters clusters={used} pieces={data.pieces} value={cluster} onPick={(id) => setFilter({ q: filter.q, cluster: id })} />
          </div>
          {!shown.length && !adding ? (
            <EmptyNote
              figure="loupe"
              action={
                <Button size="sm" onClick={() => setFilter({ q: "", cluster: "" })}>
                  Clear search
                </Button>
              }
            >
              No pieces match.
            </EmptyNote>
          ) : (
            <PlanBoard data={data} pieces={shown} canEdit={editable} adding={adding} onAdding={(open) => (open ? startAdding() : setAdding(false))} onAdd={add} onOpen={openPiece} />
          )}
        </>
      )}
      {data.overlays}
    </div>
  );
}

/** The clusters as rings that filter the page. A second click on the picked one shows everything again. */
function Clusters({ clusters, pieces, value, onPick }: { clusters: PlanCluster[]; pieces: PlanPiece[]; value: string; onPick: (id: string) => void }) {
  if (!clusters.length) return null;
  const rest = clusters.slice(RINGS);
  const picked = rest.some((c) => c.id === value);
  const options = [...(picked ? [{ id: "", label: "All clusters" }] : []), ...rest.map((c) => ({ id: c.id, label: c.name }))];
  return (
    <div role="group" aria-label="Clusters" className="flex min-w-0 flex-wrap items-center gap-1">
      {clusters.slice(0, RINGS).map((c) => {
        const { live, all } = clusterShare(pieces, c.id);
        return (
          <button key={c.id} type="button" className="aw-plan-cluster" title={`${live} of ${all} live`} aria-pressed={value === c.id} onClick={() => onPick(value === c.id ? "" : c.id)}>
            <Ring share={live / all} tone={clusterTone(c.id)} />
            <span className="truncate">{c.name}</span>
          </button>
        );
      })}
      {rest.length ? <Dropdown label="More clusters" className="aw-dropdown--sm" value={picked ? value : "none"} placeholder={`${rest.length} more`} options={options} onChange={onPick} /> : null}
    </div>
  );
}

const RING_LENGTH = 100;

function Ring({ share, tone }: { share: number; tone: number }) {
  return (
    <svg className={`aw-plan-ring aw-tone--${tone}`} viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="7.5" />
      {share ? <circle className="aw-plan-ring__live" cx="10" cy="10" r="7.5" pathLength={RING_LENGTH} strokeDasharray={`${share * RING_LENGTH} ${RING_LENGTH}`} transform="rotate(-90 10 10)" /> : null}
    </svg>
  );
}
