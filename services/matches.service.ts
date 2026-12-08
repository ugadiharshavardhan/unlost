import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { signImagePathsBatch } from "@/services/reports.service";
import type { MatchComparisonDetails } from "@/types/ai";

export interface PublicMatchReportSummary {
  id: string;
  case_code: string;
  report_type: "LOST" | "FOUND";
  title: string;
  description: string;
  category: string;
  colour: string | null;
  brand: string | null;
  distinctive_characteristics: string | null;
  location_name: string;
  latitude: number | null;
  longitude: number | null;
  event_timestamp: string;
  case_status: string;
  signed_image_urls: string[];
}

export interface EnrichedMatch {
  id: string;
  visual_score: number;
  semantic_score: number;
  spatial_score: number;
  temporal_score: number;
  combined_score: number;
  evidence_completeness: number;
  evidence_summary: string | null;
  contradictions: string | null;
  status: string;
  comparison_details: MatchComparisonDetails | null;
  created_at: string;
  canInitiateClaim: boolean;
  isOwnFoundReport: boolean;
  existingClaimId: string | null;
  lostReport: PublicMatchReportSummary | null;
  foundReport: PublicMatchReportSummary | null;
}

export async function listUserMatches(): Promise<EnrichedMatch[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return [];

  // RLS enforces that the authenticated user only retrieves matches involving their own reports
  const { data: matchRows, error } = await supabase
    .from("matches")
    .select("*")
    .order("combined_score", { ascending: false });

  if (error || !matchRows || matchRows.length === 0) {
    return [];
  }

  const reportIds = Array.from(
    new Set(
      matchRows
        .flatMap((m) => [m.lost_report_id, m.found_report_id])
        .filter(Boolean)
    )
  );
  const matchIds = matchRows.map((m) => m.id);

  const admin = createAdminClient();
  const [{ data: reportRows }, { data: claimRows }] = await Promise.all([
    admin
      .from("item_reports")
      .select(
        "id, owner_id, case_code, report_type, title, description, category, colour, brand, distinctive_characteristics, image_paths, location_name, latitude, longitude, event_timestamp, case_status"
      )
      .in("id", reportIds),
    admin
      .from("ownership_claims")
      .select("id, match_id")
      .in("match_id", matchIds),
  ]);

  const ownerMap = new Map<string, string>();
  const reportMap = new Map<string, PublicMatchReportSummary>();
  const rawReports = reportRows ?? [];
  const signedBatch = await signImagePathsBatch(
    rawReports.map((r) => r.image_paths ?? [])
  );

  rawReports.forEach((r, idx) => {
    ownerMap.set(r.id, r.owner_id);
    reportMap.set(r.id, {
      id: r.id,
      case_code: r.case_code,
      report_type: r.report_type,
      title: r.title,
      description: r.description,
      category: r.category,
      colour: r.colour,
      brand: r.brand,
      distinctive_characteristics: r.distinctive_characteristics,
      location_name: r.location_name,
      latitude: r.latitude,
      longitude: r.longitude,
      event_timestamp: r.event_timestamp,
      case_status: r.case_status,
      signed_image_urls: signedBatch.get(idx) ?? [],
    });
  });

  const claimByMatch = new Map(
    (claimRows ?? []).map((c) => [c.match_id, c.id])
  );

  const enriched: EnrichedMatch[] = [];

  for (const m of matchRows) {
    const lostOwner = ownerMap.get(m.lost_report_id);
    const foundOwner = ownerMap.get(m.found_report_id);
    const isLostOwner = lostOwner === user.id;
    const isOwnFoundReport = foundOwner === user.id;

    if (!isLostOwner && !isOwnFoundReport) continue;

    const lostReport = reportMap.get(m.lost_report_id) ?? null;
    const foundReport = reportMap.get(m.found_report_id) ?? null;
    const existingClaimId = claimByMatch.get(m.id) ?? null;

    if (
      existingClaimId ||
      m.status === "recovered" ||
      m.status === "approved" ||
      m.status === "rejected" ||
      !lostReport ||
      !foundReport ||
      ["recovered", "closed", "cancelled"].includes(lostReport.case_status) ||
      ["recovered", "closed", "cancelled"].includes(foundReport.case_status)
    ) {
      continue;
    }

    enriched.push({
      id: m.id,
      visual_score: Number(m.visual_score ?? 0),
      semantic_score: Number(m.semantic_score ?? 0),
      spatial_score: Number(m.spatial_score ?? 0),
      temporal_score: Number(m.temporal_score ?? 0),
      combined_score: Number(m.combined_score ?? 0),
      evidence_completeness: Number(m.evidence_completeness ?? 0),
      evidence_summary: m.evidence_summary ?? null,
      contradictions: m.contradictions ?? null,
      status: m.status,
      comparison_details: (m.comparison_details as MatchComparisonDetails) ?? null,
      created_at: m.created_at,
      canInitiateClaim: isLostOwner && !isOwnFoundReport,
      isOwnFoundReport,
      existingClaimId: null,
      lostReport,
      foundReport,
    });
  }

  return enriched;
}
