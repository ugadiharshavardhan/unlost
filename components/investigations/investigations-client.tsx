"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Radar,
  RefreshCw,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { InvestigationTimeline } from "@/components/shared/investigation-timeline";
import { SimilarityBreakdown } from "@/components/shared/similarity-breakdown";
import type { InvestigationCentreItem } from "@/services/investigations-centre.service";
import { LocalDateTime } from "@/components/shared/local-time";
import { formatDateTimeUtc } from "@/utils/format-date";

export function InvestigationsClient({
  investigations,
}: {
  investigations: InvestigationCentreItem[];
}) {
  const router = useRouter();
  const instanceId = React.useId();
  const [retryingId, setRetryingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Live Supabase Realtime subscription for investigations & agent_logs
  React.useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`investigations-live:${instanceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "investigations" },
        () => router.refresh()
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "agent_logs" },
        () => router.refresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "matches" },
        () => router.refresh()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [router, instanceId]);

  async function handleRetry(reportId: string) {
    setRetryingId(reportId);
    setError(null);
    try {
      const res = await fetch(`/api/reports/${reportId}/investigate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceVision: true }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "Retry failed.");
      } else {
        router.refresh();
      }
    } catch {
      setError("Network error while retrying investigation.");
    } finally {
      setRetryingId(null);
    }
  }

  if (investigations.length === 0) {
    return (
      <EmptyState
        icon={Radar}
        title="No active investigations"
        description="Each lost or found report you submit initializes a persistent autonomous investigation workflow."
      />
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#DC2626]">
          {error}
        </div>
      )}

      {investigations.map((inv) => (
        <Card key={inv.id}>
          <CardHeader className="flex flex-col gap-3 border-b border-[#E2E8F0] sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-[#2563EB]">
                  {inv.caseCode}
                </span>
                <Badge
                  variant={
                    inv.workflowState === "FAILED"
                      ? "error"
                      : inv.workflowState === "RESOLVED"
                        ? "success"
                        : inv.workflowState === "MONITORING"
                          ? "outline"
                          : "teal"
                  }
                >
                  {inv.workflowState}
                </Badge>
                {inv.activeAgent && (
                  <Badge variant="default">Agent: {inv.activeAgent}</Badge>
                )}
                {inv.retryCount > 0 && (
                  <span className="font-mono text-[11px] text-[#475569]">
                    Retries: {inv.retryCount}
                  </span>
                )}
              </div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Radar className="h-4 w-4 text-[#2563EB]" />
                {inv.title}
              </CardTitle>
              <CardDescription>
                {inv.reportType} · Updated <LocalDateTime value={inv.updatedAt} />
                {inv.nextAction ? ` · Next: ${inv.nextAction}` : ""}
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {inv.candidates.length > 0 && (
                <Link
                  href="/dashboard/matches"
                  className="inline-flex h-8 items-center justify-center rounded-lg bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                >
                  View Matches ({inv.candidates.length})
                </Link>
              )}
              {inv.workflowState !== "RESOLVED" && (
                <Button
                  type="button"
                  variant={inv.workflowState === "FAILED" ? "primary" : "outline"}
                  size="sm"
                  disabled={retryingId === inv.reportId}
                  onClick={() => handleRetry(inv.reportId)}
                >
                  {retryingId === inv.reportId ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {inv.workflowState === "FAILED"
                    ? "Retry Failed Investigation"
                    : "Re-run Investigation"}
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-5 p-5">
            {inv.lastError && (
              <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#DC2626]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Last Error: {inv.lastError}</span>
              </div>
            )}

            {inv.extractedSummary && (
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#475569]">
                <span className="font-semibold text-[#0F172A]">
                  Extracted Evidence Summary:{" "}
                </span>
                {inv.extractedSummary}
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-12">
              {/* Execution Timeline */}
              <div className="lg:col-span-7 space-y-3">
                <p className="text-xs font-semibold text-[#0F172A]">
                  Persisted Agent Execution Timeline
                </p>
                {inv.logs.length === 0 ? (
                  <p className="text-xs text-[#475569]">
                    No execution events recorded yet.
                  </p>
                ) : (
                  <InvestigationTimeline
                    steps={inv.logs.map((log) => ({
                      id: log.id,
                      agentName: log.agentName,
                      action:
                        log.executionStatus === "completed"
                          ? "Completed"
                          : log.executionStatus === "failed"
                            ? "Failed"
                            : log.executionStatus === "flagged"
                              ? "Flagged"
                              : "Started",
                      detail: [
                        log.safeEvidenceSummary ?? "",
                        log.toolsUsed.length > 0
                          ? `Tools: ${log.toolsUsed.join(", ")}`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" — "),
                      timestamp: formatDateTimeUtc(
                        log.completedAt ?? log.startedAt
                      ),
                      status:
                        log.executionStatus === "completed"
                          ? "completed"
                          : log.executionStatus === "failed" ||
                              log.executionStatus === "flagged"
                            ? "flagged"
                            : "active",
                    }))}
                  />
                )}
              </div>

              {/* Match Candidates & Score Breakdown */}
              <div className="lg:col-span-5 space-y-3">
                <p className="text-xs font-semibold text-[#0F172A]">
                  Candidate Match Evidence ({inv.candidates.length})
                </p>
                {inv.candidates.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs text-[#475569]">
                    No candidate matches recorded yet. Incoming reports are
                    evaluated automatically.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {inv.candidates.map((cand) => (
                      <div
                        key={cand.matchId}
                        className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#0F172A] truncate">
                            {cand.counterpartCode} — {cand.counterpartTitle}
                          </span>
                          <Badge variant="outline">{cand.status}</Badge>
                        </div>

                        <SimilarityBreakdown
                          isPreview={false}
                          scores={{
                            overall: cand.combinedScore,
                            visual: cand.visualScore,
                            semantic: cand.semanticScore,
                            spatial: cand.spatialScore,
                            temporal: cand.temporalScore,
                          }}
                        />

                        {cand.supportingEvidence.length > 0 && (
                          <div className="text-[11px] text-[#16A34A] flex items-start gap-1.5">
                            <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                            <span>
                              {cand.supportingEvidence.slice(0, 2).join(" · ")}
                            </span>
                          </div>
                        )}

                        {cand.contradictions && (
                          <div className="text-[11px] text-[#DC2626] flex items-start gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                            <span>{cand.contradictions}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
