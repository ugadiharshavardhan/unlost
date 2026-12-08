import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { MatchComparisonDetails } from "@/types/ai";

if (typeof window !== "undefined") {
  throw new Error(
    "Investigations centre service must only be imported on the server."
  );
}

export interface InvestigationCentreCandidate {
  matchId: string;
  counterpartCode: string;
  counterpartTitle: string;
  combinedScore: number;
  visualScore: number;
  semanticScore: number;
  spatialScore: number;
  temporalScore: number;
  status: string;
  evidenceSummary: string | null;
  contradictions: string | null;
  supportingEvidence: string[];
  contradictoryEvidence: string[];
}

export interface InvestigationCentreItem {
  id: string;
  reportId: string;
  caseCode: string;
  title: string;
  reportType: "LOST" | "FOUND";
  workflowState: string;
  status: string;
  activeAgent: string | null;
  nextAction: string | null;
  retryCount: number;
  lastError: string | null;
  updatedAt: string;
  extractedSummary: string | null;
  logs: Array<{
    id: string;
    agentName: string;
    executionStatus: "started" | "completed" | "failed" | "flagged";
    toolsUsed: string[];
    safeEvidenceSummary: string | null;
    startedAt: string;
    completedAt: string | null;
  }>;
  candidates: InvestigationCentreCandidate[];
}

export async function listInvestigationsForUser(): Promise<
  InvestigationCentreItem[]
> {
  const supabase = await createClient();

  // RLS limits investigations and agent_logs strictly to the authenticated user's reports
  const { data: investigations } = await supabase
    .from("investigations")
    .select(
      "id, report_id, current_stage, workflow_state, status, active_agent, next_action, retry_count, last_error, updated_at, item_reports(case_code, title, report_type, extracted_attributes), agent_logs(id, agent_name, execution_status, tools_used, safe_evidence_summary, started_at, completed_at)"
    )
    .order("updated_at", { ascending: false });

  if (!investigations || investigations.length === 0) {
    return [];
  }

  const reportIds = investigations.map((inv) => inv.report_id);
  const { data: userMatches } = await supabase
    .from("matches")
    .select("*")
    .or(
      `lost_report_id.in.(${reportIds.join(",")}),found_report_id.in.(${reportIds.join(",")})`
    )
    .order("combined_score", { ascending: false });

  const counterpartIds = Array.from(
    new Set(
      (userMatches ?? []).flatMap((m) => [m.lost_report_id, m.found_report_id])
    )
  );

  const admin = createAdminClient();
  const { data: counterpartRows } =
    counterpartIds.length > 0
      ? await admin
          .from("item_reports")
          .select("id, case_code, title")
          .in("id", counterpartIds)
      : { data: [] };

  const reportInfoMap = new Map(
    (counterpartRows ?? []).map((r) => [r.id, r])
  );

  return investigations.map((inv) => {
    const report = Array.isArray(inv.item_reports)
      ? inv.item_reports[0]
      : inv.item_reports;
    const logs = Array.isArray(inv.agent_logs) ? inv.agent_logs : [];
    const sortedLogs = [...logs].sort(
      (a, b) => Date.parse(a.started_at) - Date.parse(b.started_at)
    );

    const extracted = report?.extracted_attributes as
      | { suggestedTitle?: string; primaryColour?: string; brand?: string | null; material?: string | null }
      | null
      | undefined;
    const extractedSummary = extracted
      ? [
          extracted.suggestedTitle ? `Item: ${extracted.suggestedTitle}` : null,
          extracted.primaryColour ? `Colour: ${extracted.primaryColour}` : null,
          extracted.brand ? `Brand: ${extracted.brand}` : null,
          extracted.material ? `Material: ${extracted.material}` : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : null;

    const matchingRows = (userMatches ?? []).filter(
      (m) =>
        m.lost_report_id === inv.report_id ||
        m.found_report_id === inv.report_id
    );

    const candidates: InvestigationCentreCandidate[] = matchingRows.map((m) => {
      const otherId =
        m.lost_report_id === inv.report_id
          ? m.found_report_id
          : m.lost_report_id;
      const other = reportInfoMap.get(otherId);
      const details = m.comparison_details as MatchComparisonDetails | null;

      return {
        matchId: m.id,
        counterpartCode: other?.case_code ?? "Case",
        counterpartTitle: other?.title ?? "Candidate Item",
        combinedScore: Number(m.combined_score ?? 0),
        visualScore: Number(m.visual_score ?? 0),
        semanticScore: Number(m.semantic_score ?? 0),
        spatialScore: Number(m.spatial_score ?? 0),
        temporalScore: Number(m.temporal_score ?? 0),
        status: m.status,
        evidenceSummary: m.evidence_summary ?? null,
        contradictions: m.contradictions ?? null,
        supportingEvidence: details?.comparison?.supportingEvidence ?? [],
        contradictoryEvidence: details?.comparison?.contradictoryEvidence ?? [],
      };
    });

    return {
      id: inv.id,
      reportId: inv.report_id,
      caseCode: report?.case_code ?? "Case",
      title: report?.title ?? "Item Report",
      reportType: (report?.report_type as "LOST" | "FOUND") ?? "LOST",
      workflowState:
        (inv.workflow_state as string) ??
        inv.current_stage?.toUpperCase() ??
        "PENDING",
      status: inv.status,
      activeAgent: (inv.active_agent as string | null) ?? null,
      nextAction: inv.next_action ?? null,
      retryCount: Number(inv.retry_count ?? 0),
      lastError: (inv.last_error as string | null) ?? null,
      updatedAt: inv.updated_at,
      extractedSummary,
      logs: sortedLogs.map((l) => ({
        id: l.id,
        agentName: l.agent_name,
        executionStatus: l.execution_status,
        toolsUsed: Array.isArray(l.tools_used) ? l.tools_used : [],
        safeEvidenceSummary: l.safe_evidence_summary ?? null,
        startedAt: l.started_at,
        completedAt: l.completed_at ?? null,
      })),
      candidates,
    };
  });
}
