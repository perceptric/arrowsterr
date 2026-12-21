-- Visitors (docs/visitors.md): who's on a brand's website, as one row per visitor per day. Built the way Claritia's
-- Visitors works (its 227): the Arrowsterr tag on the team's site carries the site's key in data-site and sends each
-- page view to /api/visits/<key>; the server keeps one row per visitor per site per day.
--
-- visitor_sites: a brand's site and its key. The key is 32 random hex characters, made here, so nobody can send
-- visits to (or read) a site by guessing its domain. A page view counts only when it comes from the site's domain or
-- one of its subdomains (checked by the server from the Origin, and again here).
--
-- site_visits: one row per visitor per site per day. visitor is the server's one-way hash of the visitor's address,
-- browser, site and day, so a person counts once a day and no address is kept. company_* is the company the address
-- belongs to (MoltSets' IP to company, only when one company holds most of the network), null for home and mobile
-- networks. person_* is set only when the visitor fills in a form on the site that day with their own email. pages is
-- [{ "p": "/pricing", "t": <ms since the epoch> }], at most 50. Rows older than 90 days are cleared as visits come in.
--
-- site_ip_cache: what an address hash came back as (a company or nothing) for 30 days, shared by every brand, so the
-- same office is looked up once. site_lookup_usage: lookups a workspace made this month, capped by the server.
--
-- Members read their workspace's sites and visits. Every write goes through the functions below, run by the server.
-- The app runs this file on its own. Safe to run again.

create table if not exists public.visitor_sites (
  brand_id uuid primary key references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- 'acme.com' matches; 'localhost' and 'a..com' don't.
  domain text not null check (domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'),
  key text not null unique default replace(gen_random_uuid()::text, '-', '') check (key ~ '^[0-9a-f]{32}$'),
  seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists visitor_sites_ws on public.visitor_sites (workspace_id);
alter table public.visitor_sites enable row level security;
drop policy if exists "visitor sites read" on public.visitor_sites;
create policy "visitor sites read" on public.visitor_sites for select using (public.has_role(workspace_id, 'viewer'));
revoke all on public.visitor_sites from anon;
revoke insert, update, delete on public.visitor_sites from authenticated;

create table if not exists public.site_visits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  brand_id uuid not null references public.visitor_sites (brand_id) on delete cascade,
  day date not null,
  visitor text not null check (visitor ~ '^[0-9a-f]{32}$'),
  company_domain text check (length(company_domain) <= 253),
  company_name text check (length(company_name) <= 200),
  country text check (country ~ '^[A-Z]{2}$'),
  city text check (length(city) <= 100),
  source text not null default 'Direct' check (source in ('Search', 'AI', 'LinkedIn', 'Direct', 'Email', 'Ads', 'Social', 'Referral')),
  referrer text check (length(referrer) <= 253),
  pages jsonb not null default '[]' check (jsonb_typeof(pages) = 'array' and jsonb_array_length(pages) <= 50),
  views int not null default 0,
  active_ms bigint not null default 0,
  person_email text check (length(person_email) <= 254),
  person_name text check (length(person_name) <= 120),
  form_page text check (length(form_page) <= 300),
  filled_at timestamptz,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (brand_id, day, visitor)
);
create index if not exists site_visits_ws on public.site_visits (workspace_id, last_seen desc);
create index if not exists site_visits_brand on public.site_visits (brand_id, last_seen desc);
create index if not exists site_visits_day on public.site_visits (day);
alter table public.site_visits enable row level security;
drop policy if exists "site visits read" on public.site_visits;
create policy "site visits read" on public.site_visits for select using (public.has_role(workspace_id, 'viewer'));
revoke all on public.site_visits from anon;
revoke insert, update, delete on public.site_visits from authenticated;

create table if not exists public.site_ip_cache (
  ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{40}$'),
  domain text check (length(domain) <= 253),
  name text check (length(name) <= 200),
  checked_at timestamptz not null default now()
);
alter table public.site_ip_cache enable row level security;
revoke all on public.site_ip_cache from anon, authenticated;

create table if not exists public.site_lookup_usage (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  month date not null,
  used int not null default 0,
  primary key (workspace_id, month)
);
alter table public.site_lookup_usage enable row level security;
revoke all on public.site_lookup_usage from anon, authenticated;

-- The brand's site key, made the first time it's asked for. A new domain keeps the key (the server checks the role).
create or replace function public.visitor_site_key(p_brand uuid, p_domain text) returns text
language plpgsql security definer set search_path = public as $$
declare
  d text := lower(trim(coalesce(p_domain, '')));
  k text;
begin
  insert into visitor_sites (brand_id, workspace_id, domain)
  select b.id, b.workspace_id, d from brands b where b.id = p_brand
  on conflict (brand_id) do update set domain = excluded.domain;
  select key into k from visitor_sites where brand_id = p_brand;
  return k;
end;
$$;

-- The site behind a key: { brand_id, workspace_id, domain }, or null.
create or replace function public.visitor_site_of(p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('brand_id', brand_id, 'workspace_id', workspace_id, 'domain', domain)
  from visitor_sites where key = lower(coalesce(p_key, ''));
$$;

-- One more lookup for this workspace this month, if it has any left.
create or replace function public.site_lookup_take(p_ws uuid, p_max int) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  m date := date_trunc('month', now())::date;
  n int;
begin
  insert into site_lookup_usage (workspace_id, month, used) values (p_ws, m, 1)
  on conflict (workspace_id, month) do update set used = site_lookup_usage.used + 1
    where site_lookup_usage.used < p_max
  returning used into n;
  return n is not null;
end;
$$;

-- What an address came back as: a company, or nulls for nothing. Kept 30 days (the server reads only fresh rows).
create or replace function public.site_ip_remember(p_hash text, p_domain text, p_name text) returns void
language sql security definer set search_path = public as $$
  insert into site_ip_cache (ip_hash, domain, name, checked_at) values (p_hash, left(p_domain, 253), left(p_name, 200), now())
  on conflict (ip_hash) do update set domain = excluded.domain, name = excluded.name, checked_at = now();
$$;

-- A page view. p_host is where the page was (the server's read of the Origin); it must be the site's domain or a
-- subdomain of it. Returns false when it doesn't count.
create or replace function public.site_visit_add(
  p_brand uuid, p_host text, p_visitor text, p_path text, p_source text, p_referrer text,
  p_country text, p_city text, p_company_domain text, p_company_name text
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  s visitor_sites;
  h text := lower(coalesce(p_host, ''));
  page jsonb := jsonb_build_object('p', left(coalesce(p_path, '/'), 300), 't', (extract(epoch from now()) * 1000)::bigint);
begin
  select * into s from visitor_sites where brand_id = p_brand;
  if s.brand_id is null or p_visitor !~ '^[0-9a-f]{32}$' then return false; end if;
  if h <> s.domain and right(h, length(s.domain) + 1) <> '.' || s.domain then return false; end if;
  insert into site_visits as v (workspace_id, brand_id, day, visitor, company_domain, company_name, country, city,
                                source, referrer, pages, views)
  values (s.workspace_id, s.brand_id, current_date, p_visitor, p_company_domain, left(p_company_name, 200),
          case when p_country ~ '^[A-Z]{2}$' then p_country end, left(p_city, 100),
          coalesce(p_source, 'Direct'), left(p_referrer, 253), jsonb_build_array(page), 1)
  on conflict (brand_id, day, visitor) do update set
    views = v.views + 1,
    last_seen = now(),
    pages = case when jsonb_array_length(v.pages) < 50 then v.pages || page else v.pages end,
    company_domain = coalesce(v.company_domain, excluded.company_domain),
    company_name = coalesce(v.company_name, excluded.company_name);
  update visitor_sites set seen_at = now() where brand_id = s.brand_id and (seen_at is null or seen_at < now() - interval '1 minute');
  if random() < 0.01 then
    delete from site_visits where day < current_date - 90;
    delete from site_ip_cache where checked_at < now() - interval '30 days';
  end if;
  return true;
end;
$$;

-- Time the visitor had the page in front, added when they leave it (at most 30 minutes a page).
create or replace function public.site_visit_time(p_brand uuid, p_visitor text, p_ms bigint) returns void
language sql security definer set search_path = public as $$
  update site_visits set active_ms = active_ms + least(greatest(coalesce(p_ms, 0), 0), 1800000), last_seen = now()
  where brand_id = p_brand and day = current_date and visitor = p_visitor;
$$;

-- A form filled on the site: today's visit is the person who typed their email into it. Only today's row of this
-- visitor, and only when that row already has a page view, so a fill can't make a visit up. A work email names the
-- company when the network didn't. Returns whether it linked.
create or replace function public.site_visit_fill(
  p_brand uuid, p_visitor text, p_email text, p_name text, p_page text, p_company_domain text, p_company_name text
) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update site_visits set
    person_email = left(lower(p_email), 254),
    person_name = coalesce(nullif(left(trim(p_name), 120), ''), person_name),
    form_page = left(p_page, 300),
    filled_at = now(),
    last_seen = now(),
    company_domain = coalesce(company_domain, p_company_domain),
    company_name = case when company_domain is null then left(p_company_name, 200) else company_name end
  where brand_id = p_brand and day = current_date and visitor = p_visitor and views > 0
    and p_email ~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$';
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

revoke execute on function public.visitor_site_key(uuid, text) from public, anon, authenticated;
revoke execute on function public.visitor_site_of(text) from public, anon, authenticated;
revoke execute on function public.site_lookup_take(uuid, int) from public, anon, authenticated;
revoke execute on function public.site_ip_remember(text, text, text) from public, anon, authenticated;
revoke execute on function public.site_visit_add(uuid, text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.site_visit_time(uuid, text, bigint) from public, anon, authenticated;
revoke execute on function public.site_visit_fill(uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.visitor_site_key(uuid, text) to service_role;
grant execute on function public.visitor_site_of(text) to service_role;
grant execute on function public.site_lookup_take(uuid, int) to service_role;
grant execute on function public.site_ip_remember(text, text, text) to service_role;
grant execute on function public.site_visit_add(uuid, text, text, text, text, text, text, text, text, text) to service_role;
grant execute on function public.site_visit_time(uuid, text, bigint) to service_role;
grant execute on function public.site_visit_fill(uuid, text, text, text, text, text, text) to service_role;
grant select, insert, update, delete on public.visitor_sites, public.site_visits, public.site_ip_cache, public.site_lookup_usage to service_role;
