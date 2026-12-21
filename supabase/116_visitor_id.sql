-- Visitor ID (docs/visitor-id.md): which company and which person is behind a website visitor.
-- Visitors are Umami's (one browser on one site for a month), so session_id here is Umami's session id.
-- Evidence is the only source of truth: a visitor's person is worked out from it each time it's read,
-- so undoing a match is revoking its evidence. Everything is scoped to one brand: the same human on two
-- brands' sites stays two unrelated records. Raw IP addresses are never stored, only the /24 or /48 network.
-- The app runs this file on its own. Safe to run again.

-- Settings for each brand. Members read. Editors write.
create table if not exists public.visitor_id_settings (
  brand_id uuid primary key references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  companies boolean not null default false,          -- match visitors to companies by their network
  people boolean not null default false,             -- read emails from forms and arrowsterr("identify")
  team_domains text[] not null default '{}',         -- your own people: marked as your team, never as buyers
  blocked_networks text[] not null default '{}',     -- networks marked "Not this company"
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);
create index if not exists visitor_id_settings_ws on public.visitor_id_settings (workspace_id);
alter table public.visitor_id_settings enable row level security;
drop policy if exists "visitor id settings read" on public.visitor_id_settings;
drop policy if exists "visitor id settings add" on public.visitor_id_settings;
drop policy if exists "visitor id settings edit" on public.visitor_id_settings;
create policy "visitor id settings read" on public.visitor_id_settings for select using (public.has_role(workspace_id, 'viewer'));
create policy "visitor id settings add" on public.visitor_id_settings for insert with check (public.has_role(workspace_id, 'editor'));
create policy "visitor id settings edit" on public.visitor_id_settings for update using (public.has_role(workspace_id, 'editor')) with check (public.has_role(workspace_id, 'editor'));
drop trigger if exists visitor_id_settings_brand_matches on public.visitor_id_settings;
create trigger visitor_id_settings_brand_matches before insert or update on public.visitor_id_settings
  for each row execute function public.run_brand_matches();

-- The secret that signs arrowsterr("identify", ...). Server only: no policies, so members never read it directly.
create table if not exists public.visitor_id_secrets (
  brand_id uuid primary key references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  secret text not null,
  old_secret text,                                   -- still accepted after a rotation, until it's stopped
  updated_at timestamptz not null default now()
);
alter table public.visitor_id_secrets enable row level security;

-- Who owns a network, from the IP data vendor. Company data only, shared by every brand, refreshed after 30 days.
-- Server only.
create table if not exists public.visitor_networks (
  net text primary key,                              -- 203.0.113.0/24 or 2001:db8:abcd::/48
  domain text,
  name text,
  kind text not null default 'unknown',              -- business, isp, hosting, vpn, mobile, education, government, unknown
  confidence int not null default 0,
  country text,
  vendor text not null default 'ipinfo',
  fetched_at timestamptz not null default now()
);
alter table public.visitor_networks enable row level security;

-- The network each identified visitor came from. Only written when the brand has Visitor ID on, the browser
-- doesn't send Global Privacy Control, and the visitor's region allows it. Members read. The server writes.
create table if not exists public.visitor_sessions (
  brand_id uuid not null references public.brands (id) on delete cascade,
  session_id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  net text,
  country text,
  consent boolean not null default false,            -- the site's consent tool said yes
  first_at timestamptz not null default now(),
  primary key (brand_id, session_id)
);
create index if not exists visitor_sessions_ws on public.visitor_sessions (workspace_id);
create index if not exists visitor_sessions_first on public.visitor_sessions (brand_id, first_at);
alter table public.visitor_sessions enable row level security;
drop policy if exists "visitor sessions read" on public.visitor_sessions;
create policy "visitor sessions read" on public.visitor_sessions for select using (public.has_role(workspace_id, 'viewer'));

-- People: one row per cleaned email per brand. Deleting one erases its evidence too.
create table if not exists public.visitor_people (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null,
  domain text not null,
  email_class text not null,                         -- work, free, role, team
  created_at timestamptz not null default now(),
  unique (brand_id, email)
);
create index if not exists visitor_people_ws on public.visitor_people (workspace_id);
alter table public.visitor_people enable row level security;
drop policy if exists "visitor people read" on public.visitor_people;
create policy "visitor people read" on public.visitor_people for select using (public.has_role(workspace_id, 'viewer'));

-- Evidence: one row each time a visitor showed an email. Written once; only revoked_* ever changes.
create table if not exists public.visitor_evidence (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  session_id text not null,
  person_id uuid references public.visitor_people (id) on delete cascade,
  email text not null,
  domain text not null,
  email_class text not null,
  user_id text,
  source text not null check (source in ('form', 'identify', 'identify_signed')),
  path text,
  form text,
  at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  revoke_reason text
);
create index if not exists visitor_evidence_session on public.visitor_evidence (brand_id, session_id);
create index if not exists visitor_evidence_person on public.visitor_evidence (person_id);
create index if not exists visitor_evidence_ws on public.visitor_evidence (workspace_id);
alter table public.visitor_evidence enable row level security;
drop policy if exists "visitor evidence read" on public.visitor_evidence;
create policy "visitor evidence read" on public.visitor_evidence for select using (public.has_role(workspace_id, 'viewer'));
