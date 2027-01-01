import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import type { Run } from "../src/lib/chats.ts";
import { firstName, plainError, ptsTag, renderEmail, SCENES, type Email } from "../src/lib/emailKit.ts";
import {
  alertEmail,
  authEmail,
  briefEmail,
  contentPlanEmail,
  firstDraftEmail,
  firstLookEmail,
  creatorPayoutsEmail,
  freeAlarmEmail,
  helpEmail,
  noBrandEmail,
  planEmail,
  newDeviceEmail,
  playbookEmail,
  promptsEmail,
  researchEmail,
  securityNoticeEmail,
  researchToolEmail,
  tasksEmail,
  trialEmail,
  trialOverEmail,
  upgradeEmail,
  weeklyEmail,
  welcomeEmail,
  winBackEmail,
  zippieEmail,
  zippieQuestion,
  type Footer,
} from "../src/lib/emails.ts";
import { promptMoves } from "../src/lib/metrics.ts";
import { LESSONS } from "../src/lib/playbookPlan.ts";

const footer: Footer = { text: "You get the weekly summary for this workspace.", links: [{ label: "Unsubscribe", url: "https://app.arrowsterr.com/api/notifications/unsubscribe?u=1" }] };
const url = "https://app.arrowsterr.com/prompts";

const all: Record<string, Email> = {
  weekly: weeklyEmail(
    {
      workspace: "Acme",
      from: new Date("2026-10-26T12:00:00Z"),
      to: new Date("2026-11-01T12:00:00Z"),
      url,
      appUrl: "https://app.arrowsterr.com",
      brands: [{ name: "Acme", visibility: 34, change: 4.2, position: 2.4, sentiment: 72, byEngine: [{ engine: "Gemini", visibility: 29 }, { engine: "ChatGPT", visibility: 41 }], top: [{ name: "Fabrikam", visibility: 62 }], gained: [{ prompt: "best crm", engines: ["ChatGPT", "Claude"] }], lost: [{ prompt: "cheap crm", engines: ["Gemini"] }] }],
    },
    footer,
  ),
  alert: alertEmail({ brand: "Acme", day: new Date("2026-11-04T12:00:00Z"), you: 28, before: 34, overtaken: { name: "Fabrikam", visibility: 31, before: 28 }, engines: [{ engine: "ChatGPT", now: 30, was: 41 }, { engine: "Claude", now: 33, was: 33 }], lost: [{ prompt: "best crm", engines: ["ChatGPT"] }], url }, footer),
  briefReady: briefEmail({ ok: true, keyword: "crm", volume: 1900, difficulty: 42, stage: "bofu", outline: ["One", "Two"], terms: 24, questions: 6, url }, footer),
  briefFailed: briefEmail({ ok: false, keyword: "crm", error: "DataForSEO returned 502: Bad Gateway", tasks: 75, url }, footer),
  planReady: planEmail({ ok: true, site: "acme.com", pages: [{ keyword: "learn crm", volume: 5000, stage: "tofu" }, { keyword: "buy crm", volume: 100, stage: "bofu" }], url }, footer),
  planFailed: planEmail({ ok: false, site: "acme.com", error: "duplicate key value violates unique constraint", url }, footer),
  trial: trialEmail({ workspace: "Acme", days: 3, ends: new Date("2026-11-08T12:00:00Z"), visibility: 34, prompts: 50, briefs: 6, plans: [{ name: "Starter", tagline: "One toolset", price: 39 }], url }, footer),
  tasks: tasksEmail({ workspace: "Acme", used: 6720, limit: 8000, plan: "Pro", resets: new Date("2026-12-01T00:00:00Z"), packs: [{ tasks: 1000, price: 15 }], credits: 0, url }, footer),
  payouts: creatorPayoutsEmail({ month: "2027-03", rows: [{ code: "anna", name: "Anna Reed", payout_to: "anna@example.com", customers: 6, held: 23.4, owed: 62.4, due: 62.4 }, { code: "sam", name: "Sam Ito", payout_to: null, customers: 1, held: 7.8, owed: 11.8, due: 0 }] }),
  free: freeAlarmEmail({ spent: 52.4, limit: 50, tools: [{ name: "keyword", runs: 3, cost: 52.4 }], url }),
  confirm: authEmail("confirm", { url, email: "a@b.co", code: "123456" }),
  magic: authEmail("magic", { url, email: "a@b.co", code: "123456" }),
  recovery: authEmail("recovery", { url, email: "a@b.co" }),
  welcome: welcomeEmail({ brand: "Acme", steps: [{ title: "Workspace", done: true }, { title: "Brand", done: true }, { title: "First answers", done: false }], trialEnds: new Date("2026-11-26T12:00:00Z"), url, sign: { name: "Sam", role: "Founder" } }, footer),
  welcomeNoBrand: welcomeEmail({ brand: null, steps: [{ title: "Brand", done: false }], url }, footer),
  noBrand: noBrandEmail({ url }, footer),
  firstLook: firstLookEmail({ brand: "Acme", visibility: 18, answers: 96, top: [{ name: "Fabrikam", visibility: 54 }, { name: "Other", visibility: 20 }], example: { engine: "ChatGPT", prompt: "best crm", names: ["Fabrikam", "Other"], youNamed: false }, url }, footer),
  firstLookLead: firstLookEmail({ brand: "Acme", visibility: 60, answers: 40, top: [{ name: "Fabrikam", visibility: 30 }], example: null, url }, footer),
  prompts: promptsEmail({ brand: "Acme", count: 4, limit: 25, ideas: [{ prompt: "Fabrikam alternatives", stage: "bofu" }], url }, footer),
  contentPlan: contentPlanEmail({ brand: "Acme", site: "acme.com", trialEnds: new Date("2026-11-26T12:00:00Z"), url }, footer),
  trialOver: trialOverEmail({ workspace: "Acme", cols: ["Trial", "Starter", "Pro"], rows: [{ label: "Prompts", values: ["25", "50", "150"] }], pick: 1, price: 49, annual: 42, url }, footer),
  upgrade: upgradeEmail({ brand: "Acme", visibility: 22.5, prompts: 12, promptLimit: 15, engines: ["ChatGPT", "AI Overview"], missing: ["Claude", "Gemini"], plan: { name: "Starter", price: 49, prompts: 50, competitors: 10 }, url }, footer),
  help: helpEmail({ brand: "Acme", url }, footer),
  zippie: zippieEmail({ brand: "Acme", competitor: "Fabrikam", question: zippieQuestion("Acme", "Fabrikam"), taskCost: 3, tasks: 500, url: `https://app.arrowsterr.com/home?ask=${encodeURIComponent(zippieQuestion("Acme", "Fabrikam"))}` }, footer),
  draft: firstDraftEmail({ brand: "Acme", piece: { keyword: "best crm for startups", volume: 1900, stage: "bofu" }, draftsPerBrand: 3, voice: false, url, voiceUrl: "https://app.arrowsterr.com/settings/tone-of-voice" }, footer),
  draftVoiced: firstDraftEmail({ brand: "Acme", piece: null, draftsPerBrand: 3, voice: true, url, voiceUrl: "https://app.arrowsterr.com/settings/tone-of-voice" }, footer),
  trialUntried: trialEmail({ workspace: "Acme", days: 3, ends: new Date("2026-11-08T12:00:00Z"), plans: [{ name: "Starter", tagline: "One toolset", price: 39 }], untried: [{ title: "Ask Zippie", meta: "Ask why AI picks a competitor", url: "https://app.arrowsterr.com/home" }], url }, footer),
  research: researchEmail({ brand: "Acme", competitors: [{ name: "Fabrikam", domain: "fabrikam.com" }, { name: "contoso.com", domain: "contoso.com" }], taskCost: 10, tasks: 500, app: "https://app.arrowsterr.com" }, footer),
  researchBare: researchEmail({ brand: "Acme", competitors: [], taskCost: 10, tasks: 500, app: "https://app.arrowsterr.com" }, footer),
  rKeywords: researchToolEmail({ tool: "keywords", brand: "Acme", site: "acme.com", keyword: "best crm", taskCost: 10, app: "https://app.arrowsterr.com" }, footer),
  rDomains: researchToolEmail({ tool: "domains", brand: "Acme", site: "acme.com", competitor: { name: "Fabrikam", domain: "fabrikam.com" }, taskCost: 10, app: "https://app.arrowsterr.com" }, footer),
  rBacklinks: researchToolEmail({ tool: "backlinks", brand: "Acme", site: "acme.com", competitor: null, taskCost: 10, app: "https://app.arrowsterr.com" }, footer),
  rGap: researchToolEmail({ tool: "gap", brand: "Acme", site: "acme.com", competitor: { name: "Fabrikam", domain: "fabrikam.com" }, taskCost: 25, app: "https://app.arrowsterr.com" }, footer),
  winBack: winBackEmail({ brand: "Acme", since: new Date("2026-10-19T12:00:00Z"), before: 22.5, now: 15.8, byEngine: [{ engine: "ChatGPT", visibility: 19 }], top: [{ name: "Fabrikam", visibility: 57 }], url }, footer),
  ...Object.fromEntries(LESSONS.map((lesson) => [`playbook-${lesson}`, playbookEmail({ lesson, brand: "Acme", site: "acme.com", competitor: "Fabrikam", topic: "crm software", url, sign: { name: "Sam", role: "Founder" } }, footer)])),
  ...Object.fromEntries(LESSONS.map((lesson) => [`playbook-${lesson}-bare`, playbookEmail({ lesson, brand: "Acme", url }, footer)])),
};

