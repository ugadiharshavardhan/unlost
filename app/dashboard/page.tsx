import * as React from "react";
import { connection } from "next/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  Bell,
  ClipboardList,
  FilePlus2,
  GitCompare,
  MapPin,
  PackageCheck,
  Radar,
  SearchCheck,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getDashboardSummary } from "@/services/dashboard.service";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { CaseStatusBadge } from "@/components/shared/case-status-badge";
import { ItemCardSkeleton } from "@/components/ui/skeleton";
import { LocalShortDate } from "@/components/shared/local-time";
import type { CaseStatus } from "@/types/domain";
import type { DbItemReport } from "@/types/reports";

function mapStatus(status: DbItemReport["case_status"]): CaseStatus {
  if (status === "open") return "investigating";
  if (status === "cancelled") return "closed";
  return status;
}

async function DashboardOverviewContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard");
  }

  const summary = await getDashboardSummary({
    id: user.id,
    email: user.email,
  });

  const overviewMetrics = [
    {
      label: "Active Lost Reports",
      value: String(summary.stats.activeLost),
      icon: SearchCheck,
      accent: "text-[#D97706]",
      bg: "bg-[#FFFBEB]",
    },
    {
      label: "Active Found Reports",
      value: String(summary.stats.activeFound),
      icon: FilePlus2,
      accent: "text-[#2563EB]",
      bg: "bg-[#EFF6FF]",
    },
    {
      label: "Potential Matches",
      value: String(summary.stats.potentialMatches),
      icon: GitCompare,
      accent: "text-[#2563EB]",
      bg: "bg-[#EFF6FF]",
    },
    {
      label: "Recovered Items",
      value: String(summary.stats.recoveredItems),
      icon: PackageCheck,
      accent: "text-[#16A34A]",
      bg: "bg-[#F0FDF4]",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${summary.profile.fullName}`}
        description="Monitor your active lost and found cases, autonomous investigation queue, and recovery alerts."
        actions={
          <>
            <Link
              href="/dashboard/report-lost"
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-[#2563EB] px-4 text-sm font-medium text-white shadow-xs hover:bg-[#1D4ED8] transition-colors"
            >
              <SearchCheck className="h-4 w-4" />
              Report Lost Item
            </Link>
            <Link
              href="/dashboard/report-found"
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-[#E2E8F0] bg-white px-4 text-sm font-medium text-[#0F172A] shadow-xs hover:bg-[#F8FAFC] transition-colors"
            >
              <FilePlus2 className="h-4 w-4" />
              Report Found Item
            </Link>
          </>
        }
      />

      {(summary.pendingFinderReviews.length > 0 ||
        summary.activeRecoveries.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          {summary.pendingFinderReviews.map((claim) => (
            <Card key={claim.id} className="border-[#BFDBFE] bg-[#EFF6FF]/60">
              <CardContent className="flex items-center justify-between gap-4 p-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#2563EB]">
                    Finder Approval Needed
                  </p>
                  <p className="mt-0.5 truncate text-sm font-semibold text-[#0F172A]">
                    {claim.foundItem?.case_code} — {claim.foundItem?.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[#475569]">
                    Review the claimant&apos;s answers before enabling recovery.
                  </p>
                </div>
                <Link
                  href={`/dashboard/claims/${claim.id}`}
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                >
                  Review Claim
                </Link>
              </CardContent>
            </Card>
          ))}

          {summary.activeRecoveries.map((rec) => (
            <Card key={rec.claimId} className="border-[#BBF7D0] bg-[#F0FDF4]/70">
              <CardContent className="flex items-center justify-between gap-4 p-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#16A34A]">
                    {rec.role === "finder"
                      ? rec.handoffCodeReady
                        ? "Finder Action: Verify Owner Handoff Code"
                        : "Recovery Approved — Awaiting Owner Code"
                      : "Owner Action: Share Handoff Code"}
                  </p>
                  <p className="mt-0.5 truncate text-sm font-semibold text-[#0F172A]">
                    {rec.role === "finder" ? rec.foundTitle : rec.lostTitle} (
                    {rec.foundCode})
                  </p>
                  <p className="mt-0.5 text-xs text-[#475569]">
                    Pickup: {rec.handoffLocation}
                  </p>
                </div>
                <Link
                  href="/dashboard/recovery"
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-[#16A34A] px-3 text-xs font-medium text-white hover:bg-[#15803D]"
                >
                  {rec.role === "finder" ? "Verify Code" : "Open Recovery"}
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {overviewMetrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <Card key={metric.label}>
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#64748B]">
                    {metric.label}
                  </span>
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-md ${metric.bg} ${metric.accent}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-3 font-mono text-2xl font-semibold tabular-nums text-[#0F172A]">
                  {metric.value}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Recent Reports
            </h2>
            <Link
              href="/dashboard/reports"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8]"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {summary.recentReports.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No reports yet"
              description="Submit your first lost or found item report to begin tracking."
              action={
                <Link
                  href="/dashboard/report-lost"
                  className="inline-flex h-9 items-center justify-center rounded-md bg-[#2563EB] px-4 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                >
                  Create Report
                </Link>
              }
            />
          ) : (
            <div className="space-y-3">
              {summary.recentReports.map((report) => (
                <Card key={report.id}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-[#64748B]">
                          {report.case_code}
                        </span>
                        <Badge
                          variant={
                            report.report_type === "LOST" ? "warning" : "teal"
                          }
                        >
                          {report.report_type}
                        </Badge>
                      </div>
                      <CaseStatusBadge status={mapStatus(report.case_status)} />
                    </div>
                    <h3 className="mt-2 text-sm font-semibold text-[#0F172A]">
                      {report.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs text-[#64748B]">
                      {report.description}
                    </p>
                    <div className="mt-3 flex items-center justify-between border-t border-[#E2E8F0] pt-2.5 text-xs text-[#64748B]">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {report.location_name}
                      </span>
                      <span className="font-mono text-[11px]">
                        <LocalShortDate value={report.created_at} />
                      </span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Radar className="h-4 w-4 text-[#2563EB]" />
                AI Investigation Activity
              </CardTitle>
              <CardDescription>
                Latest autonomous pipeline events for your reports
              </CardDescription>
            </CardHeader>
            <CardContent>
              {summary.recentLogs.length === 0 ? (
                <p className="py-4 text-xs text-[#64748B]">
                  No investigation activity recorded yet. Submit a report to
                  initialize an investigation.
                </p>
              ) : (
                <ul className="divide-y divide-[#E2E8F0]">
                  {summary.recentLogs.map((log) => (
                    <li key={log.id} className="py-2.5 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#0F172A]">
                          {log.agent_name}
                        </span>
                        <Badge variant="outline">{log.execution_status}</Badge>
                      </div>
                      {log.safe_evidence_summary && (
                        <p className="mt-1 text-xs text-[#64748B]">
                          {log.safe_evidence_summary}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-[#2563EB]" />
                  Recent Notifications
                </CardTitle>
                <CardDescription className="mt-1">
                  Case and verification alerts
                </CardDescription>
              </div>
              <Link
                href="/dashboard/notifications"
                className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8]"
              >
                All alerts
              </Link>
            </CardHeader>
            <CardContent>
              {summary.recentNotifications.length === 0 ? (
                <p className="py-4 text-xs text-[#64748B]">
                  You have no notifications yet.
                </p>
              ) : (
                <div className="divide-y divide-[#E2E8F0]">
                  {summary.recentNotifications.map((notif) => (
                    <div key={notif.id} className="py-3 first:pt-1 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#0F172A]">
                          {notif.title}
                        </p>
                        {!notif.is_read && (
                          <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[#64748B]">
                        {notif.message}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function DashboardOverviewPage() {
  return (
    <React.Suspense
      fallback={
        <div className="grid gap-4 md:grid-cols-2">
          <ItemCardSkeleton />
          <ItemCardSkeleton />
        </div>
      }
    >
      <DashboardOverviewContent />
    </React.Suspense>
  );
}
