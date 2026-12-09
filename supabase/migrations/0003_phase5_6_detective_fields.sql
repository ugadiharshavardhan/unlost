-- Reclaim AI: Phase 5 & Phase 6 Detective Engine Enhancements

alter table public.matches
  add column if not exists evidence_completeness integer not null default 0
    check (evidence_completeness >= 0 and evidence_completeness <= 100),
  add column if not exists comparison_details jsonb;

-- Allow involved report owners to advance match status to 'verifying' (Start Ownership Verification)
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'matches'
      and policyname = 'matches_update_involved'
  ) then
    create policy "matches_update_involved"
      on public.matches for update
      to authenticated
      using (
        exists (
          select 1 from public.item_reports r
          where (r.id = matches.lost_report_id or r.id = matches.found_report_id)
            and r.owner_id = auth.uid()
        )
      )
      with check (
        exists (
          select 1 from public.item_reports r
          where (r.id = matches.lost_report_id or r.id = matches.found_report_id)
            and r.owner_id = auth.uid()
        )
      );
  end if;
end $$;
