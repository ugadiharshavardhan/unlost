import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  evaluateCandidatePair,
  type DetectiveCandidateEvaluation,
  type LoadedImagePart,
} from "@/agents/detective.agent";
import {
  assertValidTransition,
  mapWorkflowStateToDbStatus,
  type InvestigationWorkflowState,
} from "@/agents/orchestrator/state-machine";
import type { DbItemReport } from "@/types/reports";
import {
  calculateHaversineDistanceKm,
  shortlistCandidates,
} from "@/utils/matching-math";

if (typeof window !== "undefined") {
  throw new Error(
    "Orchestrator tools must only be imported and executed on the server."
  );
}

const UuidSchema = z.string().uuid();

const RetrieveCandidatesArgsSchema = z.object({
  sourceReportId: UuidSchema,
  maxCandidates: z.number().int().min(1).max(5),
});

export async function toolRetrieveCompatibleReports(args: {
  sourceReport: DbItemReport;
  maxCandidates?: number;
}): Promise<DbItemReport[]> {
  const parsed = RetrieveCandidatesArgsSchema.parse({
    sourceReportId: args.sourceReport.id,
    maxCandidates: args.maxCandidates ?? 5,
  });

  const admin = createAdminClient();
  const oppositeType =
    args.sourceReport.report_type === "LOST" ? "FOUND" : "LOST";

  const { data: poolRows } = await admin
    .from("item_reports")
    .select("*")
    .eq("report_type", oppositeType)
    .not("case_status", "in", "(cancelled,recovered,closed)")
    .order("created_at", { ascending: false })
    .limit(60);

  return shortlistCandidates(
    args.sourceReport,
    (poolRows ?? []) as DbItemReport[],
    parsed.maxCandidates
  );
}

const CoordinatesSchema = z.object({
  lat1: z.number().min(-90).max(90),
  lon1: z.number().min(-180).max(180),
  lat2: z.number().min(-90).max(90),
  lon2: z.number().min(-180).max(180),
});

export function toolCalculateLocationDistance(args: {
  lat1: number;
  lon1: number;
  lat2: number;
  lon2: number;
}): number {
  const valid = CoordinatesSchema.parse(args);
  return calculateHaversineDistanceKm(
    valid.lat1,
    valid.lon1,
    valid.lat2,
    valid.lon2
  );
}

export async function toolCompareEvidence(args: {
  lostReport: DbItemReport;
  foundReport: DbItemReport;
  lostImage: LoadedImagePart | null;
  foundImage: LoadedImagePart | null;
  deadlineMs?: number;
}): Promise<DetectiveCandidateEvaluation> {
  UuidSchema.parse(args.lostReport.id);
  UuidSchema.parse(args.foundReport.id);
  if (args.lostReport.report_type !== "LOST" || args.foundReport.report_type !== "FOUND") {
    throw new Error("Invalid report types passed to toolCompareEvidence.");
  }
  return evaluateCandidatePair(args);
}

export async function toolCreatePotentialMatch(args: {
  evaluation: DetectiveCandidateEvaluation;
}): Promise<{ matchId: string | null }> {
  const e = args.evaluation;
  UuidSchema.parse(e.lostReport.id);
  UuidSchema.parse(e.foundReport.id);

  const admin = createAdminClient();
  const fullPayload = {
    lost_report_id: e.lostReport.id,
    found_report_id: e.foundReport.id,
    visual_score: e.visualScore,
    semantic_score: e.semanticScore,
    spatial_score: e.spatialScore,
    temporal_score: e.temporalScore,
    combined_score: e.combinedScore,
    evidence_completeness: e.evidenceCompleteness,
    evidence_summary: e.evidenceSummary,
    contradictions: e.contradictions,
    comparison_details: e.details,
    status: e.matchStatus,
  };

  const { data: savedMatch, error: matchErr } = await admin
    .from("matches")
    .upsert(fullPayload, {
      onConflict: "lost_report_id,found_report_id",
    })
    .select("id")
    .single();

  if (!matchErr && savedMatch) {
    return { matchId: savedMatch.id };
  }

  // Fallback if 0003 columns are absent
  const { data: fallbackMatch } = await admin
    .from("matches")
    .upsert(
      {
        lost_report_id: e.lostReport.id,
        found_report_id: e.foundReport.id,
        visual_score: e.visualScore,
        semantic_score: e.semanticScore,
        spatial_score: e.spatialScore,
        temporal_score: e.temporalScore,
        combined_score: e.combinedScore,
        evidence_summary: e.evidenceSummary,
        contradictions: e.contradictions,
        status: e.matchStatus,
      },
      { onConflict: "lost_report_id,found_report_id" }
    )
    .select("id")
    .single();

  return { matchId: fallbackMatch?.id ?? null };
}

