-- 0002 — first-party defaults, compatibility mode, approved permissions.
-- Reversible: see 0002_defaults_and_compat.down.sql.

-- ------------------------------------------------------------ repositories --
alter table rf_repositories
  add column if not exists source_schema text not null default 'reelforge';
alter table rf_repositories
  drop constraint if exists rf_repositories_source_schema_check;
alter table rf_repositories
  add constraint rf_repositories_source_schema_check
  check (source_schema in ('reelforge','cloudstream-repo','cloudstream-plugins','unknown'));

-- -------------------------------------------------------------- extensions --
alter table rf_extensions add column if not exists is_default boolean not null default false;
alter table rf_extensions add column if not exists is_active boolean not null default true;
alter table rf_extensions
  add column if not exists compatibility_mode text not null default 'native';
alter table rf_extensions
  drop constraint if exists rf_extensions_compatibility_mode_check;
alter table rf_extensions
  add constraint rf_extensions_compatibility_mode_check
  check (compatibility_mode in ('native','metadata-only'));

create index if not exists rf_extensions_default_idx on rf_extensions (is_default, is_active);

-- ---------------------------------------------------------- installations --
alter table rf_installations
  add column if not exists approved_permissions text[] not null default '{}';
alter table rf_installations
  add column if not exists permissions_approved_at timestamptz;

-- --------------------------------------------------------------------- RLS --
-- Row Level Security stays on. Browsers never receive a database key, but the
-- policy documents the intended public shape: only first-party defaults are
-- readable by an anonymous role. Everything else is service-role only.
alter table rf_extensions enable row level security;
drop policy if exists rf_extensions_public_defaults on rf_extensions;
create policy rf_extensions_public_defaults on rf_extensions
  for select to anon, authenticated
  using (is_default = true and is_active = true and status = 'active');

alter table rf_repositories enable row level security;
drop policy if exists rf_repositories_public_defaults on rf_repositories;
create policy rf_repositories_public_defaults on rf_repositories
  for select to anon, authenticated
  using (user_id is null);
