import type { AgentNextAction, DetectiveComparison } from "@/types/ai";
import type { DbItemReport, ItemCategory } from "@/types/reports";

export const MATCH_WEIGHTS = {
  visual: 0.4,
  semantic: 0.3,
  spatial: 0.2,
  temporal: 0.1,
} as const;

export const MATCH_THRESHOLDS = {
  strongMin: 85,
  investigateMin: 65,
  minCompletenessForStrong: 70,
} as const;

export const MAX_CANDIDATES_PER_INVESTIGATION = 5;

const RELATED_CATEGORIES: Record<ItemCategory, ItemCategory[]> = {
  electronics: ["accessories"],
  bags: ["accessories", "clothing", "wallets"],
  wallets: ["bags", "accessories", "documents"],
  keys: ["accessories"],
  documents: ["wallets", "bags"],
  jewellery: ["accessories", "clothing"],
  clothing: ["bags", "accessories"],
  accessories: [
    "electronics",
    "bags",
    "wallets",
    "keys",
    "jewellery",
    "clothing",
  ],
};

const STOP_WORDS = new Set([
  "the",
  "and",
  "with",
  "near",
  "from",
  "that",
  "this",
  "have",
  "been",
  "item",
  "lost",
  "found",
  "left",
  "inside",
  "small",
  "large",
]);

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes the great-circle distance in kilometers using the Haversine formula.
 */
export function calculateHaversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const earthRadiusKm = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((earthRadiusKm * c).toFixed(3));
}

export interface SpatialScoreResult {
  available: boolean;
  score: number;
  distanceKm: number | null;
  reason: string;
}

export function computeSpatialScore(
  reportA: Pick<DbItemReport, "latitude" | "longitude" | "location_name">,
  reportB: Pick<DbItemReport, "latitude" | "longitude" | "location_name">
): SpatialScoreResult {
  if (
    typeof reportA.latitude === "number" &&
    typeof reportA.longitude === "number" &&
    typeof reportB.latitude === "number" &&
    typeof reportB.longitude === "number" &&
    Number.isFinite(reportA.latitude) &&
    Number.isFinite(reportA.longitude) &&
    Number.isFinite(reportB.latitude) &&
    Number.isFinite(reportB.longitude)
  ) {
    const distanceKm = calculateHaversineDistanceKm(
      reportA.latitude,
      reportA.longitude,
      reportB.latitude,
      reportB.longitude
    );

    let score = 10;
    if (distanceKm <= 0.1) score = 100;
    else if (distanceKm <= 0.5) score = 92;
    else if (distanceKm <= 2) score = 80;
    else if (distanceKm <= 5) score = 65;
    else if (distanceKm <= 15) score = 45;
    else if (distanceKm <= 30) score = 25;

    const formatted =
      distanceKm < 1
        ? `${Math.round(distanceKm * 1000)} m`
        : `${distanceKm.toFixed(2)} km`;

    return {
      available: true,
      score,
      distanceKm,
      reason: `Haversine distance is ${formatted} between "${reportA.location_name}" and "${reportB.location_name}".`,
    };
  }

  return {
    available: false,
    score: 0,
    distanceKm: null,
    reason:
      "GPS coordinates missing for one or both reports; spatial weight redistributed across available evidence.",
  };
}

export interface TemporalScoreResult {
  available: boolean;
  score: number;
  incompatible: boolean;
  deltaHours: number | null;
  reason: string;
}

export function computeTemporalScore(
  lostTimestampIso: string,
  foundTimestampIso: string
): TemporalScoreResult {
  const lostMs = Date.parse(lostTimestampIso);
  const foundMs = Date.parse(foundTimestampIso);

  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) {
    return {
      available: false,
      score: 0,
      incompatible: false,
      deltaHours: null,
      reason: "Invalid or missing timestamp on one or both reports.",
    };
  }

  const deltaHours = Number(((foundMs - lostMs) / (1000 * 60 * 60)).toFixed(2));

  // Found > 24 hours before item was lost -> clearly incompatible timeline
  if (deltaHours < -24) {
    return {
      available: true,
      score: 0,
      incompatible: true,
      deltaHours,
      reason: `Incompatible timeline: item was reported found ${Math.abs(deltaHours).toFixed(1)} hours before it was reported lost.`,
    };
  }

  // Found 2h to 24h before lost time -> possible reporting clock uncertainty
  if (deltaHours < -2) {
    return {
      available: true,
      score: 25,
      incompatible: false,
      deltaHours,
      reason: `Timeline uncertainty: found timestamp precedes lost timestamp by ${Math.abs(deltaHours).toFixed(1)} hours (within 24h estimation margin).`,
    };
  }

  const absHours = Math.max(0, deltaHours);
  let score = 20;
  if (absHours <= 2) score = 100;
  else if (absHours <= 12) score = 90;
  else if (absHours <= 24) score = 80;
  else if (absHours <= 72) score = 65;
  else if (absHours <= 168) score = 50;
  else if (absHours <= 720) score = 35;

  return {
    available: true,
    score,
    incompatible: false,
    deltaHours,
    reason:
      deltaHours < 0
        ? `Found within 2h estimation tolerance of lost time (${Math.abs(deltaHours).toFixed(1)}h offset).`
        : `Found ${absHours.toFixed(1)} hours after lost report.`,
  };
}

