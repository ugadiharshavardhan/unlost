import * as React from "react";
import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getPublicItems } from "@/services/public-items.service";
import { SiteHeader } from "@/components/layout/site-header";
import { BrowseItemsClient } from "@/components/browse/browse-items-client";
import { ItemCardSkeleton } from "@/components/ui/skeleton";
import { ITEM_CATEGORIES, type ItemCategory } from "@/types/reports";

async function BrowseContent({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<{
    q?: string;
    category?: string;
    type?: string;
    location?: string;
  }>;
}) {
  await connection();
  const [params, supabase] = await Promise.all([
    searchParamsPromise,
    createClient(),
  ]);

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const initialCategory =
    params.category && ITEM_CATEGORIES.includes(params.category.toLowerCase() as ItemCategory)
      ? (params.category.toLowerCase() as ItemCategory)
      : "all";
  const initialType =
    params.type === "LOST" || params.type === "FOUND" ? params.type : "ALL";

  const { items } = await getPublicItems(
    {
      q: params.q,
      reportType: initialType,
      category: initialCategory,
      location: params.location,
      limit: 60,
    },
    user?.id
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      <SiteHeader isAuthenticated={Boolean(user)} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              Browse Lost &amp; Found Items
            </h1>
            <p className="mt-1 text-sm text-[#475569]">
              Search active public reports by keyword, category, type, or
              location.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/dashboard/report-lost"
              className="inline-flex h-9 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-xs font-medium text-white hover:bg-[#1D4ED8]"
            >
              Report Lost Item
            </Link>
            <Link
              href="/dashboard/report-found"
              className="inline-flex h-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-4 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              Report Found Item
            </Link>
          </div>
        </div>

        <BrowseItemsClient
          key={`${initialCategory}:${initialType}:${params.q ?? ""}:${params.location ?? ""}`}
          initialItems={items}
          initialQuery={params.q ?? ""}
          initialCategory={initialCategory}
          initialType={initialType}
          initialLocation={params.location ?? ""}
        />
      </main>
    </div>
  );
}

export default function BrowsePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    category?: string;
    type?: string;
    location?: string;
  }>;
}) {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] p-6">
          <div className="mx-auto max-w-6xl grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ItemCardSkeleton />
            <ItemCardSkeleton />
            <ItemCardSkeleton />
          </div>
        </div>
      }
    >
      <BrowseContent searchParamsPromise={searchParams} />
    </React.Suspense>
  );
}
