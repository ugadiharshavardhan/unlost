import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { runVisionAgent } from "../agents/vision.agent";
import { evaluateCandidatePair } from "../agents/detective.agent";
import { GeminiServiceError } from "../services/gemini.service";
import {
  calculateHaversineDistanceKm,
  computeHybridMatchScore,
  computeSpatialScore,
  computeTemporalScore,
  resolveSafeAgentDecision,
  shortlistCandidates,
} from "../utils/matching-math";
import type { DbItemReport } from "../types/reports";

/**
 * Generates a valid PNG buffer drawing a geometric item silhouette on a neutral background
 * so we can test real Gemini multimodal vision & comparison without external assets.
 */
function generateSyntheticItemPng(
  kind: "black_headphones" | "blue_bottle" | "red_headphones"
): Buffer {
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
      // Light neutral background
      let r = 242;
      let g = 244;
      let b = 248;

      if (kind === "black_headphones" || kind === "red_headphones") {
        const primary =
          kind === "black_headphones" ? [24, 24, 28] : [200, 35, 45];
        const dx = x - 110;
        const dy = y - 105;
        const dist = Math.sqrt(dx * dx + dy * dy);
        // Headband arc
        if (y <= 115 && dist >= 55 && dist <= 72) {
          [r, g, b] = primary;
        }
        // Left earcup
        if (
          Math.abs(x - 52) <= 18 &&
          Math.abs(y - 135) <= 28
        ) {
          [r, g, b] = primary;
        }
        // Right earcup
        if (
          Math.abs(x - 168) <= 18 &&
          Math.abs(y - 135) <= 28
        ) {
          [r, g, b] = primary;
        }
        // White scratch mark on black headphones right earcup
        if (
          kind === "black_headphones" &&
          x >= 162 &&
          x <= 176 &&
          Math.abs(y - 130 - (x - 162) * 0.5) < 1.5
        ) {
          [r, g, b] = [235, 235, 235];
        }
      } else if (kind === "blue_bottle") {
        // Cylindrical bottle body
        if (x >= 82 && x <= 138 && y >= 62 && y <= 188) {
          [r, g, b] = [30, 95, 210];
        }
        // Silver cap
        if (x >= 94 && x <= 126 && y >= 38 && y <= 62) {
          [r, g, b] = [180, 188, 198];
        }
        // White mountain triangle decal on bottle front
        if (
          y >= 115 &&
          y <= 145 &&
          Math.abs(x - 110) <= (y - 115) * 0.65
        ) {
          [r, g, b] = [248, 250, 252];
        }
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

function makeReport(overrides: Partial<DbItemReport>): DbItemReport {
  return {
    id: overrides.id ?? "rep-default",
    case_code: overrides.case_code ?? "RC-TEST01",
    owner_id: overrides.owner_id ?? "user-1",
    report_type: overrides.report_type ?? "LOST",
    title: overrides.title ?? "Black Wireless Over-Ear Headphones",
    description:
      overrides.description ??
      "Matte black wireless headphones with a diagonal scratch on the right earcup.",
    category: overrides.category ?? "electronics",
    colour: overrides.colour ?? "Black",
    brand: overrides.brand ?? null,
    distinctive_characteristics:
      overrides.distinctive_characteristics ??
      "Diagonal white scratch on right earcup",
    image_paths: overrides.image_paths ?? ["user-1/rep/photo.png"],
    location_name: overrides.location_name ?? "Central Library Level 2",
    latitude: overrides.latitude !== undefined ? overrides.latitude : 12.9716,
    longitude:
      overrides.longitude !== undefined ? overrides.longitude : 77.5946,
    event_timestamp:
      overrides.event_timestamp ?? "2026-12-08T08:00:00.000Z",
    processing_status: overrides.processing_status ?? "completed",
    case_status: overrides.case_status ?? "open",
    created_at: "2026-12-08T08:00:00.000Z",
    updated_at: "2026-12-08T08:00:00.000Z",
    ...overrides,
  };
}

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

async function runDeterministicUnitTests() {
  console.log("1. Testing Haversine distance & spatial scoring...");
  const distKm = calculateHaversineDistanceKm(12.9716, 77.5946, 12.9721, 77.5951);
  assert.ok(distKm < 0.1, `Expected < 0.1 km, got ${distKm}`);

  const closeSpatial = computeSpatialScore(
    makeReport({ latitude: 12.9716, longitude: 77.5946 }),
    makeReport({ latitude: 12.9721, longitude: 77.5951 })
  );
  assert.equal(closeSpatial.available, true);
  assert.equal(closeSpatial.score, 100);

  const missingSpatial = computeSpatialScore(
    makeReport({ latitude: null, longitude: null }),
    makeReport({ latitude: 12.9721, longitude: 77.5951 })
  );
  assert.equal(missingSpatial.available, false);

  console.log("2. Testing temporal compatibility & incompatible timestamps...");
  const validTemporal = computeTemporalScore(
    "2026-12-08T08:00:00.000Z",
    "2026-12-08T09:15:00.000Z"
  );
  assert.equal(validTemporal.incompatible, false);
  assert.equal(validTemporal.score, 100);

  const incompatibleTemporal = computeTemporalScore(
    "2026-12-08T10:00:00.000Z",
    "2026-12-06T08:00:00.000Z" // found 50 hours BEFORE lost!
  );
  assert.equal(incompatibleTemporal.incompatible, true);
  assert.equal(incompatibleTemporal.score, 0);

  console.log("3. Testing hybrid weight normalization & completeness guardrails...");
  // Missing photograph -> visualScore null -> weights normalize over 60% (0.3+0.2+0.1)
  const missingPhotoHybrid = computeHybridMatchScore({
    visualScore: null,
    semanticScore: 95,
    spatial: closeSpatial,
    temporal: validTemporal,
  });
  assert.equal(missingPhotoHybrid.evidenceCompleteness, 60);
  assert.notEqual(
    missingPhotoHybrid.thresholdTier,
    "strong_potential_match",
    "Insufficient completeness (60%) must NOT produce strong_potential_match"
  );

  // Missing location only -> completeness 80% -> strong_potential_match allowed when scores high
  const missingLocationHybrid = computeHybridMatchScore({
    visualScore: 92,
    semanticScore: 90,
    spatial: missingSpatial,
    temporal: validTemporal,
  });
  assert.equal(missingLocationHybrid.evidenceCompleteness, 80);
  assert.equal(missingLocationHybrid.thresholdTier, "strong_potential_match");

  console.log("4. Testing Detective safety decision overrides...");
  const safetyOverrideResult = resolveSafeAgentDecision({
    comparison: {
      visualSimilarityScore: 90,
      descriptionSimilarityScore: 90,
      colourAndAppearanceComparison: "Matches",
      shapeAndStructureComparison: "Matches",
      brandAndMarkingsComparison: "Matches",
      distinctiveFeaturesComparison: "Matches",
      damageComparison: "Matches",
      descriptionConsistency: "Consistent",
      supportingEvidence: ["Both black headphones"],
      contradictoryEvidence: [],
      missingInformation: [],
      explanation: "Looks visually similar",
      proposedAction: "NOTIFY_POTENTIAL_MATCH",
    },
    hybrid: computeHybridMatchScore({
      visualScore: 90,
      semanticScore: 90,
      spatial: closeSpatial,
      temporal: incompatibleTemporal,
    }),
    temporal: incompatibleTemporal,
  });
  assert.equal(safetyOverrideResult.finalAction, "FLAG_CONTRADICTION");
  assert.equal(safetyOverrideResult.matchStatus, "flagged");

  console.log("5. Testing no compatible candidates & cancelled/recovered exclusion...");
  const lostHeadphones = makeReport({
    id: "lost-1",
    report_type: "LOST",
    category: "electronics",
    title: "Sony Wireless Headphones",
    description: "Matte black over-ear headphones",
  });
  const incompatiblePool: DbItemReport[] = [
    makeReport({
      id: "found-ring",
      report_type: "FOUND",
      category: "jewellery",
      title: "Gold Wedding Band Ring",
      description: "Plain 18k gold band found in restroom",
      colour: "Gold",
      distinctive_characteristics: null,
    }),
    makeReport({
      id: "found-cancelled",
      report_type: "FOUND",
      category: "electronics",
      case_status: "cancelled",
      title: "Black Headphones",
    }),
    makeReport({
      id: "found-recovered",
      report_type: "FOUND",
      category: "electronics",
      case_status: "recovered",
      title: "Black Headphones",
    }),
  ];
  const shortlisted = shortlistCandidates(lostHeadphones, incompatiblePool, 5);
  assert.equal(shortlisted.length, 0, "Expected 0 compatible candidates");
  console.log("   All deterministic unit tests passed!");
}

async function runVisionAndDetectiveLiveTests() {
  loadEnvLocal();
  const savedKey = process.env.GEMINI_API_KEY;
  const savedModel = process.env.GEMINI_MODEL;

  console.log("6. Testing Vision Agent error handling (missing credentials)...");
  process.env.GEMINI_API_KEY = "";
  process.env.GEMINI_MODEL = "gemini-3.5-flash";
  await assert.rejects(
    () =>
      runVisionAgent({
        images: [
          {
            buffer: generateSyntheticItemPng("black_headphones"),
            mimeType: "image/png",
          },
        ],
        modelOverride: "gemini-3.5-flash",
      }),
    (err: unknown) =>
      err instanceof GeminiServiceError && err.code === "MISSING_CREDENTIALS"
  );
  process.env.GEMINI_API_KEY = savedKey;

  console.log("7. Testing Vision Agent error handling (invalid MIME / corrupt bytes)...");
  await assert.rejects(
    () =>
      runVisionAgent({
        images: [{ buffer: Buffer.from("not-an-image"), mimeType: "image/gif" }],
        modelOverride: "gemini-3.5-flash",
      }),
    (err: unknown) =>
      err instanceof GeminiServiceError && err.code === "INVALID_INPUT"
  );

  await assert.rejects(
    () =>
      runVisionAgent({
        images: [{ buffer: Buffer.from("corrupt-bytes"), mimeType: "image/png" }],
        modelOverride: "gemini-3.5-flash",
      }),
    (err: unknown) => err instanceof GeminiServiceError
  );

  console.log("8. Testing Vision Agent error handling (unavailable model 404)...");
  await assert.rejects(
    () =>
      runVisionAgent({
        images: [
          {
            buffer: generateSyntheticItemPng("black_headphones"),
            mimeType: "image/png",
          },
        ],
        modelOverride: "non-existent-gemini-model-999",
      }),
    (err: unknown) =>
      err instanceof GeminiServiceError && err.code === "MODEL_UNAVAILABLE"
  );

  if (!savedKey) {
    console.log("   GEMINI_API_KEY not set — skipping live Gemini API calls.");
    return;
  }

  // Use verified working model for live integration test
  const liveModel = "gemini-3.5-flash-lite";
  process.env.GEMINI_MODEL = liveModel;

  const headphonesImg = generateSyntheticItemPng("black_headphones");
  const bottleImg = generateSyntheticItemPng("blue_bottle");
  const redHeadphonesImg = generateSyntheticItemPng("red_headphones");

  console.log("9. Testing live Gemini Vision Agent with Item 1 (Black Headphones)...");
  const vision1 = await runVisionAgent({
    images: [{ buffer: headphonesImg, mimeType: "image/png" }],
    reportType: "LOST",
    modelOverride: liveModel,
  });
  console.log("   Vision 1 output:", {
    title: vision1.analysis.suggestedTitle,
    category: vision1.analysis.category,
    colour: vision1.analysis.primaryColour,
    quality: vision1.analysis.imageQualityAssessment,
  });
  assert.ok(vision1.analysis.suggestedTitle.length >= 2);

  console.log("10. Testing live Gemini Vision Agent with Item 2 (Blue Bottle)...");
  const vision2 = await runVisionAgent({
    images: [{ buffer: bottleImg, mimeType: "image/png" }],
    reportType: "FOUND",
    modelOverride: liveModel,
  });
  console.log("   Vision 2 output:", {
    title: vision2.analysis.suggestedTitle,
    category: vision2.analysis.category,
    colour: vision2.analysis.primaryColour,
    quality: vision2.analysis.imageQualityAssessment,
  });
  assert.ok(vision2.analysis.suggestedTitle.length >= 2);

  console.log("11. Testing live Detective Agent: Correct Lost & Found pair...");
  const lostPair = makeReport({
    id: "lost-hp",
    case_code: "RC-L100",
    report_type: "LOST",
    title: "Black Over-Ear Wireless Headphones",
    description: "Matte black over-ear headphones with white diagonal mark on right earcup.",
    colour: "Black",
    location_name: "Central Library Level 2",
    latitude: 12.9716,
    longitude: 77.5946,
    event_timestamp: "2026-12-08T08:00:00.000Z",
  });
  const foundMatch = makeReport({
    id: "found-hp",
    case_code: "RC-F100",
    owner_id: "user-2",
    report_type: "FOUND",
    title: "Black Over-Ear Headset",
    description: "Found near library entrance; black earcups with light scratch on one cup.",
    colour: "Black",
    location_name: "Central Library Main Lobby",
    latitude: 12.972,
    longitude: 77.5949,
    event_timestamp: "2026-12-08T09:00:00.000Z",
  });
  const evalCorrect = await evaluateCandidatePair({
    lostReport: lostPair,
    foundReport: foundMatch,
    lostImage: { buffer: headphonesImg, mimeType: "image/png" },
    foundImage: { buffer: headphonesImg, mimeType: "image/png" },
    modelOverride: liveModel,
  });
  console.log("   Correct pair combinedScore:", evalCorrect.combinedScore, "| action:", evalCorrect.details.finalAction);
  assert.ok(
    evalCorrect.combinedScore >= 75,
    `Expected strong/investigate score for matching pair, got ${evalCorrect.combinedScore}`
  );

  console.log("12. Testing live Detective Agent: Similar-looking but different item (Red vs Black Headphones)...");
  const foundRed = makeReport({
    id: "found-red-hp",
    case_code: "RC-F200",
    owner_id: "user-3",
    report_type: "FOUND",
    title: "Red Over-Ear Headphones",
    description: "Bright red over-ear headphones in clean condition.",
    colour: "Red",
    location_name: "Central Library Main Lobby",
    latitude: 12.972,
    longitude: 77.5949,
    event_timestamp: "2026-12-08T09:00:00.000Z",
  });
  const evalDifferent = await evaluateCandidatePair({
    lostReport: lostPair,
    foundReport: foundRed,
    lostImage: { buffer: headphonesImg, mimeType: "image/png" },
    foundImage: { buffer: redHeadphonesImg, mimeType: "image/png" },
    modelOverride: liveModel,
  });
  console.log("   Different colour pair combinedScore:", evalDifferent.combinedScore, "| contradictions:", evalDifferent.contradictions);
  assert.ok(
    evalDifferent.combinedScore < evalCorrect.combinedScore,
    "Different-colour pair should score lower than matching pair"
  );

  console.log("13. Testing live Detective Agent: Missing photograph scenario...");
  const evalNoPhoto = await evaluateCandidatePair({
    lostReport: makeReport({ ...lostPair, image_paths: [] }),
    foundReport: foundMatch,
    lostImage: null,
    foundImage: { buffer: headphonesImg, mimeType: "image/png" },
    modelOverride: liveModel,
  });
  console.log("   Missing photo completeness:", evalNoPhoto.evidenceCompleteness, "| action:", evalNoPhoto.details.finalAction);
  assert.equal(evalNoPhoto.evidenceCompleteness, 60);
  assert.notEqual(evalNoPhoto.details.finalAction, "NOTIFY_POTENTIAL_MATCH");

  process.env.GEMINI_MODEL = savedModel;
}

async function main() {
  await runDeterministicUnitTests();
  await runVisionAndDetectiveLiveTests();
  console.log("ALL PHASE 5 & PHASE 6 TESTS PASSED!");
}

main().catch((err) => {
  console.error("TEST SUITE FAILED:", err);
  process.exit(1);
});
