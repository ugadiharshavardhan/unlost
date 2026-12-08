import { createClient } from "@/lib/supabase/server";
import { signImagePaths } from "@/services/reports.service";
import { listUserClaims, type SafeClaimDetail } from "@/services/claims.service";
import {
  listRecoveryCasesForUser,
  type RecoveryCaseSummary,
} from "@/services/recovery.service";
import type { DbItemReport } from "@/types/reports";

export interface DashboardSummary {
  profile: {
    id: string;
    fullName: string;
    email: string;
  };
  stats: {
    activeLost: number;
    activeFound: number;
    potentialMatches: number;
    recoveredItems: number;
  };
  recentReports: DbItemReport[];
  recentNotifications: Array<{
    id: string;
    title: string;
    message: string;
    is_read: boolean;
    created_at: string;
  }>;
  recentLogs: Array<{
    id: string;
    agent_name: string;
    execution_status: string;
    safe_evidence_summary: string | null;
    started_at: string;
  }>;
  pendingFinderReviews: SafeClaimDetail[];
  activeRecoveries: RecoveryCaseSummary[];
}

export async function getDashboardSummary(user: {
  id: string;
  email?: string;
}): Promise<DashboardSummary> {
  const supabase = await createClient();

  const [
    profileRes,
    reportsRes,
    matchesRes,
    notificationsRes,
    allClaims,
    recoveryCases,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("item_reports")
      .select("*")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("matches")
      .select("id, status", { count: "exact", head: false }),
    supabase
      .from("notifications")
      .select("id, title, message, is_read, created_at")
      .eq("recipient_id", user.id)
      .order("created_at", { ascending: false })
      .limit(5),
    listUserClaims(user.id),
    listRecoveryCasesForUser(user.id),
  ]);

  const reports = (reportsRes.data ?? []) as DbItemReport[];
  const activeStatuses = new Set([
    "open",
    "investigating",
    "matched",
    "verifying",
  ]);

  const activeLost = reports.filter(
    (r) => r.report_type === "LOST" && activeStatuses.has(r.case_status)
  ).length;
  const activeFound = reports.filter(
    (r) => r.report_type === "FOUND" && activeStatuses.has(r.case_status)
  ).length;
  const recoveredItems = reports.filter(
    (r) => r.case_status === "recovered"
  ).length;

  const matches = matchesRes.data ?? [];
  const potentialMatches = matches.filter(
    (m) =>
      m.status === "pending" ||
      m.status === "verifying" ||
      m.status === "approved"
  ).length;

  const recentReports = await Promise.all(
    reports.slice(0, 4).map(async (report) => ({
      ...report,
      signed_image_urls: await signImagePaths(report.image_paths),
    }))
  );

  let recentLogs: DashboardSummary["recentLogs"] = [];
  if (reports.length > 0) {
    const { data: logsData } = await supabase
      .from("agent_logs")
      .select(
        "id, agent_name, execution_status, safe_evidence_summary, started_at"
      )
      .order("started_at", { ascending: false })
      .limit(5);
    recentLogs = logsData ?? [];
  }

  const pendingFinderReviews = allClaims.filter(
    (c) =>
      c.isFinder &&
      (c.approval_status === "verifying" || c.approval_status === "pending")
  );
  const activeRecoveries = recoveryCases.filter(
    (r) => r.confirmationStatus === "pending"
  );

  return {
    profile: {
      id: user.id,
      fullName:
        profileRes.data?.full_name ||
        user.email?.split("@")[0] ||
        "Investigator",
      email: user.email ?? "",
    },
    stats: {
      activeLost,
      activeFound,
      potentialMatches,
      recoveredItems,
    },
    recentReports,
    recentNotifications: notificationsRes.data ?? [],
    recentLogs,
    pendingFinderReviews,
    activeRecoveries,
  };
}
