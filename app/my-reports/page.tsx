import * as React from "react";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listUserReports } from "@/services/reports.service";
import { SiteHeader } from "@/components/layout/site-header";
import { MyReportsClient } from "@/components/reports/my-reports-client";
import { ItemCardSkeleton } from "@/components/ui/skeleton";

async function PublicMyReportsContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/my-reports");
  }

  const reports = await listUserReports(user.id);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      <SiteHeader isAuthenticated={true} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              My Reports
            </h1>
            <p className="mt-1 text-sm text-[#475569]">
              Track your submitted lost and found items, edit details, or manage
              matching status.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/report-lost"
              className="inline-flex h-9 items-center justify-center rounded-lg bg-[#2457F5] px-4 text-xs font-medium text-white hover:bg-[#1D4ED8]"
            >
              Report Lost
            </Link>
            <Link
              href="/report-found"
              className="inline-flex h-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-4 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              Report Found
            </Link>
          </div>
        </div>

        <MyReportsClient initialReports={reports} />
      </main>
    </div>
  );
}

export default function PublicMyReportsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] p-6">
          <div className="mx-auto max-w-6xl grid gap-4 md:grid-cols-2">
            <ItemCardSkeleton />
            <ItemCardSkeleton />
          </div>
        </div>
      }
    >
      <PublicMyReportsContent />
    </React.Suspense>
  );
}
