import * as React from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listInvestigationsForUser } from "@/services/investigations-centre.service";
import { PageHeader } from "@/components/shared/page-header";
import { ItemCardSkeleton } from "@/components/ui/skeleton";
import { InvestigationsClient } from "@/components/investigations/investigations-client";

async function InvestigationsContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/investigations");
  }

  const investigations = await listInvestigationsForUser();
  return <InvestigationsClient investigations={investigations} />;
}

export default function InvestigationsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Investigation Centre"
        description="Live persistent workflow state, agent execution logs, candidate match scores, and retry controls."
      />
      <React.Suspense fallback={<ItemCardSkeleton />}>
        <InvestigationsContent />
      </React.Suspense>
    </div>
  );
}
