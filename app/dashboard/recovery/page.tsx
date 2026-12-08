import * as React from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listRecoveryCasesForUser } from "@/services/recovery.service";
import { PageHeader } from "@/components/shared/page-header";
import { RecoveryClient } from "@/components/recovery/recovery-client";
import { ItemCardSkeleton } from "@/components/ui/skeleton";

async function RecoveryContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/recovery");
  }

  const cases = await listRecoveryCasesForUser(user.id);
  return <RecoveryClient initialCases={cases} />;
}

export default function RecoveryCentrePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Safe Recovery Coordination"
        description="Generate a verified handoff code as the owner and confirm safe return as the finder."
      />
      <React.Suspense fallback={<ItemCardSkeleton />}>
        <RecoveryContent />
      </React.Suspense>
    </div>
  );
}
