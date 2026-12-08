import * as React from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listUserMatches } from "@/services/matches.service";
import { PageHeader } from "@/components/shared/page-header";
import { MatchesClient } from "@/components/matches/matches-client";
import { ItemCardSkeleton } from "@/components/ui/skeleton";

async function MatchesContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/matches");
  }

  const matches = await listUserMatches();
  return <MatchesClient initialMatches={matches} />;
}

export default function PotentialMatchesPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Potential Matches"
        description="Side-by-side multimodal evidence comparison, deterministic spatial/temporal scoring, and Detective Agent decisions."
      />
      <React.Suspense fallback={<ItemCardSkeleton />}>
        <MatchesContent />
      </React.Suspense>
    </div>
  );
}
