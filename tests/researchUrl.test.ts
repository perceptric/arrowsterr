import { test } from "node:test";
import assert from "node:assert/strict";
import { addressFor, planClosed } from "../src/lib/researchUrl.ts";

const at = (address: string) => {
  const { pathname, search } = new URL(address, "https://x.test");
  return { pathname, search };
};

test("the menu's Content plan closes an open cluster or piece", () => {
  assert.equal(addressFor(at("/content-plan?cluster=c1"), "/content-plan"), "/content-plan");
  assert.equal(addressFor(at("/content-plan?item=p1&brand=b"), "/content-plan"), "/content-plan?brand=b");
  assert.equal(addressFor(at("/content-plan"), "/content-plan"), null);
  assert.equal(addressFor(at("/content-plan?brand=b"), "/content-plan"), null);
});

test("what the plan has open stays behind on the way to another page", () => {
  assert.equal(addressFor(at("/content-plan?cluster=c1&brand=b"), "/analytics"), "/analytics?brand=b");
  assert.equal(addressFor(at("/content-plan?item=p1"), "/analytics"), "/analytics");
});

test("other pages move as before", () => {
  assert.equal(addressFor(at("/research/keywords?q=crm&db=us"), "/research/keywords"), null);
  assert.equal(addressFor(at("/research/keywords?q=crm&db=us&brand=b"), "/content-plan"), "/content-plan?brand=b");
  assert.equal(addressFor(at("/drafts?item=p1"), "/drafts"), null);
  assert.equal(addressFor(at("/drafts?item=p1"), "/analytics"), "/analytics?item=p1");
});

test("a brand switch closes what the plan had open and keeps the rest", () => {
  assert.equal(planClosed("?cluster=c1&item=p1&task=t"), "?task=t");
  assert.equal(planClosed("?cluster=c1"), "");
  assert.equal(planClosed("?note=a%20b"), "?note=a%20b");
});

test("an open tab, Knowledge page or automation stays behind when another page opens", () => {
  assert.equal(addressFor(at("/settings/imports-exports?show=files"), "/competitors"), "/competitors");
  assert.equal(addressFor(at("/knowledge?page=k1&brand=b"), "/analytics"), "/analytics?brand=b");
  assert.equal(addressFor(at("/automations?automation=a1"), "/skills"), "/skills");
});
