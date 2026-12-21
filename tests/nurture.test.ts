import assert from "node:assert/strict";
import { test } from "node:test";
import { competitorSites, listOf, pickStep, promptIdeas, untriedInTrial, type NurtureState } from "../src/lib/nurturePlan.ts";

const base: NurtureState = { ageHours: 1, plan: "trial", storedPlan: "trial", trialEndedHours: null, brands: 1, prompts: 12, hasAnswers: false, contentPlans: 0, zippieChats: 0, drafts: 0, research: 1, idleDays: 0, localHour: 10, sent: new Set(), sentRecently: false };
const at = (days: number, more: Partial<NurtureState> = {}, sent: string[] = ["welcome"]): NurtureState => ({ ...base, ageHours: days * 24, sent: new Set(sent), ...more });

test("the welcome goes out 15 minutes in, at any hour, and never after 2 days", () => {
  assert.equal(pickStep({ ...base, ageHours: 0.1 }), null);
  assert.equal(pickStep({ ...base, ageHours: 0.3, localHour: 3 }), "welcome");
  assert.equal(pickStep({ ...base, ageHours: 0.3, sentRecently: true }), "welcome");
  assert.equal(pickStep({ ...base, ageHours: 50 }), null);
});

test("later steps wait for working hours and a quiet day", () => {
  assert.equal(pickStep(at(1, { brands: 0, localHour: 7 })), null);
  assert.equal(pickStep(at(1, { brands: 0, localHour: 18 })), null);
  assert.equal(pickStep(at(1, { brands: 0, sentRecently: true })), null);
  assert.equal(pickStep(at(1, { brands: 0 })), "nobrand");
});

test("each setup step is skipped once it's done", () => {
  assert.equal(pickStep(at(1, { brands: 1 })), null);
  assert.equal(pickStep(at(2, { hasAnswers: true })), "firstlook");
  assert.equal(pickStep(at(2, { hasAnswers: false })), null);
  assert.equal(pickStep(at(3, { prompts: 4 }, ["welcome", "firstlook"])), "prompts");
  assert.equal(pickStep(at(3, { prompts: 12 }, ["welcome", "firstlook"])), "plan"); // enough prompts: on to the Content Plan, now from day 3
  assert.equal(pickStep(at(5, {}, ["welcome", "firstlook"])), "plan");
  assert.equal(pickStep(at(3, {}, ["welcome", "firstlook"])), "plan");
  assert.equal(pickStep(at(2.5, {}, ["welcome", "firstlook"])), null);
  assert.equal(pickStep(at(5, { contentPlans: 1 }, ["welcome", "firstlook"])), "draft"); // a plan made: next, its first draft
  assert.equal(pickStep(at(5, { contentPlans: 1, drafts: 1 }, ["welcome", "firstlook"])), null);
});

test("on the trial, Zippie comes after the first look, and the first draft after the Content Plan", () => {
  const seen = ["welcome", "firstlook"];
  assert.equal(pickStep(at(2, { hasAnswers: true }, seen)), "zippie");
  assert.equal(pickStep(at(2, { hasAnswers: true, zippieChats: 1 }, seen)), null);
  assert.equal(pickStep(at(2, { hasAnswers: false }, seen)), null);
  assert.equal(pickStep(at(6, { hasAnswers: true }, [...seen, "plan"])), null); // Zippie's window has closed
  // Zippie goes before the prompt ideas; prompts follow the next day.
  assert.equal(pickStep(at(3, { hasAnswers: true, prompts: 4 }, seen)), "zippie");
  assert.equal(pickStep(at(3, { hasAnswers: true, prompts: 4 }, [...seen, "zippie"])), "prompts");
  assert.equal(pickStep(at(4, { contentPlans: 1 }, [...seen, "plan"])), "draft");
  assert.equal(pickStep(at(4, { contentPlans: 1, drafts: 1 }, [...seen, "plan"])), null);
  assert.equal(pickStep(at(4, { contentPlans: 0 }, [...seen, "plan"])), null);
  // An ended trial gets neither.
  assert.equal(pickStep(at(8, { contentPlans: 1, trialEndedHours: 20, hasAnswers: true }, [...seen, "plan", "trialover"])), null);
});

test("the trial email lists only what nobody has tried, in the order features build on", () => {
  const app = "https://app.arrowsterr.com";
  assert.deepEqual(untriedInTrial({ zippieChats: 0, contentPlans: 0, research: 0, drafts: 0 }, app).map((x) => x.title), ["Ask Zippie", "Content Plan", "Keyword and competitor research", "A first draft"]);
  assert.deepEqual(untriedInTrial({ zippieChats: 2, contentPlans: 1, research: 0, drafts: 0 }, app).map((x) => x.title), ["Keyword and competitor research", "A first draft"]);
  assert.deepEqual(untriedInTrial({ zippieChats: 2, contentPlans: 1, research: 4, drafts: 3 }, app), []);
  assert.ok(untriedInTrial({ zippieChats: 0, contentPlans: 1, research: 1, drafts: 1 }, app).every((x) => !/\brivals?\b/i.test(x.meta)), "says competitor");
});

