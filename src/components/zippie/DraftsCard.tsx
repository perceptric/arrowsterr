"use client";

// Drafts in a chat with Zippie: the brand's drafts as they are now, by what each needs next. A row opens the draft
// beside the chat.

import { useCallback, useEffect, useState } from "react";
import { DRAFTS_PATH } from "@/lib/appPages";
import { pieceHref } from "@/lib/contentRoutes";
import { localIsoDay } from "@/lib/contentPlan";
import { amountWritten, draftGroups, loadDrafts, type DraftGroupId } from "@/lib/draftList";
import { errorText } from "@/lib/errors";
import { pieceTitle } from "@/lib/planTitles";
import { dayLabel } from "@/lib/planView";
import { currentSupabase } from "@/lib/supa";
import { StatusMark } from "../plan/parts";
import { ErrorNote } from "../ui";
import { usePoll } from "../writer/parts";
import { I, Icon } from "./Cards";
import { useOpenInApp, useZippie } from "./ZippieContext";

const WRITING_POLL_MS = 5000;
/** How many drafts show before "Show all". */
const FIRST = 6;

export function DraftsCard({ brand, siteId, group }: { brand: string; siteId: string; group: DraftGroupId | null }) {
  const [drafts, setDrafts] = useState<Awaited<ReturnType<typeof loadDrafts>> | null>(null);
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const open = useOpenInApp();
  const { where } = useZippie();
  const load = useCallback(async () => {
    try {
      setDrafts(await loadDrafts(currentSupabase(), siteId));
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }, [siteId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the drafts; state is set after they load
    void load();
  }, [load]);
  usePoll(Boolean(drafts?.pieces.some((p) => p.write.kind === "busy")), WRITING_POLL_MS, () => void load());

  if (error && !drafts) return <ErrorNote error={error} onRetry={() => void load()} />;
  if (!drafts) return <div className="zp-card text-ui text-muted">Getting your drafts...</div>;
  const groups = draftGroups(drafts.pieces).filter((g) => !group || g.id === group);
  const total = groups.reduce((sum, g) => sum + g.pieces.length, 0);
  if (!total) return <div className="zp-card text-ui text-muted">No drafts here now.</div>;
  const today = localIsoDay(new Date());
  const shown = groups
    .map((g, i) => {
      const before = groups.slice(0, i).reduce((sum, x) => sum + x.pieces.length, 0);
      return { ...g, count: g.pieces.length, pieces: all ? g.pieces : g.pieces.slice(0, Math.max(0, FIRST - before)) };
    })
    .filter((g) => g.pieces.length > 0);
  return (
    <section className="zp-drafts" aria-label={`Drafts for ${brand}`}>
      {shown.map((g) => (
        <div key={g.id}>
          <h3 className="zp-drafts__group">
            {g.label}
            <span className="aw-num">{g.count}</span>
          </h3>
          <ul>
            {g.pieces.map((p) => {
              const preview = drafts.previews.get(p.id);
              const late = Boolean(p.due_date && p.due_date < today);
              const facts = [p.needs ?? "", p.write.kind === "busy" ? p.write.label : "", amountWritten(preview)].filter(Boolean);
              return (
                <li key={p.id}>
                  <button type="button" className="zp-drafts__row" onClick={() => open(pieceHref(p.id))}>
                    <StatusMark word={p.needs === null ? p.shown : "needs_attention"} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="zp-drafts__title">{preview?.title || pieceTitle(p)}</span>
                      <span className="truncate text-note text-muted">
                        {facts.join(" · ")}
                        {p.due_date ? (
                          <span className={late ? "text-neg" : ""}>
                            {facts.length ? " · " : ""}
                            {late ? "Late, due " : "Due "}
                            {dayLabel(p.due_date, today)}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    {p.next ? <span className="zp-drafts__next">{p.next.label}</span> : null}
                    <Icon d={I.chev} size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <footer className="zp-drafts__foot">
        {total > FIRST && !all ? (
          <button type="button" className="aw-text-link" onClick={() => setAll(true)}>
            Show all {total}
          </button>
        ) : null}
        {/* Drafts opens for the brand picked in the app, so another brand's card leaves it out. */}
        {where.brand === brand ? (
          <button type="button" className="aw-text-link ml-auto" onClick={() => open(DRAFTS_PATH)}>
            Open Drafts
          </button>
        ) : null}
      </footer>
    </section>
  );
}
