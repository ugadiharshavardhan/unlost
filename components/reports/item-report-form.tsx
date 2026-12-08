"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  ImagePlus,
  Loader2,
  Lock,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LocationPicker } from "@/components/maps/location-picker";
import type { VisionAnalysis } from "@/types/ai";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  CATEGORY_LABELS,
  ITEM_CATEGORIES,
  MAX_IMAGES_PER_REPORT,
  MAX_IMAGE_SIZE_BYTES,
  type ItemCategory,
  type ReportType,
} from "@/types/reports";
import { cn } from "@/lib/utils";

interface ImagePreviewItem {
  id: string;
  file: File;
  previewUrl: string;
}

interface ItemReportFormProps {
  reportType: ReportType;
}

export function ItemReportForm({ reportType }: ItemReportFormProps) {
  const router = useRouter();
  const pathname = usePathname();
  const isFound = reportType === "FOUND";

  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<ItemCategory>("electronics");
  const [description, setDescription] = React.useState("");
  const [colour, setColour] = React.useState("");
  const [brand, setBrand] = React.useState("");
  const [distinctiveCharacteristics, setDistinctiveCharacteristics] =
    React.useState("");
  const [eventTimestamp, setEventTimestamp] = React.useState("");

  React.useEffect(() => {
    queueMicrotask(() => {
      const now = new Date();
      now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
      setEventTimestamp((prev) => prev || now.toISOString().slice(0, 16));
    });
  }, []);

  const [locationName, setLocationName] = React.useState("");
  const [latitude, setLatitude] = React.useState<number | null>(null);
  const [longitude, setLongitude] = React.useState<number | null>(null);
  const [privateDetails, setPrivateDetails] = React.useState("");
  const [showOptionalDetails, setShowOptionalDetails] = React.useState(false);

  const [images, setImages] = React.useState<ImagePreviewItem[]>([]);
  const [isDragging, setIsDragging] = React.useState(false);

  // Vision Agent UI state
  const [analyzing, setAnalyzing] = React.useState(false);
  const [aiError, setAiError] = React.useState<string | null>(null);
  const [visionAnalysis, setVisionAnalysis] =
    React.useState<VisionAnalysis | null>(null);

  const [submitting, setSubmitting] = React.useState(false);
  const [progressLabel, setProgressLabel] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [submissionResult, setSubmissionResult] = React.useState<{
    caseCode: string;
    investigationStatus?: string;
    candidatesEvaluated?: number;
    strongMatchesFound?: number;
    investigationError?: string;
  } | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    return () => {
      images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    };
  }, [images]);

  function addFiles(fileList: FileList | null) {
    if (!fileList) return;
    setError(null);
    setAiError(null);

    const incoming = Array.from(fileList);
    if (images.length + incoming.length > MAX_IMAGES_PER_REPORT) {
      setError(`You can upload at most ${MAX_IMAGES_PER_REPORT} photographs.`);
      return;
    }

    const nextItems: ImagePreviewItem[] = [];
    for (const file of incoming) {
      if (
        !ALLOWED_IMAGE_MIME_TYPES.includes(
          file.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number]
        )
      ) {
        setError(
          `"${file.name}" is not a supported format. Use JPEG, PNG, or WebP.`
        );
        return;
      }
      if (file.size > MAX_IMAGE_SIZE_BYTES) {
        setError(`"${file.name}" exceeds the 5 MB limit.`);
        return;
      }
      nextItems.push({
        id: `${file.name}-${Date.now()}-${Math.random()}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    setImages((prev) => [...prev, ...nextItems]);
    setVisionAnalysis(null);
  }

  function removeImage(id: string) {
    setImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
    setVisionAnalysis(null);
  }

  async function handleAnalyzeWithAi() {
    if (images.length === 0) return;
    setAnalyzing(true);
    setAiError(null);

    try {
      const formData = new FormData();
      formData.append("reportType", reportType);
      if (title.trim() || description.trim()) {
        formData.append(
          "userHint",
          [title.trim(), description.trim()].filter(Boolean).join(" — ")
        );
      }
      images.forEach((img) => formData.append("images", img.file));

      const response = await fetch("/api/reports/analyze", {
        method: "POST",
        body: formData,
      });

      const body = await response.json();
      if (!response.ok || !body.analysis) {
        setAiError(
          body.error ??
            "AI image analysis failed. You can retry or fill fields manually."
        );
        setAnalyzing(false);
        return;
      }

      const analysis = body.analysis as VisionAnalysis;
      setVisionAnalysis(analysis);

      setTitle(analysis.suggestedTitle);
      setCategory(analysis.category);
      if (analysis.primaryColour && analysis.primaryColour !== "unknown") {
        const colours = [
          analysis.primaryColour,
          ...analysis.secondaryColours,
        ].filter(Boolean);
        setColour(colours.join(", "));
      }
      if (analysis.brand) {
        setBrand(analysis.brand);
      }
      if (analysis.distinctiveFeatures.length > 0 || analysis.visibleDamage) {
        const features = [
          ...analysis.distinctiveFeatures,
          analysis.visibleDamage ? `Damage: ${analysis.visibleDamage}` : null,
        ].filter(Boolean);
        setDistinctiveCharacteristics(features.join("; "));
      }
      setDescription(analysis.suggestedDescription);
      setAnalyzing(false);
    } catch {
      setAiError("Network error during AI vision analysis. Please retry.");
      setAnalyzing(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmissionResult(null);

    if (title.trim().length < 3) {
      setError("Item name must be at least 3 characters.");
      return;
    }
    if (description.trim().length < 10) {
      setError("Please provide a description of at least 10 characters.");
      return;
    }
    if (locationName.trim().length < 2) {
      setError("Please enter the location name.");
      return;
    }
    if (isFound && privateDetails.trim().length < 3) {
      setError(
        "Found reports require private identifying details for ownership verification."
      );
      return;
    }

    if (latitude === null || longitude === null) {
      setError(
        `Please pin the exact ${reportType === "LOST" ? "lost" : "found"} location on the map.`
      );
      return;
    }

    setSubmitting(true);
    setProgressLabel(
      visionAnalysis
        ? "Saving report and searching for matches..."
        : "Saving report, extracting AI details & searching for matches..."
    );

    try {
      const payload = {
        reportType,
        title: title.trim(),
        category,
        description: description.trim(),
        colour: colour.trim() || null,
        brand: brand.trim() || null,
        distinctiveCharacteristics: distinctiveCharacteristics.trim() || null,
        locationName: locationName.trim(),
        latitude,
        longitude,
        eventTimestamp: new Date(eventTimestamp).toISOString(),
        privateIdentifyingDetails: privateDetails.trim() || null,
        extractedAttributes: visionAnalysis ?? null,
      };

      const formData = new FormData();
      formData.append("payload", JSON.stringify(payload));
      images.forEach((img) => formData.append("images", img.file));

      const response = await fetch("/api/reports", {
        method: "POST",
        body: formData,
      });

      const body = await response.json();
      if (!response.ok) {
        setError(body.error ?? "Failed to submit report.");
        setSubmitting(false);
        setProgressLabel(null);
        return;
      }

      setSubmissionResult({
        caseCode: body.report?.case_code ?? "Submitted",
        investigationStatus: body.investigation?.status,
        candidatesEvaluated: body.investigation?.candidatesEvaluated,
        strongMatchesFound: body.investigation?.strongMatchesFound,
        investigationError: body.investigation?.error,
      });

      setTitle("");
      setDescription("");
      setColour("");
      setBrand("");
      setDistinctiveCharacteristics("");
      setLocationName("");
      setLatitude(null);
      setLongitude(null);
      setPrivateDetails("");
      setVisionAnalysis(null);
      images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
      setImages([]);
      setSubmitting(false);
      setProgressLabel(null);
      router.push(
        pathname.startsWith("/dashboard") ? "/dashboard/reports" : "/my-reports"
      );
      router.refresh();
    } catch {
      setError("Network error while submitting report. Please try again.");
      setSubmitting(false);
      setProgressLabel(null);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-4xl space-y-5">
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#DC2626]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {submissionResult && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5 text-xs text-[#16A34A]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">
                {isFound ? "Found" : "Lost"} report submitted (
                {submissionResult.caseCode})
              </p>
              {submissionResult.investigationStatus === "failed" ? (
                <p className="mt-0.5 text-[#D97706]">
                  Report saved, but AI processing failed:{" "}
                  {submissionResult.investigationError}. Retry anytime in My
                  Reports.
                </p>
              ) : (
                <p className="mt-0.5">
                  AI checked {submissionResult.candidatesEvaluated ?? 0}{" "}
                  candidate(s) and identified{" "}
                  {submissionResult.strongMatchesFound ?? 0} strong match(es).
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(submissionResult.strongMatchesFound ?? 0) > 0 && (
              <Link
                href="/dashboard/matches"
                className="inline-flex h-8 items-center justify-center rounded-lg bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                Review Matches
              </Link>
            )}
            <Link
              href="/dashboard/reports"
              className="inline-flex h-8 items-center justify-center rounded-lg bg-[#16A34A] px-3 text-xs font-medium text-white hover:bg-[#15803D]"
            >
              My Reports
            </Link>
          </div>
        </div>
      )}

      {/* Step 1: Photo Upload + Instant AI Extraction */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-sm">
            <span>1. Upload Photo (Optional — AI Auto-Fills Details)</span>
            {images.length > 0 && (
              <span className="font-mono text-xs font-normal text-[#475569]">
                {images.length}/{MAX_IMAGES_PER_REPORT}
              </span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              addFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors",
              isDragging
                ? "border-[#2563EB] bg-[#EFF6FF]"
                : "border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#94A3B8]"
            )}
          >
            <ImagePlus className="h-6 w-6 text-[#2563EB]" />
            <p className="mt-2 text-xs font-medium text-[#0F172A]">
              Drag and drop a photo, or click to select
            </p>
            <p className="mt-1 text-[11px] text-[#475569]">
              JPEG, PNG, WebP · up to 5 MB each
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => addFiles(e.target.files)}
              className="hidden"
            />
          </div>

          {images.length > 0 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {images.map((img) => (
                  <div
                    key={img.id}
                    className="relative overflow-hidden rounded-lg border border-[#E2E8F0] bg-white"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.previewUrl}
                      alt={img.file.name}
                      className="h-24 w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeImage(img.id)}
                      className="absolute right-1.5 top-1.5 rounded-md bg-white/90 p-1 text-[#DC2626] border border-[#E2E8F0]"
                      aria-label={`Remove ${img.file.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3">
                <div className="text-xs">
                  <p className="font-semibold text-[#0F172A] flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
                    Auto-fill details from photo
                  </p>
                  <p className="text-[11px] text-[#475569]">
                    {analyzing
                      ? "Analysing photo with Gemini Vision..."
                      : visionAnalysis
                        ? `Extracted (${visionAnalysis.imageQualityAssessment} image) — review below.`
                        : "Save time by letting AI populate name, category, colour, and description."}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={analyzing || submitting}
                  onClick={handleAnalyzeWithAi}
                >
                  {analyzing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  {analyzing ? "Analysing..." : "Analyse with AI"}
                </Button>
              </div>

              {aiError && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2.5 text-xs text-[#DC2626]">
                  {aiError}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Step 2: Essential Item Details */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle>2. Item Details</CardTitle>
          {visionAnalysis && (
            <Badge variant="teal">AI Auto-Filled — Editable</Badge>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="item-title"
                className="text-xs font-medium text-[#0F172A]"
              >
                Item Name <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="item-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  isFound
                    ? "e.g., Stainless Steel Water Bottle"
                    : "e.g., Black Wireless Headphones"
                }
                className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="item-category"
                className="text-xs font-medium text-[#0F172A]"
              >
                Category <span className="text-[#DC2626]">*</span>
              </label>
              <select
                id="item-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ItemCategory)}
                className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
              >
                {ITEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="item-colour"
                className="text-xs font-medium text-[#0F172A]"
              >
                Colour
              </label>
              <input
                id="item-colour"
                type="text"
                value={colour}
                onChange={(e) => setColour(e.target.value)}
                placeholder="e.g., Matte Black, Navy Blue"
                className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="item-location"
                className="text-xs font-medium text-[#0F172A]"
              >
                {isFound ? "Where Found" : "Last Seen Location"}{" "}
                <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="item-location"
                type="text"
                required
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="e.g., Central Library Level 2"
                className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="item-date"
                className="text-xs font-medium text-[#0F172A]"
              >
                {isFound ? "Date & Time Found" : "Date & Time Lost"}{" "}
                <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="item-date"
                type="datetime-local"
                required
                value={eventTimestamp}
                onChange={(e) => setEventTimestamp(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="item-description"
                className="text-xs font-medium text-[#0F172A]"
              >
                Description <span className="text-[#DC2626]">*</span>
              </label>
              <textarea
                id="item-description"
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief description of the item, condition, and context..."
                className="w-full rounded-lg border border-[#E2E8F0] bg-white p-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
              />
            </div>
          </div>

          {/* Private Verification Evidence */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2">
            <label
              htmlFor="private-details"
              className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]"
            >
              <Lock className="h-3.5 w-3.5 text-[#2563EB]" />
              {isFound
                ? "Private Verification Detail (Required — Never Public)"
                : "Private Ownership Clue (Optional — Never Public)"}
              {isFound && <span className="text-[#DC2626]">*</span>}
            </label>
            <p className="text-[11px] text-[#475569]">
              {isFound
                ? "Used strictly by AI to verify the rightful owner. Never shown on public listings."
                : "Optional hidden detail (e.g., inside engraving, enclosed card name, lock-screen photo)."}
            </p>
            <input
              id="private-details"
              type="text"
              required={isFound}
              value={privateDetails}
              onChange={(e) => setPrivateDetails(e.target.value)}
              placeholder={
                isFound
                  ? "e.g., Red sticker inside lid, initials 'A.M.' on tag"
                  : "e.g., Cracked corner protector, custom sticker inside"
              }
              className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          {/* Mandatory Map Pin Location */}
          <div className="space-y-2 border-t border-[#E2E8F0] pt-4">
            <label className="text-xs font-medium text-[#0F172A]">
              Exact {reportType === "LOST" ? "Lost" : "Found"} Map Location{" "}
              <span className="text-[#DC2626]">*</span>
            </label>
            <LocationPicker
              latitude={latitude}
              longitude={longitude}
              onChange={({ latitude: lat, longitude: lng }) => {
                setLatitude(lat);
                setLongitude(lng);
              }}
            />
          </div>

          {/* Optional Brand & Marks Toggle */}
          <div className="border-t border-[#E2E8F0] pt-3">
            <button
              type="button"
              onClick={() => setShowOptionalDetails((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
            >
              {showOptionalDetails
                ? "Hide optional brand & marks"
                : "Add brand or distinctive marks (optional)"}
              {showOptionalDetails ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            {showOptionalDetails && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#0F172A]">
                    Brand
                  </label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="e.g., Sony, Apple, Herschel"
                    className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#0F172A]">
                    Distinctive Visible Marks
                  </label>
                  <input
                    type="text"
                    value={distinctiveCharacteristics}
                    onChange={(e) =>
                      setDistinctiveCharacteristics(e.target.value)
                    }
                    placeholder="e.g., Scuff on zipper, mountain decal"
                    className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A]"
                  />
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-xs text-[#475569]">
          {progressLabel ? (
            <span className="inline-flex items-center gap-2 text-[#2563EB]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {progressLabel}
            </span>
          ) : (
            "Private evidence stays hidden until ownership verification."
          )}
        </span>

        <Button type="submit" size="lg" disabled={submitting || analyzing}>
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {isFound ? "Submit Found Report" : "Submit Lost Report"}
        </Button>
      </div>
    </form>
  );
}
