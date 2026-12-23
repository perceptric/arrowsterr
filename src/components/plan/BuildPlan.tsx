"use client";

// Building the plan from keyword research, on top of whichever screen is open. A run works on the server, so it goes on
// when the page closes, and its pieces land here once. Only a click starts one.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { addCalendarItems, keywordRunResult, listKeywordRuns, saveKeywordRunResult, saveSite, type KeywordRun, type Profile, type Site } from "@/lib/db";
import { buildOffer, failedRun, isRunning, planRows, stepIndex, STEPS, toItem, type Offer, type Refresh } from "@/lib/planBuild";
import { nextMonday, schedulePlan } from "@/lib/research";
import type { RunAuth } from "@/lib/runner";
import { putStash, useStash } from "@/lib/stash";
import { askConfirm } from "../Dialogs";
import { pageError, post, StopButton } from "../research/shared";
import { ErrorNote } from "../ui";
import { usePoll } from "../writer/parts";
import { Sections } from "./parts";

const RUNNING_POLL_MS = 4000;
/** How often to look for a build a teammate started. */
const IDLE_POLL_MS = 30_000;
const ABOUT = { icon: "board", kind: "Content plan" } as const;

/** Runs whose pieces this tab has put on the plan, and sites whose old topic bank it has moved, so neither happens twice. */
const landed = new Set<string>();
const moved = new Set<string>();

type Problem = { error: unknown; retry: () => void };
export type PlanBuild = {
  offer: Offer;
  /** True from a click until its answer. */
  busy: boolean;
  build: () => void;
  /** Asks first, for a small link that's easy to click by mistake. */
  askToBuild: () => void;
  /** Puts the last plan's pieces back, or null when there's no plan to put back. */
  restore: (() => void) | null;
  onUpgrade: (() => void) | null;
  /** The build's progress and problems, for the top of the page. */
  notes: ReactNode;
};

type Args = {
  sb: SupabaseClient;
  auth: RunAuth;
  site: Site;
  brandId: string;
  canEdit: boolean;
  refresh?: Refresh;
  /** Read the plan again. */
  reload: () => unknown;
  /** Finish a delete that can still be undone. */
  settle: () => Promise<void>;
};

