import { z } from "zod";

export const InvestigationWorkflowStateSchema = z.enum([
  "PENDING",
  "ANALYSING_EVIDENCE",
  "SEARCHING_CANDIDATES",
  "COMPARING_EVIDENCE",
  "MONITORING",
  "MATCH_FOUND",
  "ADDITIONAL_EVIDENCE_REQUIRED",
  "AWAITING_CLAIM",
  "VERIFYING_OWNERSHIP",
  "AWAITING_FINDER_APPROVAL",
  "OWNERSHIP_APPROVED",
  "RECOVERY_PENDING",
  "RESOLVED",
  "FAILED",
]);

export type InvestigationWorkflowState = z.infer<
  typeof InvestigationWorkflowStateSchema
>;

export const ALLOWED_TRANSITIONS: Record<
  InvestigationWorkflowState,
  InvestigationWorkflowState[]
> = {
  PENDING: ["ANALYSING_EVIDENCE", "SEARCHING_CANDIDATES", "FAILED"],
  ANALYSING_EVIDENCE: [
    "SEARCHING_CANDIDATES",
    "ADDITIONAL_EVIDENCE_REQUIRED",
    "FAILED",
  ],
  SEARCHING_CANDIDATES: ["COMPARING_EVIDENCE", "MONITORING", "FAILED"],
  COMPARING_EVIDENCE: [
    "MATCH_FOUND",
    "MONITORING",
    "ADDITIONAL_EVIDENCE_REQUIRED",
    "FAILED",
  ],
  MONITORING: [
    "ANALYSING_EVIDENCE",
    "SEARCHING_CANDIDATES",
    "MATCH_FOUND",
    "RESOLVED",
    "FAILED",
  ],
  MATCH_FOUND: ["AWAITING_CLAIM", "VERIFYING_OWNERSHIP", "MONITORING", "FAILED"],
  ADDITIONAL_EVIDENCE_REQUIRED: [
    "ANALYSING_EVIDENCE",
    "SEARCHING_CANDIDATES",
    "VERIFYING_OWNERSHIP",
    "AWAITING_FINDER_APPROVAL",
    "FAILED",
  ],
  AWAITING_CLAIM: [
    "VERIFYING_OWNERSHIP",
    "ADDITIONAL_EVIDENCE_REQUIRED",
    "MONITORING",
    "FAILED",
  ],
  VERIFYING_OWNERSHIP: [
    "AWAITING_FINDER_APPROVAL",
    "ADDITIONAL_EVIDENCE_REQUIRED",
    "AWAITING_CLAIM",
    "FAILED",
  ],
  AWAITING_FINDER_APPROVAL: [
    "OWNERSHIP_APPROVED",
    "AWAITING_CLAIM",
    "MONITORING",
    "FAILED",
  ],
  OWNERSHIP_APPROVED: ["RECOVERY_PENDING", "RESOLVED", "FAILED"],
  RECOVERY_PENDING: ["RESOLVED", "FAILED"],
  RESOLVED: [],
  FAILED: ["ANALYSING_EVIDENCE", "SEARCHING_CANDIDATES", "PENDING"],
};

export function canTransition(
  from: InvestigationWorkflowState,
  to: InvestigationWorkflowState
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidTransition(
  from: InvestigationWorkflowState,
  to: InvestigationWorkflowState
): void {
  if (!canTransition(from, to)) {
    throw new Error(
      `Invalid investigation state transition from ${from} to ${to}.`
    );
  }
}

export function mapWorkflowStateToDbStatus(
  state: InvestigationWorkflowState
): "pending" | "in_progress" | "awaiting_verification" | "completed" | "failed" {
  switch (state) {
    case "PENDING":
      return "pending";
    case "ANALYSING_EVIDENCE":
    case "SEARCHING_CANDIDATES":
    case "COMPARING_EVIDENCE":
      return "in_progress";
    case "MATCH_FOUND":
    case "ADDITIONAL_EVIDENCE_REQUIRED":
    case "AWAITING_CLAIM":
    case "VERIFYING_OWNERSHIP":
    case "AWAITING_FINDER_APPROVAL":
    case "OWNERSHIP_APPROVED":
    case "RECOVERY_PENDING":
      return "awaiting_verification";
    case "MONITORING":
    case "RESOLVED":
      return "completed";
    case "FAILED":
      return "failed";
  }
}

export interface AgentContract {
  name: string;
  responsibilities: string;
  inputSchema: string;
  outputSchema: string;
  authorizedTools: string[];
}

export const AGENT_CONTRACTS: AgentContract[] = [
  {
    name: "Vision Agent",
    responsibilities:
      "Extracts factual visual attributes, colours, markings, damage, and image quality from uploaded photos.",
    inputSchema: "VisionImageInput[] + reportType + optional untrusted userHint",
    outputSchema: "VisionAnalysisSchema",
    authorizedTools: ["record_execution_event", "update_investigation_state"],
  },
  {
    name: "Detective Agent",
    responsibilities:
      "Retrieves compatible opposite-type reports, compares multimodal evidence, scores Haversine/temporal proximity, and creates ranked matches.",
    inputSchema: "DbItemReport + candidate pool + primary images",
    outputSchema: "DetectiveComparisonSchema + MatchComparisonDetails",
    authorizedTools: [
      "retrieve_compatible_reports",
      "compare_evidence",
      "calculate_location_distance",
      "create_potential_match",
      "create_notification",
      "update_investigation_state",
      "record_execution_event",
    ],
  },
  {
    name: "Verification Agent",
    responsibilities:
      "Generates non-leaking ownership questions from protected private evidence and evaluates claimant answers semantically.",
    inputSchema: "Lost/Found metadata + protected private_item_details + claimant answers",
    outputSchema: "VerificationQuestionsOutputSchema / VerificationEvaluationSchema",
    authorizedTools: [
      "request_additional_evidence",
      "create_notification",
      "update_investigation_state",
      "record_execution_event",
    ],
  },
  {
    name: "Fraud Detection Agent",
    responsibilities:
      "Screens claim velocity, historical rejections, contradictions, and suspicious patterns using fairness guardrails.",
    inputSchema: "Claim history + VerificationEvaluation + Q&A summary",
    outputSchema: "FraudAssessmentSchema",
    authorizedTools: [
      "create_notification",
      "update_investigation_state",
      "record_execution_event",
    ],
  },
  {
    name: "Recovery Agent",
    responsibilities:
      "Coordinates approved recovery sessions, pickup details, cryptographic 6-digit pickup codes, both-party confirmation, and atomic resolution.",
    inputSchema: "Approved ownership_claim + user role + pickup details / code",
    outputSchema: "RecoveryCaseSummary + atomic resolution result",
    authorizedTools: [
      "create_notification",
      "update_investigation_state",
      "record_execution_event",
    ],
  },
];
