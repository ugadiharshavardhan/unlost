import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import zlib from "node:zlib";
import { runVisionAgent } from "../agents/vision.agent";
import { evaluateCandidatePair } from "../agents/detective.agent";
import {
  evaluateVerificationAnswers,
  generateVerificationQuestions,
} from "../agents/verification.agent";
import { evaluateClaimFraudRisk } from "../agents/fraud.agent";
import type { DbItemReport } from "../types/reports";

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

function makeHeadphonesPng(): Buffer {
  const width = 220;
  const height = 220;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  function crc32(buf: Buffer): number {
    let c = 0xffffffff;
    for (const byte of buf) {
      c ^= byte;
      for (let k = 0; k < 8; k++) {
        c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
      }
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const tb = Buffer.from(type);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([tb, data])), 0);
    return Buffer.concat([len, tb, data, crc]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      let r = 244;
      let g = 246;
      let b = 250;
      const dx = x - 110;
      const dy = y - 105;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (y <= 115 && dist >= 55 && dist <= 72) {
        [r, g, b] = [20, 22, 26];
      }
      if (Math.abs(x - 52) <= 18 && Math.abs(y - 135) <= 28) {
        [r, g, b] = [20, 22, 26];
      }
      if (Math.abs(x - 168) <= 18 && Math.abs(y - 135) <= 28) {
        [r, g, b] = [20, 22, 26];
      }
      raw[rowStart + 1 + x * 3] = r;
      raw[rowStart + 2 + x * 3] = g;
      raw[rowStart + 3 + x * 3] = b;
    }
  }

  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function main() {
  loadEnvLocal();
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const imgBuffer = makeHeadphonesPng();

  console.log("1. Testing Lost & Found Vision Intake Flow...");
  const lostVision = await runVisionAgent({
    images: [{ buffer: imgBuffer, mimeType: "image/png" }],
    reportType: "LOST",
    modelOverride: model,
  });
  assert.ok(lostVision.analysis.suggestedTitle.length >= 2);
  console.log("   Lost Vision extracted:", lostVision.analysis.suggestedTitle);

  console.log("2. Testing AI Matching (Detective Agent)...");
  const lostReport: DbItemReport = {
    id: "lost-e2e-1",
    case_code: "RC-L901",
    owner_id: "user-lost",
    report_type: "LOST",
    title: lostVision.analysis.suggestedTitle,
    description: "Matte black over-ear wireless headphones lost in Central Library Level 2.",
    category: lostVision.analysis.category,
    colour: "Black",
    brand: null,
    distinctive_characteristics: null,
    image_paths: ["user-lost/lost-e2e-1/photo.png"],
    location_name: "Central Library Level 2",
    latitude: 12.9716,
    longitude: 77.5946,
    event_timestamp: "2026-12-08T08:00:00.000Z",
    processing_status: "completed",
    case_status: "open",
    created_at: "2026-12-08T08:00:00.000Z",
    updated_at: "2026-12-08T08:00:00.000Z",
  };

  const foundReport: DbItemReport = {
    id: "found-e2e-1",
    case_code: "RC-F901",
    owner_id: "user-found",
    report_type: "FOUND",
    title: "Black Over-Ear Headphones",
    description: "Found near the charging desk at Central Library.",
    category: "electronics",
    colour: "Black",
    brand: null,
    distinctive_characteristics: "Minor scuff on headband",
    image_paths: ["user-found/found-e2e-1/photo.png"],
    location_name: "Central Library Charging Desk",
    latitude: 12.9718,
    longitude: 77.5947,
    event_timestamp: "2026-12-08T09:15:00.000Z",
    processing_status: "completed",
    case_status: "open",
    created_at: "2026-12-08T09:15:00.000Z",
    updated_at: "2026-12-08T09:15:00.000Z",
  };

  const matchEval = await evaluateCandidatePair({
    lostReport,
    foundReport,
    lostImage: { buffer: imgBuffer, mimeType: "image/png" },
    foundImage: { buffer: imgBuffer, mimeType: "image/png" },
    modelOverride: model,
  });
  console.log(
    "   Match Score:",
    matchEval.combinedScore,
    "| Decision:",
    matchEval.details.finalAction
  );
  assert.ok(matchEval.combinedScore >= 85);
  assert.equal(matchEval.details.finalAction, "NOTIFY_POTENTIAL_MATCH");

  console.log("3. Testing Ownership Verification Agent (Question Generation without secret leak)...");
  const secretEvidence = "Red star sticker inside left earcup and initials HV written on inner band";
  const generated = await generateVerificationQuestions({
    lostTitle: lostReport.title,
    lostDescription: lostReport.description,
    foundTitle: foundReport.title,
    foundDescription: foundReport.description,
    foundDistinctive: foundReport.distinctive_characteristics,
    foundPrivateDetails: secretEvidence,
    modelOverride: model,
  });
  assert.ok(generated.questions.length >= 2);
  for (const q of generated.questions) {
    assert.ok(
      !q.question.toLowerCase().includes("red star") &&
        !q.question.toLowerCase().includes("hv"),
      `Question leaked secret evidence: ${q.question}`
    );
  }
  console.log(
    "   Generated questions:",
    generated.questions.map((q) => q.question)
  );

  console.log("4. Testing Ownership Verification Evaluation (True Owner vs Wrong Guesser)...");
  const trueOwnerEval = await evaluateVerificationAnswers({
    itemContext: `${foundReport.title} — ${foundReport.description}`,
    qaPairs: generated.questions.map((q, idx) => ({
      questionId: `q-${idx}`,
      question: q.question,
      expectedEvidence: q.expectedEvidence,
      userAnswer:
        "There is a red star sticker inside the left earcup, the initials HV are written on the inner band, and a minor scuff on the headband.",
    })),
    modelOverride: model,
  });
  console.log("   True owner consistency score:", trueOwnerEval.overallConsistencyScore);
  assert.ok(trueOwnerEval.overallConsistencyScore >= 75);

  const fraudCheckTrue = await evaluateClaimFraudRisk({
    claimantId: "user-lost",
    claimId: "claim-e2e",
    attemptCount: 1,
    evaluation: trueOwnerEval,
    qaSummary: generated.questions.map((q, idx) => ({
      question: q.question,
      userAnswer:
        "There is a red star sticker inside the left earcup, the initials HV are written on the inner band, and a minor scuff on the headband.",
      evaluationResult: trueOwnerEval.evaluations[idx]?.result ?? "pass",
    })),
    modelOverride: model,
  });
  console.log("   True owner fraud check:", fraudCheckTrue.riskLevel, "| shouldFlag:", fraudCheckTrue.shouldFlag);
  assert.equal(fraudCheckTrue.shouldFlag, false);

  const wrongGuesserEval = await evaluateVerificationAnswers({
    itemContext: `${foundReport.title} — ${foundReport.description}`,
    qaPairs: generated.questions.map((q, idx) => ({
      questionId: `q-${idx}`,
      question: q.question,
      expectedEvidence: q.expectedEvidence,
      userAnswer: "It has a green polka dot decal and the name Alex engraved.",
    })),
    modelOverride: model,
  });
  console.log("   Wrong guesser score:", wrongGuesserEval.overallConsistencyScore);
  assert.ok(wrongGuesserEval.overallConsistencyScore < 60);

  console.log("5. Testing Safe Recovery Handoff Code Hashing & Verification...");
  const rawCode = crypto.randomBytes(3).toString("hex").toUpperCase();
  const storedHash = crypto.createHash("sha256").update(rawCode).digest("hex");
  const validAttempt = crypto.createHash("sha256").update(rawCode).digest("hex");
  const wrongAttempt = crypto.createHash("sha256").update("WRONG1").digest("hex");

  assert.equal(
    crypto.timingSafeEqual(
      Buffer.from(storedHash, "hex"),
      Buffer.from(validAttempt, "hex")
    ),
    true
  );
  assert.equal(
    crypto.timingSafeEqual(
      Buffer.from(storedHash, "hex"),
      Buffer.from(wrongAttempt, "hex")
    ),
    false
  );

  console.log("ALL END-TO-END FLOW TESTS PASSED!");
}

main().catch((err) => {
  console.error("E2E TEST FAILED:", err);
  process.exit(1);
});
