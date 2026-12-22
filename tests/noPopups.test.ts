// No pop-ups (CLAUDE.md, No pop-ups). A question, a setup or a confirm is a page in the page panel (Wizard.tsx), never a
// box floating in the middle of the screen. This reads every screen's source and fails on one that dims the page, covers
// the window or calls itself a modal. The setup page, side panels, search and full-screen editors are the only ones that may.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const APP = "src/components";
/** What may cover the page, and why. */
const MAY = new Map([
  ["Wizard.tsx", "the setup page itself"],
  ["ui.tsx", "SidePanel: one thing beside its list"],
  ["writer/CommandMenu.tsx", "the ⌘K search"],
  ["PromptsPage.tsx", "one prompt's answers beside the list"],
  ["reports/PromptsDoc.tsx", "one prompt's answers beside the shared report"],
]);

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : [];
  });

/** Lines that draw a pop-up: file:line and why. */
function popups(src: string, file = ""): string[] {
  return src.split("\n").flatMap((l, i) => {
    const why = /(^|\s)aria-modal=/.test(l)
      ? "is a modal"
      : /<Modal\b|\btw-(modal|overlay)\b/.test(l)
        ? "is the old centered box"
        : /\bfixed\b[^"`]*\binset-0\b/.test(l) && /\b(items-center|justify-center|place-items-center)\b/.test(l)
          ? "floats a box over the page"
          : "";
    return why ? [`${file}:${i + 1} ${why}`] : [];
  });
}

test("no screen opens a pop-up", () => {
  const found = files(APP).flatMap((p) => {
    const file = relative(APP, p);
    return MAY.has(file) ? [] : popups(readFileSync(p, "utf8"), file);
  });
  assert.deepEqual(found, [], "ask it in a Wizard (Wizard.tsx), or with askText or askConfirm (Dialogs.tsx)");
});

test("every setup page has a picture beside its question", () => {
  // <Wizard stage={...}> is a required prop, so typecheck catches a page without one. This catches one passing nothing.
  const bad = files(APP).flatMap((p) => (/stage=\{(null|undefined|false)\}/.test(readFileSync(p, "utf8")) ? [relative(APP, p)] : []));
  assert.deepEqual(bad, []);
});

test("the pictures never use a stand-in company", () => {
  const src = readFileSync(join(APP, "WizardPictures.tsx"), "utf8");
  assert.equal(/northwind|acme|example\.com|your company/i.test(src), false, "the picture shows the brand the person is on");
});

test("the check catches the pop-ups it replaced", () => {
  assert.equal(popups(`<Modal title="Share report" onClose={onClose}>`).length, 1);
  assert.equal(popups(`<div className="tw-overlay print:hidden" onMouseDown={onClose}>`).length, 1);
  assert.equal(popups(`<div role="dialog" aria-modal="true" className="x">`).length, 1);
  assert.equal(popups(`<div className="fixed inset-0 grid place-items-center">`).length, 1);
  assert.equal(popups(`<button className="fixed inset-0 z-30 cursor-default" />`).length, 0, "a menu's click-away layer is fine");
});
