-- Reclaim AI: Phase 3 Initial Database Schema
-- Execute in Supabase SQL Editor or via Supabase CLI migrations

create extension if not exists "pgcrypto";

-- Helper function for automatic updated_at timestamps
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- Automatic profile creation on user registration
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. item_reports
create table if not exists public.item_reports (
  id uuid primary key default gen_random_uuid(),
  case_code text not null unique,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  report_type text not null check (report_type in ('LOST', 'FOUND')),
  title text not null check (char_length(trim(title)) between 3 and 160),
  description text not null check (char_length(trim(description)) between 10 and 2000),
  category text not null check (
    category in (
      'electronics',
      'bags',
      'wallets',
      'keys',
      'documents',
      'jewellery',
      'clothing',
      'accessories'
    )
  ),
  colour text,
  brand text,
  distinctive_characteristics text,
  image_paths text[] not null default '{}',
  location_name text not null check (char_length(trim(location_name)) >= 2),
  latitude double precision check (latitude is null or (latitude >= -90 and latitude <= 90)),
  longitude double precision check (longitude is null or (longitude >= -180 and longitude <= 180)),
  event_timestamp timestamptz not null,
  extracted_attributes jsonb,
  processing_status text not null default 'pending' check (
    processing_status in ('pending', 'processing', 'completed', 'failed')
  ),
  case_status text not null default 'open' check (
    case_status in (
      'open',
      'investigating',
      'matched',
      'verifying',
      'flagged',
      'recovered',
      'cancelled',
      'closed'
    )
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_item_reports_owner_id on public.item_reports(owner_id);
create index if not exists idx_item_reports_type_status on public.item_reports(report_type, case_status);
create index if not exists idx_item_reports_category on public.item_reports(category);
create index if not exists idx_item_reports_event_ts on public.item_reports(event_timestamp desc);

create trigger set_item_reports_updated_at
  before update on public.item_reports
  for each row execute function public.handle_updated_at();

-- 3. private_item_details (protected identifying characteristics; server-only access)
create table if not exists public.private_item_details (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null unique references public.item_reports(id) on delete cascade,
  identifying_characteristics text not null check (char_length(trim(identifying_characteristics)) >= 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger set_private_item_details_updated_at
  before update on public.private_item_details
  for each row execute function public.handle_updated_at();

-- 4. matches
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  lost_report_id uuid not null references public.item_reports(id) on delete cascade,
  found_report_id uuid not null references public.item_reports(id) on delete cascade,
  visual_score numeric(5,2) not null default 0 check (visual_score >= 0 and visual_score <= 100),
  semantic_score numeric(5,2) not null default 0 check (semantic_score >= 0 and semantic_score <= 100),
  spatial_score numeric(5,2) not null default 0 check (spatial_score >= 0 and spatial_score <= 100),
  temporal_score numeric(5,2) not null default 0 check (temporal_score >= 0 and temporal_score <= 100),
  combined_score numeric(5,2) not null default 0 check (combined_score >= 0 and combined_score <= 100),
  evidence_summary text,
  contradictions text,
  status text not null default 'pending' check (
    status in ('pending', 'verifying', 'approved', 'rejected', 'flagged', 'recovered')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_matches_pair unique (lost_report_id, found_report_id),
  constraint chk_matches_distinct_reports check (lost_report_id <> found_report_id)
);

create index if not exists idx_matches_lost_report on public.matches(lost_report_id);
create index if not exists idx_matches_found_report on public.matches(found_report_id);
create index if not exists idx_matches_status on public.matches(status);

create trigger set_matches_updated_at
  before update on public.matches
  for each row execute function public.handle_updated_at();

-- 5. investigations
create table if not exists public.investigations (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null unique references public.item_reports(id) on delete cascade,
  current_stage text not null default 'intake',
  status text not null default 'pending' check (
    status in ('pending', 'in_progress', 'awaiting_verification', 'completed', 'failed')
  ),
  next_action text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_investigations_report_id on public.investigations(report_id);
create index if not exists idx_investigations_status on public.investigations(status);

create trigger set_investigations_updated_at
  before update on public.investigations
  for each row execute function public.handle_updated_at();

-- 6. agent_logs
create table if not exists public.agent_logs (
  id uuid primary key default gen_random_uuid(),
  investigation_id uuid not null references public.investigations(id) on delete cascade,
  agent_name text not null,
  execution_status text not null check (
    execution_status in ('started', 'completed', 'failed', 'flagged')
  ),
  tools_used text[] not null default '{}',
  safe_evidence_summary text,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_agent_logs_investigation_id on public.agent_logs(investigation_id, started_at asc);

-- 7. ownership_claims
create table if not exists public.ownership_claims (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  claimant_id uuid not null references public.profiles(id) on delete cascade,
  verification_result text,
  fraud_risk_indicators jsonb not null default '[]'::jsonb,
  approval_status text not null default 'pending' check (
    approval_status in ('pending', 'verifying', 'approved', 'rejected', 'flagged')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_ownership_claims_match_claimant unique (match_id, claimant_id)
);

create index if not exists idx_ownership_claims_match_id on public.ownership_claims(match_id);
create index if not exists idx_ownership_claims_claimant_id on public.ownership_claims(claimant_id);

create trigger set_ownership_claims_updated_at
  before update on public.ownership_claims
  for each row execute function public.handle_updated_at();

-- 8. verification_questions (expected_evidence is protected; server-only access)
create table if not exists public.verification_questions (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.ownership_claims(id) on delete cascade,
  question text not null,
  expected_evidence text not null,
  user_answer text,
  evaluation_result text not null default 'pending' check (
    evaluation_result in ('pending', 'pass', 'partial', 'fail')
  ),
  created_at timestamptz not null default now()
);

create index if not exists idx_verification_questions_claim_id on public.verification_questions(claim_id);

-- 9. notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  message text not null,
  entity_type text not null,
  entity_id uuid not null,
  dedupe_key text,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  constraint uq_notifications_recipient_dedupe unique (recipient_id, dedupe_key)
);

create index if not exists idx_notifications_recipient_read on public.notifications(recipient_id, is_read, created_at desc);

-- 10. recovery_sessions (recovery_code_hash is protected; server-only access)
create table if not exists public.recovery_sessions (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null unique references public.ownership_claims(id) on delete cascade,
  recovery_code_hash text not null,
  expires_at timestamptz not null,
  confirmation_status text not null default 'pending' check (
    confirmation_status in ('pending', 'confirmed', 'expired', 'cancelled')
  ),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_recovery_sessions_claim_id on public.recovery_sessions(claim_id);

create trigger set_recovery_sessions_updated_at
  before update on public.recovery_sessions
  for each row execute function public.handle_updated_at();
