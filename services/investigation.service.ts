import {
  orchestrateReportIntakeAndMatching,
  type OrchestrationPipelineResult,
} from "@/agents/orchestrator";

if (typeof window !== "undefined") {
  throw new Error(
    "Investigation service must only be imported and executed on the server."
  );
}

export type InvestigationPipelineResult = OrchestrationPipelineResult;

/**
 * Delegates report intake and matching to the central Phase 8 TypeScript orchestrator.
 */
export async function runInvestigationPipeline(params: {
  reportId: string;
  forceVision?: boolean;
}): Promise<InvestigationPipelineResult> {
  return orchestrateReportIntakeAndMatching(params);
}
