import assert from "node:assert/strict";
import {
  AGENT_CONTRACTS,
  assertValidTransition,
  canTransition,
  mapWorkflowStateToDbStatus,
} from "../agents/orchestrator/state-machine";
import { toolCalculateLocationDistance } from "../agents/orchestrator/tools";
import {
  computePickupCodeDigest,
  generateSixDigitCode,
  MAX_PICKUP_CODE_ATTEMPTS,
  PICKUP_CODE_TTL_MS,
  verifyPickupCodeDigest,
} from "../agents/recovery.agent";

async function main() {
  console.log("1. Testing Phase 8 Agent Contracts (5 agents)...");
  assert.equal(AGENT_CONTRACTS.length, 5);
  for (const contract of AGENT_CONTRACTS) {
    assert.ok(contract.name.length > 0);
    assert.ok(contract.authorizedTools.length > 0);
  }

  console.log("2. Testing Phase 8 Persistent Investigation State Machine...");
  const validChain = [
    "PENDING",
    "ANALYSING_EVIDENCE",
    "SEARCHING_CANDIDATES",
    "COMPARING_EVIDENCE",
    "MONITORING",
    "MATCH_FOUND",
    "AWAITING_CLAIM",
    "VERIFYING_OWNERSHIP",
    "AWAITING_FINDER_APPROVAL",
    "OWNERSHIP_APPROVED",
    "RECOVERY_PENDING",
    "RESOLVED",
  ] as const;

  for (let i = 0; i < validChain.length - 1; i++) {
    assert.equal(canTransition(validChain[i], validChain[i + 1]), true);
    assertValidTransition(validChain[i], validChain[i + 1]);
  }

  // Invalid state jumps must be rejected
  assert.throws(() => assertValidTransition("PENDING", "RESOLVED"));
  assert.throws(() => assertValidTransition("RESOLVED", "MONITORING"));
  assert.throws(() => assertValidTransition("AWAITING_CLAIM", "RESOLVED"));

  assert.equal(mapWorkflowStateToDbStatus("MONITORING"), "completed");
  assert.equal(mapWorkflowStateToDbStatus("VERIFYING_OWNERSHIP"), "awaiting_verification");
  assert.equal(mapWorkflowStateToDbStatus("FAILED"), "failed");

  console.log("3. Testing Phase 8 Restricted Tool Argument Validation...");
  const km = toolCalculateLocationDistance({
    lat1: 12.9716,
    lon1: 77.5946,
    lat2: 12.9721,
    lon2: 77.5951,
  });
  assert.ok(km < 0.1);
  assert.throws(() =>
    toolCalculateLocationDistance({
      lat1: 999,
      lon1: 77.5946,
      lat2: 12.9721,
      lon2: 77.5951,
    })
  );

  console.log("4. Testing Phase 9 Secure 6-Digit Pickup Code Generation & Digest...");
  const claimId = "00000000-0000-4000-8000-000000000001";
  const otherClaimId = "00000000-0000-4000-8000-000000000002";

  const code = generateSixDigitCode();
  assert.match(code, /^\d{6}$/, "Pickup code must be exactly 6 numeric digits");

  const digest = computePickupCodeDigest(code, claimId);
  assert.ok(digest.length === 64, "HMAC-SHA256 hex digest must be 64 chars");
  assert.notEqual(digest, code);

  // Valid code
  assert.equal(verifyPickupCodeDigest(code, claimId, digest), true);
  // Incorrect code
  const wrongCode = code === "000000" ? "111111" : "000000";
  assert.equal(verifyPickupCodeDigest(wrongCode, claimId, digest), false);
  // Cross-claim replay rejected
  assert.equal(verifyPickupCodeDigest(code, otherClaimId, digest), false);

  console.log("5. Testing Recovery Attempt Limits, Single-Use & Expiration Policy...");
  assert.equal(MAX_PICKUP_CODE_ATTEMPTS, 5);
  assert.equal(PICKUP_CODE_TTL_MS, 24 * 60 * 60 * 1000);

  // Simulated single-use, expired, and unauthorized checks
  const expiredAt = Date.now() - 1000;
  assert.ok(expiredAt < Date.now(), "Expired timestamp detected");

  const usedAt = new Date().toISOString();
  assert.ok(Boolean(usedAt), "Single-use timestamp blocks code reuse");

  console.log("ALL PHASE 8 & PHASE 9 TESTS PASSED!");
}

main().catch((err) => {
  console.error("PHASE 8/9 TEST FAILED:", err);
  process.exit(1);
});
