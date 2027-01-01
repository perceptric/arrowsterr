-- The creator program (docs/creators.md). After 124_appsumo.sql. Safe to run twice.
-- A creator's link is arrowsterr.com/?via=<code>. The workspace someone makes after clicking it is theirs, and they
-- earn a share of what it pays for its plan. Everything here is server only: no policies.

create table if not exists public.creators (
  code text primary key check (code ~ '^[a-z0-9][a-z0-9-]{1,39}$'), -- the name in their link
  name text not null,
  email text not null,
  payout_to text,                            -- where to send the money, like a PayPal address
  pct numeric not null default 20 check (pct > 0 and pct <= 100),
  months int not null default 12 check (months > 0),
  active boolean not null default true,      -- off: new customers stop counting, earlier ones keep earning
  created_at timestamptz not null default now()
);
alter table public.creators enable row level security;

create table if not exists public.referrals (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  creator text not null references public.creators (code) on update cascade,
  at timestamptz not null default now()
);
alter table public.referrals enable row level security;

-- One row per invoice. held: paid less than 30 days ago. owed: ready to pay out. void: refunded or disputed.
-- A credit for a smaller plan is a minus row, so a creator's rows always add up to what the customer really paid.
create table if not exists public.creator_earnings (
  invoice_id text primary key,
  creator text not null references public.creators (code) on update cascade,
  workspace_id uuid references public.workspaces (id) on delete set null,
  paid_at timestamptz not null,
  plan_cents int not null,                   -- what the plan cost on this invoice, after discounts, before tax
  cents int not null,                        -- the creator's share
  status text not null default 'held' check (status in ('held', 'owed', 'paid', 'void')),
  payout_at timestamptz
);
alter table public.creator_earnings enable row level security;
create index if not exists creator_earnings_ws_idx on public.creator_earnings (workspace_id);
create index if not exists creator_earnings_status_idx on public.creator_earnings (status, paid_at);

-- Called by the app right after someone new gets their first workspace. The code comes from the link, or from the
-- account when they confirmed their email in another browser. Returns true when it counted.
create or replace function public.claim_referral(p_ws uuid, p_via text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare u record; c public.creators;
begin
  select id, lower(email) as email, created_at, raw_user_meta_data ->> 'via' as via into u from auth.users where id = auth.uid();
  if u.id is null then return false; end if;
  select * into c from public.creators where code = lower(coalesce(nullif(p_via, ''), u.via)) and active;
  if c.code is null or lower(c.email) = u.email then return false; end if;
  -- Only a new person's first workspace, just made by them. Two tabs can each make one in the same moment, and both count.
  if u.created_at < now() - interval '30 days'
    or not exists (select 1 from public.workspaces where id = p_ws and created_by = u.id and created_at > now() - interval '1 hour')
    or exists (
      select 1 from public.workspace_members m join public.workspaces w on w.id = m.workspace_id
      where m.user_id = u.id and w.id <> p_ws and (w.created_by is distinct from u.id or w.created_at < now() - interval '1 hour'))
  then return false; end if;
  insert into public.referrals (workspace_id, creator) values (p_ws, c.code) on conflict do nothing;
  return found;
end;
$$;
revoke execute on function public.claim_referral(uuid, text) from public, anon;
grant execute on function public.claim_referral(uuid, text) to authenticated;

-- What each creator has earned. due is what to send now: nothing until it reaches $50.
create or replace view public.creator_payouts as
  select c.code, c.name, c.email, c.payout_to,
         (select count(*) from public.referrals r where r.creator = c.code) as signups,
         count(distinct e.workspace_id) filter (where e.cents > 0 and e.status <> 'void') as customers,
         round(coalesce(sum(e.cents) filter (where e.status = 'held'), 0) / 100.0, 2) as held,
         round(coalesce(sum(e.cents) filter (where e.status = 'owed'), 0) / 100.0, 2) as owed,
         round(case when coalesce(sum(e.cents) filter (where e.status = 'owed'), 0) >= 5000
              then sum(e.cents) filter (where e.status = 'owed') else 0 end / 100.0, 2) as due,
         round(coalesce(sum(e.cents) filter (where e.status = 'paid'), 0) / 100.0, 2) as paid
  from public.creators c left join public.creator_earnings e on e.creator = c.code
  group by c.code;
revoke all on public.creator_payouts from public, anon, authenticated;

-- After sending the money: select creator_paid('anna', 58.40). The amount must match what's owed, so a payment that
-- became ready in the meantime is never marked as sent.
create or replace function public.creator_paid(p_code text, p_amount numeric) returns text
language plpgsql security definer set search_path = '' as $$
declare total numeric;
begin
  perform 1 from public.creator_earnings where creator = p_code and status = 'owed' for update;
  select coalesce(sum(cents), 0) / 100.0 into total from public.creator_earnings where creator = p_code and status = 'owed';
  if total <= 0 or total <> p_amount then raise exception '% is owed $%, not $%.', p_code, round(total, 2), p_amount; end if;
  update public.creator_earnings set status = 'paid', payout_at = now() where creator = p_code and status = 'owed';
  return format('Marked $%s as paid to %s.', round(total, 2), p_code);
end;
$$;
revoke execute on function public.creator_paid(text, numeric) from public, anon, authenticated;
