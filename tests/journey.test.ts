import assert from "node:assert/strict";
import { test } from "node:test";
import type { Run } from "../src/lib/chats.ts";
import { SCENES, type Email } from "../src/lib/emailKit.ts";
import type { Footer } from "../src/lib/emails.ts";
import * as J from "../src/lib/journeyEmails.ts";
import { bestWeek, firstNamedWin, monthShares, passedCompetitor } from "../src/lib/milestones.ts";
import { pickJourney, RUN_STEPS, type JourneyState } from "../src/lib/nurturePlan.ts";
import type { Metric } from "../src/lib/visibility.ts";
import { freshNews } from "../src/lib/whatsNew.ts";

const footer: Footer = { name: "sam lee", text: "You get tips.", links: [{ label: "Unsubscribe", url: "https://app.arrowsterr.com/u" }] };
const url = "https://app.arrowsterr.com/x";

const all: Record<string, Email> = {
  stillHere: J.stillHereEmail({ workspace: "Acme", brand: "Acme", visibility: 21.4, asOf: new Date("2026-11-30T12:00:00Z"), url }, footer),
  stillHereBare: J.stillHereEmail({ workspace: "Acme", url }, footer),
  lastLook: J.lastLookEmail({ workspace: "Acme", url }, footer),
  competitors: J.competitorsEmail({ brand: "Acme", count: 1, ideas: ["Fabrikam"], url }, footer),
  sources: J.sourcesEmail({ brand: "Acme", sources: [{ domain: "g2.com", count: 3 }], url }, footer),
  searchConsole: J.searchConsoleEmail({ brand: "Acme", url }, footer),
  reports: J.reportScheduleEmail({ brand: "Acme", url }, footer),
  chat: J.chatAlertsEmail({ url }, footer),
  shopping: J.shoppingEmail({ brand: "Acme", url }, footer),
  voice: J.voiceEmail({ brand: "Acme", url }, footer),
  publish: J.publishEmail({ brand: "Acme", piece: "best crm", url }, footer),
  autopilot: J.autopilotEmail({ brand: "Acme", published: 2, url }, footer),
  skills: J.skillsEmail({ url }, footer),
  mcp: J.mcpEmail({ url }, footer),
  team: J.teamEmail({ workspace: "Acme", seats: 5, url }, footer),
  firstNamed: J.firstNamedEmail({ brand: "Acme", engine: "Perplexity", prompt: "best crm", url }, footer),
  passed: J.passedEmail({ brand: "Acme", competitor: "Fabrikam", you: 38.2, them: 34.9, url }, footer),
  bestWeek: J.bestWeekEmail({ brand: "Acme", visibility: 41.5, before: 36.8, url }, footer),
  firstLive: J.firstLiveEmail({ brand: "Acme", title: "best crm", pageUrl: "https://acme.com/best-crm", url }, footer),
  pageWorking: J.pageWorkingEmail({ title: "best crm", clicks: 214, citedBy: ["Perplexity"], url }, footer),
  monthly: J.monthlyEmail({ workspace: "Acme", month: "November", brands: [{ name: "Acme", visibility: 34.2, change: 5.1 }], did: { answers: 2860, drafts: 6, published: 4, tasks: 0 }, tip: null, url }, footer),
  promptsFull: J.promptsFullEmail({ brand: "Acme", limit: 25, addPrompts: 25, addPrice: 15, next: { name: "Pro", price: 89, prompts: 75 }, url }, footer),
  moreBrands: J.moreBrandsEmail({ brands: 2, next: { name: "Pro", price: 89, brands: 5 }, url }, footer),
  whiteLabel: J.whiteLabelEmail({ schedules: 3, next: { name: "Agency", price: 249 }, url }, footer),
  alertsApi: J.alertsApiEmail({ plan: "Starter", next: { name: "Pro", price: 89 }, url }, footer),
  cardFailed: J.cardFailedEmail({ workspace: "Acme", amount: "$89.00", retry: new Date("2026-12-23T12:00:00Z"), url }, footer),
  beforeYouGo: J.beforeYouGoEmail({ workspace: "Acme", ends: new Date("2027-01-14T12:00:00Z"), url }, footer),
  welcomeBack: J.welcomeBackEmail({ workspace: "Acme", plan: "Pro", untried: null, url }, footer),
  teammate: J.teammateWelcomeEmail({ workspace: "Acme", role: "editor", inviter: "Sam", brands: [{ name: "Acme", visibility: 34 }], url }, footer),
  teammateViewer: J.teammateWelcomeEmail({ workspace: "Acme", role: "viewer", brands: [], url }, footer),
  inbox: J.teammateDay3Email({ workspace: "Acme", role: "editor", url }, footer),
  askZippie: J.teammateDay3Email({ workspace: "Acme", role: "viewer", url }, footer),
  whatsNew: J.whatsNewEmail({ items: [{ id: "a", title: "Skills", text: "Playbooks Zippie follows.", path: "/skills" }], app: "https://app.arrowsterr.com", month: "December" }, footer),
};

