import assert from "node:assert/strict";
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  evaluateVerificationAnswers,
  generateVerificationQuestions,
} from "../agents/verification.agent";
import {
  evaluateClaimFraudRisk,
  resolveServerClaimDecision,
} from "../agents/fraud.agent";
import { checkRateLimit } from "../utils/rate-limit";

function loadEnvLocal() {
  if (!fs.existsSync(".env.local")) return;
  const lines = fs.readFileSync(".env.local", "utf8").split(/\r?\n/);
  for (const line of lines) {
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx > 0) {
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim();
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

async function main() {
  loadEnvLocal();
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

  console.log("1. Testing insufficient private evidence guard...");
  const insufficient = await generateVerificationQuestions({
    lostTitle: "Black Backpack",
    lostDescription: "Lost near campus bus stop",
    foundTitle: "Black Backpack",
    foundDescription: "Found near bus stop",
    foundPrivateDetails: "",
    modelOverride: model,
  });
  assert.equal(insufficient.insufficientEvidence, true);
  assert.equal(insufficient.questions.length, 0);

  console.log("2. Testing question generation from private evidence (no secret leaks)...");
  const secretEvidence =
    "Small red origami crane keychain inside front zip pocket, handwritten name 'Priya Nair' on inside care tag, and cracked plastic buckle on left strap.";
  const gen = await generateVerificationQuestions({
    lostTitle: "Navy Canvas Backpack",
    lostDescription: "Left on train platform 3.",
    foundTitle: "Dark Blue Backpack",
    foundDescription: "Found on bench at platform 3.",
    foundDistinctive: "Frayed handle grip",
    foundPrivateDetails: secretEvidence,
    modelOverride: model,
  });
  assert.ok(gen.questions.length >= 2 && gen.questions.length <= 4);
  for (const q of gen.questions) {
    const lower = q.question.toLowerCase();
    assert.ok(
      !lower.includes("origami") &&
        !lower.includes("priya") &&
        !lower.includes("cracked plastic buckle"),
      `Question leaked expected evidence: ${q.question}`
    );
  }
  console.log(
    "   Generated questions:",
    gen.questions.map((q) => q.question)
  );

  console.log("3. Testing CORRECT claimant (semantic paraphrasing, awaiting finder approval)...");
  const correctEval = await evaluateVerificationAnswers({
    itemContext: "Dark Blue Backpack found at platform 3",
    qaPairs: gen.questions.map((q, idx) => ({
      questionId: `q-${idx}`,
      question: q.question,
      expectedEvidence: q.expectedEvidence,
      // Semantic phrasing (not exact string match)
      userAnswer:
        "I keep a tiny crimson paper-folded crane charm inside the front zippered pouch, my name Priya Nair is written on the interior tag, and the plastic clip on the left shoulder strap is fractured.",
    })),
    modelOverride: model,
  });
  const correctFraud = await evaluateClaimFraudRisk({
    claimantId: "claimant-correct",
    claimId: "claim-correct",
    attemptCount: 1,
    evaluation: correctEval,
    qaSummary: gen.questions.map((q, idx) => ({
      question: q.question,
      userAnswer:
        "Crimson paper crane charm in front zip pouch, name Priya Nair on interior tag, left strap plastic clip fractured.",
      evaluationResult: correctEval.evaluations[idx]?.result ?? "pass",
    })),
    modelOverride: model,
  });
  const correctDecision = resolveServerClaimDecision({
    evaluation: correctEval,
    fraud: correctFraud,
  });
  console.log(
    "   Correct claimant:",
    "consistency =",
    correctEval.overallConsistencyScore,
    "| decision =",
    correctDecision.recommendedAction,
    "| status =",
    correctDecision.approvalStatus
  );
  assert.ok(correctEval.overallConsistencyScore >= 75);
  assert.equal(
    correctDecision.recommendedAction,
    "ELIGIBLE_FOR_FINDER_APPROVAL"
  );
  // Must NEVER auto-approve without finder approval
  assert.equal(correctDecision.approvalStatus, "verifying");

  console.log("4. Testing INCORRECT claimant (contradictions & rejection/flag)...");
  const wrongEval = await evaluateVerificationAnswers({
    itemContext: "Dark Blue Backpack found at platform 3",
    qaPairs: gen.questions.map((q, idx) => ({
      questionId: `q-${idx}`,
      question: q.question,
      expectedEvidence: q.expectedEvidence,
      userAnswer:
        "There is a metal Apple AirTag inside, the initials JD are embroidered on the front, and all buckles are brand new.",
    })),
    modelOverride: model,
  });
  const wrongFraud = await evaluateClaimFraudRisk({
    claimantId: "claimant-wrong",
    claimId: "claim-wrong",
    attemptCount: 1,
    evaluation: wrongEval,
    qaSummary: gen.questions.map((q, idx) => ({
      question: q.question,
      userAnswer: "Apple AirTag, JD initials, brand new buckles",
      evaluationResult: wrongEval.evaluations[idx]?.result ?? "fail",
    })),
    modelOverride: model,
  });
  const wrongDecision = resolveServerClaimDecision({
    evaluation: wrongEval,
    fraud: wrongFraud,
  });
  console.log(
    "   Incorrect claimant:",
    "consistency =",
    wrongEval.overallConsistencyScore,
    "| decision =",
    wrongDecision.recommendedAction,
    "| status =",
    wrongDecision.approvalStatus
  );
  assert.equal(wrongDecision.recommendedAction, "REJECT_OR_FLAG_CLAIM");
  assert.ok(
    wrongDecision.approvalStatus === "rejected" ||
      wrongDecision.approvalStatus === "flagged"
  );
  // Ensure safeSummary does not leak secret keywords
  assert.ok(
    !wrongEval.safeSummary.toLowerCase().includes("origami") &&
      !wrongEval.safeSummary.toLowerCase().includes("priya nair")
  );

  console.log("5. Testing AMBIGUOUS claimant (partial/uncertain -> manual review, not fraud)...");
  const ambiguousEval = await evaluateVerificationAnswers({
    itemContext: "Dark Blue Backpack found at platform 3",
    qaPairs: gen.questions.map((q, idx) => ({
      questionId: `q-${idx}`,
      question: q.question,
      expectedEvidence: q.expectedEvidence,
      userAnswer:
        idx === 0
          ? "My name Priya is written inside the care tag."
          : idx === 1
            ? "I think there was a small paper item in the pocket, though I forgot the exact shape."
            : "I am not completely sure about the buckle.",
    })),
    modelOverride: model,
  });
  const ambiguousFraud = await evaluateClaimFraudRisk({
    claimantId: "claimant-ambiguous",
    claimId: "claim-ambiguous",
    attemptCount: 1,
    evaluation: ambiguousEval,
    qaSummary: gen.questions.map((q, idx) => ({
      question: q.question,
      userAnswer:
        idx === 0
          ? "Small red charm in front pocket, name Priya inside"
          : "Not completely sure",
      evaluationResult: ambiguousEval.evaluations[idx]?.result ?? "partial",
    })),
    modelOverride: model,
  });
  const ambiguousDecision = resolveServerClaimDecision({
    evaluation: ambiguousEval,
    fraud: ambiguousFraud,
  });
  console.log(
    "   Ambiguous claimant:",
    "consistency =",
    ambiguousEval.overallConsistencyScore,
    "| decision =",
    ambiguousDecision.recommendedAction,
    "| shouldFlag =",
    ambiguousFraud.shouldFlag
  );
  assert.equal(ambiguousFraud.shouldFlag, false);

  console.log("6. Testing rate limiter enforcement...");
  for (let i = 0; i < 3; i++) {
    assert.equal(
      checkRateLimit({ key: "test-rl", limit: 3, windowMs: 60_000 }).allowed,
      true
    );
  }
  assert.equal(
    checkRateLimit({ key: "test-rl", limit: 3, windowMs: 60_000 }).allowed,
    false
  );

  console.log("7. Testing unauthorized browser-side access to private tables (RLS)...");
  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    const anonClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );
    const [privRes, vqRes, recRes] = await Promise.all([
      anonClient.from("private_item_details").select("*").limit(1),
      anonClient.from("verification_questions").select("*").limit(1),
      anonClient.from("recovery_sessions").select("*").limit(1),
    ]);
    assert.equal(privRes.data?.length ?? 0, 0);
    assert.equal(vqRes.data?.length ?? 0, 0);
    assert.equal(recRes.data?.length ?? 0, 0);
    console.log("   Anon RLS check: 0 rows exposed across all 3 protected tables.");
  }

  console.log("ALL PHASE 7 TESTS PASSED!");
}

main().catch((err) => {
  console.error("PHASE 7 TEST FAILED:", err);
  process.exit(1);
});
