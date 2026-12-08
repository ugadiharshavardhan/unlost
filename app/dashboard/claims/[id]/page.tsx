import * as React from "react";
import { connection } from "next/server";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getClaimForUser } from "@/services/claims.service";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationChatClient } from "@/components/claims/verification-chat-client";
import { ItemCardSkeleton } from "@/components/ui/skeleton";

async function ClaimDetailContent({
  paramsPromise,
}: {
  paramsPromise: Promise<{ id: string }>;
}) {
  await connection();
  const [{ id }, supabase] = await Promise.all([paramsPromise, createClient()]);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=/dashboard/claims/${id}`);
  }

  const claim = await getClaimForUser({ claimId: id, userId: user.id });
  if (!claim) {
    notFound();
  }

  return <VerificationChatClient initialClaim={claim} />;
}

export default function ClaimVerificationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Ownership Verification"
        description="Answer dynamically generated questions based on protected item details to verify rightful ownership."
        actions={
          <Link
            href="/dashboard/claims"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Claims
          </Link>
        }
      />

      <React.Suspense fallback={<ItemCardSkeleton />}>
        <ClaimDetailContent paramsPromise={params} />
      </React.Suspense>
    </div>
  );
}
