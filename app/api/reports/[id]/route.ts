import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  cancelUserReport,
  updateUserReport,
} from "@/services/reports.service";
import { runInvestigationPipeline } from "@/services/investigation.service";
import {
  checkDistributedRateLimit,
  rateLimitResponse,
} from "@/utils/rate-limit";

const UuidSchema = z.string().uuid("Invalid report ID.");

export const maxDuration = 60;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid report ID." }, { status: 400 });
  }

  const rl = await checkDistributedRateLimit({
    key: `reports_update:${user.id}`,
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSeconds);
  }

  const body = await request.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const result = await updateUserReport({
    userId: user.id,
    reportId: id,
    payload: body,
  });

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  // Re-run bounded Detective investigation when report metadata is updated
  const investigation = await runInvestigationPipeline({
    reportId: id,
  });

  return NextResponse.json({ report: result.report, investigation });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid report ID." }, { status: 400 });
  }

  const result = await cancelUserReport({
    userId: user.id,
    reportId: id,
  });

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ success: true });
}
