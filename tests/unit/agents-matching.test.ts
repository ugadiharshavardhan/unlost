import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateHaversineDistanceKm,
  computeHybridMatchScore,
  computeSpatialScore,
  computeTemporalScore,
  resolveSafeAgentDecision,
  shortlistCandidates,
} from "../../utils/matching-math";
import {
  AGENT_CONTRACTS,
  assertValidTransition,
  canTransition,
  mapWorkflowStateToDbStatus,
} from "../../agents/orchestrator/state-machine";
import {
  computePickupCodeDigest,
  generateSixDigitCode,
  MAX_PICKUP_CODE_ATTEMPTS,
  PICKUP_CODE_TTL_MS,
  verifyPickupCodeDigest,
} from "../../agents/recovery.agent";
import { resolveServerClaimDecision } from "../../agents/fraud.agent";
import { GeminiServiceError, buildZodJsonSchema } from "../../services/gemini.service";
import { VisionAnalysisSchema } from "../../types/ai";
import type { DbItemReport } from "../../types/reports";

function makeReport(overrides: Partial<DbItemReport> = {}): DbItemReport {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    case_code: "RC-1001",
    owner_id: "user-a",
    report_type: "LOST",
    title: "Black Wireless Headphones",
    description: "Matte black over-ear headphones lost at library.",
    category: "electronics",
    colour: "Black",
    brand: "Sony",
    distinctive_characteristics: "Minor scuff",
    image_paths: ["user-a/1/a.png"],
    location_name: "Central Library",
    latitude: 12.9716,
    longitude: 77.5946,
    event_timestamp: "2026-12-08T08:00:00.000Z",
    processing_status: "completed",
    case_status: "open",
    created_at: "2026-12-08T08:05:00.000Z",
    updated_at: "2026-12-08T08:05:00.000Z",
    ...overrides,
  };
}

describe("Matching Engine & Deterministic Scoring", () => {
  it("computes accurate Haversine distances and spatial decay scores", () => {
    const sameSpot = calculateHaversineDistanceKm(12.9716, 77.5946, 12.9716, 77.5946);
    assert.equal(sameSpot, 0);

    const nearby = computeSpatialScore(
      makeReport(),
      makeReport({ latitude: 12.972, longitude: 77.595 })
    );
    assert.equal(nearby.available, true);
    assert.ok(nearby.score >= 95);

    const missingCoords = computeSpatialScore(
      makeReport({ latitude: null, longitude: null, location_name: "Library" }),
      makeReport({ location_name: "Central Library" })
    );
    assert.equal(missingCoords.available, false);

    // Distance decay tiers
    const mid = computeSpatialScore(makeReport(), makeReport({ latitude: 13.01, longitude: 77.63 }));
    assert.equal(mid.available, true);
    assert.ok(mid.score < 95 && mid.score > 20);
    const far = computeSpatialScore(makeReport(), makeReport({ latitude: 13.6, longitude: 78.2 }));
    assert.equal(far.available, true);
    assert.ok(far.score <= 20);
  });

  it("detects incompatible timestamps and normalizes missing evidence weights", () => {
    const validTime = computeTemporalScore(
      "2026-12-08T08:00:00.000Z",
      "2026-12-08T09:00:00.000Z"
    );
    assert.equal(validTime.incompatible, false);
    assert.ok(validTime.score >= 95);

    const incompatible = computeTemporalScore(
      "2026-12-08T10:00:00.000Z",
      "2026-12-05T10:00:00.000Z"
    );
    assert.equal(incompatible.incompatible, true);
    assert.ok(incompatible.score <= 20);

    const noPhoto = computeHybridMatchScore({
      visualScore: null,
      semanticScore: 95,
      spatial: { available: true, score: 95, distanceKm: 0.1, reason: "Close" },
      temporal: validTime,
    });
    assert.equal(noPhoto.evidenceCompleteness, 60);
    assert.equal(noPhoto.thresholdTier, "requires_investigation");
  });

  it("enforces safety overrides on contradictions and shortlists max 5 active candidates", () => {
    const validTime = computeTemporalScore(
      "2026-12-08T08:00:00.000Z",
      "2026-12-08T09:00:00.000Z"
    );
    const hybrid = computeHybridMatchScore({
      visualScore: 92,
      semanticScore: 90,
      spatial: { available: true, score: 95, distanceKm: 0.1, reason: "Close" },
      temporal: validTime,
    });
    const safe = resolveSafeAgentDecision({
      comparison: {
        visualSimilarityScore: 92,
        descriptionSimilarityScore: 90,
        colourAndAppearanceComparison: "Match",
        shapeAndStructureComparison: "Match",
        brandAndMarkingsComparison: "Match",
        distinctiveFeaturesComparison: "Match",
        damageComparison: "Match",
        descriptionConsistency: "Consistent",
        supportingEvidence: ["Black over-ear"],
        contradictoryEvidence: [],
        missingInformation: [],
        explanation: "Consistent",
        proposedAction: "NOTIFY_POTENTIAL_MATCH",
      },
      hybrid,
      temporal: validTime,
    });
    assert.equal(safe.finalAction, "NOTIFY_POTENTIAL_MATCH");

    const source = makeReport({ report_type: "LOST" });
    const candidates = [
      makeReport({ id: "c1", report_type: "FOUND", case_status: "cancelled" }),
      makeReport({ id: "c2", report_type: "FOUND", case_status: "recovered" }),
      makeReport({ id: "c3", report_type: "FOUND", case_status: "open" }),
      makeReport({ id: "c4", report_type: "FOUND", case_status: "open" }),
      makeReport({ id: "c5", report_type: "FOUND", case_status: "open" }),
      makeReport({ id: "c6", report_type: "FOUND", case_status: "open" }),
      makeReport({ id: "c7", report_type: "FOUND", case_status: "open" }),
      makeReport({ id: "c8", report_type: "FOUND", case_status: "open" }),
    ];
    const shortlisted = shortlistCandidates(source, candidates, 5);
    assert.equal(shortlisted.length, 5);
    assert.ok(shortlisted.every((r) => r.case_status === "open"));
  });
});

