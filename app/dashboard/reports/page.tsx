import * as React from "react";
import { connection } from "next/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FilePlus2, SearchCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { listUserReports } from "@/services/reports.service";
import { PageHeader } from "@/components/shared/page-header";
import { MyReportsClient } from "@/components/reports/my-reports-client";
import { ItemCardSkeleton } from "@/components/ui/skeleton";

async function MyReportsContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/reports");
  }

  const reports = await listUserReports(user.id);
  return <MyReportsClient initialReports={reports} />;
}

export default function MyReportsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="My Reports"
        description="View, edit, or cancel your submitted lost and found item reports."
        actions={
          <>
            <Link
              href="/dashboard/report-lost"
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-[#2563EB] px-3.5 text-sm font-medium text-white hover:bg-[#1D4ED8] transition-colors"
            >
              <SearchCheck className="h-4 w-4" />
              Report Lost
            </Link>
            <Link
              href="/dashboard/report-found"
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-[#E2E8F0] bg-white px-3.5 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC] transition-colors"
            >
              <FilePlus2 className="h-4 w-4" />
              Report Found
            </Link>
          </>
        }
      />

      <React.Suspense
        fallback={
          <div className="grid gap-4 md:grid-cols-2">
            <ItemCardSkeleton />
            <ItemCardSkeleton />
          </div>
        }
      >
        <MyReportsContent />
      </React.Suspense>
    </div>
  );
}
