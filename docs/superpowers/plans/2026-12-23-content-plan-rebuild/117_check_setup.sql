-- The few tables 109 and 117 need, for 117_check.sql. Never run this on a real database.
create schema if not exists auth; create table auth.users(id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create table workspaces(id uuid primary key default gen_random_uuid());
create table workspace_members(workspace_id uuid, user_id uuid, email text, role text, created_at timestamptz default now());
create function is_member(uuid) returns boolean language sql as $$ select true $$;
create function can_edit(uuid) returns boolean language sql as $$ select true $$;
create table sites(id uuid primary key default gen_random_uuid(), workspace_id uuid);
create table content_clusters(id uuid primary key default gen_random_uuid(), site_id uuid, workspace_id uuid, name text, position int default 0, archived_at timestamptz);
create table calendar_items(id uuid primary key default gen_random_uuid(), workspace_id uuid references workspaces, site_id uuid references sites, keyword text, status text not null default 'planned', owner text, due_date date, url text, action text default 'new', extra jsonb default '{}', cluster_id uuid references content_clusters, created_by uuid, created_at timestamptz default now(), published_at timestamptz, refreshed_at timestamptz, unique(site_id,keyword));
create table writer_briefs(id uuid primary key default gen_random_uuid(), item_id uuid unique, status text, error text);
create table writer_drafts(id uuid primary key default gen_random_uuid(), item_id uuid unique, status text, error text);
create function has_role(uuid, text) returns boolean language sql as $$ select true $$;
