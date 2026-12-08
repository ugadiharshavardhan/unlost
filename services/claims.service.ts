import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  evaluateVerificationAnswers,
  generateVerificationQuestions,
} from "@/agents/verification.agent";
import {
  evaluateClaimFraudRisk,
  resolveServerClaimDecision,
} from "@/agents/fraud.agent";
import { signImagePaths } from "@/services/reports.service";
import { toolUpdateInvestigationState } from "@/agents/orchestrator/tools";
import type { FraudRecommendedAction } from "@/types/ai";

if (typeof window !== "undefined") {
  throw new Error(
    "Claims service must only be imported and executed on the server."
  );
}

export const MAX_VERIFICATION_ATTEMPTS = 3;

export const SubmitClaimAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        answer: z
          .string()
          .trim()
          .min(1, "Please answer each question.")
          .max(800),
      })
    )
    .min(1),
});

export interface PublicClaimQuestion {
  id: string;
  question: string;
  user_answer: string | null;
  evaluation_result: "pending" | "pass" | "partial" | "fail";
  created_at: string;
}

export interface SafeClaimDetail {
  id: string;
  match_id: string;
  claimant_id: string;
  isClaimant: boolean;
  isFinder: boolean;
  approval_status: "pending" | "verifying" | "approved" | "rejected" | "flagged";
  verification_result: string | null;
  attemptCount: number;
  maxAttempts: number;
  consistencyScore: number | null;
  recommendedAction: FraudRecommendedAction | null;
  contradictions: string[];
  fraud_risk_indicators: string[];
  created_at: string;
  updated_at: string;
  lostItem: {
    case_code: string;
    title: string;
    description: string;
    signed_image_url: string | null;
  } | null;
  foundItem: {
    case_code: string;
    title: string;
    description: string;
    signed_image_url: string | null;
  } | null;
  questions: PublicClaimQuestion[];
}

async function logClaimAgentEvent(params: {
  reportId: string;
  agentName: string;
  executionStatus: "started" | "completed" | "failed" | "flagged";
  toolsUsed: string[];
  safeSummary: string;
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
      await admin.from("agent_logs").insert({
        investigation_id: inv.id,
        agent_name: params.agentName,
        execution_status: params.executionStatus,
        tools_used: params.toolsUsed,
        safe_evidence_summary: params.safeSummary,
        started_at: params.startedAt,
        completed_at: new Date().toISOString(),
      });
    }
  } catch {
    // Non-fatal logging error
  }
}

