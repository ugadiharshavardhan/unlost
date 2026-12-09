import { createAdminClient } from "@/lib/supabase/admin";
import { runVisionAgent } from "@/agents/vision.agent";
import type { LoadedImagePart } from "@/agents/detective.agent";
import {
  toolCompareEvidence,
  toolCreateNotification,
  toolCreatePotentialMatch,
  toolRecordExecutionEvent,
  toolRetrieveCompatibleReports,
  toolUpdateInvestigationState,
} from "@/agents/orchestrator/tools";
import type { VisionAnalysis } from "@/types/ai";
import type { DbItemReport } from "@/types/reports";

if (typeof window !== "undefined") {
  throw new Error(
    "Agent orchestrator must only be imported and executed on the server."
  );
}

const BUCKET_NAME = "item-images";
const PIPELINE_TIMEOUT_MS = 55000;

function inferMimeFromPath(path: string, blobType?: string): string {
  if (
    blobType === "image/jpeg" ||
    blobType === "image/png" ||
    blobType === "image/webp"
  ) {
    return blobType;
  }
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

async function downloadPrimaryImage(
  imagePaths: string[]
): Promise<LoadedImagePart | null> {
  if (!imagePaths || imagePaths.length === 0) return null;
  const admin = createAdminClient();
  const primaryPath = imagePaths[0];
  const { data, error } = await admin.storage
    .from(BUCKET_NAME)
    .download(primaryPath);

  if (error || !data) return null;

  const arrayBuffer = await data.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    mimeType: inferMimeFromPath(primaryPath, data.type),
  };
}

export interface OrchestrationPipelineResult {
  reportId: string;
  visionCompleted: boolean;
  candidatesEvaluated: number;
  matchesSaved: number;
  strongMatchesFound: number;
  workflowState: string;
  status: "completed" | "failed";
  error?: string;
}

/**
 * Central Phase 8 Orchestrator for Report Intake -> Vision -> Candidate Search -> Detective Comparison -> Monitoring/Match.
 * Uses validated state transitions, restricted tools, and bounded execution.
 */
