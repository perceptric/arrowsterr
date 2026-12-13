import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("108 makes agent_runs, page_shots and run rows in writer_images", () => {
  const sql = readFileSync("supabase/108_visual_agent.sql", "utf8");
  assert.match(sql, /create table if not exists public\.agent_runs/);
  assert.match(sql, /create table if not exists public\.page_shots/);
  assert.match(sql, /alter column draft_id drop not null/);
  assert.match(sql, /add column if not exists run_id uuid/);
  assert.match(sql, /draft_id is not null or run_id is not null/);
  assert.match(sql, /create or replace function public\.lease_writer_image/);
  assert.match(sql, /agent_runs[\s\S]*status = 'running'/);
  assert.match(sql, /skip locked/);
  assert.ok(sql.includes("create unique index if not exists agent_runs_one_running_idx on public.agent_runs (doc_id, kind) where status = 'running';"));
});
