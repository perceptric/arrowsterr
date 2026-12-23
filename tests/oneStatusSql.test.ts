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

test("117 gives every piece a rank of its own, now and for new pieces", () => {
  const sql = readFileSync("supabase/117_one_status.sql", "utf8");
  // The time a row is written, not the statement's, so rows added together differ. A sequence would need its own rights.
  assert.match(sql, /alter column rank set default \('b' \|\| lpad\(.*clock_timestamp\(\).*, 16, '0'\) \|\| '1'\);/);
  assert.doesNotMatch(sql, /nextval|create sequence/i);
  const backfill = sql.slice(sql.indexOf("set rank = r.k"));
  assert.match(backfill, /^set rank = r\.k, rev = c\.rev \+ 1/);
  assert.match(backfill, /partition by site_id order by due_date nulls last, created_at, id/);
  assert.match(backfill, /where rank = 'a0'/);
});
