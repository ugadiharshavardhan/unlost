import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { initiateClaimVerification } from "@/services/claims.service";
import { GeminiServiceError } from "@/services/gemini.service";
import { checkRateLimit } from "@/utils/rate-limit";

export const maxDuration = 60;

export async function POST(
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

  const rl = checkRateLimit({
    key: `verify:${user.id}`,
    limit: 10,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before initiating another verification." },
      { status: 429 }
    );
  }

  try {
    const { id } = await context.params;
    const result = await initiateClaimVerification({
      matchId: id,
      userId: user.id,
    });

    if (result.error || !result.claimId) {
      return NextResponse.json(
        { error: result.error ?? "Unable to initiate ownership verification." },
        { status: result.status }
      );
    }

    return NextResponse.json({
      success: true,
      claimId: result.claimId,
      status: "verifying",
    });
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Unable to initiate ownership verification." },
      { status: 500 }
    );
  }
}
