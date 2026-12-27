// The plan picked on a pricing card before sign-up (src/lib/planPick.ts). It proves: the website's plan links are read,
// a bad or missing value never reaches checkout, and a pick survives being saved and read back.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { wantsSignup } from "../src/lib/authLink.ts";
import { readPlanPick, savedPlanPick, savePlanPick, signupHref, withoutPlanPick, type PlanPick } from "../src/lib/planPick.ts";

const pick: PlanPick = { plan: "agency", interval: "year", tasks: 2, prompts: 3 };

const g = globalThis as { localStorage?: unknown };
const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const setStorage = (value: unknown) => Object.defineProperty(g, "localStorage", { value, configurable: true });
afterEach(() => {
  if (original) Object.defineProperty(g, "localStorage", original);
  else delete g.localStorage;
});

test("the website's plan link is read as picked, and an older link's toolset is left out", () => {
  assert.deepEqual(readPlanPick("?plan=scale&interval=month&prompts=0&tasks=0"), { plan: "scale", interval: "month", tasks: 0, prompts: 0 });
  assert.deepEqual(readPlanPick("?plan=scale&mix=both&interval=month&prompts=0&tasks=0"), { plan: "scale", interval: "month", tasks: 0, prompts: 0 });
  assert.deepEqual(readPlanPick("?plan=agency&mix=visibility&interval=year&prompts=3&tasks=2"), pick);
});

test("no plan, or one people can't buy themselves, is no pick", () => {
  for (const q of ["", "?mix=both", "?plan=enterprise", "?plan=trial", "?plan=nope"]) assert.equal(readPlanPick(q), null, q);
});

test("bad values fall back to the plain card", () => {
  assert.deepEqual(readPlanPick("?plan=scale&mix=x&interval=week&prompts=-1&tasks=1.5"), { plan: "scale", interval: "month", tasks: 0, prompts: 0 });
  assert.equal(readPlanPick("?plan=scale&tasks=99999")?.tasks, 100);
  assert.equal(readPlanPick("?plan=scale&prompts=99999")?.prompts, 40);
});

test("the sign-up link opens Create account and carries the pick", () => {
  const url = new URL(signupHref(pick), "https://app.arrowsterr.com");
  assert.equal(wantsSignup(url.pathname, url.search), true);
  assert.deepEqual(readPlanPick(url.search), pick);
});

test("the pick leaves the address and the rest stays", () => {
  assert.equal(withoutPlanPick("?plan=scale&mix=both&interval=month&prompts=0&tasks=0"), "");
  assert.equal(withoutPlanPick("?plan=scale&utm_source=site"), "?utm_source=site");
});

test("a pick is kept, read back and forgotten", () => {
  const kept = new Map<string, string>();
  setStorage({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  assert.equal(savedPlanPick(), null);
  savePlanPick(pick);
  assert.deepEqual(savedPlanPick(), pick);
  savePlanPick(null);
  assert.equal(savedPlanPick(), null);
});

test("blocked storage is no pick, and saving doesn't throw", () => {
  const blocked = () => {
    throw new Error("blocked");
  };
  setStorage({ getItem: blocked, setItem: blocked, removeItem: blocked });
  savePlanPick(pick);
  assert.equal(savedPlanPick(), null);
});
