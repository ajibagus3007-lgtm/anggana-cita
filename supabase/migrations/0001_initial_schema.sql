-- Anggana Cita v1.2b - PostgreSQL / Supabase-compatible schema
-- Apply through a migration tool. This is a proposed baseline, not a live migration.
-- Assumes Supabase auth.users and auth.uid() are available.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'User',
  timezone text not null default 'Asia/Jakarta',
  locale text not null default 'id-ID',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  status text not null default 'active' check (status in ('active','paused','completed','archived')),
  color_token text,
  start_date date,
  target_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title text not null,
  description text,
  status text not null default 'todo' check (status in ('todo','in_progress','blocked','done','cancelled')),
  priority text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  due_at timestamptz,
  completed_at timestamptz,
  source text not null default 'manual',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  category text not null default 'general',
  title text not null,
  content text not null,
  sensitivity text not null default 'normal' check (sensitivity in ('normal','private','restricted')),
  ai_eligible boolean not null default true,
  source_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.family_members (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  relation_label text,
  avatar_asset_id uuid,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.family_private_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  family_member_id uuid references public.family_members(id) on delete cascade,
  title text not null,
  encrypted_content bytea not null,
  encryption_key_version text not null,
  ai_access_allowed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text,
  agent_key text not null default 'aji',
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant','system','tool')),
  content text not null,
  agent_key text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  provider text not null check (provider in ('google_drive','local_temp','supabase_storage','external')),
  provider_file_id text,
  storage_path text,
  filename text not null,
  mime_type text,
  byte_size bigint not null default 0 check (byte_size >= 0),
  sha256 text,
  retention_class text not null default 'working' check (retention_class in ('working','archive','backup','reference')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.family_members
  drop constraint if exists family_members_avatar_asset_id_fkey;
alter table public.family_members
  add constraint family_members_avatar_asset_id_fkey
  foreign key (avatar_asset_id) references public.assets(id) on delete set null;

create table if not exists public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null,
  title text,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'new' check (status in ('new','processing','ready','needs_fix','approved','rejected','archived')),
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.content_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  source_asset_id uuid references public.assets(id) on delete set null,
  title text not null,
  description text,
  caption text,
  content_format text not null check (content_format in ('short','long_form','carousel','podcast','other')),
  ai_generated boolean not null default false,
  validation_status text not null default 'pending' check (validation_status in ('pending','passed','failed')),
  validation_report jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('youtube','instagram','tiktok')),
  account_label text not null,
  external_account_id text,
  credential_ref text not null,
  connection_status text not null default 'not_checked' check (connection_status in ('connected','not_checked','warning','expired','disconnected')),
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, platform, external_account_id)
);

create table if not exists public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  action_type text not null,
  risk_level text not null check (risk_level in ('low','medium','high')),
  status text not null default 'pending' check (status in ('pending','approved','rejected','executed','verified','expired','cancelled')),
  payload jsonb not null,
  payload_hash text not null,
  requested_at timestamptz not null default now(),
  expires_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  executed_at timestamptz,
  verified_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.publishing_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  content_item_id uuid not null references public.content_items(id) on delete restrict,
  platform_account_id uuid not null references public.platform_accounts(id) on delete restrict,
  approval_request_id uuid references public.approval_requests(id) on delete set null,
  idempotency_key text not null,
  status text not null default 'draft' check (status in ('draft','awaiting_approval','approved','scheduled','uploading','published','failed','missed_approval','cancelled')),
  scheduled_at timestamptz,
  external_post_id text,
  external_url text,
  error_code text,
  error_message text,
  attempt_count integer not null default 0,
  last_attempt_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, idempotency_key)
);

create table if not exists public.automation_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  job_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','claimed','running','succeeded','failed','cancelled')),
  idempotency_key text not null,
  available_at timestamptz not null default now(),
  claimed_at timestamptz,
  claimed_by text,
  attempt_count integer not null default 0,
  max_attempts integer not null default 3,
  result jsonb,
  error_message text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, idempotency_key)
);

create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  automation_job_id uuid references public.automation_jobs(id) on delete set null,
  workflow_name text not null,
  status text not null check (status in ('running','succeeded','failed','cancelled')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result jsonb,
  error_message text
);

create table if not exists public.integrations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  credential_ref text,
  status text not null default 'not_checked' check (status in ('connected','not_checked','warning','expired','disconnected')),
  metadata jsonb not null default '{}'::jsonb,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, provider)
);

create table if not exists public.telegram_updates (
  update_id bigint primary key,
  telegram_user_id bigint,
  chat_id bigint,
  update_type text not null,
  payload jsonb not null,
  status text not null default 'received' check (status in ('received','queued','forwarded','processed','rejected','failed')),
  received_at timestamptz not null default now(),
  forwarded_at timestamptz,
  processed_at timestamptz,
  error_message text
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  actor_type text not null check (actor_type in ('user','assistant','automation','system')),
  action_type text not null,
  entity_type text,
  entity_id uuid,
  outcome text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  model text,
  operation text not null,
  input_tokens integer,
  output_tokens integer,
  estimated_cost numeric(12,6),
  latency_ms integer,
  outcome text not null,
  created_at timestamptz not null default now()
);

-- Indices for the common dashboard and queue paths.
create index if not exists idx_tasks_owner_status_due on public.tasks(owner_id, status, due_at);
create index if not exists idx_projects_owner_status on public.projects(owner_id, status);
create index if not exists idx_approvals_owner_status_expiry on public.approval_requests(owner_id, status, expires_at);
create index if not exists idx_publishing_owner_status_schedule on public.publishing_jobs(owner_id, status, scheduled_at);
create index if not exists idx_automation_jobs_claim on public.automation_jobs(status, available_at, created_at);
create index if not exists idx_messages_conversation_created on public.messages(conversation_id, created_at);
create index if not exists idx_audit_owner_created on public.audit_logs(owner_id, created_at desc);

-- updated_at triggers
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','projects','tasks','memories','family_members','family_private_records','conversations','assets','inbox_items','content_items','platform_accounts','approval_requests','publishing_jobs','automation_jobs','integrations']
  LOOP
    EXECUTE format('drop trigger if exists trg_%I_updated_at on public.%I', t, t);
    EXECUTE format('create trigger trg_%I_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  END LOOP;
END $$;

-- Row Level Security: all app-owned data is private to the authenticated owner.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['projects','tasks','memories','family_members','family_private_records','conversations','messages','assets','inbox_items','content_items','platform_accounts','approval_requests','publishing_jobs','automation_jobs','automation_runs','integrations','audit_logs','ai_usage_logs']
  LOOP
    EXECUTE format('alter table public.%I enable row level security', t);
    EXECUTE format('drop policy if exists owner_all on public.%I', t);
    EXECUTE format('create policy owner_all on public.%I for all using (owner_id = auth.uid()) with check (owner_id = auth.uid())', t);
  END LOOP;
END $$;

alter table public.profiles enable row level security;
drop policy if exists profile_owner on public.profiles;
create policy profile_owner on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());

-- telegram_updates is an internal queue table. Do not expose it to anon/authenticated clients.
alter table public.telegram_updates enable row level security;
-- No client policies by design. Access only through a server-side service role.

-- IMPORTANT SECURITY NOTES:
-- 1. Never expose SUPABASE_SERVICE_ROLE_KEY to the browser.
-- 2. Put Family Compass encryption keys in a secure secret store; never in this schema.
-- 3. Keep platform OAuth tokens in n8n credentials; DB stores only credential_ref.
-- 4. In production, review RLS policies and add owner-scoped constraints for cross-table writes.
