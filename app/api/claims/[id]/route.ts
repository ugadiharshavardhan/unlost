import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getClaimForUser, submitClaimAnswers } from "@/services/claims.service";
import { GeminiServiceError } from "@/services/gemini.service";
import { checkRateLimit } from "@/utils/rate-limit";

export const maxDuration = 60;

export async function GET(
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
    key: `claim_read:${user.id}`,
    limit: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many verification submissions. Please wait a minute." },
      { status: 429 }
    );
  }

  const { id } = await context.params;
  const claim = await getClaimForUser({ claimId: id, userId: user.id });

  if (!claim) {
    return NextResponse.json(
      { error: "Claim not found or access denied." },
      { status: 404 }
    );
  }

  return NextResponse.json({ claim });
}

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

  const rl = checkRateLimit({
    key: `claim_submit:${user.id}`,
    limit: 10,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many verification submissions. Please wait a minute." },
      { status: 429 }
    );
  }

  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const result = await submitClaimAnswers({
      claimId: id,
      userId: user.id,
      payload: body,
    });

    if (result.error) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json({ claim: result.claim });
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Unable to evaluate verification answers right now." },
      { status: 500 }
    );
  }
}