export async function orchestrateReportIntakeAndMatching(params: {
  reportId: string;
  forceVision?: boolean;
  skipReconsiderMonitoring?: boolean;
}): Promise<OrchestrationPipelineResult> {
  const deadline = Date.now() + PIPELINE_TIMEOUT_MS;
  const admin = createAdminClient();

  const { data: sourceRow, error: sourceErr } = await admin
    .from("item_reports")
    .select("*")
    .eq("id", params.reportId)
    .single();

  if (sourceErr || !sourceRow) {
    return {
      reportId: params.reportId,
      visionCompleted: false,
      candidatesEvaluated: 0,
      matchesSaved: 0,
      strongMatchesFound: 0,
      workflowState: "FAILED",
      status: "failed",
      error: "Report not found.",
    };
  }

  const sourceReport = sourceRow as DbItemReport;
  if (
    sourceReport.case_status === "cancelled" ||
    sourceReport.case_status === "recovered" ||
    sourceReport.case_status === "closed"
  ) {
    return {
      reportId: sourceReport.id,
      visionCompleted: Boolean(sourceReport.extracted_attributes),
      candidatesEvaluated: 0,
      matchesSaved: 0,
      strongMatchesFound: 0,
      workflowState:
        sourceReport.case_status === "recovered" ? "RESOLVED" : "MONITORING",
      status: "completed",
    };
  }

  await admin
    .from("item_reports")
    .update({ processing_status: "processing" })
    .eq("id", sourceReport.id);

  // 1. State: ANALYSING_EVIDENCE
  const { investigationId } = await toolUpdateInvestigationState({
    reportId: sourceReport.id,
    toState: "ANALYSING_EVIDENCE",
    activeAgent: "Vision Agent",
    nextAction: "Extracting factual attributes from uploaded evidence",
    incrementRetry: Boolean(params.forceVision),
  });

  let visionCompleted = Boolean(sourceReport.extracted_attributes);
  const sourceImage = await downloadPrimaryImage(sourceReport.image_paths);

  if (
    sourceImage &&
    (!sourceReport.extracted_attributes || params.forceVision)
  ) {
    const visionStartedAt = new Date().toISOString();
    try {
      const visionResult = await runVisionAgent({
        images: [sourceImage],
        reportType: sourceReport.report_type,
        userHint: `${sourceReport.title}. ${sourceReport.description}`,
        deadlineMs: deadline,
      });

      const extracted: VisionAnalysis = visionResult.analysis;
      await admin
        .from("item_reports")
        .update({ extracted_attributes: extracted })
        .eq("id", sourceReport.id);

      sourceReport.extracted_attributes = extracted as unknown as Record<
        string,
        unknown
      >;
      visionCompleted = true;

      if (investigationId) {
        await toolRecordExecutionEvent({
          investigationId,
          agentName: "Vision Agent",
          executionStatus: "completed",
          toolsUsed: ["gemini_multimodal_vision", "zod_schema_validation"],
          safeEvidenceSummary: visionResult.safeEvidenceSummary,
          startedAt: visionStartedAt,
          completedAt: visionResult.completedAt,
        });
      }
    } catch (err) {
      const safeMsg =
        err instanceof Error
          ? err.message
          : "Vision Agent failed to analyze item photograph.";

      if (investigationId) {
        await toolRecordExecutionEvent({
          investigationId,
          agentName: "Vision Agent",
          executionStatus: "failed",
          toolsUsed: ["gemini_multimodal_vision"],
          safeEvidenceSummary: safeMsg,
          startedAt: visionStartedAt,
        });
      }

      await toolUpdateInvestigationState({
        reportId: sourceReport.id,
        toState: "FAILED",
        activeAgent: "Vision Agent",
        nextAction: "Retry AI analysis after resolving upstream error",
        lastError: safeMsg,
      });

      await admin
        .from("item_reports")
        .update({ processing_status: "failed" })
        .eq("id", sourceReport.id);

      return {
        reportId: sourceReport.id,
        visionCompleted: false,
        candidatesEvaluated: 0,
        matchesSaved: 0,
        strongMatchesFound: 0,
        workflowState: "FAILED",
        status: "failed",
        error: safeMsg,
      };
    }
  }

  // 2. State: SEARCHING_CANDIDATES
  await toolUpdateInvestigationState({
    reportId: sourceReport.id,
    toState: "SEARCHING_CANDIDATES",
    activeAgent: "Detective Agent",
    nextAction: "Searching compatible active reports of opposite type",
  });

  const candidates = await toolRetrieveCompatibleReports({
    sourceReport,
    maxCandidates: 5,
  });

  // Conditional branch: If no compatible candidates exist, persist MONITORING state
  if (candidates.length === 0) {
    if (investigationId) {
      await toolRecordExecutionEvent({
        investigationId,
        agentName: "Detective Agent",
        executionStatus: "completed",
        toolsUsed: ["retrieve_compatible_reports"],
        safeEvidenceSummary:
          "No compatible opposite-type candidates found yet; investigation placed in MONITORING state.",
        startedAt: new Date().toISOString(),
      });
    }

    await toolUpdateInvestigationState({
      reportId: sourceReport.id,
      toState: "MONITORING",
      activeAgent: "Detective Agent",
      nextAction: "Monitoring incoming reports for compatible candidates",
    });

    await admin
      .from("item_reports")
      .update({
        processing_status: "completed",
        case_status:
          sourceReport.case_status === "open"
            ? "investigating"
            : sourceReport.case_status,
      })
      .eq("id", sourceReport.id);

    return {
      reportId: sourceReport.id,
      visionCompleted,
      candidatesEvaluated: 0,
      matchesSaved: 0,
      strongMatchesFound: 0,
      workflowState: "MONITORING",
      status: "completed",
    };
  }

  // 3. State: COMPARING_EVIDENCE
  await toolUpdateInvestigationState({
    reportId: sourceReport.id,
    toState: "COMPARING_EVIDENCE",
    activeAgent: "Detective Agent",
    nextAction: `Comparing ${candidates.length} shortlisted candidate(s)`,
  });

  const detectiveStartedAt = new Date().toISOString();
  let matchesSaved = 0;
  let strongMatchesFound = 0;
  let highestScore = 0;
  let evaluatedCount = 0;

  for (const candidate of candidates) {
    if (Date.now() > deadline) break;

    const lostReport =
      sourceReport.report_type === "LOST" ? sourceReport : candidate;
    const foundReport =
      sourceReport.report_type === "FOUND" ? sourceReport : candidate;

    const lostImg =
      lostReport.id === sourceReport.id
        ? sourceImage
        : await downloadPrimaryImage(lostReport.image_paths);
    const foundImg =
      foundReport.id === sourceReport.id
        ? sourceImage
        : await downloadPrimaryImage(foundReport.image_paths);

    try {
      const evaluation = await toolCompareEvidence({
        lostReport,
        foundReport,
        lostImage: lostImg,
        foundImage: foundImg,
        deadlineMs: deadline,
      });

      evaluatedCount++;
      if (evaluation.combinedScore > highestScore) {
        highestScore = evaluation.combinedScore;
      }

      const { matchId } = await toolCreatePotentialMatch({ evaluation });

      if (matchId) {
        matchesSaved++;
        if (evaluation.details.finalAction === "NOTIFY_POTENTIAL_MATCH") {
          strongMatchesFound++;

          await toolCreateNotification({
            recipientId: lostReport.owner_id,
            title: `Potential Match Identified (${Math.round(evaluation.combinedScore)}%)`,
            message: `Case ${lostReport.case_code} matched with found report ${foundReport.case_code}. Review evidence and start ownership verification.`,
            entityType: "match",
            entityId: matchId,
            dedupeKey: `match:${matchId}:${lostReport.owner_id}`,
          });

          if (foundReport.owner_id !== lostReport.owner_id) {
            await toolCreateNotification({
              recipientId: foundReport.owner_id,
              title: `Potential Match Identified (${Math.round(evaluation.combinedScore)}%)`,
              message: `Found report ${foundReport.case_code} matched with lost report ${lostReport.case_code}.`,
              entityType: "match",
              entityId: matchId,
              dedupeKey: `match:${matchId}:${foundReport.owner_id}`,
            });
          }

          if (
            candidate.case_status === "open" ||
            candidate.case_status === "investigating"
          ) {
            await admin
              .from("item_reports")
              .update({ case_status: "matched" })
              .eq("id", candidate.id);

            // Transition compatible candidate investigation from MONITORING -> MATCH_FOUND -> AWAITING_CLAIM
            await toolUpdateInvestigationState({
              reportId: candidate.id,
              toState: "MATCH_FOUND",
              activeAgent: "Detective Agent",
              nextAction: `Matched with incoming report ${sourceReport.case_code}`,
            }).catch(() => {});

            await toolUpdateInvestigationState({
              reportId: candidate.id,
              toState: "AWAITING_CLAIM",
              activeAgent: "Verification Agent",
              nextAction: "Awaiting lost owner to initiate ownership verification",
            }).catch(() => {});
          }
        }
      }
    } catch (err) {
      if (investigationId) {
        await toolRecordExecutionEvent({
          investigationId,
          agentName: "Detective Agent",
          executionStatus: "failed",
          toolsUsed: ["compare_evidence", "calculate_location_distance"],
          safeEvidenceSummary:
            err instanceof Error
              ? `Candidate comparison failed: ${err.message}`
              : "Candidate comparison failed.",
          startedAt: detectiveStartedAt,
        });
      }
    }
  }

  const completedAt = new Date().toISOString();

  if (investigationId) {
    await toolRecordExecutionEvent({
      investigationId,
      agentName: "Detective Agent",
      executionStatus: "completed",
      toolsUsed: [
        "retrieve_compatible_reports",
        "compare_evidence",
        "calculate_location_distance",
        "create_potential_match",
      ],
      safeEvidenceSummary: `Evaluated ${evaluatedCount} candidate(s); saved ${matchesSaved} match record(s); ${strongMatchesFound} strong match(es) (top score: ${Math.round(highestScore)}%).`,
      startedAt: detectiveStartedAt,
      completedAt,
    });
  }

  if (strongMatchesFound > 0) {
    await toolUpdateInvestigationState({
      reportId: sourceReport.id,
      toState: "MATCH_FOUND",
      activeAgent: "Detective Agent",
      nextAction: "Strong potential match found",
    });

    await toolUpdateInvestigationState({
      reportId: sourceReport.id,
      toState: "AWAITING_CLAIM",
      activeAgent: "Verification Agent",
      nextAction: "Awaiting lost owner to initiate ownership verification",
    });

    await admin
      .from("item_reports")
      .update({ processing_status: "completed", case_status: "matched" })
      .eq("id", sourceReport.id);
  } else {
    await toolUpdateInvestigationState({
      reportId: sourceReport.id,
      toState: "MONITORING",
      activeAgent: "Detective Agent",
      nextAction: "Monitoring for stronger compatible candidates",
    });

    await admin
      .from("item_reports")
      .update({
        processing_status: "completed",
        case_status:
          sourceReport.case_status === "open"
            ? "investigating"
            : sourceReport.case_status,
      })
      .eq("id", sourceReport.id);
  }

  return {
    reportId: sourceReport.id,
    visionCompleted,
    candidatesEvaluated: evaluatedCount,
    matchesSaved,
    strongMatchesFound,
    workflowState: strongMatchesFound > 0 ? "AWAITING_CLAIM" : "MONITORING",
    status: "completed",
  };
}
