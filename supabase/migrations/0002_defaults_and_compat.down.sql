-- 0002 (down) — roll back 0002_defaults_and_compat.sql.
-- Safe to run more than once: every statement is guarded.

drop policy if exists rf_repositories_public_defaults on rf_repositories;
drop policy if exists rf_extensions_public_defaults on rf_extensions;

alter table rf_installations drop column if exists permissions_approved_at;
alter table rf_installations drop column if exists approved_permissions;

drop index if exists rf_extensions_default_idx;
alter table rf_extensions drop constraint if exists rf_extensions_compatibility_mode_check;
alter table rf_extensions drop column if exists compatibility_mode;
alter table rf_extensions drop column if exists is_active;
alter table rf_extensions drop column if exists is_default;

alter table rf_repositories drop constraint if exists rf_repositories_source_schema_check;
alter table rf_repositories drop column if exists source_schema;