export async function initiateClaimVerification(params: {
  matchId: string;
  userId: string;
}): Promise<{ claimId?: string; error?: string; status: number }> {
  const supabase = await createClient();

  // RLS verifies user owns either lost_report_id or found_report_id
  const { data: match, error: matchErr } = await supabase
    .from("matches")
    .select("id, lost_report_id, found_report_id, status")
    .eq("id", params.matchId)
    .single();

  if (matchErr || !match) {
    return { error: "Match not found or access denied.", status: 404 };
  }

  const admin = createAdminClient();

  const [{ data: reports }, { data: privateRows }] = await Promise.all([
    admin
      .from("item_reports")
      .select(
        "id, owner_id, report_type, title, description, distinctive_characteristics, case_code"
      )
      .in("id", [match.lost_report_id, match.found_report_id]),
    admin
      .from("private_item_details")
      .select("report_id, identifying_characteristics")
      .in("report_id", [match.lost_report_id, match.found_report_id]),
  ]);

  const lostReport = reports?.find((r) => r.id === match.lost_report_id);
  const foundReport = reports?.find((r) => r.id === match.found_report_id);
  if (!lostReport || !foundReport) {
    return { error: "Linked reports not found.", status: 404 };
  }

  // Prevent users from claiming their own found reports
  if (foundReport.owner_id === params.userId) {
    return {
      error: "You cannot initiate an ownership claim on your own found report.",
      status: 403,
    };
  }

  // Only the lost report owner may initiate an ownership claim
  if (lostReport.owner_id !== params.userId) {
    return {
      error: "Only the lost item owner may initiate an ownership claim.",
      status: 403,
    };
  }

  // Prevent duplicate active claims
  const { data: existingClaim } = await admin
    .from("ownership_claims")
    .select("id, approval_status")
    .eq("match_id", match.id)
    .eq("claimant_id", params.userId)
    .maybeSingle();

  if (existingClaim) {
    return { claimId: existingClaim.id, status: 200 };
  }

  const startedAt = new Date().toISOString();
  const foundPrivate = privateRows?.find(
    (p) => p.report_id === foundReport.id
  )?.identifying_characteristics;
  const lostPrivate = privateRows?.find(
    (p) => p.report_id === lostReport.id
  )?.identifying_characteristics;

  const generated = await generateVerificationQuestions({
    lostTitle: lostReport.title,
    lostDescription: lostReport.description,
    foundTitle: foundReport.title,
    foundDescription: foundReport.description,
    foundDistinctive: foundReport.distinctive_characteristics,
    foundPrivateDetails: foundPrivate,
    lostPrivateDetails: lostPrivate,
  });

  const { data: claimRow, error: claimErr } = await admin
    .from("ownership_claims")
    .insert({
      match_id: match.id,
      claimant_id: params.userId,
      approval_status: "pending",
      verification_result: generated.insufficientEvidence
        ? generated.reason ??
          "Insufficient private evidence supplied by finder. Manual review required."
        : null,
    })
    .select("id")
    .single();

  if (claimErr || !claimRow) {
    return {
      error: claimErr?.message ?? "Failed to initiate ownership claim.",
      status: 500,
    };
  }

  if (generated.insufficientEvidence) {
    await logClaimAgentEvent({
      reportId: lostReport.id,
      agentName: "Verification Agent",
      executionStatus: "flagged",
      toolsUsed: ["private_evidence_check"],
      safeSummary:
        "Insufficient private evidence on found report; flagged for manual finder review.",
      startedAt,
    });

    await admin.from("notifications").upsert(
      {
        recipient_id: foundReport.owner_id,
        title: "Additional Verification Evidence Needed",
        message: `A claimant initiated verification for ${foundReport.case_code}, but private details are insufficient. Please review manually.`,
        entity_type: "claim",
        entity_id: claimRow.id,
        dedupe_key: `insufficient_evidence:${claimRow.id}:${foundReport.owner_id}`,
        is_read: false,
      },
      { onConflict: "recipient_id,dedupe_key", ignoreDuplicates: true }
    );

    return { claimId: claimRow.id, status: 201 };
  }

  await admin.from("verification_questions").insert(
    generated.questions.map((q) => ({
      claim_id: claimRow.id,
      question: q.question,
      expected_evidence: q.expectedEvidence,
      evaluation_result: "pending",
    }))
  );

  await logClaimAgentEvent({
    reportId: lostReport.id,
    agentName: "Verification Agent",
    executionStatus: "completed",
    toolsUsed: ["gemini_verification_questions", "private_evidence_guard"],
    safeSummary: `Generated ${generated.questions.length} private ownership verification questions for ${lostReport.case_code}.`,
    startedAt,
  });

  await admin.from("notifications").upsert(
    {
      recipient_id: params.userId,
      title: "Ownership Verification Questions Ready",
      message: `Answer ${generated.questions.length} private questions to verify ownership for ${lostReport.case_code}.`,
      entity_type: "claim",
      entity_id: claimRow.id,
      dedupe_key: `claim_ready:${claimRow.id}:${params.userId}`,
      is_read: false,
    },
    { onConflict: "recipient_id,dedupe_key", ignoreDuplicates: true }
  );

  await admin
    .from("matches")
    .update({ status: "verifying" })
    .eq("id", match.id);

  await admin
    .from("item_reports")
    .update({ case_status: "verifying" })
    .in("id", [match.lost_report_id, match.found_report_id]);

  await toolUpdateInvestigationState({
    reportId: lostReport.id,
    toState: "VERIFYING_OWNERSHIP",
    activeAgent: "Verification Agent",
    nextAction: "Awaiting claimant responses to ownership questions",
  }).catch(() => {});

  return { claimId: claimRow.id, status: 201 };
}

export async function listUserClaims(
  userId: string
): Promise<SafeClaimDetail[]> {
  const supabase = await createClient();
  const { data: claims } = await supabase
    .from("ownership_claims")
    .select("id")
    .order("created_at", { ascending: false });

  if (!claims || claims.length === 0) return [];

  const details = await Promise.all(
    claims.map((c) => getClaimForUser({ claimId: c.id, userId }))
  );

  return details.filter(
    (d): d is SafeClaimDetail =>
      d !== null && d.approval_status !== "approved"
  );
}

