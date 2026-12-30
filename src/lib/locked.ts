// What a workspace's plan leaves out that a higher one has. Each piece says how to tell from the plan's own limits, so
// the list can't promise something a plan doesn't open. Shown on Billing, in the sidebar and where each one would sit
// (src/components/Locked.tsx).

import { isLifetime, LADDER, PLANS, reportLimits, type Plan, type PlanId, type Track } from "./plans.ts";
import type { FigureName } from "./skillFigures.ts";

type Feature = { figure: FigureName; title: string; line: string; /** Only useful with this toolset. */ track?: Track; open: (l: Plan) => boolean };

const FEATURES = {
  alerts: { figure: "relay", title: "Slack, Teams and Discord alerts", line: "Hear about it in your team's channel when AI starts or stops naming you.", track: "visibility", open: (l) => l.alerts },
  api: { figure: "plug", title: "Zapier and the API", line: "Send your results to Zapier, Google Sheets or your own tools.", open: (l) => l.alerts },
  links: { figure: "vault", title: "Protected report links", line: "Give the reports you share a password and an end date.", open: (l) => reportLimits(l.id).secure },
  history: { figure: "terrain", title: "A full year of history", line: "See how your AI visibility moved over 12 months.", track: "visibility", open: (l) => l.historyDays >= 365 },
  whitelabel: { figure: "stamp", title: "White-label reports", line: "Put your own logo and colors on every report and PDF.", open: (l) => l.reports === "whitelabel" },
  clientKits: { figure: "cabinet", title: "Client Brand Kits", line: "Give each client a kit with their own logo, colors and fonts.", open: (l) => l.reports === "whitelabel" },
  brands: { figure: "lockers", title: "Room for 10 sites", line: "Keep every client in one workspace, with 5 seats for your team.", open: (l) => l.brands >= 10 },
} satisfies Record<string, Feature>;

export type FeatureId = keyof typeof FEATURES;
export type Locked = Omit<Feature, "open" | "track"> & { id: FeatureId; plan: PlanId };

/** The first plan on the price list that has it. */
const firstPlan = (f: Feature) => LADDER.find((id) => f.open(PLANS[id]))!;

export function feature(id: FeatureId): Locked {
  const { figure, title, line } = FEATURES[id];
  return { id, figure, title, line, plan: firstPlan(FEATURES[id]) };
}

/** Everything this workspace could have on a higher plan, the nearest plan first. A lifetime plan only moves on AppSumo, so nothing. */
export function lockedFor(plan: { limits: Plan; open: Record<Track, boolean> }): Locked[] {
  if (isLifetime(plan.limits.id)) return [];
  return (Object.keys(FEATURES) as FeatureId[])
    .filter((id) => {
      const f: Feature = FEATURES[id];
      return !f.open(plan.limits) && (!f.track || plan.open[f.track]);
    })
    .map(feature)
    .sort((a, b) => LADDER.indexOf(a.plan) - LADDER.indexOf(b.plan));
}
