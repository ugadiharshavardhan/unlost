"use client";

import * as React from "react";
import Link from "next/link";
import {
  Calendar,
  ClipboardList,
  Edit3,
  Eye,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { CaseStatusBadge } from "@/components/shared/case-status-badge";
import { LocalDateTime, LocalShortDate } from "@/components/shared/local-time";
import type { CaseStatus } from "@/types/domain";
import {
  CATEGORY_LABELS,
  ITEM_CATEGORIES,
  type DbItemReport,
  type ItemCategory,
} from "@/types/reports";

function mapDbStatusToBadge(status: DbItemReport["case_status"]): CaseStatus {
  if (status === "open") return "investigating";
  if (status === "cancelled") return "closed";
  return status;
}

function getRecoveryStageIndex(report: DbItemReport): number {
  if (report.case_status === "recovered") return 4;
  if (report.case_status === "verifying") return 3;
  if (report.case_status === "matched") return 2;
  if (report.processing_status === "completed") return 1;
  return 0;
}

const RECOVERY_TIMELINE_STEPS = [
  "Reported",
  "AI Analysed",
  "Match Found",
  "Verified",
  "Recovered",
];

export function MyReportsClient({
  initialReports,
}: {
  initialReports: DbItemReport[];
}) {
  const [reports, setReports] = React.useState<DbItemReport[]>(initialReports);
  const [activeTab, setActiveTab] = React.useState<"ALL" | "LOST" | "FOUND">(
    "ALL"
  );
  const [searchQuery, setSearchQuery] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState<
    "all" | ItemCategory
  >("all");

  const [detailReport, setDetailReport] = React.useState<DbItemReport | null>(
    null
  );
  const [editReport, setEditReport] = React.useState<DbItemReport | null>(null);
  const [cancelTarget, setCancelTarget] = React.useState<DbItemReport | null>(
    null
  );

  // Edit form state
  const [editTitle, setEditTitle] = React.useState("");
  const [editCategory, setEditCategory] =
    React.useState<ItemCategory>("electronics");
  const [editDescription, setEditDescription] = React.useState("");
  const [editColour, setEditColour] = React.useState("");
  const [editBrand, setEditBrand] = React.useState("");
  const [editLocation, setEditLocation] = React.useState("");
  const [editPrivate, setEditPrivate] = React.useState("");
  const [actionLoading, setActionLoading] = React.useState(false);
  const [retryingId, setRetryingId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  async function handleRetryInvestigation(reportId: string) {
    setRetryingId(reportId);
    setActionError(null);
    try {
      const response = await fetch(`/api/reports/${reportId}/investigate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceVision: true }),
      });
      const body = await response.json();
      setReports((prev) =>
        prev.map((r) =>
          r.id === reportId
            ? {
                ...r,
                processing_status: response.ok ? "completed" : "failed",
                case_status:
                  response.ok && (body.investigation?.strongMatchesFound ?? 0) > 0
                    ? "matched"
                    : r.case_status,
              }
            : r
        )
      );
    } finally {
      setRetryingId(null);
    }
  }

  function openEditModal(report: DbItemReport) {
    setActionError(null);
    setEditTitle(report.title);
    setEditCategory(report.category);
    setEditDescription(report.description);
    setEditColour(report.colour ?? "");
    setEditBrand(report.brand ?? "");
    setEditLocation(report.location_name);
    setEditPrivate(report.private_identifying_details ?? "");
    setEditReport(report);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editReport) return;
    setActionLoading(true);
    setActionError(null);

    try {
      const response = await fetch(`/api/reports/${editReport.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle.trim(),
          category: editCategory,
          description: editDescription.trim(),
          colour: editColour.trim() || null,
          brand: editBrand.trim() || null,
          locationName: editLocation.trim(),
          privateIdentifyingDetails: editPrivate.trim() || null,
        }),
      });

      const body = await response.json();
      if (!response.ok) {
        setActionError(body.error ?? "Failed to update report.");
        setActionLoading(false);
        return;
      }

      setReports((prev) =>
        prev.map((r) => (r.id === editReport.id ? body.report : r))
      );
      setEditReport(null);
      setActionLoading(false);
    } catch {
      setActionError("Network error while updating report.");
      setActionLoading(false);
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    setActionLoading(true);
    setActionError(null);

    try {
      const response = await fetch(`/api/reports/${cancelTarget.id}`, {
        method: "DELETE",
      });
      const body = await response.json();
      if (!response.ok) {
        setActionError(body.error ?? "Failed to cancel report.");
        setActionLoading(false);
        return;
      }

      setReports((prev) =>
        prev.map((r) =>
          r.id === cancelTarget.id ? { ...r, case_status: "cancelled" } : r
        )
      );
      setCancelTarget(null);
      setActionLoading(false);
    } catch {
      setActionError("Network error while cancelling report.");
      setActionLoading(false);
    }
  }

  const filteredReports = reports.filter((report) => {
    if (activeTab !== "ALL" && report.report_type !== activeTab) return false;
    if (categoryFilter !== "all" && report.category !== categoryFilter)
      return false;
    if (searchQuery.trim() !== "") {
      const q = searchQuery.toLowerCase();
      const hay =
        `${report.case_code} ${report.title} ${report.description} ${report.location_name} ${report.brand ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const lostCount = reports.filter((r) => r.report_type === "LOST").length;
  const foundCount = reports.filter((r) => r.report_type === "FOUND").length;

  return (
    <div className="space-y-5">
      {/* Tabs & Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-md border border-[#E2E8F0] bg-white p-1">
          {(
            [
              { key: "ALL", label: `All (${reports.length})` },
              { key: "LOST", label: `Lost (${lostCount})` },
              { key: "FOUND", label: `Found (${foundCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === tab.key
                  ? "bg-[#2563EB] text-white"
                  : "text-[#64748B] hover:text-[#0F172A]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, location, code..."
              className="h-9 w-56 rounded-md border border-[#E2E8F0] bg-white pl-8 pr-3 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as "all" | ItemCategory)
            }
            className="h-9 rounded-md border border-[#E2E8F0] bg-white px-3 text-xs text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
          >
            <option value="all">All Categories</option>
            {ITEM_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Report List */}
      {filteredReports.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={
            reports.length === 0
              ? "No reports submitted yet"
              : "No reports match your filters"
          }
          description={
            reports.length === 0
              ? "Submit a lost or found item report to start an autonomous investigation."
              : "Try clearing your search query or switching report tabs."
          }
          action={
            reports.length === 0 ? (
              <div className="flex items-center gap-2">
                <Link
                  href="/dashboard/report-lost"
                  className="inline-flex h-9 items-center justify-center rounded-md bg-[#2563EB] px-4 text-xs font-medium text-white hover:bg-[#0F766E]"
                >
                  Report Lost Item
                </Link>
                <Link
                  href="/dashboard/report-found"
                  className="inline-flex h-9 items-center justify-center rounded-md border border-[#E2E8F0] bg-white px-4 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  Report Found Item
                </Link>
              </div>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredReports.map((report) => {
            const thumb = report.signed_image_urls?.[0];
            const isCancelled = report.case_status === "cancelled";

            return (
              <Card key={report.id} className="overflow-hidden">
                <CardContent className="p-0">
                  <div className="flex flex-col sm:flex-row">
                    {thumb ? (
                      <div className="h-40 w-full shrink-0 bg-[#F1F5F9] sm:h-auto sm:w-36">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={thumb}
                          alt={report.title}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="flex h-28 w-full shrink-0 items-center justify-center bg-[#F8FAFC] border-b sm:border-b-0 sm:border-r border-[#E2E8F0] sm:h-auto sm:w-36 text-[11px] text-[#94A3B8]">
                        No Photo
                      </div>
                    )}

                    <div className="flex min-w-0 flex-1 flex-col justify-between p-4">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs text-[#64748B]">
                              {report.case_code}
                            </span>
                            <Badge
                              variant={
                                report.report_type === "LOST"
                                  ? "warning"
                                  : "teal"
                              }
                            >
                              {report.report_type}
                            </Badge>
                          </div>
                          <CaseStatusBadge
                            status={mapDbStatusToBadge(report.case_status)}
                          />
                        </div>

                        <h3 className="mt-2 truncate text-sm font-semibold text-[#0F172A]">
                          {report.title}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-xs text-[#64748B]">
                          {report.description}
                        </p>

                        <div className="mt-2.5 flex flex-wrap gap-3 text-[11px] text-[#64748B]">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {report.location_name}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            <LocalShortDate value={report.event_timestamp} />
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 space-y-3 border-t border-[#E2E8F0] pt-3">
                        {!isCancelled && (
                          <div aria-label="Recovery progress timeline" className="space-y-1.5">
                            <div className="grid grid-cols-5 gap-1">
                              {RECOVERY_TIMELINE_STEPS.map((label, idx) => {
                                const currentStage = getRecoveryStageIndex(report);
                                const active = idx <= currentStage;
                                return (
                                  <div key={label} className="space-y-1">
                                    <div
                                      className={`h-1.5 rounded-full ${
                                        active
                                          ? currentStage === 4
                                            ? "bg-[#16A34A]"
                                            : "bg-[#2563EB]"
                                          : "bg-[#E2E8F0]"
                                      }`}
                                    />
                                    <p
                                      className={`truncate text-[10px] ${
                                        active
                                          ? "font-medium text-[#0F172A]"
                                          : "text-[#94A3B8]"
                                      }`}
                                    >
                                      {label}
                                    </p>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-[#64748B]">
                          AI Status:{" "}
                          <span className="font-medium text-[#0F172A] capitalize">
                            {report.processing_status}
                          </span>
                        </span>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {(report.processing_status === "failed" ||
                            report.processing_status === "pending") &&
                            !isCancelled && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={retryingId === report.id}
                                onClick={() =>
                                  handleRetryInvestigation(report.id)
                                }
                              >
                                {retryingId === report.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <RefreshCw className="h-3.5 w-3.5" />
                                )}
                                Retry AI
                              </Button>
                            )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setDetailReport(report)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Details
                          </Button>
                          {!isCancelled && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openEditModal(report)}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Edit
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setActionError(null);
                                  setCancelTarget(report);
                                }}
                                className="text-[#DC2626] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Cancel
                              </Button>
                            </>
                          )}
                        </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Detail Dialog */}
      <Dialog
        open={Boolean(detailReport)}
        onOpenChange={(open) => !open && setDetailReport(null)}
        title={detailReport ? `${detailReport.case_code} — ${detailReport.title}` : ""}
        description={
          detailReport
            ? `${detailReport.report_type} · ${CATEGORY_LABELS[detailReport.category]}`
            : undefined
        }
        className="max-w-2xl"
      >
        {detailReport && (
          <div className="space-y-4 text-xs">
            {detailReport.signed_image_urls &&
              detailReport.signed_image_urls.length > 0 && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {detailReport.signed_image_urls.map((url, idx) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={idx}
                      src={url}
                      alt={`${detailReport.title} photo ${idx + 1}`}
                      className="h-32 w-full rounded-md border border-[#E2E8F0] object-cover"
                    />
                  ))}
                </div>
              )}

            <div className="grid gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:grid-cols-2">
              <div>
                <p className="text-[#64748B]">Location</p>
                <p className="mt-0.5 font-medium text-[#0F172A]">
                  {detailReport.location_name}
                </p>
              </div>
              <div>
                <p className="text-[#64748B]">Event Timestamp</p>
                <p className="mt-0.5 font-medium text-[#0F172A]">
                  <LocalDateTime value={detailReport.event_timestamp} />
                </p>
              </div>
              <div>
                <p className="text-[#64748B]">Colour / Brand</p>
                <p className="mt-0.5 font-medium text-[#0F172A]">
                  {[detailReport.colour, detailReport.brand]
                    .filter(Boolean)
                    .join(" · ") || "Not specified"}
                </p>
              </div>
              <div>
                <p className="text-[#64748B]">Coordinates</p>
                <p className="mt-0.5 font-mono text-[#0F172A]">
                  {detailReport.latitude !== null &&
                  detailReport.longitude !== null
                    ? `${detailReport.latitude}, ${detailReport.longitude}`
                    : "Not pinned"}
                </p>
              </div>
            </div>

            <div>
              <p className="font-medium text-[#0F172A]">Description</p>
              <p className="mt-1 leading-relaxed text-[#64748B]">
                {detailReport.description}
              </p>
            </div>

            {detailReport.distinctive_characteristics && (
              <div>
                <p className="font-medium text-[#0F172A]">
                  Distinctive Visible Characteristics
                </p>
                <p className="mt-1 text-[#64748B]">
                  {detailReport.distinctive_characteristics}
                </p>
              </div>
            )}

            {detailReport.private_identifying_details && (
              <div className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] p-3">
                <p className="flex items-center gap-1.5 font-medium text-[#2563EB]">
                  <Lock className="h-3.5 w-3.5" />
                  Private Identifying Characteristics (Owner Only)
                </p>
                <p className="mt-1 text-[#0F172A]">
                  {detailReport.private_identifying_details}
                </p>
              </div>
            )}
          </div>
        )}
      </Dialog>

      {/* Edit Dialog */}
      <Dialog
        open={Boolean(editReport)}
        onOpenChange={(open) => !open && setEditReport(null)}
        title="Edit Report"
        description={
          editReport ? `Updating ${editReport.case_code}` : undefined
        }
      >
        <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
          {actionError && (
            <p className="rounded border border-[#FEE2E2] bg-[#FEF2F2] p-2 text-[#DC2626]">
              {actionError}
            </p>
          )}
          <div className="space-y-1">
            <label className="font-medium text-[#0F172A]">Item Name</label>
            <input
              type="text"
              required
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E2E8F0] px-3 text-sm text-[#0F172A]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-[#0F172A]">Category</label>
              <select
                value={editCategory}
                onChange={(e) =>
                  setEditCategory(e.target.value as ItemCategory)
                }
                className="h-9 w-full rounded-md border border-[#E2E8F0] px-2 text-sm text-[#0F172A]"
              >
                {ITEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-medium text-[#0F172A]">Location</label>
              <input
                type="text"
                required
                value={editLocation}
                onChange={(e) => setEditLocation(e.target.value)}
                className="h-9 w-full rounded-md border border-[#E2E8F0] px-3 text-sm text-[#0F172A]"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-[#0F172A]">Colour</label>
              <input
                type="text"
                value={editColour}
                onChange={(e) => setEditColour(e.target.value)}
                className="h-9 w-full rounded-md border border-[#E2E8F0] px-3 text-sm text-[#0F172A]"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium text-[#0F172A]">Brand</label>
              <input
                type="text"
                value={editBrand}
                onChange={(e) => setEditBrand(e.target.value)}
                className="h-9 w-full rounded-md border border-[#E2E8F0] px-3 text-sm text-[#0F172A]"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="font-medium text-[#0F172A]">Description</label>
            <textarea
              rows={3}
              required
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              className="w-full rounded-md border border-[#E2E8F0] p-2.5 text-sm text-[#0F172A]"
            />
          </div>
          <div className="space-y-1">
            <label className="font-medium text-[#0F172A]">
              Private Identifying Details
            </label>
            <textarea
              rows={2}
              value={editPrivate}
              onChange={(e) => setEditPrivate(e.target.value)}
              className="w-full rounded-md border border-[#E2E8F0] p-2.5 text-sm text-[#0F172A]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditReport(null)}
            >
              Close
            </Button>
            <Button type="submit" disabled={actionLoading}>
              {actionLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Changes
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Cancel Confirmation Dialog */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => !open && setCancelTarget(null)}
        title="Cancel Report"
        description={
          cancelTarget
            ? `Are you sure you want to cancel ${cancelTarget.case_code} (${cancelTarget.title})?`
            : undefined
        }
      >
        <div className="space-y-4 text-xs text-[#64748B]">
          {actionError && (
            <p className="rounded border border-[#FEE2E2] bg-[#FEF2F2] p-2 text-[#DC2626]">
              {actionError}
            </p>
          )}
          <p>
            Cancelling marks this case as closed and removes it from active
            matching.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCancelTarget(null)}
            >
              Keep Report
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={actionLoading}
              onClick={handleConfirmCancel}
            >
              {actionLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Confirm Cancel
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
