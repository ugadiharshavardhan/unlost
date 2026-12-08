import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runInvestigationPipeline } from "@/services/investigation.service";

export const maxDuration = 60;

export async function POST(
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
  const { data: report } = await supabase
    .from("item_reports")
    .select("id, owner_id")
    .eq("id", id)
    .eq("owner_id", user.id)
    .maybeSingle();

  if (!report) {
    return NextResponse.json(
      { error: "Report not found or access denied." },
      { status: 404 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const forceVision = Boolean(body?.forceVision);

  const investigation = await runInvestigationPipeline({
    reportId: id,
    forceVision,
  });

  if (investigation.status === "failed") {
    return NextResponse.json(
      { error: investigation.error ?? "Investigation failed.", investigation },
      { status: 502 }
    );
  }

  return NextResponse.json({ investigation });
}
