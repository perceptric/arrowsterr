"use client";

import { askConfirm } from "@/components/Dialogs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { keywordRunResult, listKeywordRuns, saveKeywordRunResult, type BankRow, type KeywordRun, type Site } from "@/lib/db";
import { isRunning, isStale, planRows, stepIndex, STEPS } from "@/lib/planBuild";
import { useStash } from "@/lib/stash";
import { StopButton } from "./shared";
import { errorText } from "@/lib/errors";
import { ErrorNote } from "../ui";

/**
 * A content plan in progress. When it finishes, its rows go into the Content Plan through onRows.
 * `first` is true for the brand's first plan, which gets dates; a monthly refresh only adds ideas.
 */
export function PlanProgress({
  sb,
  site,
  refresh,
  onRows,
  onStop,
}: {
  sb: SupabaseClient;
  site: Site;
  refresh: number;
  onRows: (rows: Omit<BankRow, "id" | "added">[], first: boolean) => void;
  /** Stop the running plan. */
  onStop?: (runId: string) => Promise<void>;
}) {
  const [runs, setRuns] = useStash<KeywordRun[] | null>(`agentic:${site.id}:runs`, null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setRuns(await listKeywordRuns(sb, site.id));
      setNow(Date.now());
    } catch (e) {
      setError(errorText(e));
      setRuns([]);
    }
  }, [sb, site.id, setRuns]);

  useEffect(() => {
    // Loading from Supabase on first render, and again when a new plan starts, is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load, refresh]);

  const run = runs?.[0] ?? null;
  const stale = isStale(run, now);
  const running = isRunning(run, now);

  // While a plan is working, check on it every 4 seconds.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [running, load]);

  // Finished plans that are not in the Content Plan yet go there, once.
  useEffect(() => {
    const todo = (runs ?? []).filter((r) => r.status === "done" && !r.banked);
    if (!todo.length) return;
    setRuns((runs ?? []).map((r) => (todo.includes(r) ? { ...r, banked: true } : r)));
    for (const r of todo) {
      const first = !(runs ?? []).some((x) => x.status === "done" && x.id !== r.id && x.created_at < r.created_at);
      keywordRunResult(sb, r.id)
        .then((result) => {
          if (result.banked) return;
          onRows(planRows(result), first);
          return saveKeywordRunResult(sb, r.id, { ...result, banked: true });
        })
        .catch(() => {});
    }
  }, [runs, onRows, setRuns, sb]);

  if (error) return <ErrorNote error={error} />;
  if (run && run.status === "failed" && run.error === "Stopped.") return null;
  if (run && (run.status === "failed" || stale)) return <ErrorNote error={stale ? "The last content plan stopped before it finished." : `Content plan failed: ${run.error ?? "unknown error"}`} />;
  if (!running || !run) return null;

  const at = stepIndex(run.step);
  return (
    <section className="aw-frame">
      <div className="aw-frame__body flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <span className="aw-spin" aria-hidden="true" />
          <span className="aw-h4" role="status" aria-live="polite">
            {run.step || "Starting"}...
          </span>
          {onStop ? (
            <span className="ml-auto">
              <StopButton
                onStop={async () => {
                  if (!(await askConfirm({ title: "Stop building the content plan?", text: "You can start it again.", action: "Stop", about: { icon: "calendar", kind: "Content plan" } }))) return;
                  try {
                    await onStop(run.id);
                  } catch (e) {
                    setError(errorText(e));
                  }
                  load();
                }}
              />
            </span>
          ) : null}
        </div>
        <ol className="flex flex-col gap-2">
          {STEPS.map((s, i) => (
            <li key={s} className={`flex items-center gap-3 text-lead ${i < at ? "text-ink" : i === at ? "font-medium text-brand" : "text-muted"}`}>
              <span className="w-5 text-center" aria-hidden="true">
                {i < at ? "✓" : i === at ? "●" : "○"}
              </span>
              {s}
              <span className="sr-only">{i < at ? "done" : i === at ? "in progress" : "waiting"}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
