"use client";

// The Content plan's Drafts: the List's table with each draft's own title, what it needs and how much is written, the
// ones that wait on someone first. The dropdown on top shows one kind at a time.

import { useMemo, useState } from "react";
import { draftGroups, type DraftGroupId } from "@/lib/draftList";
import type { PlanPiece } from "@/lib/planView";
import { Dropdown } from "../Pickers";
import { PlanList } from "./PlanList";
import type { PlanData } from "./usePlanData";

type Props = { data: PlanData; pieces: PlanPiece[]; brandId: string; canEdit: boolean; onOpen: (id: string) => void };

export function DraftsTable({ pieces, ...rest }: Props) {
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
      <PlanList pieces={shown} drafts {...rest} />
    </div>
  );
}
