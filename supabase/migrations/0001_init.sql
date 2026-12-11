-- ReelForge database schema (PostgreSQL / Supabase compatible)
-- All objects are namespaced with the rf_ prefix so the schema can live in the
-- shared `public` schema without colliding with other applications.
-- Row Level Security is enabled with no policies: only the service role used by
-- the serverless API can read or write. Browser clients never receive DB keys.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- accounts --
create table if not exists rf_users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text not null,
  username text not null,
  display_name text,
  avatar_url text,
  bio text,
  role text not null default 'user' check (role in ('user','moderator','admin')),
  email_verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists rf_users_email_uidx on rf_users (lower(email));
create unique index if not exists rf_users_username_uidx on rf_users (lower(username));

create table if not exists rf_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references rf_users(id) on delete cascade,
  token_hash text not null unique,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists rf_sessions_user_idx on rf_sessions (user_id);
create index if not exists rf_sessions_expiry_idx on rf_sessions (expires_at);

create table if not exists rf_user_settings (
  user_id uuid primary key references rf_users(id) on delete cascade,
  theme text not null default 'system',
  accent text not null default 'ember',
  density text not null default 'comfortable',
  language text not null default 'en',
  autoplay_next boolean not null default true,
  remember_position boolean not null default true,
  default_speed numeric(3,2) not null default 1.0,
  preferred_subtitle text,
  preferred_audio text,
  auto_update_extensions boolean not null default true,
  keep_history boolean not null default true,
  store_search_history boolean not null default true,
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------ extensions --
create table if not exists rf_repositories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references rf_users(id) on delete cascade,
  url text not null unique,
  owner text not null,
  name text not null,
  description text,
  stars integer,
  default_branch text not null default 'main',
  status text not null default 'pending' check (status in ('pending','verified','invalid','unavailable')),
  error text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists rf_repositories_user_idx on rf_repositories (user_id);

create table if not exists rf_extensions (
  id text primary key,
  repository_id uuid references rf_repositories(id) on delete cascade,
  name text not null,
  description text,
  version text not null,
  author text,
  icon_url text,
  categories text[] not null default '{}',
  capabilities jsonb not null default '{}'::jsonb,
  permissions text[] not null default '{}',
  sdk_version text not null,
  manifest jsonb not null,
  entry_path text not null default 'extension.js',
  tier text not null default 'community' check (tier in ('official','community','local')),
  status text not null default 'active' check (status in ('active','disabled','incompatible')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rf_extensions_repo_idx on rf_extensions (repository_id);

create table if not exists rf_installations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references rf_users(id) on delete cascade,
  extension_id text not null references rf_extensions(id) on delete cascade,
  enabled boolean not null default true,
  installed_version text not null,
  installed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, extension_id)
);
create index if not exists rf_installations_user_idx on rf_installations (user_id);

create table if not exists rf_extension_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references rf_users(id) on delete set null,
  extension_id text,
  kind text not null,
  message text not null,
  created_at timestamptz not null default now()
);
create index if not exists rf_ext_errors_idx on rf_extension_errors (extension_id, created_at desc);

create table if not exists rf_extension_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references rf_users(id) on delete set null,
  extension_id text not null,
  reason text not null,
  details text,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists rf_reports_status_idx on rf_extension_reports (status, created_at desc);

-- ---------------------------------------------------------------- media --
create table if not exists rf_media_items (
  id text primary key,
  extension_id text references rf_extensions(id) on delete set null,
  external_id text not null,
  type text not null,
  title text not null,
  year integer,
  poster_url text,
  backdrop_url text,
  description text,
  genres text[] not null default '{}',
  runtime_seconds integer,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (extension_id, external_id)
);
create index if not exists rf_media_extension_idx on rf_media_items (extension_id);
create index if not exists rf_media_title_trgm_idx on rf_media_items (lower(title));

