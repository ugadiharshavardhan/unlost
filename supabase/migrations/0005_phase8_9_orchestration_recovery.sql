-- Reclaim AI: Phase 8 & Phase 9 Orchestration State Machine, Atomic Recovery & Realtime

-- 1. Phase 8 persistent investigation state machine columns
alter table public.investigations
  add column if not exists workflow_state text not null default 'PENDING'
    check (
      workflow_state in (
        'PENDING',
        'ANALYSING_EVIDENCE',
        'SEARCHING_CANDIDATES',
        'COMPARING_EVIDENCE',
        'MONITORING',
        'MATCH_FOUND',
        'ADDITIONAL_EVIDENCE_REQUIRED',
        'AWAITING_CLAIM',
        'VERIFYING_OWNERSHIP',
        'AWAITING_FINDER_APPROVAL',
        'OWNERSHIP_APPROVED',
        'RECOVERY_PENDING',
        'RESOLVED',
        'FAILED'
      )
    ),
  add column if not exists active_agent text,
  add column if not exists retry_count integer not null default 0,
  add column if not exists last_error text;

-- 2. Phase 9 recovery coordination & secure 6-digit pickup code tracking
alter table public.recovery_sessions
  add column if not exists pickup_location text,
  add column if not exists pickup_time timestamptz,
  add column if not exists handover_notes text,
  add column if not exists claimant_confirmed_at timestamptz,
  add column if not exists finder_confirmed_at timestamptz,
  add column if not exists code_attempts integer not null default 0,
  add column if not exists code_used_at timestamptz;

-- 3. Atomic case resolution function (single PostgreSQL transaction)
create or replace function public.resolve_recovery_case(
  p_claim_id uuid,
  p_match_id uuid,
  p_lost_report_id uuid,
  p_found_report_id uuid,
  p_confirmed_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Mark recovery session confirmed & single-use code consumed
  update public.recovery_sessions
  set
    confirmation_status = 'confirmed',
    confirmed_at = p_confirmed_at,
    finder_confirmed_at = coalesce(finder_confirmed_at, p_confirmed_at),
    code_used_at = coalesce(code_used_at, p_confirmed_at),
    updated_at = p_confirmed_at
  where claim_id = p_claim_id;

  -- Mark approved match as recovered
  update public.matches
  set status = 'recovered', updated_at = p_confirmed_at
  where id = p_match_id;

  -- Close other outstanding matches on either report
  update public.matches
  set status = 'rejected', updated_at = p_confirmed_at
  where id <> p_match_id
    and (lost_report_id = p_lost_report_id or found_report_id = p_found_report_id)
    and status in ('pending', 'verifying');

  -- Close other outstanding claims on closed matches
  update public.ownership_claims
  set approval_status = 'rejected', updated_at = p_confirmed_at
  where id <> p_claim_id
    and approval_status in ('pending', 'verifying')
    and match_id in (
      select id from public.matches
      where lost_report_id = p_lost_report_id or found_report_id = p_found_report_id
    );

  -- Mark both lost and found reports as recovered
  update public.item_reports
  set case_status = 'recovered', processing_status = 'completed', updated_at = p_confirmed_at
  where id in (p_lost_report_id, p_found_report_id);

  -- Update investigation state machine to RESOLVED
  update public.investigations
  set
    workflow_state = 'RESOLVED',
    current_stage = 'resolved',
    status = 'completed',
    active_agent = 'Recovery Agent',
    next_action = 'Case resolved — item safely recovered',
    updated_at = p_confirmed_at
  where report_id in (p_lost_report_id, p_found_report_id);
end;
$$;

-- 4. Enable Supabase Realtime on authorized investigation & notification tables
do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.investigations;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.agent_logs;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.matches;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.ownership_claims;
exception when duplicate_object then null;
end $$;
