import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("117 keeps the two statuses in step and sends no alerts for the backfill", () => {
  const sql = readFileSync("supabase/117_one_status.sql", "utf8");
  assert.match(sql, /add column if not exists cover smallint/);
  assert.match(sql, /create trigger calendar_items_one_status before insert or update/);
  const off = sql.indexOf("disable trigger calendar_items_log");
  const on = sql.indexOf("enable trigger calendar_items_log");
  assert.ok(off > 0 && off < sql.indexOf("update public.calendar_items set") && on > sql.lastIndexOf("update public.calendar_items c"));
  assert.doesNotMatch(sql, /\b(begin|commit);|concurrently/i);
});
