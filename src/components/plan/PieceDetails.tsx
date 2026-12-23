"use client";
import type { PlanPiece } from "@/lib/planView";
import type { View } from "@/lib/view";
import type { PlanData } from "./usePlanData";
/** Placeholder: the real one comes with the merge. */
export const PieceDetails = ({ open, extra }: { piece: PlanPiece; data: PlanData; view: View; canEdit: boolean; open?: boolean; extra?: React.ReactNode; onDeleted: () => void }) => <details open={open}><summary>Details</summary>{extra}</details>;
