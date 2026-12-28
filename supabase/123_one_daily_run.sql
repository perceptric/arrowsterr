-- One daily run per brand and day, kept by the database, so a brand is never checked (and paid for) twice.
-- After 122_store_skills.sql. Safe to run twice.
-- It covers runs from tomorrow (UTC) on: older days may already hold two, and those stay as they are.
do $$
begin
  if to_regclass('public.runs_one_daily_idx') is null then
    execute format(
      'create unique index runs_one_daily_idx on public.runs (brand_id, ((at at time zone ''UTC'')::date)) where source = ''daily'' and at >= timestamptz %L',
      to_char((now() at time zone 'UTC')::date + 1, 'YYYY-MM-DD') || ' 00:00:00+00'
    );
  end if;
end;
$$;
