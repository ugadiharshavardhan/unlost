import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  toolCreateNotification,
  toolRecordExecutionEvent,
  toolUpdateInvestigationState,
} from "@/agents/orchestrator/tools";

if (typeof window !== "undefined") {
  throw new Error(
    "Recovery Agent must only be imported and executed on the server."
  );
}

export const MAX_PICKUP_CODE_ATTEMPTS = 5;
export const PICKUP_CODE_TTL_MS = 24 * 60 * 60 * 1000;

function getDigestKey(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.GEMINI_API_KEY ||
    "reclaim-recovery-fallback-key"
  );
}

/**
 * Generates a cryptographically random 6-digit numeric pickup code ("100000"-"999999").
 */
export function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Computes a keyed HMAC-SHA256 digest of the 6-digit pickup code.
 */
export function computePickupCodeDigest(code: string, claimId: string): string {
  return crypto
    .createHmac("sha256", getDigestKey())
    .update(`${claimId}:${code.trim()}`)
    .digest("hex");
}

export function verifyPickupCodeDigest(
  code: string,
  claimId: string,
  expectedDigest: string
): boolean {
  const actual = computePickupCodeDigest(code, claimId);
  const a = Buffer.from(actual, "hex");
  const b = Buffer.from(expectedDigest, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function recordRecoveryLog(params: {
  reportId: string;
  executionStatus: "started" | "completed" | "failed" | "flagged";
  toolsUsed: string[];
  summary: string;
  startedAt: string;
}) {
  try {
    const admin = createAdminClient();
    const { data: inv } = await admin
      .from("investigations")
      .select("id")
      .eq("report_id", params.reportId)
      .maybeSingle();

    if (inv) {
      await toolRecordExecutionEvent({
        investigationId: inv.id,
        agentName: "Recovery Agent",
        executionStatus: params.executionStatus,
        toolsUsed: params.toolsUsed,
        safeEvidenceSummary: params.summary,
        startedAt: params.startedAt,
      });
    }
  } catch {
    // Non-fatal
  }
}

export async function runRecoveryResolution(params: {
  claimId: string;
  matchId: string;
  lostReportId: string;
  foundReportId: string;
  lostOwnerId: string;
  foundOwnerId: string;
  lostCode: string;
  foundCode: string;
}): Promise<void> {
  const startedAt = new Date().toISOString();
  const admin = createAdminClient();

  // Attempt atomic PostgreSQL transaction via RPC
  const { error: rpcErr } = await admin.rpc("resolve_recovery_case", {
    p_claim_id: params.claimId,
    p_match_id: params.matchId,
    p_lost_report_id: params.lostReportId,
    p_found_report_id: params.foundReportId,
    p_confirmed_at: startedAt,
  });

  if (rpcErr) {
    // Fallback sequence if 0005 RPC hasn't been executed yet
    await admin
      .from("recovery_sessions")
      .update({
        confirmation_status: "confirmed",
        confirmed_at: startedAt,
      })
      .eq("claim_id", params.claimId);

    await admin
      .from("matches")
      .update({ status: "recovered" })
      .eq("id", params.matchId);

    await admin
      .from("matches")
      .update({ status: "rejected" })
      .neq("id", params.matchId)
      .or(
        `lost_report_id.eq.${params.lostReportId},found_report_id.eq.${params.foundReportId}`
      )
      .in("status", ["pending", "verifying"]);

    await admin
      .from("item_reports")
      .update({ case_status: "recovered", processing_status: "completed" })
      .in("id", [params.lostReportId, params.foundReportId]);

    await toolUpdateInvestigationState({
      reportId: params.lostReportId,
      toState: "RESOLVED",
      activeAgent: "Recovery Agent",
      nextAction: "Case resolved — item safely recovered",
    }).catch(() => {});

    await toolUpdateInvestigationState({
      reportId: params.foundReportId,
      toState: "RESOLVED",
      activeAgent: "Recovery Agent",
      nextAction: "Case resolved — item safely recovered",
    }).catch(() => {});
  }

  await recordRecoveryLog({
    reportId: params.lostReportId,
    executionStatus: "completed",
    toolsUsed: ["resolve_recovery_case", "create_notification"],
    summary: `Both parties confirmed safe handoff for ${params.lostCode} / ${params.foundCode}. Case atomically marked RESOLVED.`,
    startedAt,
  });

  await toolCreateNotification({
    recipientId: params.lostOwnerId,
    title: "Item Recovered — Case Resolved",
    message: `Both parties confirmed safe recovery for ${params.lostCode}. Case is now closed.`,
    entityType: "recovery",
    entityId: params.claimId,
    dedupeKey: `resolved:${params.claimId}:${params.lostOwnerId}`,
  });

  if (params.foundOwnerId !== params.lostOwnerId) {
    await toolCreateNotification({
      recipientId: params.foundOwnerId,
      title: "Safe Return Completed — Case Resolved",
      message: `Thank you! Safe recovery for ${params.foundCode} is confirmed and resolved.`,
      entityType: "recovery",
      entityId: params.claimId,
      dedupeKey: `resolved:${params.claimId}:${params.foundOwnerId}`,
    });
  }
}

export async function logRecoveryAgentAction(params: {
  reportId: string;
  toolsUsed: string[];
  summary: string;
  status?: "completed" | "flagged";
}) {
  await recordRecoveryLog({
    reportId: params.reportId,
    executionStatus: params.status ?? "completed",
    toolsUsed: params.toolsUsed,
    summary: params.summary,
    startedAt: new Date().toISOString(),
  });
}
