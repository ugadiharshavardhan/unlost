import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { decideClaimByFinder } from "@/services/claims.service";
import {
  checkDistributedRateLimit,
  rateLimitResponse,
} from "@/utils/rate-limit";

const UuidSchema = z.string().uuid("Invalid claim ID.");

const FinderDecisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
});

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

  const rl = await checkDistributedRateLimit({
    key: `approve:${user.id}`,
    limit: 15,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(
      rl.retryAfterSeconds,
      "Too many requests. Please wait before trying again."
    );
  }

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid claim ID." }, { status: 400 });
  }
  const body = await request.json().catch(() => null);
  const parsed = FinderDecisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Specify decision: 'approve' or 'reject'." },
      { status: 400 }
    );
  }

  const result = await decideClaimByFinder({
    claimId: id,
    userId: user.id,
    decision: parsed.data.decision,
  });

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ claim: result.claim });
}