export interface HybridScoreResult {
  combinedScore: number;
  evidenceCompleteness: number;
  thresholdTier: "strong_potential_match" | "requires_investigation" | "weak_candidate";
  availableDimensions: Array<"visual" | "semantic" | "spatial" | "temporal">;
}

export function computeHybridMatchScore(params: {
  visualScore: number | null;
  semanticScore: number;
  spatial: SpatialScoreResult;
  temporal: TemporalScoreResult;
}): HybridScoreResult {
  const availableDimensions: Array<
    "visual" | "semantic" | "spatial" | "temporal"
  > = [];

  let weightedSum = 0;
  let availableWeight = 0;

  if (params.visualScore !== null && Number.isFinite(params.visualScore)) {
    const clampedVisual = Math.min(100, Math.max(0, params.visualScore));
    weightedSum += clampedVisual * MATCH_WEIGHTS.visual;
    availableWeight += MATCH_WEIGHTS.visual;
    availableDimensions.push("visual");
  }

  const clampedSemantic = Math.min(100, Math.max(0, params.semanticScore));
  weightedSum += clampedSemantic * MATCH_WEIGHTS.semantic;
  availableWeight += MATCH_WEIGHTS.semantic;
  availableDimensions.push("semantic");

  if (params.spatial.available) {
    weightedSum += params.spatial.score * MATCH_WEIGHTS.spatial;
    availableWeight += MATCH_WEIGHTS.spatial;
    availableDimensions.push("spatial");
  }

  if (params.temporal.available) {
    weightedSum += params.temporal.score * MATCH_WEIGHTS.temporal;
    availableWeight += MATCH_WEIGHTS.temporal;
    availableDimensions.push("temporal");
  }

  const combinedScore =
    availableWeight > 0
      ? Number(
          Math.min(100, Math.max(0, weightedSum / availableWeight)).toFixed(2)
        )
      : 0;

  const evidenceCompleteness = Math.round(availableWeight * 100);

  let thresholdTier: HybridScoreResult["thresholdTier"] = "weak_candidate";
  if (
    combinedScore >= MATCH_THRESHOLDS.strongMin &&
    evidenceCompleteness >= MATCH_THRESHOLDS.minCompletenessForStrong &&
    !params.temporal.incompatible
  ) {
    thresholdTier = "strong_potential_match";
  } else if (combinedScore >= MATCH_THRESHOLDS.investigateMin) {
    thresholdTier = "requires_investigation";
  }

  return {
    combinedScore,
    evidenceCompleteness,
    thresholdTier,
    availableDimensions,
  };
}

