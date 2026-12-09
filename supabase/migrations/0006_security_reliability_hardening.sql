-- Unlost: Security & Reliability Hardening (Persistent Auth OTP Challenges & Distributed Rate Limiting)

-- 1. Server-only Auth OTP challenges (prevents client-held attempt replay and keeps passwords off cookies)
create table if not exists public.auth_otp_challenges (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('register', 'forgot_password')),
  email text not null,
  user_id uuid,
  otp_hash text not null,
  encrypted_payload text,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts > 0),
  verified_at timestamptz,
  consumed_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_auth_otp_challenges_email_purpose
  on public.auth_otp_challenges (email, purpose, created_at desc);

alter table public.auth_otp_challenges enable row level security;

-- 2. Atomic OTP verification RPC
create or replace function public.verify_auth_otp_challenge(
  p_challenge_id uuid,
  p_purpose text,
  p_otp_hash text,
  p_verified_ttl_ms integer default 300000
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.auth_otp_challenges%rowtype;
  v_now timestamptz := now();
  v_remaining integer;
begin
  select * into v_row
  from public.auth_otp_challenges
  where id = p_challenge_id and purpose = p_purpose
  for update;

  if not found then
    return jsonb_build_object('status', 'NOT_FOUND');
  end if;

  if v_row.consumed_at is not null then
    return jsonb_build_object('status', 'CONSUMED');
  end if;

  if v_row.expires_at <= v_now then
    return jsonb_build_object('status', 'EXPIRED');
  end if;

  if v_row.attempts >= v_row.max_attempts then
    return jsonb_build_object('status', 'LOCKED', 'attempts_remaining', 0);
  end if;

  if v_row.otp_hash <> p_otp_hash then
    v_remaining := greatest(0, v_row.max_attempts - (v_row.attempts + 1));
    update public.auth_otp_challenges
    set attempts = attempts + 1
    where id = v_row.id;

    if v_remaining = 0 then
      return jsonb_build_object('status', 'LOCKED', 'attempts_remaining', 0);
    end if;

    return jsonb_build_object('status', 'INVALID', 'attempts_remaining', v_remaining);
  end if;

  update public.auth_otp_challenges
  set
    verified_at = v_now,
    expires_at = greatest(expires_at, v_now + (p_verified_ttl_ms || ' milliseconds')::interval)
  where id = v_row.id;

  return jsonb_build_object(
    'status', 'VERIFIED',
    'email', v_row.email,
    'user_id', v_row.user_id,
    'encrypted_payload', v_row.encrypted_payload
  );
end;
$$;

-- 3. Atomic single-use OTP challenge consumption RPC
create or replace function public.consume_auth_otp_challenge(
  p_challenge_id uuid,
  p_purpose text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.auth_otp_challenges%rowtype;
  v_now timestamptz := now();
begin
  select * into v_row
  from public.auth_otp_challenges
  where id = p_challenge_id and purpose = p_purpose
  for update;

  if not found then
    return jsonb_build_object('status', 'NOT_FOUND');
  end if;

  if v_row.consumed_at is not null then
    return jsonb_build_object('status', 'CONSUMED');
  end if;

  if v_row.verified_at is null then
    return jsonb_build_object('status', 'NOT_VERIFIED');
  end if;

  if v_row.expires_at <= v_now then
    return jsonb_build_object('status', 'EXPIRED');
  end if;

  update public.auth_otp_challenges
  set consumed_at = v_now
  where id = v_row.id;

  return jsonb_build_object(
    'status', 'CONSUMED_OK',
    'email', v_row.email,
    'user_id', v_row.user_id,
    'encrypted_payload', v_row.encrypted_payload
  );
end;
$$;

-- 4. Distributed persistent rate limiting across serverless instances
create table if not exists public.rate_limit_buckets (
  key text primary key,
  window_start timestamptz not null,
  request_count integer not null default 1 check (request_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.rate_limit_buckets enable row level security;

create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_ms integer
)
returns table (
  allowed boolean,
  remaining integer,
  retry_after_seconds integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_window interval := (p_window_ms || ' milliseconds')::interval;
  v_row public.rate_limit_buckets%rowtype;
  v_elapsed_ms double precision;
begin
  insert into public.rate_limit_buckets (key, window_start, request_count, updated_at)
  values (p_key, v_now, 0, v_now)
  on conflict (key) do nothing;

  select * into v_row
  from public.rate_limit_buckets
  where key = p_key
  for update;

  if v_row.window_start + v_window <= v_now then
    update public.rate_limit_buckets
    set window_start = v_now, request_count = 1, updated_at = v_now
    where key = p_key;
    return query select true, greatest(0, p_limit - 1), 0;
    return;
  end if;

  if v_row.request_count >= p_limit then
    v_elapsed_ms := extract(epoch from ((v_row.window_start + v_window) - v_now)) * 1000;
    return query select false, 0, greatest(1, ceil(v_elapsed_ms / 1000.0)::integer);
    return;
  end if;

  update public.rate_limit_buckets
  set request_count = v_row.request_count + 1, updated_at = v_now
  where key = p_key;

  return query select true, greatest(0, p_limit - (v_row.request_count + 1)), 0;
end;
$$;
