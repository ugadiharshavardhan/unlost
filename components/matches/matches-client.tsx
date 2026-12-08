"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  GitCompare,
  HelpCircle,
  ImageOff,
  Loader2,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { CaseStatusBadge } from "@/components/shared/case-status-badge";
import { SimilarityBreakdown } from "@/components/shared/similarity-breakdown";
import { LocalDateTime } from "@/components/shared/local-time";
import type { EnrichedMatch } from "@/services/matches.service";

function getTierBadge(score: number, completeness: number) {
  if (score >= 85 && completeness >= 70) {
    return { label: "Strong Potential Match (85–100)", variant: "success" as const };
  }
  if (score >= 65) {
    return { label: "Requires Further Investigation (65–84)", variant: "warning" as const };
  }
  return { label: "Weak Candidate (<65)", variant: "outline" as const };
}

export function MatchesClient({
  initialMatches,
}: {
  initialMatches: EnrichedMatch[];
}) {
  const router = useRouter();
  const [matches, setMatches] = React.useState<EnrichedMatch[]>(initialMatches);
  const [verifyingId, setVerifyingId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  async function handleStartVerification(matchId: string) {
    setVerifyingId(matchId);
    setActionError(null);
    try {
      const response = await fetch(`/api/matches/${matchId}/verify`, {
        method: "POST",
      });
      const body = await response.json();
      if (!response.ok) {
        setActionError(body.error ?? "Failed to initiate verification.");
        setVerifyingId(null);
        return;
      }

      setMatches((prev) =>
        prev.map((m) => (m.id === matchId ? { ...m, status: "verifying" } : m))
      );
      if (body.claimId) {
        router.push(`/dashboard/claims/${body.claimId}`);
        return;
      }
      setVerifyingId(null);
    } catch {
      setActionError("Network error while initiating ownership verification.");
      setVerifyingId(null);
    }
  }

  if (matches.length === 0) {
    return (
      <EmptyState
        icon={GitCompare}
        title="No potential matches yet"
        description="When your lost or found reports are analyzed, candidate comparisons and similarity evidence will appear here."
      />
    );
  }

  return (
    <div className="space-y-6">
      {actionError && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#DC2626]">
          {actionError}
        </div>
      )}

      {matches.map((match) => {
        const details = match.comparison_details;
        const completeness =
          details?.evidenceCompleteness ?? match.evidence_completeness ?? 0;
        const tier = getTierBadge(match.combined_score, completeness);
        const lostPhoto = match.lostReport?.signed_image_urls?.[0];
        const foundPhoto = match.foundReport?.signed_image_urls?.[0];

        return (
          <Card key={match.id} className="overflow-hidden">
            <CardHeader className="flex flex-col gap-3 border-b border-[#E2E8F0] bg-[#F4F6FA]/60 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#2563EB]">
                    {match.lostReport?.case_code ?? "LOST"} ↔{" "}
                    {match.foundReport?.case_code ?? "FOUND"}
                  </span>
                  <Badge variant={tier.variant}>{tier.label}</Badge>
                  {details?.finalAction && (
                    <Badge variant="outline">{details.finalAction}</Badge>
                  )}
                </div>
                <CardTitle className="text-base">
                  {match.lostReport?.title ?? "Lost Item"} vs{" "}
                  {match.foundReport?.title ?? "Found Item"}
                </CardTitle>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <CaseStatusBadge
                  status={
                    match.status === "flagged"
                      ? "flagged"
                      : match.status === "verifying"
                        ? "verifying"
                        : match.status === "approved"
                          ? "matched"
                          : "investigating"
                  }
                />
                {match.existingClaimId ? (
                  <Link
                    href={`/dashboard/claims/${match.existingClaimId}`}
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {match.isOwnFoundReport
                      ? "Review Claim"
                      : "Open Verification"}
                  </Link>
                ) : match.canInitiateClaim ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={verifyingId === match.id}
                    onClick={() => handleStartVerification(match.id)}
                  >
                    {verifyingId === match.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    )}
                    Start Ownership Verification
                  </Button>
                ) : (
                  <Badge variant="outline">
                    {match.isOwnFoundReport
                      ? "Awaiting Lost Owner Claim"
                      : "Claim Restricted"}
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-6 p-5">
              {/* Side-by-side Photographs & Metadata */}
              <div className="grid gap-4 md:grid-cols-2">
                {[
                  { label: "LOST REPORT", item: match.lostReport, photo: lostPhoto, badge: "warning" as const },
                  { label: "FOUND REPORT", item: match.foundReport, photo: foundPhoto, badge: "teal" as const },
                ].map(({ label, item, photo, badge }) => (
                  <div
                    key={label}
                    className="rounded-md border border-[#E2E8F0] bg-white p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <Badge variant={badge}>{label}</Badge>
                      <span className="font-mono text-[11px] text-[#526077]">
                        {item?.case_code}
                      </span>
                    </div>

                    {photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={photo}
                        alt={item?.title ?? label}
                        className="h-44 w-full rounded-md border border-[#E2E8F0] object-cover"
                      />
                    ) : (
                      <div className="flex h-44 w-full flex-col items-center justify-center rounded-md border border-dashed border-[#E2E8F0] bg-[#F4F6FA] text-xs text-[#526077]">
                        <ImageOff className="h-5 w-5 mb-1.5 text-[#94A3B8]" />
                        No photograph uploaded
                      </div>
                    )}

                    <div className="space-y-1.5 text-xs">
                      <p className="font-semibold text-[#0B1220]">
                        {item?.title}
                      </p>
                      <p className="text-[#526077] leading-relaxed">
                        {item?.description}
                      </p>
                      <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[#526077]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {item?.location_name}
                        </span>
                        {item?.event_timestamp && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            <LocalDateTime value={item.event_timestamp} />
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Score Breakdown & Spatial/Temporal Details */}
              <div className="grid gap-5 lg:grid-cols-12">
                <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6FA] p-4 lg:col-span-5 space-y-3">
                  <SimilarityBreakdown
                    isPreview={false}
                    scores={{
                      overall: match.combined_score,
                      visual: match.visual_score,
                      semantic: match.semantic_score,
                      spatial: match.spatial_score,
                      temporal: match.temporal_score,
                    }}
                  />
                  {completeness > 0 && (
                    <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-2.5 text-[11px] text-[#526077]">
                      <span>Evidence Completeness</span>
                      <span className="font-mono font-semibold text-[#0B1220]">
                        {completeness}%
                      </span>
                    </div>
                  )}
                  {details && (
                    <div className="space-y-1 border-t border-[#E2E8F0] pt-2.5 text-[11px] text-[#526077]">
                      <p>
                        <strong className="text-[#0B1220]">Location: </strong>
                        {details.spatialReason}
                      </p>
                      <p>
                        <strong className="text-[#0B1220]">Timeline: </strong>
                        {details.temporalReason}
                      </p>
                    </div>
                  )}
                </div>

                {/* AI Explanation, Supporting & Contradictory Evidence */}
                <div className="space-y-3 lg:col-span-7 text-xs">
                  {match.evidence_summary && (
                    <div className="rounded-md border border-[#E2E8F0] bg-white p-3.5">
                      <p className="font-semibold text-[#0B1220]">
                        AI Detective Explanation
                      </p>
                      <p className="mt-1 leading-relaxed text-[#526077]">
                        {match.evidence_summary}
                      </p>
                    </div>
                  )}

                  {details?.comparison?.supportingEvidence &&
                    details.comparison.supportingEvidence.length > 0 && (
                      <div className="rounded-md border border-[#A7F3D0] bg-[#ECFDF5] p-3.5">
                        <p className="flex items-center gap-1.5 font-semibold text-[#059669]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Supporting Evidence
                        </p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#0B1220]">
                          {details.comparison.supportingEvidence.map(
                            (item, idx) => (
                              <li key={idx}>{item}</li>
                            )
                          )}
                        </ul>
                      </div>
                    )}

                  {(match.contradictions ||
                    (details?.comparison?.contradictoryEvidence?.length ?? 0) >
                      0) && (
                    <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3.5">
                      <p className="flex items-center gap-1.5 font-semibold text-[#DC2626]">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Contradictory Evidence
                      </p>
                      {details?.comparison?.contradictoryEvidence?.length ? (
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#0B1220]">
                          {details.comparison.contradictoryEvidence.map(
                            (item, idx) => (
                              <li key={idx}>{item}</li>
                            )
                          )}
                        </ul>
                      ) : (
                        <p className="mt-1 text-[#0B1220]">
                          {match.contradictions}
                        </p>
                      )}
                    </div>
                  )}

                  {details?.comparison?.missingInformation &&
                    details.comparison.missingInformation.length > 0 && (
                      <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6FA] p-3.5">
                        <p className="flex items-center gap-1.5 font-semibold text-[#526077]">
                          <HelpCircle className="h-3.5 w-3.5" />
                          Missing or Uncertain Information
                        </p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#526077]">
                          {details.comparison.missingInformation.map(
                            (item, idx) => (
                              <li key={idx}>{item}</li>
                            )
                          )}
                        </ul>
                      </div>
                    )}
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
