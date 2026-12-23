"use client";

// The Inbox in the sidebar: the signed-in user's alerts from the Content plan (assigned, mentioned, ready for review,
// blocked, late). A click opens the piece on the Content plan and marks the alert read.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { ago } from "@/lib/contentPlan";
import { OPEN_TASK_EVENT, pieceHref } from "@/lib/contentRoutes";
import { listAlerts, readAlerts, type Alert } from "@/lib/contentPlanDb";
import { Pop, useAnchoredPop } from "../Pickers";
import { Button } from "../ui";
import { usePoll } from "../writer/parts";
import { PlanIcon } from "./parts";

const POLL_MS = 60_000;
const BADGE_MAX = 9;
const POP_WIDTH = 340;

/** `rail`: as a tile with its name, in the rail. */
export function Inbox({ sb, workspaceId, onOpen, rail = false }: { sb: SupabaseClient; workspaceId: string; onOpen: () => void; rail?: boolean }) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const pop = useAnchoredPop();
  const load = useCallback(async () => {
    setAlerts(await listAlerts(sb, workspaceId));
    setNow(Date.now());
  }, [sb, workspaceId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read of the inbox; state is set after it loads
    load();
  }, [load]);
  usePoll(true, POLL_MS, load);

  const fresh = alerts.filter((a) => !a.read_at);
  const markRead = async (ids: string[]) => {
    const at = new Date().toISOString();
    setAlerts((list) => list.map((a) => (ids.includes(a.id) ? { ...a, read_at: a.read_at ?? at } : a)));
    await readAlerts(sb, ids).catch(() => load());
  };
  const open = (a: Alert) => {
    pop.close();
    if (!a.read_at) markRead([a.id]);
    if (!a.item_id) return;
    const from = window.location.href;
    onOpen();
    // One step for Back, whether or not going to the plan was already one.
    window.history[window.location.href === from ? "pushState" : "replaceState"](null, "", pieceHref(a.item_id));
    window.dispatchEvent(new CustomEvent(OPEN_TASK_EVENT, { detail: a.item_id }));
  };

  return (
    <>
      <button
        type="button"
        className={rail ? "aw-rail__item" : "aw-iconbtn relative"}
        aria-label={fresh.length ? `Inbox, ${fresh.length} new` : "Inbox"}
        title="Inbox"
        aria-expanded={Boolean(pop.anchor)}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          pop.toggle(e.currentTarget);
        }}
      >
        <span className={rail ? "aw-rail__tile" : "contents"}>
          <PlanIcon name="bell" />
          {fresh.length ? <span className="aw-plan-badge absolute -top-1 -right-1">{fresh.length > BADGE_MAX ? `${BADGE_MAX}+` : fresh.length}</span> : null}
        </span>
        {rail ? "Inbox" : null}
      </button>
      {pop.anchor ? (
        <Pop anchor={pop.anchor} onClose={pop.close} width={POP_WIDTH} label="Inbox">
          <div className="aw-plan-inbox">
            <div className="flex items-center justify-between px-3 py-2">
              <span className="aw-label">Inbox</span>
              {fresh.length ? (
                <Button variant="ghost" size="sm" onClick={() => markRead(fresh.map((a) => a.id))}>
                  Mark all read
                </Button>
              ) : null}
            </div>
            {alerts.length ? (
              alerts.map((a) => (
                <button key={a.id} type="button" className={`aw-plan-inbox__item ${a.read_at ? "" : "is-new"}`} onClick={() => open(a)}>
                  <span className="aw-plan-inbox__dot" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{a.text}</span>
                  <span className="shrink-0 text-note font-normal text-faint">{ago(a.created_at, now)}</span>
                </button>
              ))
            ) : (
              <p className="aw-small px-3 pb-3">Nothing new. You&apos;ll see pieces assigned to you, mentions and reviews here.</p>
            )}
          </div>
        </Pop>
      ) : null}
    </>
  );
}