export async function getClaimForUser(params: {
  claimId: string;
  userId: string;
}): Promise<SafeClaimDetail | null> {
  const supabase = await createClient();

  // RLS ensures user is claimant or owner of one of the linked reports
  const { data: claim } = await supabase
    .from("ownership_claims")
    .select("*")
    .eq("id", params.claimId)
    .maybeSingle();

  if (!claim) return null;

  const admin = createAdminClient();
  const { data: match } = await admin
    .from("matches")
    .select("id, lost_report_id, found_report_id")
    .eq("id", claim.match_id)
    .single();

  if (!match) return null;

  const [{ data: reports }, { data: questions }] = await Promise.all([
    admin
      .from("item_reports")
      .select("id, owner_id, case_code, title, description, image_paths")
      .in("id", [match.lost_report_id, match.found_report_id]),
    // Explicitly NEVER select expected_evidence!
    admin
      .from("verification_questions")
      .select("id, question, user_answer, evaluation_result, created_at")
      .eq("claim_id", claim.id)
      .order("created_at", { ascending: true }),
  ]);

  const lostRaw = reports?.find((r) => r.id === match.lost_report_id);
  const foundRaw = reports?.find((r) => r.id === match.found_report_id);

  const isClaimant = claim.claimant_id === params.userId;
  const isFinder = foundRaw?.owner_id === params.userId;

  if (!isClaimant && !isFinder && lostRaw?.owner_id !== params.userId) {
    return null;
  }

  const [lostUrls, foundUrls] = await Promise.all([
    lostRaw ? signImagePaths(lostRaw.image_paths ?? []) : Promise.resolve([]),
    foundRaw ? signImagePaths(foundRaw.image_paths ?? []) : Promise.resolve([]),
  ]);

  const contradictionsArr = Array.isArray(claim.contradictions)
    ? (claim.contradictions as string[])
    : [];

  return {
    id: claim.id,
    match_id: claim.match_id,
    claimant_id: claim.claimant_id,
    isClaimant,
    isFinder,
    approval_status: claim.approval_status,
    verification_result: claim.verification_result,
    attemptCount: Number(claim.attempt_count ?? 0),
    maxAttempts: MAX_VERIFICATION_ATTEMPTS,
    consistencyScore:
      typeof claim.consistency_score === "number"
        ? claim.consistency_score
        : claim.consistency_score !== null && claim.consistency_score !== undefined
          ? Number(claim.consistency_score)
          : null,
    recommendedAction:
      (claim.recommended_action as FraudRecommendedAction) ?? null,
    contradictions: isFinder ? contradictionsArr : [],
    fraud_risk_indicators:
      isFinder && Array.isArray(claim.fraud_risk_indicators)
        ? (claim.fraud_risk_indicators as string[])
        : [],
    created_at: claim.created_at,
    updated_at: claim.updated_at,
    lostItem: lostRaw
      ? {
          case_code: lostRaw.case_code,
          title: lostRaw.title,
          description: lostRaw.description,
          signed_image_url: lostUrls[0] ?? null,
        }
      : null,
    foundItem: foundRaw
      ? {
          case_code: foundRaw.case_code,
          title: foundRaw.title,
          description: foundRaw.description,
          signed_image_url: foundUrls[0] ?? null,
        }
      : null,
    questions: (questions ?? []) as PublicClaimQuestion[],
  };
}

