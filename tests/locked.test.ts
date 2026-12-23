// The locked features people see (src/lib/locked.ts) match what the plans really open.
import assert from "node:assert/strict";
import { test } from "node:test";
import { feature, lockedFor } from "../src/lib/locked.ts";
import { access, LADDER, limitsFor, PLANS, type PlanId, type Track } from "../src/lib/plans.ts";

const locked = (plan: PlanId, track?: Track) => lockedFor({ limits: limitsFor(plan, track ? { track } : {}), open: access(plan, track) });
const ids = (plan: PlanId, track?: Track) => locked(plan, track).map((f) => f.id);

test("Starter sees Pro's pieces first, then Agency's", () => {
  assert.deepEqual(ids("foundation"), ["alerts", "api", "links", "history", "whitelabel", "clientKits", "brands"]);
  assert.deepEqual(ids("scale"), ["whitelabel", "clientKits", "brands"]);
});

test("the plan named on a lock really opens it", () => {
  for (const plan of Object.keys(PLANS) as PlanId[]) for (const f of locked(plan)) assert.ok(!ids(f.plan).includes(f.id), `${f.plan} still locks ${f.id}`);
  assert.equal(feature("alerts").plan, "scale");
  assert.equal(feature("whitelabel").plan, "agency");
});

test("plans with everything see no locks", () => {
  for (const plan of ["agency", "enterprise", "legacy"] as const) assert.deepEqual(ids(plan), []);
});

test("SEO Research on its own isn't shown AI Visibility extras", () => {
  assert.deepEqual(ids("foundation", "seo"), ["api", "links", "whitelabel", "clientKits", "brands"]);
});

test("the numbers in the words match the plans", () => {
  assert.equal(PLANS.agency.brands, 25);
  assert.equal(PLANS.agency.seats, 15);
  assert.equal(PLANS.scale.historyDays, 365);
  assert.ok(LADDER.includes("agency"));
});
