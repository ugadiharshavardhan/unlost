import * as React from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getPublicItems } from "@/services/public-items.service";
import { LandingPage } from "@/components/landing/landing-page";

async function HomeContent() {
  await connection();
  const [{ items }, supabase] = await Promise.all([
    getPublicItems({ limit: 6 }),
    createClient(),
  ]);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return <LandingPage recentItems={items} isAuthenticated={Boolean(user)} />;
}

export default function HomePage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] p-6">
          <div className="mx-auto max-w-6xl space-y-6">
            <div className="h-14 w-full animate-pulse rounded-xl bg-white border border-[#E2E8F0]" />
            <div className="h-64 w-full animate-pulse rounded-xl bg-white border border-[#E2E8F0]" />
          </div>
        </div>
      }
    >
      <HomeContent />
    </React.Suspense>
  );
}