describe("Orchestrator State Machine, Fraud Rules & Recovery Codes", () => {
  beforeEach(() => {
    process.env.RECOVERY_CODE_SECRET = "test-recovery-secret-at-least-32-characters-long";
  });

  it("validates allowed investigation workflow transitions and rejects invalid jumps", () => {
    assert.equal(canTransition("PENDING", "ANALYSING_EVIDENCE"), true);
    assert.equal(canTransition("PENDING", "RESOLVED"), false);
    assert.throws(() => assertValidTransition("PENDING", "RESOLVED"), /Invalid investigation state transition/);
    assert.equal(mapWorkflowStateToDbStatus("MONITORING"), "completed");
    assert.equal(mapWorkflowStateToDbStatus("RESOLVED"), "completed");
    assert.equal(mapWorkflowStateToDbStatus("FAILED"), "failed");
    assert.equal(Object.keys(AGENT_CONTRACTS).length, 5);
  });

  it("enforces mandatory human finder approval and fraud screening rules", () => {
    const eligible = resolveServerClaimDecision({
      evaluation: {
        evaluations: [{ questionId: "q1", result: "pass", safeFeedback: "Matches" }],
        overallConsistencyScore: 95,
        contradictions: [],
        safeSummary: "Consistent answers.",
      },
      fraud: {
        riskLevel: "low",
        suspiciousIndicators: [],
        recommendedAction: "ELIGIBLE_FOR_FINDER_APPROVAL",
        shouldFlag: false,
      },
    });
    assert.equal(eligible.recommendedAction, "ELIGIBLE_FOR_FINDER_APPROVAL");
    assert.equal(eligible.approvalStatus, "verifying");

    const suspicious = resolveServerClaimDecision({
      evaluation: {
        evaluations: [{ questionId: "q1", result: "fail", safeFeedback: "Wrong" }],
        overallConsistencyScore: 15,
        contradictions: ["Wrong colour", "Wrong engraving"],
        safeSummary: "Contradicts evidence.",
      },
      fraud: {
        riskLevel: "high",
        suspiciousIndicators: ["Prompt injection attempt"],
        recommendedAction: "REJECT_OR_FLAG_CLAIM",
        shouldFlag: true,
      },
    });
    assert.equal(suspicious.recommendedAction, "REJECT_OR_FLAG_CLAIM");
    assert.equal(suspicious.approvalStatus, "flagged");
  });

  it("generates cryptographically scoped 6-digit recovery codes without cross-claim reuse", () => {
    const code = generateSixDigitCode();
    assert.match(code, /^\d{6}$/);
    const digest = computePickupCodeDigest(code, "claim-1");
    assert.equal(verifyPickupCodeDigest(code, "claim-1", digest), true);
    assert.equal(verifyPickupCodeDigest(code, "claim-2", digest), false);
    assert.equal(MAX_PICKUP_CODE_ATTEMPTS, 5);
    assert.equal(PICKUP_CODE_TTL_MS, 24 * 60 * 60 * 1000);
  });

  it("builds valid Gemini Zod JSON schema and preserves structured GeminiServiceError codes", () => {
    const jsonSchema = buildZodJsonSchema(VisionAnalysisSchema);
    assert.equal(typeof jsonSchema, "object");
    const err = new GeminiServiceError({
      message: "Rate limit",
      code: "RATE_LIMITED",
      statusCode: 429,
      retryable: true,
    });
    assert.equal(err.statusCode, 429);
    assert.equal(err.retryable, true);
  });
});
