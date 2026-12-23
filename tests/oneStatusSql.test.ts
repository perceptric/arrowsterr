import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("117 keeps the two statuses in step and sends no alerts for the backfill", () => {
  const sql = readFileSync("supabase/117_one_status.sql", "utf8");
  assert.match(sql, /add column if not exists cover smallint/);
  assert.match(sql, /create trigger calendar_items_one_status before insert or update/);
  // Same-time triggers run by name, and shape must see what this one set.
  const name = /create trigger (\w+) before insert or update/.exec(sql)?.[1] ?? "";
  assert.ok(name && name < "calendar_items_shape");
  const first = sql.indexOf("\nupdate public.calendar_items");
  const last = sql.lastIndexOf("\nupdate public.calendar_items");
  for (const trigger of ["calendar_items_log", "calendar_items_one_status", "calendar_items_shape"]) {
    const off = sql.indexOf(`disable trigger ${trigger};`);
    assert.ok(off > 0 && off < first && sql.indexOf(`enable trigger ${trigger};`) > last, `${trigger} is off for the backfill`);
  }
  assert.doesNotMatch(sql, /\b(begin|commit);|concurrently/i);
});