export function usePlanBuild({ sb, auth, site, brandId, canEdit, refresh, reload, settle }: Args): PlanBuild {
  const { workspaceId } = auth;
  const paid = Boolean(refresh?.paid);
  const [runs, setRuns] = useStash<KeywordRun[] | null>(`agentic:${site.id}:runs`, null);
  const [now, setNow] = useState(() => Date.now());
  const [problem, setProblem] = useState<Problem | null>(null);
  const [closed, setClosed] = useStash(`plan:${brandId}:build-closed`, "");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const refreshPlan = useRef(reload);
  useEffect(() => {
    refreshPlan.current = reload;
  });

  const read = useCallback(async () => {
    const list = await listKeywordRuns(sb, site.id);
    setRuns(list);
    setNow(Date.now());
    return list;
  }, [sb, site.id, setRuns]);
  /** Reads the runs, and says so when they've never been read. A later poll that fails changes nothing. */
  const load = useCallback(() => {
    void read().then(
      () => setProblem((p) => (p?.retry === load ? null : p)),
      (error) => setProblem((p) => p ?? { error, retry: load }),
    );
  }, [read]);
  useEffect(load, [load]);

  const run = runs?.find((r) => isRunning(r, now)) ?? null;
  usePoll(Boolean(run), RUNNING_POLL_MS, () => void read().catch(() => {}));
  usePoll(!run, IDLE_POLL_MS, () => void read().catch(() => {}));

  // The server puts most plans' pieces on the plan itself, so read it again when a run ends.
  const wasRunning = useRef("");
  useEffect(() => {
    if (wasRunning.current && !run) refreshPlan.current();
    wasRunning.current = run?.id ?? "";
  }, [run]);

  /** Put a finished run's pieces on the plan: the first plan with dates, a refresh as ideas. Ones already there stay as they are. */
  const land = useCallback(
    async (r: KeywordRun, first: boolean) => {
      landed.add(r.id);
      try {
        const result = await keywordRunResult(sb, r.id);
        if (!result.banked) {
          const rows = planRows(result);
          await addCalendarItems(sb, workspaceId, (first ? schedulePlan(rows, nextMonday()) : rows).map((row) => toItem(site.id, row)));
          await saveKeywordRunResult(sb, r.id, { ...result, banked: true });
        }
        setProblem(null);
        refreshPlan.current();
      } catch {
        setProblem({ error: "Your plan is ready, but its pieces couldn't be added.", retry: () => void land(r, first) });
      }
    },
    [sb, workspaceId, site.id],
  );
  useEffect(() => {
    if (!canEdit || !runs) return;
    const done = runs.filter((r) => r.status === "done");
    for (const r of done) if (!r.banked && !landed.has(r.id)) void land(r, r.id === done[done.length - 1].id);
  }, [runs, canEdit, land]);

  // Keywords saved in the old topic bank move onto the plan as ideas, once. The site is read again, so nothing newer is lost.
  const hasBank = Boolean(site.profile.bank?.length);
  useEffect(() => {
    if (!canEdit || !hasBank || moved.has(site.id)) return;
    moved.add(site.id);
    const move = async () => {
      const { data, error } = await sb.from("sites").select("name, profile").eq("id", site.id).single();
      if (error) throw new Error(error.message);
      const fresh = data as { name: string; profile: Profile };
      const next = { ...site, ...fresh, profile: { ...fresh.profile, bank: undefined } };
      if (fresh.profile.bank?.length) {
        await addCalendarItems(sb, workspaceId, fresh.profile.bank.map((row) => toItem(site.id, row)));
        await saveSite(sb, next);
      }
      putStash(`site:${brandId}`, next);
      refreshPlan.current();
    };
    // They're still in the bank, so the next visit tries again.
    move().catch(() => moved.delete(site.id));
  }, [canEdit, hasBank, site, sb, workspaceId, brandId]);

  /** Do one thing at a time, so a double click does it once. */
  async function once(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function start() {
    setProblem(null);
    try {
      // Another tab or a teammate may have started one since.
      const { kind } = buildOffer(await read(), paid, Date.now());
      if (kind !== "build" && kind !== "refresh") return;
      await post(auth, "/api/research/agentic", { siteId: site.id });
      await read();
    } catch (error) {
      // The answer can get lost after the build has started.
      const after = await read().catch(() => null);
      if (after?.some((r) => isRunning(r))) return;
      // A plan's limit has its own note, on top of every page.
      const words = pageError(error);
      if (words) setProblem({ error: words, retry: build });
    }
  }
  const build = () => void once(start);

  const offer = buildOffer(runs, paid, now);
  const askToBuild = () =>
    void once(async () => {
      const again = offer.kind === "refresh";
      const text = `It finds the keywords that bring buyers${again ? " you don't have yet" : ""}. Pieces on the plan stay as they are.`;
      if (await askConfirm({ title: again ? "Refresh my plan" : "Build my plan", text, action: again ? "Refresh plan" : "Build plan", danger: false, about: ABOUT })) await start();
    });

  const lastDone = runs?.find((r) => r.status === "done");
  const restore = () =>
    void once(async () => {
      if (!lastDone) return;
      setProblem(null);
      try {
        const result = await keywordRunResult(sb, lastDone.id);
        const rows = schedulePlan(planRows({ ...result, approved: [] }), nextMonday());
        await settle();
        await addCalendarItems(sb, workspaceId, rows.map((row) => toItem(site.id, row)));
        await refreshPlan.current();
      } catch (e) {
        setProblem({ error: pageError(e), retry: restore });
      }
    });

  async function stop(id: string) {
    if (!(await askConfirm({ title: "Stop building the plan?", text: "You can start it again.", action: "Stop", about: ABOUT }))) return;
    try {
      await post(auth, "/api/research/agentic", { action: "stop", runId: id });
    } catch (e) {
      setProblem({ error: pageError(e), retry: () => void stop(id) });
    }
    load();
  }

  const failed = canEdit && !problem ? failedRun(runs, now) : null;
  const canBuild = offer.kind === "build" || offer.kind === "refresh";
  const notes = (
    <>
      {problem && (canEdit || runs) ? <ErrorNote error={problem.error} onRetry={problem.retry} onClose={() => setProblem(null)} /> : null}
      {failed && failed.id !== closed ? <ErrorNote error="Your plan couldn't be finished." onRetry={canBuild ? build : undefined} onClose={() => setClosed(failed.id)} /> : null}
      {run ? <Progress run={run} onStop={canEdit ? () => void stop(run.id) : undefined} /> : null}
    </>
  );
  return { offer, busy, build, askToBuild, restore: canEdit && lastDone && !run ? restore : null, onUpgrade: refresh?.onUpgrade ?? null, notes };
}

function Progress({ run, onStop }: { run: KeywordRun; onStop?: () => void }) {
  const at = stepIndex(run.step);
  return (
    <section className="aw-frame" aria-label="Building your plan">
      <div className="flex flex-wrap items-center gap-3 px-4 pt-3">
        <span className="aw-spin" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-lead font-medium text-ink">Building your plan</p>
          <p className="text-ui text-muted" role="status">
            {STEPS[at]}, step {at + 1} of {STEPS.length}. It goes on when you leave this page.
          </p>
        </div>
        {onStop ? <StopButton onStop={onStop} /> : null}
      </div>
      <div className="pb-3" aria-hidden="true">
        <Sections total={STEPS.length} done={at} stopped={false} />
      </div>
    </section>
  );
}
