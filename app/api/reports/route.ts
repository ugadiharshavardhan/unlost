import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  createReportWithImages,
  listUserReports,
} from "@/services/reports.service";
import { runInvestigationPipeline } from "@/services/investigation.service";
import {
  checkDistributedRateLimit,
  rateLimitResponse,
} from "@/utils/rate-limit";

export const maxDuration = 60;

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = await checkDistributedRateLimit({
    key: `reports_create:${user.id}`,
    limit: 12,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(
      rl.retryAfterSeconds,
      "Too many report submissions. Please wait a minute before trying again."
    );
  }

  const reports = await listUserReports(user.id);
  return NextResponse.json({ reports });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = await checkDistributedRateLimit({
    key: `reports_create:${user.id}`,
    limit: 12,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(
      rl.retryAfterSeconds,
      "Too many report submissions. Please wait a minute before trying again."
    );
  }

  try {
    const formData = await request.formData();
    const rawPayload = formData.get("payload");
    if (typeof rawPayload !== "string") {
      return NextResponse.json(
        { error: "Missing report payload." },
        { status: 400 }
      );
    }

    const payload = JSON.parse(rawPayload);
    const files = formData
      .getAll("images")
      .filter((entry): entry is File => entry instanceof File && entry.size > 0);

    const fallbackName =
      (typeof user.user_metadata?.full_name === "string" &&
        user.user_metadata.full_name.trim()) ||
      user.email?.split("@")[0] ||
      "Investigator";

    const result = await createReportWithImages({
      userId: user.id,
      userFallbackName: fallbackName,
      payload,
      files,
    });

    if (result.error || !result.report) {
      return NextResponse.json(
        { error: result.error ?? "Failed to create report." },
        { status: result.status }
      );
    }

    // Awaited, bounded autonomous Vision + Detective investigation pipeline
    const investigation = await runInvestigationPipeline({
      reportId: result.report.id,
    });

    const { data: refreshed } = await supabase
      .from("item_reports")
      .select("extracted_attributes, processing_status, case_status")
      .eq("id", result.report.id)
      .maybeSingle();

    return NextResponse.json(
      {
        report: refreshed ? { ...result.report, ...refreshed } : result.report,
        investigation,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[POST /api/reports] Unexpected error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Unexpected server error while submitting report.",
      },
      { status: 500 }
    );
  }
}
