"use client";

// The Content plan's Drafts: the List's table with each draft's own title, what it needs and how much is written, the
// ones that wait on someone first. The dropdown on top shows one kind at a time.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { draftGroups, draftPreviews, type DraftGroupId, type DraftPreview } from "@/lib/draftList";
import type { PlanPiece } from "@/lib/planView";
import { Dropdown } from "../Pickers";
import { usePoll } from "../writer/parts";
import { PlanList } from "./PlanList";
import type { PlanData } from "./usePlanData";

const WRITING_POLL_MS = 5000;

/** What's written for these pieces, read again when one moves on and while one is being written. */
function usePreviews(sb: SupabaseClient, pieces: PlanPiece[]): Map<string, DraftPreview> {
  const [previews, setPreviews] = useState<Map<string, DraftPreview>>(new Map());
  const at = JSON.stringify(pieces.map((p) => [p.id, p.write]).sort());
  const load = useCallback(async () => {
    const ids = (JSON.parse(at) as [string][]).map(([id]) => id);
    // A row without its title and words still says what the piece is, so a failed read shows nothing of its own.
    const read = await draftPreviews(sb, ids).catch(() => null);
    if (read) setPreviews(read);
  }, [sb, at]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the previews; state is set after they load
    void load();
  }, [load]);
  usePoll(pieces.some((p) => p.write.kind === "busy"), WRITING_POLL_MS, () => void load());
  return previews;
}

type Props = { sb: SupabaseClient; data: PlanData; pieces: PlanPiece[]; brandId: string; canEdit: boolean; onOpen: (id: string) => void };

export function DraftsTable({ sb, pieces, ...rest }: Props) {
  const previews = usePreviews(sb, pieces);
  const groups = useMemo(() => draftGroups(pieces), [pieces]);
  const [pick, setPick] = useState<DraftGroupId | "all">("all");
  // A kind that has just emptied shows every draft again.
  const only = groups.some((g) => g.id === pick) ? pick : "all";
  const shown = groups.filter((g) => only === "all" || g.id === only).flatMap((g) => g.pieces);
  return (
    <div className="flex flex-col gap-2">
      {groups.length > 1 ? (
        <Dropdown
          label="Show"
          className="aw-dropdown--bar self-start"
          value={only}
          onChange={setPick}
          options={[{ id: "all" as const, label: `All drafts ${pieces.length}` }, ...groups.map((g) => ({ id: g.id, label: `${g.label} ${g.pieces.length}` }))]}
        />
      ) : null}
      <PlanList pieces={shown} previews={previews} {...rest} />
    </div>
  );
}
