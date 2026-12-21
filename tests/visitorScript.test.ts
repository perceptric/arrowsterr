import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { identifyScript, LOAD_IDENTIFY } from "../src/lib/visitorScript.ts";

const TAG = `<script defer src="https://app.arrowsterr.com/t/script.js" data-website-id="web-1" data-host-url="https://app.arrowsterr.com/t"></script>`;

/** Runs the script in a fake page and returns what it sent. */
function page(html: string, o: { people?: boolean; gpc?: boolean; extra?: Record<string, unknown> } = {}) {
  const { window, document } = parseHTML(`<!doctype html><html><head>${TAG}</head><body>${html}</body></html>`);
  const sent: Record<string, unknown>[] = [];
  // A plain window for each page: linkedom's window keeps unknown properties on the global object.
  const w = Object.assign(new EventTarget(), o.extra ?? {}) as unknown as Record<string, unknown>;
  const fetch = (url: string, init: { body: string }) => {
    sent.push({ url, ...JSON.parse(init.body) });
    return Promise.resolve();
  };
  const navigator = { globalPrivacyControl: o.gpc === true, language: "en-US" };
  const location = { hostname: "acme.com", pathname: "/demo" };
  new Function("window", "document", "navigator", "location", "screen", "fetch", "setTimeout", identifyScript({ people: o.people ?? true }))(
    w,
    document,
    navigator,
    location,
    { width: 1440, height: 900 },
    fetch,
    (f: () => void) => f(),
  );
  const submit = (sel: string) => document.querySelector(sel)!.dispatchEvent(new window.Event("submit", { bubbles: true }));
  return { window: w, document, sent, submit };
}

test("a form sends its email field and nothing else", () => {
  const p = page(`<form id="demo"><input name="name" value="Jane"><input type="email" value=" jane@acme.com "><input type="password" value="hunter2"><textarea>secret</textarea></form>`);
  p.submit("#demo");
  assert.equal(p.sent.length, 1);
  const s = p.sent[0];
  assert.equal(s.url, "https://app.arrowsterr.com/t/api/identify");
  assert.equal(s.kind, "form");
  assert.equal(s.email, "jane@acme.com");
  assert.equal(s.form, "demo");
  assert.equal(s.website, "web-1");
  assert.equal(JSON.stringify(s).includes("hunter2"), false);
  assert.equal(JSON.stringify(s).includes("Jane\""), false);
});

test("the email is found by type, then autocomplete, then name, and only real emails count", () => {
  const find = (html: string) => {
    const p = page(`<form id="f">${html}</form>`);
    return (p.window.__awFindEmail as (r: unknown) => string)(p.document.querySelector("#f"));
  };
  assert.equal(find(`<input autocomplete="email" value="a@b.co">`), "a@b.co");
  assert.equal(find(`<input name="work_email" value="c@d.co">`), "c@d.co");
  assert.equal(find(`<input type="text" placeholder="Your e-mail" value="e@f.co">`), "e@f.co");
  assert.equal(find(`<input type="email" value="not an email">`), "");
  assert.equal(find(`<input name="email" autocomplete="one-time-code" value="g@h.co">`), "");
  assert.equal(find(`<div data-arrowsterr-ignore><input type="email" value="i@j.co"></div>`), "");
  assert.equal(find(`<input name="company" value="k@l.co">`), "");
});

test("ignored forms, and forms with people off, send nothing", () => {
  const ignored = page(`<form id="f" data-arrowsterr-ignore><input type="email" value="a@b.co"></form>`);
  ignored.submit("#f");
  assert.equal(ignored.sent.length, 0);
  const off = page(`<form id="f"><input type="email" value="a@b.co"></form>`, { people: false });
  off.submit("#f");
  assert.equal(off.sent.length, 0);
});

test("Global Privacy Control turns everything off", () => {
  const p = page(`<form id="f"><input type="email" value="a@b.co"></form>`, { gpc: true, extra: { Cookiebot: { consent: { statistics: true }, hasResponse: true } } });
  p.submit("#f");
  (p.window.arrowsterr as (c: string, a: unknown) => void)("identify", { email: "a@b.co" });
  assert.equal(p.sent.length, 0);
});

test("consent from the site's tool is reported once, and sent with each email", () => {
  const p = page(`<form id="f"><input type="email" value="a@b.co"></form>`, { extra: { OnetrustActiveGroups: ",C0001,C0002," } });
  assert.deepEqual(p.sent.map((s) => s.kind), ["consent"]);
  p.submit("#f");
  assert.equal(p.sent[1].consent, "granted");
  const none = page(`<form id="f"><input type="email" value="a@b.co"></form>`);
  none.submit("#f");
  assert.equal(none.sent[0].consent, "unknown");
  (none.window.arrowsterr as (c: string, a: unknown) => void)("consent", true);
  assert.equal(none.sent[1].kind, "consent");
});

test("queued and later identify calls are sent with their signature", () => {
  const q = [["identify", { userId: 88, email: "jane@acme.com", iat: 1, token: "t" }]];
  const p = page("", { extra: { arrowsterr: { q } } });
  assert.deepEqual(
    p.sent.map((s) => [s.kind, s.email, s.userId, s.token]),
    [["identify", "jane@acme.com", "88", "t"]],
  );
});

test("HubSpot's embedded forms report their email", () => {
  const p = page("");
  const msg = new MessageEvent("message", {
    data: { type: "hsFormCallback", eventName: "onFormSubmitted", data: { submissionValues: { email: "raj@globex.com", firstname: "Raj" } } },
  });
  (p.window as unknown as EventTarget).dispatchEvent(msg);
  assert.equal(p.sent[0].email, "raj@globex.com");
  assert.equal(JSON.stringify(p.sent[0]).includes("Raj\""), false);
});

test("the tracker asks for the site's Visitor ID script", () => {
  const { window, document } = parseHTML(`<!doctype html><html><head>${TAG}</head><body></body></html>`);
  new Function("window", "document", "navigator", LOAD_IDENTIFY)(window, document, { globalPrivacyControl: false });
  const s = [...document.querySelectorAll("script")].find((x) => (x.getAttribute("src") ?? "").includes("i.js"));
  assert.equal(s?.getAttribute("src"), "https://app.arrowsterr.com/t/i.js?w=web-1");
});
