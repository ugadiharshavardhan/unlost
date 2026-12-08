-- Reclaim AI: Phase 7 Verification, Fraud Scoring & Recovery Handoff Fields

alter table public.ownership_claims
  add column if not exists attempt_count integer not null default 0,
  add column if not exists consistency_score numeric(5,2),
  add column if not exists recommended_action text,
  add column if not exists contradictions jsonb not null default '[]'::jsonb,
  add column if not exists finder_decision_at timestamptz;

alter table public.recovery_sessions
  add column if not exists handoff_code_generated boolean not null default false;
