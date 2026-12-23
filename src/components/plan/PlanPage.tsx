"use client";

// The Content plan (docs/content-plan-rebuild.md): everything a brand plans, writes and publishes, on one page. The
// title, search and Add piece sit on top, then the screens and the clusters, each a ring that fills as its pieces go live.
// A cluster's or a piece's page takes the plan's place, with its id in the address.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { clusterTone } from "@/lib/covers";
import type { Site } from "@/lib/db";
import { whoAmI } from "@/lib/docCollab";
import type { PlanCluster } from "@/lib/planClusters";
import { clusterShare, listGroups, matches, planCsv, type PlanPiece } from "@/lib/planView";
import { planClosed, setUrl, urlParams } from "@/lib/researchUrl";
import type { RunAuth } from "@/lib/runner";
import { useStash } from "@/lib/stash";
import { currentSupabase } from "@/lib/supa";
import type { View } from "@/lib/view";
import { EmptyNote, EmptyScreen } from "../Figure";
import { Dropdown, Pop, useAnchoredPop } from "../Pickers";
import type { Refresh } from "../research/EditorialCalendar";
import { downloadCsv, type WriterAccess } from "../research/shared";
import { Button, ErrorNote, IconButton, Seg, Thinking } from "../ui";
import { useBrandSite } from "../writer/parts";
import { briefKey, ClusterPage } from "./ClusterPage";
import { OPEN_TASK_EVENT, planViewKey, TASK_PARAM } from "./ContentPlanPage";
import { UnsavedText } from "./KeptBox";
import { PlanIcon, Ring, type PlanIconName } from "./parts";
import { PiecePage } from "./PiecePage";
import { PlanBoard } from "./PlanBoard";
import { PlanCalendar } from "./PlanCalendar";
import { PlanList } from "./PlanList";
import { useDayDrafts } from "./useDayDrafts";
import { openPiece, PIECE_PARAM, PlanNotReady, usePlanData } from "./usePlanData";

export type PlanScreen = "board" | "list" | "calendar";
/** The screens, in order. */
const SCREENS: { id: PlanScreen; label: string; icon: PlanIconName }[] = [
  { id: "board", label: "Board", icon: "board" },
  { id: "list", label: "List", icon: "list" },
  { id: "calendar", label: "Calendar", icon: "calendar" },
];
/** The old pages save their own tabs under the same key. These two have a new name, and one with no screen here opens the Board. */
const RENAMED = new Map<string, PlanScreen>([
  ["table", "list"],
  ["timeline", "calendar"],
]);
const screenOf = (saved: string): PlanScreen => SCREENS.find((s) => s.id === (RENAMED.get(saved) ?? saved))?.id ?? "board";

/** The address part, and the mark on its history entry, for an open cluster: /content-plan?cluster=<id>. */
const CLUSTER_PARAM = "cluster";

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
  return <Plan sb={sb} auth={auth} site={site} view={view} canEdit={canEdit} writer={writer} />;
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

/** The open cluster's id, or "". The browser's Back closes it. */
function useOpenCluster() {
  const [id, setId] = useState(() => urlParams().get(CLUSTER_PARAM) ?? "");
  useEffect(() => {
    const follow = () => setId(urlParams().get(CLUSTER_PARAM) ?? "");
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);
  const open = (next: string) => {
    setUrl({ [CLUSTER_PARAM]: next }, true, CLUSTER_PARAM);
    setId(next);
  };
  const close = () => {
    if (window.history.state?.aw === CLUSTER_PARAM) return window.history.back();
    // Opened from a link, so the page before it isn't the plan.
    setUrl({}, false);
    setId("");
  };
  return { id, open, close };
}

/** The open piece's id, or "". The plan stays as it was behind it, so Back finds the same place on the page. */
function useOpenPiece() {
  const now = () => ({ id: urlParams().get(PIECE_PARAM) ?? "", details: Boolean(window.history.state?.details) });
  const [open, setOpen] = useState(now);
  /** Where the plan was scrolled to when a piece opened over it, and what had the focus. */
  const left = useRef<{ y: number; focus: Element | null } | null>(null);
  const shown = useRef(open.id);
  useEffect(() => {
    const follow = () => {
      const next = now();
      if (next.id && !shown.current) left.current = { y: window.scrollY, focus: document.activeElement };
      shown.current = next.id;
      setOpen(next);
    };
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);
  useLayoutEffect(() => {
    if (open.id || !left.current) return;
    const { y, focus } = left.current;
    left.current = null;
    window.scrollTo(0, y);
    if (focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true });
  }, [open.id]);
  const close = () => {
    if (window.history.state?.aw === PIECE_PARAM) return window.history.back();
    // Opened from a link, so the page before it isn't the plan.
    window.history.replaceState(null, "", window.location.pathname + planClosed(window.location.search));
    window.dispatchEvent(new PopStateEvent("popstate"));
  };
  return { ...open, close };
}

/** The signed-in person's id, or null until it's known. */
function useUserId(sb: ReturnType<typeof currentSupabase>) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    whoAmI(sb)
      .then((me) => live && setId(me?.id ?? null))
      .catch(() => {}); // comments can be read, and sent once it's known
    return () => {
      live = false;
    };
  }, [sb]);
  return id;
}

