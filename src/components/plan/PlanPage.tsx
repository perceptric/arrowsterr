"use client";

// The Content plan (docs/content-plan-rebuild.md): everything a brand plans, writes and publishes, on one page. The
// title, search and Add piece sit on top, then the screens and the clusters, each a ring that fills as its pieces go live.
// A cluster's or a piece's page takes the plan's place, with its id in the address.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CONTENT_SLUGS, OPEN_TASK_EVENT, planViewKey, type PlanScreen } from "@/lib/contentRoutes";
import { localIsoDay } from "@/lib/contentPlan";
import { clusterTone } from "@/lib/covers";
import type { Site } from "@/lib/db";
import { whoAmI } from "@/lib/docCollab";
import type { PlanCluster } from "@/lib/planClusters";
import { clusterShare, dayLabel, listGroups, matches, planCsv, type PlanPiece } from "@/lib/planView";
import { planClosed, setUrl, urlParams } from "@/lib/researchUrl";
import type { RunAuth } from "@/lib/runner";
import { useStash } from "@/lib/stash";
import type { Refresh } from "@/lib/planBuild";
import { currentSupabase } from "@/lib/supa";
import type { View } from "@/lib/view";
import { EmptyNote, EmptyScreen } from "../Figure";
import { Dropdown, Pop, useAnchoredPop } from "../Pickers";
import { downloadCsv, type WriterAccess } from "../research/shared";
import { Button, ErrorNote, IconButton, Seg, Thinking } from "../ui";
import { AddPanel } from "../writer/AddContent";
import { useBrandSite } from "../writer/parts";
import { goTo } from "../zippie/Cards";
import { AddBox } from "./AddPiece";
import { usePlanBuild, type PlanBuild } from "./BuildPlan";
import { briefKey, ClusterPage } from "./ClusterPage";
import { UnsavedText } from "./KeptBox";
import { LinkedPiece } from "./LinkedPiece";
import { PlanIcon, Ring, type PlanIconName } from "./parts";
import { PiecePage } from "./PiecePage";
import { PlanBoard } from "./PlanBoard";
import { PlanCalendar } from "./PlanCalendar";
import { PlanList } from "./PlanList";
import { useDayDrafts } from "./useDayDrafts";
import { openPiece, PIECE_PARAM, PlanNotReady, usePlanData } from "./usePlanData";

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

/** The Board's add box, among the words typed for the Calendar's days. */
const BOARD = "board";

/** How many clusters show as rings before the rest go in a menu. */
const RINGS = 6;

type Props = {
  view: View;
  auth: RunAuth;
  canEdit: boolean;
  refresh?: Refresh;
  writer?: WriterAccess;
  /** Show another brand of the workspace, for a link to its piece. False when there's no such brand. */
  onBrand: (id: string) => boolean;
};

