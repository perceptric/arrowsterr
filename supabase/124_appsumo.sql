-- Lifetime plans sold on AppSumo (docs/appsumo.md). After 123_one_daily_run.sql. Safe to run twice.
-- AppSumo tells the server about every license (POST /api/appsumo/webhook), and the server writes it here.

alter table public.workspaces drop constraint if exists workspaces_plan_check;
alter table public.workspaces add constraint workspaces_plan_check
  check (plan in ('free', 'trial', 'foundation', 'scale', 'thrive', 'agency', 'enterprise', 'legacy',
                  'lifetime1', 'lifetime2', 'lifetime3', 'lifetime4', 'lifetime5', 'lifetime6'));

-- One row per license key. A tier change makes a new key, so a customer can have several, with one of them on.
create table if not exists public.appsumo_licenses (
  license_key text primary key,
  workspace_id uuid references public.workspaces (id) on delete set null,
  activated_by uuid,
  status text not null check (status in ('inactive', 'active', 'deactivated')),
  tier int not null check (tier between 1 and 6),
  plan_name text,
  prev_license_key text,
  reason text,                       -- AppSumo's words for the last change, like "Refunded by customer"
  event_at bigint not null,          -- the last applied event's created_at (milliseconds) and rank
  event_rank int not null,
  test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.appsumo_licenses enable row level security; -- no policies: server only
create index if not exists appsumo_licenses_ws_idx on public.appsumo_licenses (workspace_id);

-- Save one AppSumo event. Returns the workspace to bring up to date, or null when the license isn't on one yet.
-- An event older than the last one applied changes nothing, and on a tie a refund wins. A repeat is harmless.
create or replace function public.appsumo_event(
  p_key text, p_event text, p_tier int, p_plan_name text, p_prev text, p_reason text, p_at bigint, p_test boolean
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare ws uuid; swap boolean := p_prev is not null and p_prev <> p_key;
begin
  -- A tier change: the new key takes the old key's workspace.
  if swap then
    select workspace_id into ws from public.appsumo_licenses where license_key = p_prev and test = p_test for update;
  end if;

  insert into public.appsumo_licenses as l (license_key, workspace_id, status, tier, plan_name, prev_license_key, reason, event_at, event_rank, test)
  values (
    p_key, ws,
    case p_event when 'purchase' then 'inactive' when 'deactivate' then 'deactivated' else 'active' end,
    p_tier, p_plan_name, p_prev, p_reason, p_at,
    case p_event when 'purchase' then 0 when 'deactivate' then 2 else 1 end,
    p_test
  )
  on conflict (license_key) do update set
    workspace_id = coalesce(l.workspace_id, excluded.workspace_id),
    status = excluded.status, tier = excluded.tier,
    plan_name = coalesce(excluded.plan_name, l.plan_name),
    prev_license_key = coalesce(excluded.prev_license_key, l.prev_license_key),
    reason = excluded.reason, event_at = excluded.event_at, event_rank = excluded.event_rank, updated_at = now()
  where l.test = excluded.test and (l.event_at, l.event_rank) <= (excluded.event_at, excluded.event_rank);

  -- The old key is off from here on, so a late repeat of its own activate can't turn it back on.
  if swap then
    update public.appsumo_licenses set
      status = 'deactivated', reason = p_reason, event_rank = 2, event_at = greatest(event_at, p_at), updated_at = now()
    where license_key = p_prev and test = p_test;
  end if;

  return (select workspace_id from public.appsumo_licenses where license_key = p_key and test = p_test);
end;
$$;
revoke execute on function public.appsumo_event(text, text, int, text, text, text, bigint, boolean) from public, anon, authenticated;

-- For support: who has a license. AppSumo only knows the key, so look it up here, in the SQL Editor.
create or replace view public.appsumo_customers as
  select l.license_key, l.status, l.tier, l.reason, l.updated_at, l.prev_license_key, l.test,
         w.id as workspace_id, w.name as workspace, w.plan, w.plan_status, u.email as activated_by
  from public.appsumo_licenses l
  left join public.workspaces w on w.id = l.workspace_id
  left join auth.users u on u.id = l.activated_by;
revoke all on public.appsumo_customers from public, anon, authenticated;
