import assert from "node:assert/strict";
import { test } from "node:test";
import { lessonPrompt, playbookEmail, type Footer } from "../src/lib/emails.ts";
import { askUrl, LESSONS, pickLesson, START_DAYS, type PlaybookState } from "../src/lib/playbookPlan.ts";

const TUESDAY = 2;
const WEDNESDAY = 3;
const THURSDAY = 4;
const base: PlaybookState = { ageDays: START_DAYS + 1, hasAnswers: true, hasSite: true, weekday: TUESDAY, localHour: 10, sent: new Set(), sentRecently: false };
const footer: Footer = { text: "You get playbook lessons for this workspace.", links: [{ label: "Unsubscribe", url: "https://app.arrowsterr.com/api/notifications/unsubscribe?u=1" }] };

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

test("the button opens Zippie on the brand and runs the lesson's prompt", () => {
  const prompt = lessonPrompt({ lesson: "competitors", brand: "Acme & Co" });
  const url = askUrl("https://app.arrowsterr.com", "b1", prompt);
  assert.equal(new URL(url).pathname, "/zippie");
  assert.equal(new URL(url).searchParams.get("brand"), "b1");
  assert.equal(new URL(url).searchParams.get("ask"), prompt);
  const m = playbookEmail({ lesson: "competitors", brand: "Acme & Co", url }, footer);
  assert.match(m.html, /Run the prompt/);
  assert.ok(m.html.includes(url.replace(/&/g, "&amp;")));
  assert.ok(m.text.includes(prompt));
});

test("lessons use the brand's own names and read fine without them", () => {
  const full = playbookEmail({ lesson: "sources", brand: "Acme", site: "acme.com", rival: "Rival", topic: "crm software", url: "https://x.co", sign: { name: "Sam" } }, footer);
  assert.match(full.text, /Rival and skip Acme/);
  assert.match(full.text, /PS: /);
  assert.match(full.text, /Sam/);
  const bare = playbookEmail({ lesson: "buyers", brand: "Acme", url: "https://x.co" }, footer);
  assert.match(bare.text, /a pick in your market/);
  assert.doesNotMatch(bare.text + bare.subject, /undefined|null/);
  for (const lesson of LESSONS) {
    const m = playbookEmail({ lesson, brand: "Acme", url: "https://x.co" }, footer);
    assert.doesNotMatch(m.text + m.subject + m.preview, /undefined|null/, lesson);
  }
});