create table if not exists rf_watchlist (
  user_id uuid not null references rf_users(id) on delete cascade,
  media_id text not null references rf_media_items(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (user_id, media_id)
);

create table if not exists rf_favourites (
  user_id uuid not null references rf_users(id) on delete cascade,
  media_id text not null references rf_media_items(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, media_id)
);

create table if not exists rf_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references rf_users(id) on delete cascade,
  name text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists rf_collection_items (
  collection_id uuid not null references rf_collections(id) on delete cascade,
  media_id text not null references rf_media_items(id) on delete cascade,
  note text,
  position integer not null default 0,
  added_at timestamptz not null default now(),
  primary key (collection_id, media_id)
);

create table if not exists rf_library_notes (
  user_id uuid not null references rf_users(id) on delete cascade,
  media_id text not null references rf_media_items(id) on delete cascade,
  note text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, media_id)
);

-- ------------------------------------------------------------- playback --
create table if not exists rf_watch_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references rf_users(id) on delete cascade,
  media_id text not null references rf_media_items(id) on delete cascade,
  episode_id text,
  position_seconds integer not null default 0,
  duration_seconds integer,
  completed boolean not null default false,
  watched_at timestamptz not null default now()
);
create index if not exists rf_history_user_idx on rf_watch_history (user_id, watched_at desc);

create table if not exists rf_playback_progress (
  user_id uuid not null references rf_users(id) on delete cascade,
  media_id text not null references rf_media_items(id) on delete cascade,
  episode_id text not null default '',
  position_seconds integer not null default 0,
  duration_seconds integer,
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, media_id, episode_id)
);
create index if not exists rf_progress_user_idx on rf_playback_progress (user_id, updated_at desc);

create table if not exists rf_search_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references rf_users(id) on delete cascade,
  query text not null,
  result_count integer not null default 0,
  searched_at timestamptz not null default now()
);
create index if not exists rf_search_user_idx on rf_search_history (user_id, searched_at desc);

create table if not exists rf_user_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references rf_users(id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists rf_activity_user_idx on rf_user_activity (user_id, created_at desc);

-- ------------------------------------------------------------ operations --
create table if not exists rf_admin_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references rf_users(id) on delete set null,
  action text not null,
  target text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists rf_rate_limits (
  key text primary key,
  count integer not null default 1,
  window_start timestamptz not null default now()
);

create table if not exists rf_app_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  name text not null,
  duration_ms integer,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists rf_events_created_idx on rf_app_events (created_at desc);

-- Row Level Security: closed by default. The API uses the service role, which
-- bypasses RLS. Published (anon) keys therefore cannot read any ReelForge table.
alter table rf_users enable row level security;
alter table rf_sessions enable row level security;
alter table rf_user_settings enable row level security;
alter table rf_repositories enable row level security;
alter table rf_extensions enable row level security;
alter table rf_installations enable row level security;
alter table rf_extension_errors enable row level security;
alter table rf_extension_reports enable row level security;
alter table rf_media_items enable row level security;
alter table rf_watchlist enable row level security;
alter table rf_favourites enable row level security;
alter table rf_collections enable row level security;
alter table rf_collection_items enable row level security;
alter table rf_library_notes enable row level security;
alter table rf_watch_history enable row level security;
alter table rf_playback_progress enable row level security;
alter table rf_search_history enable row level security;
alter table rf_user_activity enable row level security;
alter table rf_admin_audit enable row level security;
alter table rf_rate_limits enable row level security;
alter table rf_app_events enable row level security;

-- Atomic fixed-window rate limiter used by the API.
create or replace function rf_rate_limit(p_key text, p_limit integer, p_window integer)
returns boolean
language plpgsql
as $$
declare
  current_count integer;
begin
  insert into rf_rate_limits (key, count, window_start)
  values (p_key, 1, now())
  on conflict (key) do update
    set count = case
          when rf_rate_limits.window_start < now() - make_interval(secs => p_window) then 1
          else rf_rate_limits.count + 1
        end,
        window_start = case
          when rf_rate_limits.window_start < now() - make_interval(secs => p_window) then now()
          else rf_rate_limits.window_start
        end
  returning count into current_count;
  return current_count <= p_limit;
end;
$$;

create or replace function rf_prune_rate_limits() returns void
language sql as $$
  delete from rf_rate_limits where window_start < now() - interval '1 day';
$$;
