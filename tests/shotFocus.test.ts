import { test } from "node:test";
import assert from "node:assert/strict";
import { focusClip } from "../scripts/shotFocus.mjs";

const PAGE = { width: 1440, height: 5000 };

test("focusClip pads above, keeps full width and stays in the page", () => {
  assert.deepEqual(focusClip({ x: 200, y: 2000, width: 600, height: 300 }, PAGE), { x: 0, y: 1920, width: 1440, height: 900 });
  assert.deepEqual(focusClip({ x: 0, y: 40, width: 100, height: 100 }, PAGE).y, 0);
  assert.equal(focusClip({ x: 0, y: 100, width: 100, height: 3000 }, PAGE).height, 1400);
  assert.equal(focusClip({ x: 0, y: 4800, width: 100, height: 100 }, PAGE).y + 900 <= 5000, true);
});