test("every journey email has Zippie, motion, a greeting, one button and a warm sign-off", () => {
  for (const [name, m] of Object.entries(all)) {
    const scene = /\/emails\/([a-z]+)\.gif" width="494" height="199" alt="Zippie, the Arrowsterr mascot, [^"]+"/.exec(m.html);
    assert.ok(scene && (SCENES as readonly string[]).includes(scene[1]!), `${name} scene`);
    assert.match(m.html, /prefers-reduced-motion: no-preference/, `${name} motion`);
    assert.match(m.text, /\nHi Sam,\n/, `${name} greeting`);
    assert.match(m.text, /Talk soon,\nZippie and the Arrowsterr team/, `${name} sign-off`);
    assert.equal((m.html.match(/class="c-btn( m-glow)?" href=/g) ?? []).length, 1, `${name} one button`);
    assert.ok(m.subject && m.preview, `${name} subject and preview`);
  }
});

test("journey emails read in short chunks, say competitor, and never show a lone 1", () => {
  for (const [name, m] of Object.entries(all)) {
    for (const line of m.text.split("\n")) if (!/https?:/.test(line)) assert.ok(line.length <= 110, `${name}: ${line.length} chars: ${line}`);
    assert.doesNotMatch(`${m.subject}\n${m.text}`, /\brivals?\b/i, name);
    assert.doesNotMatch(m.html, /font-size:(60|64)px[^>]*>1</, name);
    for (const bad of [/\bsimply\b/i, /\bobviously\b/i, /\bquietly\b/i, /\bunlock\b/i, /\bseamless\b/i, /\bleverage\b/i]) assert.doesNotMatch(m.text, bad, `${name}: ${bad}`);
  }
});

test("the duel and big numbers show the brand's real figures", () => {
  assert.match(all.passed.text, /Acme 38\.2% vs Fabrikam 34\.9%/);
  assert.match(all.bestWeek.text, /41\.5% of AI answers named Acme \(\+4\.7 pts\)/);
  assert.match(all.stillHere.text, /21\.4% of AI answers named Acme, as of Nov 30/);
  assert.doesNotMatch(all.stillHereBare.text, /of AI answers named/);
  assert.match(all.cardFailed.text, /We'll try again on Dec 23\. Nothing stops in the meantime\./);
});

// ─────────────── the picker ───────────────

const base: JourneyState = {
  ageHours: 10 * 24,
  plan: "scale",
  storedPlan: "scale",
  trialEndedHours: null,
  open: { visibility: true, seo: true },
  brands: 1,
  brandLimit: 5,
  prompts: 10,
  promptLimit: 75,
  competitors: 5,
  hasAnswers: true,
  searchConsole: true,
  reportSchedules: 1,
  chatHook: true,
  shopOff: false,
  contentPlans: 1,
  voice: true,
  drafts: 1,
  cms: true,
  published: 0,
  autopilot: false,
  research: { keywords: 1, domains: 1, backlinks: 1, gap: 1 },
  zippieChats: 1,
  skillUses: 1,
  mcp: true,
  members: 2,
  seats: 5,
  idleDays: 1,
  localHour: 10,
  sent: new Set(["psources"]),
  sentRecently: false,
  lastRunDays: null,
  lastUpsellDays: null,
};
const at = (more: Partial<JourneyState>) => ({ ...base, ...more });

test("a workspace that uses everything gets nothing", () => {
  assert.equal(pickJourney(base), null);
});

test("the paying run follows the order features build on, one a week", () => {
  assert.equal(pickJourney(at({ competitors: 1, contentPlans: 0 })), "pcompetitors");
  assert.equal(pickJourney(at({ contentPlans: 0, sent: new Set(["psources"]) })), "pplan");
  assert.equal(pickJourney(at({ voice: false })), "pvoice");
  assert.equal(pickJourney(at({ voice: false, drafts: 0 })), "pvoice", "the voice comes before the first draft");
  assert.equal(pickJourney(at({ drafts: 0 })), "pdraft");
  assert.equal(pickJourney(at({ cms: false })), "ppublish");
  assert.equal(pickJourney(at({ cms: false, drafts: 0 })), "pdraft", "nobody hears about publishing before a draft");
  assert.equal(pickJourney(at({ published: 2 })), "pautopilot");
  assert.equal(pickJourney(at({ published: 1 })), null, "Autopilot waits for two published pieces");
  assert.equal(pickJourney(at({ skillUses: 0 })), "pskills");
  assert.equal(pickJourney(at({ skillUses: 0, zippieChats: 0 })), null, "skills wait for a first chat");
  assert.equal(pickJourney(at({ research: { keywords: 0, domains: 1, backlinks: 1, gap: 1 } })), "rkeywords");
  assert.equal(pickJourney(at({ mcp: false })), "pmcp");
  assert.equal(pickJourney(at({ members: 1 })), "pteam");
  assert.equal(pickJourney(at({ members: 1, seats: 1 })), null);
  // Pace: a week between run emails.
  assert.equal(pickJourney(at({ voice: false, lastRunDays: 3 })), null);
  assert.equal(pickJourney(at({ voice: false, lastRunDays: 7 })), "pvoice");
  // The run ends after ten weeks.
  assert.equal(pickJourney(at({ voice: false, ageHours: 71 * 24 })), null);
});

test("the run only teaches what the plan and toolset include", () => {
  const visOnly = { visibility: true, seo: false };
  const seoOnly = { visibility: false, seo: true };
  assert.equal(pickJourney(at({ open: visOnly, voice: false, contentPlans: 0 })), null);
  assert.equal(pickJourney(at({ open: seoOnly, competitors: 0, sent: new Set() })), null);
  assert.equal(pickJourney(at({ chatHook: false })), "pchat");
  assert.equal(pickJourney(at({ chatHook: false, plan: "foundation", storedPlan: "foundation" })), null, "chat alerts are Pro and up");
  assert.equal(pickJourney(at({ shopOff: true })), "pshopping");
  assert.equal(pickJourney(at({ plan: "trial", storedPlan: "trial", voice: false })), null, "the trial has its own emails");
});

test("after the trial: a note at two weeks and one last look at a month, then nothing", () => {
  const ended = (days: number, sent: string[] = []) => at({ plan: "trial", storedPlan: "trial", trialEndedHours: days * 24, sent: new Set(sent) });
  assert.equal(pickJourney(ended(5)), null);
  assert.equal(pickJourney(ended(14)), "stillhere");
  assert.equal(pickJourney(ended(15, ["stillhere"])), null);
  assert.equal(pickJourney(ended(30, ["stillhere"])), "lastlook");
  assert.equal(pickJourney(ended(45, ["stillhere", "lastlook"])), null);
});

test("upsells only when the need is real, at most one every 14 days", () => {
  assert.equal(pickJourney(at({ prompts: 75 })), "promptsfull");
  assert.equal(pickJourney(at({ prompts: 75, lastUpsellDays: 5 })), null);
  assert.equal(pickJourney(at({ brands: 5 })), "morebrands");
  assert.equal(pickJourney(at({ brands: 5, plan: "enterprise", storedPlan: "enterprise" })), null);
  assert.equal(pickJourney(at({ reportSchedules: 2 })), "whitelabel");
  assert.equal(pickJourney(at({ reportSchedules: 2, plan: "agency", storedPlan: "agency" })), null);
  assert.equal(pickJourney(at({ plan: "foundation", storedPlan: "foundation", ageHours: 40 * 24, chatHook: false })), "alertsapi");
  assert.equal(pickJourney(at({ plan: "foundation", storedPlan: "foundation", ageHours: 40 * 24, idleDays: 12 })), null, "only for people who are around");
  // An upsell never jumps the run's queue.
  assert.equal(pickJourney(at({ prompts: 75, voice: false })), "pvoice");
});

test("quiet hours, a recent email and the win-back", () => {
  assert.equal(pickJourney(at({ voice: false, localHour: 7 })), null);
  assert.equal(pickJourney(at({ voice: false, sentRecently: true })), null);
  assert.equal(pickJourney(at({ idleDays: 25 })), "pwinback");
  assert.ok(!RUN_STEPS.includes("promptsfull") && !RUN_STEPS.includes("pwinback") && RUN_STEPS.includes("rgap"));
});

// ─────────────── milestones ───────────────

const chat = (engine: string, prompt: string, names: string[]) => ({ engine, prompt, brands: names.map((name, i) => ({ name, position: i + 1, sentiment: 60 })), text: "" }) as unknown as Run["chats"][number];
const run = (at: string, chats: Run["chats"]) => ({ at, chats });

test("first named: a question that never named the brand names it now", () => {
  const since = Date.parse("2026-12-19T00:00:00Z");
  const old = run("2026-12-10T08:00:00Z", [chat("ChatGPT", "best crm", ["Fabrikam"]), chat("Gemini", "best crm", ["Acme"])]);
  const fresh = run("2026-12-19T08:00:00Z", [chat("ChatGPT", "best crm", ["Fabrikam", "Acme"]), chat("Gemini", "best crm", ["Acme"])]);
  assert.deepEqual(firstNamedWin([old, fresh], "Acme", since), { engine: "ChatGPT", prompt: "best crm" });
  assert.equal(firstNamedWin([fresh], "Acme", since), null, "a first run is never a string of firsts");
  assert.equal(firstNamedWin([run("2026-12-10T08:00:00Z", [chat("ChatGPT", "best crm", ["Acme"])]), fresh], "Acme", since), null, "named before");
});

/** A week of metrics: the brand and a competitor, each named in some of 100 answers a day. */
function week(endDay: string, you: number, them: number): Metric[] {
  const out: Metric[] = [];
  for (let k = 1; k <= 7; k++) {
    const day = new Date(Date.parse(`${endDay}T00:00:00Z`) - k * 864e5).toISOString().slice(0, 10);
    out.push({ day, engine: "ChatGPT", named: "", is_you: false, answers: 100, mentions: 0 });
    out.push({ day, engine: "ChatGPT", named: "Acme", is_you: true, answers: 0, mentions: you });
    out.push({ day, engine: "ChatGPT", named: "Fabrikam", is_you: false, answers: 0, mentions: them });
  }
  return out;
}

test("passed a competitor: behind last week, ahead this week", () => {
  const rows = [...week("2026-12-14", 30, 40), ...week("2026-12-21", 45, 35)];
  assert.deepEqual(passedCompetitor(rows, "2026-12-21"), { competitor: "Fabrikam", you: 45, them: 35 });
  assert.equal(passedCompetitor([...week("2026-12-14", 50, 40), ...week("2026-12-21", 55, 35)], "2026-12-21"), null, "already ahead");
  assert.equal(passedCompetitor(week("2026-12-21", 45, 35), "2026-12-21"), null, "no week before");
});

test("best week: the highest so far, with four weeks to beat", () => {
  const history = ["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"].flatMap((d, i) => week(d, 30 + i, 20));
  assert.deepEqual(bestWeek([...history, ...week("2026-12-21", 40, 20)], "2026-12-21"), { visibility: 40, before: 33 });
  assert.equal(bestWeek([...history, ...week("2026-12-21", 33, 20)], "2026-12-21"), null, "a tie isn't a best");
  assert.equal(bestWeek([...history.slice(0, 21 * 2), ...week("2026-12-21", 40, 20)], "2026-12-21"), null, "needs four weeks");
});

test("month shares count only the days inside the month", () => {
  const rows = [...week("2026-12-01", 30, 20), ...week("2026-12-08", 50, 20)];
  assert.deepEqual(monthShares(rows, "2026-11-24", "2026-12-01"), { visibility: 30, answers: 700 });
  assert.equal(monthShares(rows, "2026-10-01", "2026-11-01"), null);
});

test("what's new sends fresh entries once, two at most", () => {
  const list = [
    { id: "c", title: "C", text: "", path: "/", shipped: "2026-12-18" },
    { id: "b", title: "B", text: "", path: "/", shipped: "2026-12-10" },
    { id: "a", title: "A", text: "", path: "/", shipped: "2026-12-01" },
    { id: "old", title: "Old", text: "", path: "/", shipped: "2026-10-01" },
  ];
  assert.deepEqual(freshNews(list, new Set(), "2026-12-20").map((x) => x.id), ["c", "b"]);
  assert.deepEqual(freshNews(list, new Set(["c"]), "2026-12-20").map((x) => x.id), ["b", "a"]);
  assert.deepEqual(freshNews(list, new Set(["c", "b", "a"]), "2026-12-20"), []);
});