test("research goes out in the trial once nobody has run a lookup, after the Content Plan and before the first draft", () => {
  const seen = ["welcome", "firstlook", "zippie", "prompts"];
  assert.equal(pickStep(at(4, { research: 0 }, [...seen, "plan"])), "research");
  assert.equal(pickStep(at(4, { research: 0, contentPlans: 1 }, [...seen, "plan"])), "research");
  assert.equal(pickStep(at(4, { research: 0, contentPlans: 1 }, [...seen, "plan", "research"])), "draft");
  assert.equal(pickStep(at(4, { research: 2, contentPlans: 1 }, [...seen, "plan"])), "draft");
  assert.equal(pickStep(at(2, { research: 0 }, [...seen, "plan"])), null); // too early
  assert.equal(pickStep(at(4, { research: 0, brands: 0 }, [...seen, "plan", "nobrand"])), null); // nothing to look up yet
  assert.equal(pickStep(at(4, { research: 0, plan: "foundation", storedPlan: "foundation" }, [...seen, "plan"])), null); // paying plans stop after prompts
});

test("competitor cards give names and websites, never [object Object]", () => {
  const cards = [
    { name: "Fabrikam", domain: "https://www.Fabrikam.com/pricing", who: "", howTo: "", price: "", difference: "" },
    { name: "Acme", domain: "acme.com", who: "", howTo: "", price: "", difference: "" },
    { name: "No site", domain: "", who: "", howTo: "", price: "", difference: "" },
    { name: "", domain: "contoso.com", who: "", howTo: "", price: "", difference: "" },
    { name: "Again", domain: "fabrikam.com", who: "", howTo: "", price: "", difference: "" },
  ];
  assert.deepEqual(listOf(cards), ["Fabrikam", "Acme", "No site", "Again"]);
  assert.deepEqual(listOf("Fabrikam, Contoso"), ["Fabrikam", "Contoso"]);
  assert.deepEqual(competitorSites(cards, "https://acme.com"), [
    { name: "Fabrikam", domain: "fabrikam.com" },
    { name: "contoso.com", domain: "contoso.com" },
  ]);
  assert.deepEqual(competitorSites("Fabrikam, Contoso"), []);
});

test("the trial-over email goes out once, within 3 days of the trial ending", () => {
  const over = { plan: "trial" as const, storedPlan: "trial" as const };
  assert.equal(pickStep(at(8, { ...over, trialEndedHours: 20 }, ["welcome", "plan"])), "trialover");
  // An ended trial is read-only: it gets the trial-over email, never the Content Plan nudge.
  assert.equal(pickStep(at(8, { ...over, trialEndedHours: 20 }, ["welcome", "trialover"])), null);
  assert.equal(pickStep(at(11, { ...over, trialEndedHours: 80 }, ["welcome", "plan"])), null);
  assert.equal(pickStep(at(8, { ...over, trialEndedHours: 20 }, ["welcome", "trialover"])), null);
});

test("day 14 on Free: active people get the upgrade, quiet people get an offer of help, never both", () => {
  const free = { plan: "free" as const, storedPlan: "free" as const };
  assert.equal(pickStep(at(14, { ...free, idleDays: 2 })), "upgrade");
  assert.equal(pickStep(at(14, { ...free, idleDays: 9 })), "help");
  assert.equal(pickStep(at(14, { ...free, idleDays: null })), "help");
  assert.equal(pickStep(at(15, { ...free, idleDays: 2 }, ["welcome", "help"])), null);
});

test("win-back needs 21 quiet days and answers to show", () => {
  const free = { plan: "free" as const, storedPlan: "free" as const, hasAnswers: true };
  assert.equal(pickStep(at(30, { ...free, idleDays: 22 }, ["welcome", "upgrade"])), "winback");
  assert.equal(pickStep(at(30, { ...free, idleDays: 10 }, ["welcome", "upgrade"])), null);
  assert.equal(pickStep(at(30, { ...free, idleDays: 22, hasAnswers: false }, ["welcome", "upgrade"])), null);
  assert.equal(pickStep(at(30, { ...free, idleDays: 22 }, ["welcome", "upgrade", "winback"])), null);
});

test("paying workspaces get the setup emails and no sales emails", () => {
  const paid = { plan: "foundation" as const, storedPlan: "foundation" as const };
  assert.equal(pickStep(at(3, { ...paid, prompts: 2 }, ["welcome", "firstlook"])), "prompts");
  assert.equal(pickStep(at(5, paid, ["welcome", "firstlook"])), null);
  assert.equal(pickStep(at(3, { ...paid, hasAnswers: true }, ["welcome", "firstlook"])), null); // no Zippie email yet: that's the paying run (phase 2)
  assert.equal(pickStep(at(14, { ...paid, idleDays: 30 })), null);
  assert.equal(pickStep(at(30, { ...paid, idleDays: 30, hasAnswers: true })), null);
});

test("prompt ideas come from the brand's topic, buyers and rivals, minus prompts it has", () => {
  const ideas = promptIdeas({ name: "Acme", topics: ["Review management software"], customers: "restaurant groups, hotels", competitors: ["Acme", "Rival"], existing: ["Rival alternatives"], year: 2026 });
  assert.deepEqual(
    ideas.map((i) => i.prompt),
    ["best review management software for restaurant groups", "best review management software in 2026", "Acme vs Rival", "is Acme worth it"],
  );
  assert.equal(promptIdeas({ name: "Acme", topics: [], competitors: [], existing: [], year: 2026 })[0].prompt, "is Acme worth it");
});