export function PlanPage({ view, auth, canEdit, refresh, writer, onBrand }: Props) {
  const [sb] = useState(() => currentSupabase());
  const { site, error } = useBrandSite(sb, view.brand, canEdit);
  if (site === undefined) return <Thinking text="Opening the content plan" />;
  if (!site)
    return error ? (
      <ErrorNote error={error} />
    ) : (
      <EmptyScreen figure="dish" title="Add your site first">
        The plan lists the pages for the brand&apos;s website.
      </EmptyScreen>
    );
  return (
    <LinkedPiece sb={sb} auth={auth} site={site} brandId={view.brand.id} canEdit={canEdit} onBrand={onBrand}>
      <Plan sb={sb} auth={auth} site={site} view={view} canEdit={canEdit} refresh={refresh} writer={writer} />
    </LinkedPiece>
  );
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
    // An Inbox alert changes the address on its own, then says so.
    window.addEventListener(OPEN_TASK_EVENT, follow);
    return () => {
      window.removeEventListener("popstate", follow);
      window.removeEventListener(OPEN_TASK_EVENT, follow);
    };
  }, []);
  useLayoutEffect(() => {
    if (open.id || !left.current) return;
    const { y, focus } = left.current;
    left.current = null;
    window.scrollTo(0, y);
    // A piece whose date or status changed on its page is drawn in another place, as a new button with the same words.
    const again = focus?.isConnected ? focus : [...document.querySelectorAll("main button")].find((b) => b.textContent === focus?.textContent);
    if (again instanceof HTMLElement) again.focus({ preventScroll: true });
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

type PlanProps = { sb: ReturnType<typeof currentSupabase>; auth: RunAuth; site: Site; view: View } & Pick<Props, "canEdit" | "refresh" | "writer">;

function Plan({ sb, auth, site, view, canEdit, refresh, writer }: PlanProps) {
  const brandId = view.brand.id;
  const data = usePlanData({ sb, auth, site, brandId, canEdit, writer });
  const [lastScreen, setScreen] = useStash<string>(planViewKey(brandId), "board");
  const [filter, setFilter] = useStash(`plan:${brandId}:find`, { q: "", cluster: "" });
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const drafts = useDayDrafts(brandId);
  const openCluster = useOpenCluster();
  const waiting = data.error instanceof PlanNotReady;
  const editable = canEdit && !waiting && Boolean(data.pieces);
  const plan = usePlanBuild({ sb, auth, site, brandId, canEdit: editable, refresh, reload: data.reload, settle: data.settle });
  const piece = useOpenPiece();
  const userId = useUserId(sb);
  const [seenCluster, setSeenCluster] = useState("");

  if (!data.pieces) return data.error ? <ErrorNote error={data.error} onRetry={data.reload} /> : <Thinking text="Opening the content plan" />;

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
  const cancelAdding = () => {
    drafts.type(BOARD, "");
    setAdding(false);
  };
  const addToBoard = async () => {
    if (await drafts.add(BOARD, (text) => data.add(text, { cluster_id: cluster || null }))) setAdding(false);
  };
  const addOn = async (text: string, due_date: string) => {
    const added = await data.add(text, { cluster_id: cluster || null, due_date });
    if (added) setFilter({ q: "", cluster }); // a search would hide the new piece
    return added;
  };

  /** An upload shows on the Board, where a search or a cluster would hide it. */
  const showUploads = () => {
    setFilter({ q: "", cluster: "" });
    setScreen("board");
    data.reload();
  };
  const otherWays = (
    <>
      <button type="button" className="aw-text-link" onClick={() => goTo("/keywords")}>
        Find ideas
      </button>
      <button type="button" className="aw-text-link" onClick={() => setUploading(true)}>
        Upload a draft
      </button>
    </>
  );

  const addBox = (
    <AddBox
      text={drafts.text(BOARD)}
      onText={(text) => drafts.type(BOARD, text)}
      saving={drafts.sending(BOARD)}
      onSubmit={() => void addToBoard()}
      onClose={() => setAdding(false)}
      onCancel={cancelAdding}
      more={
        <span className="flex flex-wrap gap-x-3 gap-y-1.5 text-ui">
          {otherWays}
          <BuildLink plan={plan} today={data.today} />
        </span>
      }
    />
  );

  const planPage = behind ?? (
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

      {plan.notes}

      {empty ? (
        <EmptyScreen
          figure="lockers"
          title="No pieces yet"
          action={
            editable ? (
              <>
                <EmptyPrimary plan={plan} />
                <Button onClick={startAdding}>Add piece</Button>
                <span className="flex w-full flex-wrap justify-center gap-x-4 gap-y-2 text-ui">
                  {otherWays}
                  <EmptyPlanLink plan={plan} today={data.today} paid={Boolean(refresh?.paid)} />
                </span>
              </>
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
            <PlanBoard data={data} pieces={shown} canEdit={editable} adding={adding} onAdding={(open) => (open ? startAdding() : setAdding(false))} onOpen={openPiece} addBox={addBox} />
          )}
        </>
      )}
      {uploading ? <AddPanel auth={auth} brandId={brandId} siteId={site.id} onClose={() => setUploading(false)} onAdded={showUploads} onOpen={(id) => goTo(`${CONTENT_SLUGS.plan}?doc=${encodeURIComponent(id)}`)} /> : null}
    </div>
  );
  return (
    <>
      <div hidden={Boolean(piece.id)}>{planPage}</div>
      {piece.id ? <PiecePage key={piece.id} id={piece.id} sb={sb} auth={auth} site={site} data={data} view={view} userId={userId} canEdit={editable} onBack={piece.close} detailsOpen={piece.details} /> : null}
      {data.overlays}
    </>
  );
}

/** Building or refreshing the plan, in the box for new pieces: a link when it can start, or the day it next can. */
function BuildLink({ plan: { offer, busy, askToBuild, onUpgrade }, today }: { plan: PlanBuild; today: string }) {
  if (offer.kind === "wait") return <span className="text-muted">Next refresh {dayLabel(localIsoDay(offer.until), today)}</span>;
  if (offer.kind === "upgrade")
    return onUpgrade ? (
      <button type="button" className="aw-text-link" onClick={onUpgrade}>
        Get monthly refreshes
      </button>
    ) : null;
  if (offer.kind !== "build" && offer.kind !== "refresh") return null;
  return (
    <button type="button" className="aw-text-link" disabled={busy} onClick={askToBuild}>
      {offer.kind === "build" ? "Build my plan" : "Refresh my plan"}
    </button>
  );
}

/** The empty plan's main button: build the first plan, or put the last one back. */
function EmptyPrimary({ plan: { offer, busy, build, restore } }: { plan: PlanBuild }) {
  if (restore)
    return (
      <Button variant="primary" disabled={busy} onClick={restore}>
        {busy ? "Restoring" : "Restore my plan"}
      </Button>
    );
  if (offer.kind !== "build") return null;
  return (
    <Button variant="primary" disabled={busy} onClick={build}>
      {busy ? "Starting" : "Build my plan"}
    </Button>
  );
}

/** What the empty plan offers beside its main button: more pieces for an unpaid plan, or the next refresh. */
function EmptyPlanLink({ plan, today, paid }: { plan: PlanBuild; today: string; paid: boolean }) {
  if (plan.offer.kind === "build")
    return !paid && plan.onUpgrade ? (
      <button type="button" className="aw-text-link" onClick={plan.onUpgrade}>
        Get the full 120-item plan
      </button>
    ) : null;
  return <BuildLink plan={plan} today={today} />;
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
