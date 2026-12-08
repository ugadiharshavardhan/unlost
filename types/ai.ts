import { z } from "zod";
import { ITEM_CATEGORIES } from "@/types/reports";

export const VisionAnalysisSchema = z.object({
  suggestedTitle: z
    .string()
    .min(2)
    .max(160)
    .describe("Concise, factual item title based only on observed evidence."),
  category: z.enum(ITEM_CATEGORIES),
  primaryColour: z
    .string()
    .min(1)
    .max(60)
    .describe('Observed primary colour, or "unknown" if uncertain.'),
  secondaryColours: z
    .array(z.string().max(40))
    .describe("Other clearly observed colours, empty array if none."),
  brand: z
    .string()
    .max(80)
    .nullable()
    .describe("Brand name only if clearly visible/readable; otherwise null."),
  model: z
    .string()
    .max(80)
    .nullable()
    .describe("Specific model only if clearly identifiable; otherwise null."),
  material: z
    .string()
    .max(80)
    .nullable()
    .describe("Material (e.g., leather, aluminium, nylon) if reasonably identifiable; otherwise null."),
  shapeAndStructure: z
    .string()
    .max(300)
    .describe("Observed form factor, geometry, closures, straps, or casing."),
  visibleTextOrMarkings: z
    .string()
    .max(300)
    .nullable()
    .describe("Any readable text, logos, decals, or engravings; null if none."),
  distinctiveFeatures: z
    .array(z.string().max(160))
    .describe("Notable distinguishing visual traits observed."),
  visibleDamage: z
    .string()
    .max(300)
    .nullable()
    .describe("Observed scratches, dents, tears, or wear; null if none visible."),
  suggestedDescription: z
    .string()
    .min(10)
    .max(1200)
    .describe("Factual, searchable description summarizing observed item attributes."),
  imageQualityAssessment: z.enum(["clear", "moderate", "poor", "unusable"]),
  imageQualityNotes: z
    .string()
    .max(300)
    .describe("Brief note on lighting, blur, framing, or occlusion."),
  missingOrUncertainInfo: z
    .array(z.string().max(160))
    .describe("Important attributes that cannot be verified from the images."),
});

export type VisionAnalysis = z.infer<typeof VisionAnalysisSchema>;

export const AgentNextActionSchema = z.enum([
  "NOTIFY_POTENTIAL_MATCH",
  "REQUEST_MORE_EVIDENCE",
  "CONTINUE_MONITORING",
  "FLAG_CONTRADICTION",
]);

export type AgentNextAction = z.infer<typeof AgentNextActionSchema>;

export const DetectiveComparisonSchema = z.object({
  visualSimilarityScore: z
    .number()
    .min(0)
    .max(100)
    .nullable()
    .describe("Heuristic 0-100 visual similarity score, or null if either image is missing."),
  descriptionSimilarityScore: z
    .number()
    .min(0)
    .max(100)
    .describe("Heuristic 0-100 semantic and attribute similarity score."),
  colourAndAppearanceComparison: z.string().max(400),
  shapeAndStructureComparison: z.string().max(400),
  brandAndMarkingsComparison: z.string().max(400),
  distinctiveFeaturesComparison: z.string().max(400),
  damageComparison: z.string().max(400),
  descriptionConsistency: z.string().max(400),
  supportingEvidence: z.array(z.string().max(240)),
  contradictoryEvidence: z.array(z.string().max(240)),
  missingInformation: z.array(z.string().max(240)),
  explanation: z
    .string()
    .min(10)
    .max(1000)
    .describe("Balanced detective summary explaining why the items may or may not match."),
  proposedAction: AgentNextActionSchema,
});

export type DetectiveComparison = z.infer<typeof DetectiveComparisonSchema>;

export interface MatchComparisonDetails {
  evidenceCompleteness: number;
  thresholdTier: "strong_potential_match" | "requires_investigation" | "weak_candidate";
  proposedAction: AgentNextAction;
  finalAction: AgentNextAction;
  safetyOverrides: string[];
  distanceKm: number | null;
  spatialReason: string;
  temporalReason: string;
  temporalIncompatible: boolean;
  availableDimensions: Array<"visual" | "semantic" | "spatial" | "temporal">;
  comparison: DetectiveComparison;
}

export const GeneratedQuestionSchema = z.object({
  question: z
    .string()
    .min(8)
    .max(300)
    .describe("Open-ended question for claimant; must NEVER reveal the expected answer."),
  expectedEvidence: z
    .string()
    .min(2)
    .max(300)
    .describe("Protected expected answer/evidence stored server-side only."),
});

export const VerificationQuestionsOutputSchema = z.object({
  questions: z.array(GeneratedQuestionSchema).min(2).max(4),
});

export type VerificationQuestionsOutput = z.infer<
  typeof VerificationQuestionsOutputSchema
>;

export const QuestionEvaluationItemSchema = z.object({
  questionId: z.string(),
  result: z.enum(["pass", "partial", "fail"]),
  safeFeedback: z
    .string()
    .max(240)
    .describe(
      "Feedback explaining semantic alignment without leaking protected expected evidence."
    ),
});

export const VerificationEvaluationSchema = z.object({
  evaluations: z.array(QuestionEvaluationItemSchema),
  overallConsistencyScore: z
    .number()
    .min(0)
    .max(100)
    .describe("Semantic consistency score 0-100 across all answers."),
  contradictions: z
    .array(z.string().max(240))
    .describe("Explicit factual contradictions against protected evidence."),
  safeSummary: z
    .string()
    .min(10)
    .max(500)
    .describe(
      "Safe claimant-facing explanation of verification outcome without leaking hidden clues."
    ),
});

export type VerificationEvaluation = z.infer<
  typeof VerificationEvaluationSchema
>;

export const FraudRecommendedActionSchema = z.enum([
  "ELIGIBLE_FOR_FINDER_APPROVAL",
  "MANUAL_REVIEW_REQUIRED",
  "REJECT_OR_FLAG_CLAIM",
]);

export type FraudRecommendedAction = z.infer<
  typeof FraudRecommendedActionSchema
>;

export const FraudAssessmentSchema = z.object({
  riskLevel: z.enum(["low", "medium", "high"]),
  suspiciousIndicators: z.array(z.string().max(240)),
  recommendedAction: FraudRecommendedActionSchema,
  shouldFlag: z.boolean(),
});

export type FraudAssessment = z.infer<typeof FraudAssessmentSchema>;
