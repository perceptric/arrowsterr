import { register } from "node:module";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { lessonPrompt, playbookEmail, type Footer } from "../src/lib/emails.ts";
import { askUrl, LESSONS, pickLesson, PLAYBOOK_ON, START_DAYS, type PlaybookState } from "../src/lib/playbookPlan.ts";

const TUESDAY = 2;
const WEDNESDAY = 3;
const THURSDAY = 4;
const base: PlaybookState = { ageDays: START_DAYS + 1, hasAnswers: true, hasSite: true, weekday: TUESDAY, localHour: 10, sent: new Set(), sentRecently: false };
const footer: Footer = { text: "You get playbook lessons for this workspace.", links: [{ label: "Unsubscribe", url: "https://app.arrowsterr.com/api/notifications/unsubscribe?u=1" }] };

test("lessons stay off until someone turns them on", () => {
  // Turning this on emails every workspace older than a week. Change this test in the same pull request.
  assert.equal(PLAYBOOK_ON, false);
});

test("while they're off, the sender stops before it reads or sends anything", async () => {
  register("./fixtures/loader/hooks.mjs", import.meta.url);
  const { sendPlaybook } = await import("../src/lib/playbook.ts");
  const db = new Proxy({}, { get: () => assert.fail("read the database") }) as unknown as SupabaseClient;
  assert.equal((await sendPlaybook(db)).sent, 0);
});

test("lessons start after the first week, once the brand has answers", () => {
  assert.equal(pickLesson({ ...base, ageDays: START_DAYS - 1 }), null);
  assert.equal(pickLesson({ ...base, hasAnswers: false }), null);
  assert.equal(pickLesson(base), LESSONS[0]);
});

test("lessons go out on Tuesday and Thursday working hours, on a quiet day", () => {
  assert.equal(pickLesson({ ...base, weekday: THURSDAY }), LESSONS[0]);
  assert.equal(pickLesson({ ...base, weekday: WEDNESDAY }), null);
  assert.equal(pickLesson({ ...base, localHour: 8 }), null);
  assert.equal(pickLesson({ ...base, localHour: 18 }), null);
  assert.equal(pickLesson({ ...base, sentRecently: true }), null);
});

test("lessons go out in order, once each, and skip the site lesson when there's no website", () => {
  assert.equal(pickLesson({ ...base, sent: new Set(["buyers"]) }), "competitors");
  assert.equal(pickLesson({ ...base, sent: new Set(["buyers", "competitors", "sources"]) }), "crawlers");
  assert.equal(pickLesson({ ...base, hasSite: false, sent: new Set(["buyers", "competitors", "sources"]) }), "engines");
  assert.equal(pickLesson({ ...base, sent: new Set(LESSONS) }), null);
});

test("the button opens Zippie on the brand with the question typed in, short enough for the box", () => {
  const prompt = lessonPrompt({ lesson: "competitors", brand: "Acme & Co" });
  const url = askUrl("https://app.arrowsterr.com", "b1", prompt);
  assert.equal(new URL(url).pathname, "/home");
  assert.equal(new URL(url).searchParams.get("brand"), "b1");
  assert.equal(new URL(url).searchParams.get("ask"), prompt);
  const m = playbookEmail({ lesson: "competitors", brand: "Acme & Co", url }, footer);
  assert.match(m.html, /Ask Zippie/);
  assert.ok(m.html.includes(url.replace(/&/g, "&amp;")));
  assert.ok(m.text.includes(prompt));
  // Chat.tsx cuts a linked question at 500 characters.
  for (const lesson of LESSONS) assert.ok(lessonPrompt({ lesson, brand: "B".repeat(60), site: `${"s".repeat(60)}.com` }).length < 500, lesson);
});

test("lessons use the brand's own names and read fine without them", () => {
  const full = playbookEmail({ lesson: "sources", brand: "Acme", site: "acme.com", competitor: "Fabrikam", topic: "crm software", url: "https://x.co", sign: { name: "Sam" } }, footer);
  assert.match(full.text, /name Fabrikam and leave out Acme/);
  assert.match(full.text, /Sam/);
  const bare = playbookEmail({ lesson: "buyers", brand: "Acme", url: "https://x.co" }, footer);
  assert.match(bare.text, /a pick in your market/);
  assert.doesNotMatch(bare.text + bare.subject, /undefined|null/);
  for (const lesson of LESSONS) {
    const m = playbookEmail({ lesson, brand: "Acme", url: "https://x.co" }, footer);
    assert.doesNotMatch(m.text + m.subject + m.preview, /undefined|null/, lesson);
  }
});
