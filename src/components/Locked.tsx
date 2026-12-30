"use client";

// What a higher plan has, shown where people would use it and all together on Billing. Which pieces are locked comes
// from the plan's own limits (src/lib/locked.ts).

import { useState } from "react";
import type { PlanUsage } from "@/lib/db";
import { feature, lockedFor, type FeatureId } from "@/lib/locked";
import { PLANS, priceOf } from "@/lib/plans";
import { Figure } from "./Figure";
import { NavIcon } from "./NavIcon";
import { Button, Tag } from "./ui";

/** Opens Billing at the plan cards. */
export function openPlans() {
  window.history.pushState(null, "", "/settings/billing#plans");
  window.dispatchEvent(new PopStateEvent("popstate"));
}
/** Brings the plan cards into view on Billing. */
export const showPlans = () => document.getElementById("plans")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

/** The plan that has it, with a small lock. */
export function PlanTag({ id }: { id: FeatureId }) {
  return (
    <Tag tone="brand">
      <NavIcon name="lock" />
      {PLANS[feature(id).plan].name}
    </Tag>
  );
}

/** One locked piece, in the place it will sit once the plan has it. A lifetime plan can't add it, so it says that instead. */
export function LockedNote({ id, lifetime = false }: { id: FeatureId; lifetime?: boolean }) {
  const f = feature(id);
  return (
    <section className="aw-locked aw-frame" aria-label={f.title}>
      <div className="aw-fig-panel">
        <Figure name={f.figure} />
      </div>
      <div className="aw-locked__body">
        {lifetime ? null : <PlanTag id={id} />}
        <h2 className="text-read font-medium text-ink">{f.title}</h2>
        <p className="text-ui text-muted">{lifetime ? "Lifetime plans don't include this." : f.line}</p>
        {lifetime ? null : (
          <Button variant="secondary" size="sm" className="mt-2" onClick={openPlans}>
            See {PLANS[f.plan].name}
          </Button>
        )}
      </div>
    </section>
  );
}

/** Everything on higher plans: a list by plan, and one large picture of the piece that's picked. */
export function LockedShowcase({ plan }: { plan: PlanUsage }) {
  const locked = lockedFor(plan);
  const [picked, setPicked] = useState<FeatureId | null>(null);
  const f = locked.find((x) => x.id === picked) ?? locked[0];
  if (!f) return null;
  const interval = plan.interval ?? "month";
  return (
    <section className="flex flex-col gap-4">
      <h2 className="aw-h4 mb-0">On higher plans</h2>
      <div className="aw-show aw-frame">
        <div className="aw-show__list">
          {[...new Set(locked.map((x) => x.plan))].map((id) => (
            <div key={id} role="group" aria-label={PLANS[id].name}>
              <div className="aw-show__plan">
                <span className="text-lead font-medium text-ink">{PLANS[id].name}</span>
                <span className="aw-num text-ui text-muted">${priceOf(id, interval)}/mo</span>
              </div>
              {locked
                .filter((x) => x.plan === id)
                .map((x) => (
                  <button key={x.id} type="button" aria-pressed={x.id === f.id} className={`aw-nav-link ${x.id === f.id ? "is-on" : ""}`} onClick={() => setPicked(x.id)}>
                    <NavIcon name="lock" />
                    {x.title}
                  </button>
                ))}
            </div>
          ))}
        </div>
        <div className="aw-show__stage">
          <Figure key={f.id} name={f.figure} play />
          <div className="aw-show__words" aria-live="polite">
            <h3 className="text-title text-ink">{f.title}</h3>
            <p className="text-lead text-muted">{f.line}</p>
          </div>
          <Button variant="secondary" onClick={showPlans}>
            See {PLANS[f.plan].name}
          </Button>
        </div>
      </div>
    </section>
  );
}

/** The sidebar's way in: the next plan with something this one lacks. On the folded rail it's a lock. */
export function MorePlans({ plan, onOpen, wide = false }: { plan: PlanUsage | null; onOpen: () => void; wide?: boolean }) {
  const f = plan ? lockedFor(plan)[0] : undefined;
  if (!f) return null;
  const label = `More on ${PLANS[f.plan].name}`;
  if (!wide)
    return (
      <button type="button" className="aw-rail__item" title={label} aria-label={label} onClick={onOpen}>
        <NavIcon name="lock" />
      </button>
    );
  return (
    <button type="button" className="aw-more" onClick={onOpen}>
      <span className="aw-fig-panel">
        <Figure name={f.figure} />
      </span>
      <span className="min-w-0">
        <span className="block text-ui font-medium text-ink">{label}</span>
        <span className="block text-note text-muted">See what it adds</span>
      </span>
    </button>
  );
}
