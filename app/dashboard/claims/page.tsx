import * as React from "react";
import { connection } from "next/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { listUserClaims } from "@/services/claims.service";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ItemCardSkeleton } from "@/components/ui/skeleton";
import { formatShortDate } from "@/utils/format-date";

async function ClaimsContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/claims");
  }

  const claims = await listUserClaims(user.id);

  if (claims.length === 0) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title="No ownership claims yet"
        description="When an AI match is found, click Start Ownership Verification on the AI Matches page to begin."
        action={
          <Link
            href="/dashboard/matches"
            className="inline-flex h-9 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-xs font-medium text-white hover:bg-[#1D4ED8]"
          >
            View AI Matches
          </Link>
        }
      />
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {claims.map((claim) => {
        const answered = claim.questions.filter((q) => Boolean(q.user_answer)).length;
        return (
          <Card key={claim.id}>
            <CardHeader className="flex flex-row items-start justify-between space-y-0">
              <div>
                <span className="font-mono text-xs text-[#2563EB]">
                  {claim.lostItem?.case_code ?? "LOST"} ↔{" "}
                  {claim.foundItem?.case_code ?? "FOUND"}
                </span>
                <CardTitle className="mt-1">
                  {claim.foundItem?.title ?? claim.lostItem?.title ?? "Claim"}
                </CardTitle>
              </div>
              <Badge
                variant={
                  claim.approval_status === "approved"
                    ? "success"
                    : claim.approval_status === "flagged" ||
                        claim.approval_status === "rejected"
                      ? "error"
                      : "warning"
                }
              >
                {claim.approval_status}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3 text-xs text-[#475569]">
              <p>
                {claim.verification_result ??
                  `${answered} of ${claim.questions.length} verification question(s) answered.`}
              </p>
              <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3">
                <span className="font-mono text-[11px]">
                  {formatShortDate(claim.created_at)}
                </span>
                <Link
                  href={`/dashboard/claims/${claim.id}`}
                  className="inline-flex items-center gap-1 font-medium text-[#2563EB] hover:text-[#1D4ED8]"
                >
                  {claim.approval_status === "approved"
                    ? "View Result"
                    : claim.isFinder
                      ? "Review & Approve"
                      : "Open Verification"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

export default function OwnershipClaimsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Ownership Verification"
        description="Complete private verification challenges to confirm ownership before handoff."
      />
      <React.Suspense fallback={<ItemCardSkeleton />}>
        <ClaimsContent />
      </React.Suspense>
    </div>
  );
}
