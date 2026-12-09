-- Reclaim AI: Phase 3 Row Level Security & Private Storage Configuration

-- Enable RLS on all 10 application tables
alter table public.profiles enable row level security;
alter table public.item_reports enable row level security;
alter table public.private_item_details enable row level security;
alter table public.matches enable row level security;
alter table public.investigations enable row level security;
alter table public.agent_logs enable row level security;
alter table public.ownership_claims enable row level security;
alter table public.verification_questions enable row level security;
alter table public.notifications enable row level security;
alter table public.recovery_sessions enable row level security;

-- 1. profiles: users can read and update only their own profile
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- 2. item_reports: users can read, insert, update, delete only their own reports
create policy "item_reports_select_own"
  on public.item_reports for select
  to authenticated
  using (owner_id = auth.uid());

create policy "item_reports_insert_own"
  on public.item_reports for insert
  to authenticated
  with check (owner_id = auth.uid());

create policy "item_reports_update_own"
  on public.item_reports for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create policy "item_reports_delete_own"
  on public.item_reports for delete
  to authenticated
  using (owner_id = auth.uid());

-- 3. private_item_details: NO browser-side policies.
-- Intentionally blocked for anon/authenticated; accessed only via server-side service role with explicit authorization.

-- 4. matches: users can view matches involving their own lost or found reports
create policy "matches_select_involved"
  on public.matches for select
  to authenticated
  using (
    exists (
      select 1 from public.item_reports r
      where (r.id = matches.lost_report_id or r.id = matches.found_report_id)
        and r.owner_id = auth.uid()
    )
  );

-- 5. investigations: users can view investigations for their own reports
create policy "investigations_select_own"
  on public.investigations for select
  to authenticated
  using (
    exists (
      select 1 from public.item_reports r
      where r.id = investigations.report_id
        and r.owner_id = auth.uid()
    )
  );

-- 6. agent_logs: users can view agent logs for investigations on their own reports
create policy "agent_logs_select_own"
  on public.agent_logs for select
  to authenticated
  using (
    exists (
      select 1 from public.investigations inv
      join public.item_reports r on r.id = inv.report_id
      where inv.id = agent_logs.investigation_id
        and r.owner_id = auth.uid()
    )
  );

-- 7. ownership_claims: users can view claims they filed or claims on matches involving their reports
create policy "ownership_claims_select_involved"
  on public.ownership_claims for select
  to authenticated
  using (
    claimant_id = auth.uid()
    or exists (
      select 1 from public.matches m
      join public.item_reports r on (r.id = m.lost_report_id or r.id = m.found_report_id)
      where m.id = ownership_claims.match_id
        and r.owner_id = auth.uid()
    )
  );

-- 8. verification_questions: NO browser-side policies (protects expected_evidence).
-- Accessed via authenticated server-side services that strip expected_evidence before returning to clients.

-- 9. notifications: recipients can read and mark their own notifications as read
create policy "notifications_select_own"
  on public.notifications for select
  to authenticated
  using (recipient_id = auth.uid());

create policy "notifications_update_own"
  on public.notifications for update
  to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- 10. recovery_sessions: NO browser-side policies (protects recovery_code_hash).
-- Accessed via authenticated server-side services with explicit authorization checks.

-- Private Storage Bucket for Item Photographs
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'item-images',
  'item-images',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- Storage RLS Policies: users can manage objects only inside their own {user_id}/ folder
create policy "item_images_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'item-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "item_images_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'item-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "item_images_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'item-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
