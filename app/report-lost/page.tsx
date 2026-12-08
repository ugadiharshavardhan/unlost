import * as React from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SiteHeader } from "@/components/layout/site-header";
import { ItemReportForm } from "@/components/reports/item-report-form";
import { ItemCardSkeleton } from "@/components/ui/skeleton";

async function PublicReportLostContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/report-lost");
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      <SiteHeader isAuthenticated={true} />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            Report a Lost Item
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            Upload a photo, pin the exact lost location on the map, and let
            Unlost search for matching found items.
          </p>
        </div>
        <ItemReportForm reportType="LOST" />
      </main>
    </div>
  );
}

export default function PublicReportLostPage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] p-6">
          <div className="mx-auto max-w-3xl">
            <ItemCardSkeleton />
          </div>
        </div>
      }
    >
      <PublicReportLostContent />
    </React.Suspense>
  );
}