function Plan({ sb, auth, site, view, canEdit, writer }: { sb: ReturnType<typeof currentSupabase>; auth: RunAuth; site: Site; view: View; canEdit: boolean; writer?: WriterAccess }) {
  const brandId = view.brand.id;
  const data = usePlanData({ sb, auth, site, brandId, canEdit, writer });
  const [lastScreen, setScreen] = useStash<string>(planViewKey(brandId), "board");
  const [filter, setFilter] = useStash(`plan:${brandId}:find`, { q: "", cluster: "" });
  const [adding, setAdding] = useState(false);
  const drafts = useDayDrafts(brandId);
  const openCluster = useOpenCluster();
  const piece = useOpenPiece();
  const userId = useUserId(sb);
  const [seenCluster, setSeenCluster] = useState("");

  if (!data.pieces) return data.error ? <ErrorNote error={data.error} onRetry={data.reload} /> : <Thinking text="Opening the content plan" />;

  const waiting = data.error instanceof PlanNotReady;
  const editable = canEdit && !waiting;
  if (adding && !editable) setAdding(false);
  const screen = screenOf(lastScreen);
  const used = data.clusters.filter((c) => clusterShare(data.pieces!, c.id).all > 0);
  // A cluster that has gone since the last visit filters nothing.
  const cluster = used.some((c) => c.id === filter.cluster) ? filter.cluster : "";
  const nameOf = (id: string | null) => data.clusters.find((c) => c.id === id)?.name ?? "";
  const shown = data.pieces.filter((p) => matches(p, { q: filter.q, cluster }, nameOf));
  const empty = !data.pieces.length && !adding;

  const clusterPage = data.clusters.find((c) => c.id === openCluster.id);
  if (clusterPage && clusterPage.id !== seenCluster) setSeenCluster(clusterPage.id);
  // One deleted while it's open says so. An address with a cluster of another brand shows the plan.
  const behind = clusterPage || (openCluster.id && openCluster.id === seenCluster) ? (
      <div className="flex flex-col gap-5">
        {clusterPage ? (
          <ClusterPage key={clusterPage.id} cluster={clusterPage} data={data} brandId={brandId} canEdit={editable} onBack={openCluster.close} onOpen={openPiece} />
        ) : (
          <>
            <EmptyNote
              figure="lockers"
              action={
                <Button size="sm" onClick={openCluster.close}>
                  Open Content plan
                </Button>
              }
            >
              This cluster was deleted.
            </EmptyNote>
            <UnsavedText textKey={briefKey(openCluster.id)} label="Your unsaved brief" />
          </>
        )}
      </div>
    ) : null;

  const startAdding = () => {
    // A search would hide the new piece.
    setFilter({ q: "", cluster });
    setScreen("board");
    setAdding(true);
  };
  const pickScreen = (next: PlanScreen) => {
    setScreen(next);
    setAdding(false);
  };
  const exportCsv = () => {
    // An owner is their email, as it's stored. A name stands in where there's none.
    const owner = (p: PlanPiece) => (p.assigned_zippie ? "Zippie" : (p.owner ?? (p.assignee_id ? data.people.name(p.assignee_id) : "")));
    const { head, rows } = planCsv(listGroups(shown, data.clusters, "rank").flatMap((g) => g.pieces), { cluster: nameOf, owner });
    downloadCsv(`editorial-calendar-${site.domain}.csv`, head, rows);
  };
  const add = (text: string) => data.add(text, { cluster_id: cluster || null });
  const addOn = async (text: string, due_date: string) => {
    const added = await data.add(text, { cluster_id: cluster || null, due_date });
    if (added) setFilter({ q: "", cluster }); // a search would hide the new piece
    return added;
  };

  const plan = behind ?? (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="aw-h2">Content plan</h1>
        {empty ? null : (
          <div className="flex items-center gap-2 max-md:w-full">
            <label className="aw-plan-search max-md:flex-1">
              <PlanIcon name="search" />
              <input type="search" className="aw-bare w-full" aria-label="Search pieces" placeholder="Search" value={filter.q} onChange={(e) => setFilter({ q: e.target.value, cluster })} />
            </label>
            <MoreMenu items={[{ label: "Export CSV", run: exportCsv, disabled: !shown.length }]} />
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
              onChange={pickScreen}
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
          ) : screen === "list" ? (
            <PlanList data={data} pieces={shown} brandId={brandId} canEdit={editable} onOpen={openPiece} onCluster={openCluster.open} />
          ) : screen === "calendar" ? (
            <PlanCalendar data={data} pieces={shown} brandId={brandId} canEdit={editable} filtered={Boolean(filter.q.trim() || cluster)} drafts={drafts} onAdd={addOn} onOpen={openPiece} />
          ) : (
            <PlanBoard data={data} pieces={shown} canEdit={editable} adding={adding} onAdding={(open) => (open ? startAdding() : setAdding(false))} onAdd={add} onOpen={openPiece} />
          )}
        </>
      )}
    </div>
  );
  return (
    <>
      <div hidden={Boolean(piece.id)}>{plan}</div>
      {piece.id ? <PiecePage key={piece.id} id={piece.id} sb={sb} auth={auth} site={site} data={data} view={view} userId={userId} canEdit={editable} onBack={piece.close} detailsOpen={piece.details} /> : null}
      {data.overlays}
    </>
  );
}

/** The page's less used actions, behind three dots. */
function MoreMenu({ items }: { items: { label: string; run: () => void; disabled?: boolean }[] }) {
  const { anchor, toggle, close } = useAnchoredPop();
  const button = useRef<HTMLButtonElement>(null);
  const leave = useCallback(() => {
    close();
    button.current?.focus();
  }, [close]);
  return (
    <>
      <IconButton ref={button} label="More" aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={(e) => toggle(e.currentTarget)}>
        <PlanIcon name="more" />
      </IconButton>
      {anchor ? (
        <Pop anchor={anchor} onClose={leave} width={180} label="More" align="end">
          <div className="aw-pop__list" role="menu">
            {items.map((item, i) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className="aw-pop__opt disabled:opacity-50"
                autoFocus={i === 0}
                disabled={item.disabled}
                onClick={() => {
                  leave();
                  item.run();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </Pop>
      ) : null}
    </>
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