const NotificationArgsSchema = z.object({
  recipientId: UuidSchema,
  title: z.string().min(2).max(160),
  message: z.string().min(2).max(500),
  entityType: z.enum(["report", "match", "claim", "recovery", "investigation"]),
  entityId: UuidSchema,
  dedupeKey: z.string().min(3).max(180),
});

export async function toolCreateNotification(
  args: z.infer<typeof NotificationArgsSchema>
): Promise<void> {
  const valid = NotificationArgsSchema.parse(args);
  const admin = createAdminClient();
  await admin.from("notifications").upsert(
    {
      recipient_id: valid.recipientId,
      title: valid.title,
      message: valid.message,
      entity_type: valid.entityType,
      entity_id: valid.entityId,
      dedupe_key: valid.dedupeKey,
      is_read: false,
    },
    { onConflict: "recipient_id,dedupe_key", ignoreDuplicates: true }
  );
}

export async function toolUpdateInvestigationState(args: {
  reportId: string;
  toState: InvestigationWorkflowState;
  activeAgent: string;
  nextAction: string;
  lastError?: string | null;
  incrementRetry?: boolean;
}): Promise<{ investigationId: string | null; fromState: InvestigationWorkflowState }> {
  UuidSchema.parse(args.reportId);
  const admin = createAdminClient();

  const { data: existing } = await admin
    .from("investigations")
    .select("id, workflow_state, retry_count")
    .eq("report_id", args.reportId)
    .maybeSingle();

  const fromState: InvestigationWorkflowState =
    (existing?.workflow_state as InvestigationWorkflowState) ?? "PENDING";

  assertValidTransition(fromState, args.toState);

  const dbStatus = mapWorkflowStateToDbStatus(args.toState);
  const nextRetryCount = args.incrementRetry
    ? Number(existing?.retry_count ?? 0) + 1
    : Number(existing?.retry_count ?? 0);

  const fullPayload = {
    report_id: args.reportId,
    workflow_state: args.toState,
    current_stage: args.toState.toLowerCase(),
    status: dbStatus,
    active_agent: args.activeAgent,
    next_action: args.nextAction,
    retry_count: nextRetryCount,
    last_error: args.lastError ?? null,
  };

  const { data: upserted, error } = await admin
    .from("investigations")
    .upsert(fullPayload, { onConflict: "report_id" })
    .select("id")
    .single();

  if (!error && upserted) {
    return { investigationId: upserted.id, fromState };
  }

  // Fallback if 0005 columns aren't applied yet
  const { data: fallback } = await admin
    .from("investigations")
    .upsert(
      {
        report_id: args.reportId,
        current_stage: args.toState.toLowerCase(),
        status: dbStatus,
        next_action: args.nextAction,
      },
      { onConflict: "report_id" }
    )
    .select("id")
    .single();

  return { investigationId: fallback?.id ?? null, fromState };
}

export async function toolRecordExecutionEvent(args: {
  investigationId: string;
  agentName: string;
  executionStatus: "started" | "completed" | "failed" | "flagged";
  toolsUsed: string[];
  safeEvidenceSummary: string;
  startedAt: string;
  completedAt?: string;
}): Promise<void> {
  UuidSchema.parse(args.investigationId);
  const admin = createAdminClient();
  await admin.from("agent_logs").insert({
    investigation_id: args.investigationId,
    agent_name: args.agentName,
    execution_status: args.executionStatus,
    tools_used: args.toolsUsed,
    safe_evidence_summary: args.safeEvidenceSummary,
    started_at: args.startedAt,
    completed_at: args.completedAt ?? new Date().toISOString(),
  });
}

export async function toolRequestAdditionalEvidence(args: {
  reportId: string;
  recipientId: string;
  caseCode: string;
  reason: string;
}): Promise<void> {
  const { investigationId } = await toolUpdateInvestigationState({
    reportId: args.reportId,
    toState: "ADDITIONAL_EVIDENCE_REQUIRED",
    activeAgent: "Verification Agent",
    nextAction: args.reason,
  });

  if (investigationId) {
    await toolRecordExecutionEvent({
      investigationId,
      agentName: "Verification Agent",
      executionStatus: "flagged",
      toolsUsed: ["request_additional_evidence"],
      safeEvidenceSummary: args.reason,
      startedAt: new Date().toISOString(),
    });
  }

  await toolCreateNotification({
    recipientId: args.recipientId,
    title: `Additional Evidence Needed (${args.caseCode})`,
    message: args.reason,
    entityType: "report",
    entityId: args.reportId,
    dedupeKey: `more_evidence:${args.reportId}:${args.recipientId}`,
  });
}
