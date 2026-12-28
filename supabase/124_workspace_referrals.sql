-- The affiliate who sent a new workspace (src/lib/referral.ts), read at checkout. Only the server reads or writes it.
-- The app works without this table: nobody is counted as referred until it's here.
create table if not exists public.workspace_referrals (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  affiliate text not null check (affiliate ~ '^[a-z0-9][a-z0-9-]{1,29}$'),
  created_at timestamptz not null default now()
);
alter table public.workspace_referrals enable row level security;
revoke all on public.workspace_referrals from public, anon, authenticated;
grant select, insert, update, delete on public.workspace_referrals to service_role;
