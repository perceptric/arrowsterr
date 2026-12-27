"use client";

import { PLANS, priceOf, SELF_SERVE, TRACKS, type Interval, type PlanId, type Track } from "@/lib/plans";
import { EmptyScreen } from "./Figure";
import { Button } from "@/components/ui";

// A toolset the plan doesn't have (docs/empty-screens-plan.md): the lock picture, what to add, and the way to add it.
// A one-toolset plan (sold before pricing v9) gets the other toolset by moving to today's version of the same plan. title and pitch let a caller name a smaller piece of a toolset.

/** The plan that adds the missing toolset: the same paid plan with both, or Starter. */
export const addPlanFor = (plan: PlanId): PlanId => (SELF_SERVE.includes(plan) ? plan : "foundation");

export function Glimpse({ track, plan, interval, title, pitch, admin, busy, onBoost, onPlans }: { track: Track; plan: PlanId; interval: Interval; title?: string; pitch?: string; admin: boolean; busy: boolean; onBoost: () => void; onPlans: () => void }) {
  const to = addPlanFor(plan);
  return (
    <EmptyScreen
      figure="padlock"
      title={title ?? TRACKS[track].label}
      action={
        <>
          {admin ? (
            <Button variant="primary" disabled={busy} onClick={onBoost}>
              {busy ? "Opening..." : `Get it on ${PLANS[to].name}, $${priceOf(to, interval)}/mo`}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onPlans}>
            See plans
          </Button>
        </>
      }
    >
      {pitch ?? (admin ? `Add ${TRACKS[track].label} to your plan. One plan change opens it for every brand.` : `Ask an admin to add ${TRACKS[track].label} to the plan.`)}
    </EmptyScreen>
  );
}
