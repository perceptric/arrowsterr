import { test } from "node:test";
import assert from "node:assert/strict";
import { SOURCE_LABEL, SOURCE_TAG, sourceTag } from "../src/lib/draftSource.ts";

test("every source has a sentence label and a tag; drafts made in Drafts and unknown sources show no tag", () => {
  assert.deepEqual(Object.keys(SOURCE_TAG).sort(), Object.keys(SOURCE_LABEL).sort());
  assert.equal(sourceTag("gdoc"), "Google Doc");
  assert.equal(sourceTag("drive"), "Drive sync");
  assert.equal(sourceTag(null), null);
  assert.equal(sourceTag(undefined), null);
  assert.equal(sourceTag("fax"), null);
  assert.equal(sourceTag("toString"), null);
});