export async function submitClaimAnswers(params: {
  claimId: string;
  userId: string;
  payload: unknown;
}): Promise<{ claim?: SafeClaimDetail; error?: string; status: number }> {
  const parsed = SubmitClaimAnswersSchema.safeParse(params.payload);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid verification answers.",
      status: 400,
    };
  }

  const admin = createAdminClient();
  const { data: claim } = await admin
    .from("ownership_claims")
    .select("*")
    .eq("id", params.claimId)
    .single();

  if (!claim) {
    return { error: "Claim not found.", status: 404 };
  }

  if (claim.claimant_id !== params.userId) {
    return {
      error: "Only the claimant may submit verification answers.",
      status: 403,
    };
  }

  if (claim.approval_status === "approved") {
    return {
      error: "This ownership claim has already been approved.",
      status: 400,
    };
  }

  const currentAttempts = Number(claim.attempt_count ?? 0);
  if (currentAttempts >= MAX_VERIFICATION_ATTEMPTS) {
    return {
      error:
        "Maximum verification attempts reached. This claim requires manual finder review.",
      status: 429,
    };
  }

  const { data: storedQuestions } = await admin
    .from("verification_questions")
    .select("id, question, expected_evidence")
    .eq("claim_id", claim.id);

  if (!storedQuestions || storedQuestions.length === 0) {
    return {
      error:
        "No automated verification questions exist for this claim. Awaiting manual finder review.",
      status: 400,
    };
  }

  const answerMap = new Map(
    parsed.data.answers.map((a) => [a.questionId, a.answer])
  );

  await Promise.all(
    storedQuestions.map((q) =>
      admin
        .from("verification_questions")
        .update({ user_answer: answerMap.get(q.id) ?? "" })
        .eq("id", q.id)
    )
  );

  const { data: match } = await admin
    .from("matches")
    .select("id, lost_report_id, found_report_id")
    .eq("id", claim.match_id)
    .single();

  const { data: reports } = match
    ? await admin
        .from("item_reports")
        .select("id, owner_id, case_code, title, description")
        .in("id", [match.lost_report_id, match.found_report_id])
    : { data: [] };

  const lostReport = reports?.find((r) => r.id === match?.lost_report_id);
  const foundReport = reports?.find((r) => r.id === match?.found_report_id);

  const evalStartedAt = new Date().toISOString();
  const nextAttempts = currentAttempts + 1;

  // 1. Semantic Evaluation Agent
  const evaluation = await evaluateVerificationAnswers({
    itemContext: `${foundReport?.title ?? "Found item"} — ${foundReport?.description ?? ""}`,
    qaPairs: storedQuestions.map((q) => ({
      questionId: q.id,
      question: q.question,
      expectedEvidence: q.expected_evidence,
      userAnswer: answerMap.get(q.id) ?? "",
    })),
  });

  const evalMap = new Map(
    evaluation.evaluations.map((e) => [e.questionId, e.result])
  );
  await Promise.all(
    storedQuestions.map((q) =>
      admin
        .from("verification_questions")
        .update({ evaluation_result: evalMap.get(q.id) ?? "partial" })
        .eq("id", q.id)
    )
  );

  if (lostReport) {
    await logClaimAgentEvent({
      reportId: lostReport.id,
      agentName: "Verification Agent",
      executionStatus: "completed",
      toolsUsed: ["gemini_semantic_evaluator"],
      safeSummary: `Evaluated attempt ${nextAttempts}/${MAX_VERIFICATION_ATTEMPTS} with ${Math.round(evaluation.overallConsistencyScore)}% semantic evidence consistency.`,
      startedAt: evalStartedAt,
    });
  }

  // 2. Fraud & Anomaly Detection Agent + Deterministic Server Decision Rules
  const fraudStartedAt = new Date().toISOString();
  const fraud = await evaluateClaimFraudRisk({
    claimantId: claim.claimant_id,
    claimId: claim.id,
    attemptCount: nextAttempts,
    evaluation,
    qaSummary: storedQuestions.map((q) => ({
      question: q.question,
      userAnswer: answerMap.get(q.id) ?? "",
      evaluationResult: evalMap.get(q.id) ?? "partial",
    })),
  });

  const decision = resolveServerClaimDecision({ evaluation, fraud });

  if (lostReport) {
    await logClaimAgentEvent({
      reportId: lostReport.id,
      agentName: "Fraud Detection Agent",
      executionStatus:
        decision.approvalStatus === "flagged" ? "flagged" : "completed",
      toolsUsed: ["behavioral_velocity_check", "gemini_fraud_screening"],
      safeSummary: `Risk level: ${fraud.riskLevel}. Recommended action: ${decision.recommendedAction}.`,
      startedAt: fraudStartedAt,
    });
  }

  // Update ownership claim (try full 0004 columns, fallback cleanly if 0004 not run yet)
  const fullUpdate = {
    approval_status: decision.approvalStatus,
    verification_result: evaluation.safeSummary,
    fraud_risk_indicators: fraud.suspiciousIndicators,
    attempt_count: nextAttempts,
    consistency_score: evaluation.overallConsistencyScore,
    recommended_action: decision.recommendedAction,
    contradictions: evaluation.contradictions,
  };

  const { error: updErr } = await admin
    .from("ownership_claims")
    .update(fullUpdate)
    .eq("id", claim.id);

  if (updErr) {
    await admin
      .from("ownership_claims")
      .update({
        approval_status: decision.approvalStatus,
        verification_result: evaluation.safeSummary,
        fraud_risk_indicators: fraud.suspiciousIndicators,
      })
      .eq("id", claim.id);
  }

  if (match && decision.approvalStatus === "flagged") {
    await admin
      .from("matches")
      .update({ status: "flagged" })
      .eq("id", match.id);
    await admin
      .from("item_reports")
      .update({ case_status: "flagged" })
      .in("id", [match.lost_report_id, match.found_report_id]);
  }

  // Notifications: Notify finder for approval/review & notify claimant on evaluation completion
  if (foundReport && foundReport.owner_id !== claim.claimant_id) {
    await admin.from("notifications").upsert(
      {
        recipient_id: foundReport.owner_id,
        title:
          decision.recommendedAction === "ELIGIBLE_FOR_FINDER_APPROVAL"
            ? "Claim Ready for Your Approval"
            : "Claim Requires Finder Review",
        message: `Claimant completed verification for ${foundReport.case_code} (${Math.round(evaluation.overallConsistencyScore)}% consistency). Review and approve or reject in Verification.`,
        entity_type: "claim",
        entity_id: claim.id,
        dedupe_key: `finder_review:${claim.id}:v${nextAttempts}:${foundReport.owner_id}`,
        is_read: false,
      },
      { onConflict: "recipient_id,dedupe_key", ignoreDuplicates: true }
    );
  }

  if (lostReport) {
    await toolUpdateInvestigationState({
      reportId: lostReport.id,
      toState:
        decision.approvalStatus === "flagged" ||
        decision.approvalStatus === "rejected"
          ? "AWAITING_CLAIM"
          : "AWAITING_FINDER_APPROVAL",
      activeAgent: "Fraud Detection Agent",
      nextAction:
        decision.approvalStatus === "flagged" ||
        decision.approvalStatus === "rejected"
          ? "Claim flagged or rejected — manual review required"
          : "Paused awaiting explicit finder approval",
    }).catch(() => {});

    await admin.from("notifications").upsert(
      {
        recipient_id: claim.claimant_id,
        title:
          decision.approvalStatus === "flagged" ||
          decision.approvalStatus === "rejected"
            ? "Verification Flagged / Rejected"
            : "Verification Submitted — Awaiting Finder Approval",
        message:
          decision.approvalStatus === "flagged" ||
          decision.approvalStatus === "rejected"
            ? `Your verification responses for ${lostReport.case_code} could not be approved: ${evaluation.safeSummary}`
            : `Your responses for ${lostReport.case_code} have been evaluated and sent to the finder for final approval.`,
        entity_type: "claim",
        entity_id: claim.id,
        dedupe_key: `claim_eval:${claim.id}:v${nextAttempts}:${claim.claimant_id}`,
        is_read: false,
      },
      { onConflict: "recipient_id,dedupe_key", ignoreDuplicates: true }
    );
  }

  const updated = await getClaimForUser({
    claimId: claim.id,
    userId: params.userId,
  });

  return { claim: updated ?? undefined, status: 200 };
}