test("every email has a subject, a preview line, a plain-text copy, a footer, the logo and no '·'", () => {
  for (const [name, m] of Object.entries(all)) {
    assert.ok(m.subject.length > 5 && !/[\r\n]/.test(m.subject), name);
    assert.ok(m.preview.length > 5, name);
    assert.ok(m.html.includes(`>${m.preview.replace(/'/g, "'")}`) || m.html.includes(m.preview.replace(/&/g, "&amp;")), `${name} preview`);
    assert.ok(m.text.includes("--\n"), `${name} footer in text`);
    assert.match(m.html, /arrowsterr-logo-color\.png/, name);
    assert.match(m.html, /prefers-color-scheme: dark/, name);
    assert.doesNotMatch(m.html + m.text + m.subject, /·/, name);
  }
});

test("a failed job never shows the raw error", () => {
  assert.doesNotMatch(all.briefFailed.html + all.briefFailed.text, /DataForSEO|502|Bad Gateway/);
  assert.match(all.briefFailed.text, /A data source didn't answer/);
  assert.match(all.briefFailed.text, /75 tasks/);
  assert.doesNotMatch(all.planFailed.html + all.planFailed.text, /duplicate key|constraint/);
  assert.equal(plainError("Anthropic returned 429: rate limited"), "A data source was too busy to answer. This often clears in a few minutes.");
  assert.equal(plainError(null), "It stopped partway. This often clears in a few minutes.");
});

test("the weekly summary leads with the number, sorts AI models and marks your brand", () => {
  const w = all.weekly;
  assert.equal(w.subject, "Acme: 34% of AI answers this week, up 4.2");
  assert.equal(w.preview, "ChatGPT named you most. 1 new prompt, 1 lost.");
  assert.ok(w.text.indexOf("ChatGPT: 41%") < w.text.indexOf("Gemini: 29%"));
  assert.match(w.html, /font-weight:600;">Acme</);
  assert.match(w.text, /- best crm, Named by ChatGPT and Claude \(New\)/);
  assert.match(w.text, /- cheap crm, Gemini stopped naming you \(Lost\)/);
});

test("the alert names who passed you and the biggest move first", () => {
  const a = all.alert;
  assert.equal(a.subject, "Fabrikam passed Acme in AI answers");
  assert.equal(a.preview, "Visibility fell 6 points to 28%, mostly in ChatGPT.");
  assert.match(a.text, /- ChatGPT, 41% to 30% \(-11 pts\)/);
  assert.doesNotMatch(a.text, /- Claude, 33% to 33%/); // no move, no row
});

test("the plan puts ready-to-buy pages first, and the trial shows the prices it is given", () => {
  assert.ok(all.planReady.text.indexOf("buy crm") < all.planReady.text.indexOf("learn crm"));
  assert.match(all.trial.text, /Starter, One toolset: \$39 a month/);
  assert.match(all.tasks.subject, /^1,280 tasks left this month$/);
});

test("the trial emails say the workspace goes read-only until a plan is picked, with nothing deleted", () => {
  assert.match(all.trial.text, /read-only until you pick a plan/);
  assert.match(all.trial.text, /Nothing is deleted/);
  assert.match(all.trialOver.text, /read-only until you pick a plan\. Nothing was deleted/);
  assert.doesNotMatch(all.trial.text + all.trialOver.text, /Free plan|on Free/);
});

test("getting-started emails use the brand's real numbers and show the answer that skipped it", () => {
  assert.equal(all.firstLook.subject, "Fabrikam shows up in AI answers more than Acme");
  assert.match(all.firstLook.text, /ChatGPT, "best crm":\n1\. Fabrikam\n2\. Other\nNot named: Acme/);
  assert.equal(all.firstLookLead.subject, "Acme is in 60% of AI answers so far");
  assert.match(all.welcome.text, /\[x\] Brand\n3\. First answers/);
  assert.match(all.welcome.text, /Free trial until Nov 26/);
  assert.match(all.welcome.text, /Sam\nFounder/);
  assert.equal(all.welcomeNoBrand.subject, "See what ChatGPT says about your brand");
  assert.match(all.prompts.text, /4\/25 prompts tracked/);
  assert.match(all.contentPlan.text, /One Content Plan for acme\.com is in your trial, until Nov 26\./);
  assert.match(all.trialOver.text, /Trial \| Starter \| Pro\nPrompts: Trial 25, Starter 50, Pro 150/);
  assert.equal(all.upgrade.subject, "You're seeing 2 of 4 AIs for Acme");
  assert.match(all.trialOver.text, /Get Starter, \$49 a month/);
  assert.match(all.firstLook.text, /Acme 18% vs Fabrikam 54%/);
  assert.match(all.upgrade.text, /ChatGPT, AI Overview, Claude \(off\), Gemini \(off\)/);
  assert.match(all.firstLook.html, /background-image:linear-gradient/);
  assert.equal(all.winBack.subject, "Acme's AI visibility fell 6.7 points while you were away");
});

test("every email opens with an animated Zippie scene that exists, and plays motion only for people who allow it", () => {
  for (const name of SCENES) assert.ok(existsSync(new URL(`../public/emails/${name}.gif`, import.meta.url)), `public/emails/${name}.gif`);
  for (const [name, m] of Object.entries(all)) {
    const scene = /\/emails\/([a-z]+)\.gif" width="494" height="199" alt="Zippie, the Arrowsterr mascot, [^"]+"/.exec(m.html);
    assert.ok(scene && (SCENES as readonly string[]).includes(scene[1]!), `${name} scene`);
    assert.match(m.html, /@media \(prefers-reduced-motion: no-preference\) \{\n@keyframes m-rise/, `${name} motion`);
  }
  assert.match(all.welcome.html, /Open your workspace <span class="m-nudge">&rarr;<\/span>/);
  assert.match(all.welcomeNoBrand.html, /\/emails\/plug\.gif/);
});

test("sign-in and security emails have Zippie too", () => {
  for (const kind of ["confirm", "magic", "recovery", "invite", "email_change_old", "email_change_new", "reauth"] as const) {
    assert.match(authEmail(kind, { url, email: "a@b.co", code: "123456", newEmail: "c@d.co" }).html, /\/emails\/[a-z]+\.gif/, kind);
  }
  assert.match(securityNoticeEmail("password_changed_notification", { email: "a@b.co", settingsUrl: url, resetUrl: url })!.html, /\/emails\/padlock\.gif/);
  assert.match(newDeviceEmail({ device: "Chrome on Mac", ip: "1.2.3.4", when: new Date(), resetUrl: url }).html, /\/emails\/phone\.gif/);
});

test("a hero's big number is never a lone 1", () => {
  for (const [name, m] of Object.entries(all)) assert.doesNotMatch(m.html, /font-size:(60|64)px[^>]*>1</, name);
});

test("Meet Zippie carries the question into the app, and the first draft nudges the voice only when it's missing", () => {
  assert.equal(all.zippie.subject, "Ask Zippie why AI picks Fabrikam");
  assert.match(all.zippie.text, /Why does AI recommend Fabrikam more often than Acme, and what should we change first\?/);
  assert.match(all.zippie.html, /\/home\?ask=Why%20does%20AI%20recommend%20Fabrikam/);
  assert.match(all.zippie.text, /usually uses 3 tasks of the 500 in your trial/);
  assert.equal(zippieQuestion("Acme"), "What should Acme do first to show up in more AI answers?");
  assert.equal(all.draft.subject, "Your first draft: best crm for startups");
  assert.match(all.draft.text, /- best crm for startups, 1,900 searches a month \(Ready to buy\)/);
  assert.match(all.draft.text, /Tone of voice/);
  assert.match(all.draft.text, /Set your tone of voice: /);
  assert.doesNotMatch(all.draftVoiced.text, /Tone of voice|Set your tone of voice/);
  assert.equal(all.draftVoiced.subject, "Write your first draft with Arrowsterr");
  assert.match(all.trialUntried.text, /Still in your trial\n\n- Ask Zippie, Ask why AI picks a competitor https:\/\/app\.arrowsterr\.com\/home/);
  assert.doesNotMatch(all.trial.text, /Still in your trial/);
});

test("emails with a hero read in short chunks: no line of text runs past two lines on a phone", () => {
  for (const [name, m] of Object.entries(all)) {
    if (!m.html.includes("/emails/")) continue;
    for (const line of m.text.split("\n")) if (!/https?:/.test(line)) assert.ok(line.length <= 110, `${name}: ${line.length} chars: ${line}`);
  }
});

test("research emails open each competitor's report and say what a lookup costs", () => {
  assert.equal(all.research.subject, "See what fabrikam.com ranks for on Google");
  assert.match(all.research.html, /href="https:\/\/app\.arrowsterr\.com\/research\/domains\?q=fabrikam\.com"/);
  assert.match(all.research.text, /- contoso\.com, Their keywords, top pages and traffic/);
  assert.match(all.research.text, /- fabrikam\.com, Fabrikam: keywords, top pages and traffic/);
  assert.match(all.research.text, /A lookup uses 10 tasks of the 500 in your trial/);
  assert.match(all.research.text, /Look up fabrikam\.com/);
  assert.doesNotMatch(all.researchBare.text, /Your competitors/);
  assert.match(all.researchBare.text, /Open Research/);
  assert.match(all.rKeywords.html, /research\/keywords\?q=best%20crm/);
  assert.match(all.rDomains.html, /research\/domains\?q=fabrikam\.com/);
  assert.match(all.rBacklinks.text, /Try a competitor first, then acme\.com/);
  assert.equal(all.rGap.subject, "The searches fabrikam.com wins and you don't");
  assert.match(all.rGap.text, /Each lookup uses 25 tasks/);
});

test("emails say competitor, never rival", () => {
  for (const [name, m] of Object.entries(all)) assert.doesNotMatch(`${m.subject}\n${m.text}`, /\brivals?\b/i, name);
});

test("prose keeps its last two words together, so no word sits alone on the last line", () => {
  assert.match(all.research.html, /so you can try&nbsp;plenty\./);
  assert.match(all.zippie.html, />Meet Zippie, your helper inside&nbsp;Arrowsterr</);
  assert.doesNotMatch(all.research.text, /&nbsp;/, "plain text stays plain");
  assert.match(renderEmail({ subject: "s", preview: "p", title: "Two words", blocks: [], footer }).html, />Two words</, "short titles are left alone");
});

test("emails sent to a person greet them by first name, and say hi there when the name is unknown", () => {
  const to = (name: string | null) => ({ ...footer, name });
  const named = welcomeEmail({ brand: "Acme", steps: [], trialEnds: null, url }, to("sam lee"));
  assert.match(named.text, /\nHi Sam,\n/);
  assert.match(named.html, />Hi Sam,</);
  assert.equal(named.subject, "Welcome, Sam! Your first AI answers for Acme are on the way");
  assert.match(welcomeEmail({ brand: "Acme", steps: [], trialEnds: null, url }, to(null)).text, /\nHi there,\n/);
  assert.equal(welcomeEmail({ brand: "Acme", steps: [], trialEnds: null, url }, to(null)).subject, "Welcome! Your first AI answers for Acme are on the way");
  assert.doesNotMatch(all.weekly.text, /Hi /, "no greeting when the email isn't for one person");
  assert.equal(firstName("Dr. Ana Ruiz"), "Ana");
  assert.equal(firstName("JOHN"), "John");
  assert.equal(firstName("Mary-Jane Watson"), "Mary-Jane");
  assert.equal(firstName("McKenzie"), "McKenzie");
  assert.equal(firstName("sam@acme.com"), "");
  assert.equal(firstName("user_123"), "");
  assert.equal(firstName("  "), "");
});

test("getting-started, trial and usage emails sign off warmly", () => {
  for (const name of ["welcome", "firstLook", "prompts", "contentPlan", "trial", "tasks", "trialOver", "upgrade", "help", "winBack", "zippie", "draft", "research", "rGap"]) {
    assert.match(all[name]!.text, /Talk soon,\n(Zippie and the Arrowsterr team|.+)/, name);
  }
});

test("welcome steps keep their hint line", () => {
  const m = welcomeEmail({ brand: "Acme", steps: [{ title: "Brand", meta: "Paste your website", done: true }], url }, footer);
  assert.match(m.text, /\[x\] Brand, Paste your website/);
  assert.match(m.html, />Paste your website</);
});

test("sign-in emails carry the code, and the code block is left out without one", () => {
  assert.match(all.magic.html, /123456/);
  assert.match(all.magic.text, /Or enter this code: 123456/);
  assert.doesNotMatch(all.recovery.html, /Or enter this code/);
});

test("names are escaped and only web links make buttons", () => {
  const m = renderEmail({ subject: "x\ny", preview: "p", title: "<script>alert(1)</script>", blocks: [{ t: "p", text: 'a "b" <c>' }], button: { label: "Go", url: "javascript:alert(1)" }, footer: { text: "f" } });
  assert.equal(m.subject, "x y");
  assert.doesNotMatch(m.html, /<script>alert/);
  assert.doesNotMatch(m.html, /javascript:/);
  assert.match(m.html, /a &quot;b&quot; &lt;c&gt;/);
});

test("ptsTag rounds and picks a tone", () => {
  assert.deepEqual(ptsTag(4.24), { text: "+4.2 pts", tone: "good" });
  assert.deepEqual(ptsTag(-1), { text: "-1 pt", tone: "bad" });
  assert.deepEqual(ptsTag(0.3), { text: "+0.3 pts", tone: "neutral" });
});

const chat = (engine: string, prompt: string, named: string[], answered = true) => ({ engine, prompt, text: "", answered, sources: [], brands: named.map((name, i) => ({ name, position: i + 1, sentiment: 60 })), error: null });
const run = (at: string, chats: ReturnType<typeof chat>[]) => ({ at, engines: [], chats }) as unknown as Run;

test("promptMoves finds prompts gained and lost, and ignores prompts not asked in both weeks", () => {
  const before = [run("2026-10-20T08:00:00Z", [chat("ChatGPT", "a", ["Fabrikam"]), chat("Gemini", "b", ["Acme"]), chat("ChatGPT", "c", ["Acme"]), chat("ChatGPT", "d", ["acme"])])];
  const now = [run("2026-10-27T08:00:00Z", [chat("ChatGPT", "a", ["Acme"]), chat("Claude", "a", ["Acme", "Fabrikam"]), chat("Gemini", "b", ["Fabrikam"]), chat("ChatGPT", "d", ["Acme"]), chat("ChatGPT", "e", ["Acme"]), chat("ChatGPT", "c", [], false)])];
  const m = promptMoves(now, before, "Acme");
  assert.deepEqual(m.gained, [{ prompt: "a", engines: ["ChatGPT", "Claude"] }]);
  assert.deepEqual(m.lost, [{ prompt: "b", engines: ["Gemini"] }]);
});