export function resolveSafeAgentDecision(params: {
  comparison: DetectiveComparison;
  hybrid: HybridScoreResult;
  temporal: TemporalScoreResult;
}): {
  finalAction: AgentNextAction;
  safetyOverrides: string[];
  matchStatus: "pending" | "flagged";
} {
  const safetyOverrides: string[] = [];
  let finalAction: AgentNextAction = params.comparison.proposedAction;

  if (params.temporal.incompatible && finalAction === "NOTIFY_POTENTIAL_MATCH") {
    finalAction = "FLAG_CONTRADICTION";
    safetyOverrides.push(
      "Overrode NOTIFY_POTENTIAL_MATCH to FLAG_CONTRADICTION due to incompatible timestamps."
    );
  }

  if (
    finalAction === "NOTIFY_POTENTIAL_MATCH" &&
    params.hybrid.evidenceCompleteness < MATCH_THRESHOLDS.minCompletenessForStrong
  ) {
    finalAction = "REQUEST_MORE_EVIDENCE";
    safetyOverrides.push(
      `Overrode NOTIFY_POTENTIAL_MATCH to REQUEST_MORE_EVIDENCE because evidence completeness (${params.hybrid.evidenceCompleteness}%) is below ${MATCH_THRESHOLDS.minCompletenessForStrong}%.`
    );
  }

  if (
    finalAction === "NOTIFY_POTENTIAL_MATCH" &&
    params.hybrid.combinedScore < MATCH_THRESHOLDS.strongMin
  ) {
    finalAction =
      params.hybrid.combinedScore >= MATCH_THRESHOLDS.investigateMin
        ? "REQUEST_MORE_EVIDENCE"
        : "CONTINUE_MONITORING";
    safetyOverrides.push(
      `Overrode NOTIFY_POTENTIAL_MATCH to ${finalAction} because combined score (${params.hybrid.combinedScore}) is below strong threshold (${MATCH_THRESHOLDS.strongMin}).`
    );
  }

  if (
    finalAction === "REQUEST_MORE_EVIDENCE" &&
    params.hybrid.combinedScore < 40 &&
    params.comparison.contradictoryEvidence.length >= 2
  ) {
    finalAction = "FLAG_CONTRADICTION";
    safetyOverrides.push(
      "Escalated to FLAG_CONTRADICTION due to low combined score and multiple contradictory findings."
    );
  }

  const matchStatus: "pending" | "flagged" =
    finalAction === "FLAG_CONTRADICTION" ? "flagged" : "pending";

  return {
    finalAction,
    safetyOverrides,
    matchStatus,
  };
}

function tokenizeText(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

function extractReportTokens(report: DbItemReport): Set<string> {
  const extractedStr = report.extracted_attributes
    ? JSON.stringify(report.extracted_attributes)
    : "";
  return tokenizeText(
    [
      report.title,
      report.description,
      report.brand ?? "",
      report.colour ?? "",
      report.distinctive_characteristics ?? "",
      extractedStr,
    ].join(" ")
  );
}

/**
 * Deterministic candidate shortlisting before invoking expensive Gemini comparisons.
 */
export function shortlistCandidates(
  source: DbItemReport,
  pool: DbItemReport[],
  maxCandidates = MAX_CANDIDATES_PER_INVESTIGATION
): DbItemReport[] {
  const sourceTokens = extractReportTokens(source);

  const scored: Array<{ candidate: DbItemReport; score: number }> = [];

  for (const candidate of pool) {
    if (candidate.id === source.id) continue;
    if (candidate.report_type === source.report_type) continue;
    if (
      candidate.case_status === "cancelled" ||
      candidate.case_status === "recovered" ||
      candidate.case_status === "closed"
    ) {
      continue;
    }

    const exactCategory = candidate.category === source.category;
    const relatedCategory = RELATED_CATEGORIES[source.category]?.includes(
      candidate.category
    );

    const candidateTokens = extractReportTokens(candidate);
    let overlapCount = 0;
    for (const token of sourceTokens) {
      if (candidateTokens.has(token)) overlapCount++;
    }

    const sameBrand =
      Boolean(source.brand && candidate.brand) &&
      source.brand!.trim().toLowerCase() ===
        candidate.brand!.trim().toLowerCase();

    const sameColour =
      Boolean(source.colour && candidate.colour) &&
      source.colour!.trim().toLowerCase() ===
        candidate.colour!.trim().toLowerCase();

    // Exclude completely unrelated categories unless strong descriptive/brand overlap exists
    if (!exactCategory && !relatedCategory && overlapCount < 2 && !sameBrand) {
      continue;
    }

    const spatial = computeSpatialScore(source, candidate);
    if (
      spatial.available &&
      spatial.distanceKm !== null &&
      spatial.distanceKm > 150 &&
      !sameBrand
    ) {
      continue;
    }

    let rank = 0;
    if (exactCategory) rank += 35;
    else if (relatedCategory) rank += 15;
    if (sameBrand) rank += 25;
    if (sameColour) rank += 15;
    rank += Math.min(32, overlapCount * 8);
    if (spatial.available) rank += Math.round(spatial.score * 0.2);

    const lostTs =
      source.report_type === "LOST"
        ? source.event_timestamp
        : candidate.event_timestamp;
    const foundTs =
      source.report_type === "FOUND"
        ? source.event_timestamp
        : candidate.event_timestamp;
    const temporal = computeTemporalScore(lostTs, foundTs);
    if (temporal.available && !temporal.incompatible) {
      rank += Math.round(temporal.score * 0.15);
    }

    scored.push({ candidate, score: rank });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxCandidates).map((entry) => entry.candidate);
}