export async function decideClaimByFinder(params: {
  claimId: string;
  userId: string;
  decision: "approve" | "reject";
}): Promise<{ claim?: SafeClaimDetail; error?: string; status: number }> {
  const admin = createAdminClient();
  const { data: claim } = await admin
    .from("ownership_claims")
    .select("*")
    .eq("id", params.claimId)
    .single();

  if (!claim) {
    return { error: "Claim not found.", status: 404 };
  }

  const { data: match } = await admin
    .from("matches")
    .select("id, lost_report_id, found_report_id")
    .eq("id", claim.match_id)
    .single();

  if (!match) {
    return { error: "Linked match not found.", status: 404 };
  }

  const { data: reports } = await admin
    .from("item_reports")
    .select("id, owner_id, case_code, title")
    .in("id", [match.lost_report_id, match.found_report_id]);

  const lostReport = reports?.find((r) => r.id === match.lost_report_id);
  const foundReport = reports?.find((r) => r.id === match.found_report_id);

  if (!foundReport || foundReport.owner_id !== params.userId) {
    return {
      error: "Only the found item reporter may approve or reject this claim.",
      status: 403,
    };
  }

  const startedAt = new Date().toISOString();
  const nextStatus = params.decision === "approve" ? "approved" : "rejected";

  const { error: updErr } = await admin
    .from("ownership_claims")
    .update({
      approval_status: nextStatus,
      finder_decision_at: startedAt,
    })
    .eq("id", claim.id);

  if (updErr) {
    await admin
      .from("ownership_claims")
      .update({ approval_status: nextStatus })
      .eq("id", claim.id);
  }

  if (params.decision === "approve") {
    if (lostReport) {
      await toolUpdateInvestigationState({
        reportId: lostReport.id,
        toState: "OWNERSHIP_APPROVED",
        activeAgent: "Recovery Agent",
        nextAction: "Ownership approved — initializing recovery session",
      }).catch(() => {});

      await toolUpdateInvestigationState({
        reportId: lostReport.id,
        toState: "RECOVERY_PENDING",
        activeAgent: "Recovery Agent",
        nextAction: "Coordinate pickup location and 6-digit handoff code",
      }).catch(() => {});
    }

    await admin
      .from("matches")
      .update({ status: "approved" })
      .eq("id", match.id);

    // Initialize recovery session (handoff_code_generated: false until owner generates one)
    const { error: recErr } = await admin.from("recovery_sessions").upsert(
      {
        claim_id: claim.id,
        recovery_code_hash: "PENDING_OWNER_CODE",
        expires_at: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
        confirmation_status: "pending",
        handoff_code_generated: false,
      },
      { onConflict: "claim_id", ignoreDuplicates: true }
    );

    if (recErr) {
      await admin.from("recovery_sessions").upsert(
        {
          claim_id: claim.id,
          recovery_code_hash: "PENDING_OWNER_CODE",
          expires_at: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
          confirmation_status: "pending",
        },
        { onConflict: "claim_id", ignoreDuplicates: true }
      );
    }

    await admin.from("notifications").upsert(
      [
        {
          recipient_id: claim.claimant_id,
          title: "Claim Approved — Ready for Safe Recovery",
          message: `The finder approved your claim for ${lostReport?.case_code ?? "your item"}. Open Recovery to generate your handoff code.`,
          entity_type: "recovery",
          entity_id: claim.id,
          dedupe_key: `finder_approved:${claim.id}:${claim.claimant_id}`,
          is_read: false,
        },
        {
          recipient_id: foundReport.owner_id,
          title: "Claim Approved — Recovery Active",
          message: `You approved the claim for ${foundReport.case_code}. Once the owner generates a handoff code, enter it in Recovery to confirm return.`,
          entity_type: "recovery",
          entity_id: claim.id,
          dedupe_key: `finder_approved:${claim.id}:${foundReport.owner_id}`,
          is_read: false,
        },
      ],
      { onConflict: "recipient_id,dedupe_key", ignoreDuplicates: true }
    );
  } else {
    await admin
      .from("matches")
      .update({ status: "rejected" })
      .eq("id", match.id);

    await admin.from("notifications").upsert(
      {
        recipient_id: claim.claimant_id,
        title: "Ownership Claim Rejected by Finder",
        message: `The finder rejected your ownership claim for ${lostReport?.case_code ?? "this item"}.`,
        entity_type: "claim",
        entity_id: claim.id,
        dedupe_key: `finder_rejected:${claim.id}:${claim.claimant_id}`,
        is_read: false,
      },
      { onConflict: "recipient_id,dedupe_key", ignoreDuplicates: true }
    );
  }

  if (lostReport) {
    await logClaimAgentEvent({
      reportId: lostReport.id,
      agentName: "Finder Decision",
      executionStatus: "completed",
      toolsUsed: ["manual_finder_authorization"],
      safeSummary: `Finder ${params.decision === "approve" ? "approved" : "rejected"} ownership claim for ${foundReport.case_code}.`,
      startedAt,
    });
  }

  const updated = await getClaimForUser({
    claimId: claim.id,
    userId: params.userId,
  });

  return { claim: updated ?? undefined, status: 200 };
}
