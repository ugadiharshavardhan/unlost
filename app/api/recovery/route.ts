import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  confirmOwnerReceipt,
  confirmSafeReturn,
  generateHandoffCode,
  listRecoveryCasesForUser,
  updatePickupArrangement,
} from "@/services/recovery.service";
import {
  checkDistributedRateLimit,
  rateLimitResponse,
} from "@/utils/rate-limit";

const RecoveryActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("generate_code"),
    claimId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("update_pickup"),
    claimId: z.string().uuid(),
    pickupLocation: z.string().trim().min(3).max(200),
    pickupTime: z.string().optional().nullable(),
    handoverNotes: z.string().trim().max(400).optional().nullable(),
  }),
  z.object({
    action: z.literal("confirm_owner"),
    claimId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("confirm_return"),
    claimId: z.string().uuid(),
    code: z.string().trim().regex(/^\d{6}$/, "Code must be 6 digits."),
  }),
]);

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cases = await listRecoveryCasesForUser(user.id);
  return NextResponse.json({ cases });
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
    key: `recovery:${user.id}`,
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(
      rl.retryAfterSeconds,
      "Too many recovery requests. Please wait a minute."
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = RecoveryActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid recovery request." },
      { status: 400 }
    );
  }

  if (parsed.data.action === "generate_code") {
    const result = await generateHandoffCode({
      claimId: parsed.data.claimId,
      userId: user.id,
    });
    if (result.error) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }
    return NextResponse.json({
      code: result.code,
      expiresAt: result.expiresAt,
    });
  }

  if (parsed.data.action === "update_pickup") {
    const result = await updatePickupArrangement({
      claimId: parsed.data.claimId,
      userId: user.id,
      pickupLocation: parsed.data.pickupLocation,
      pickupTime: parsed.data.pickupTime,
      handoverNotes: parsed.data.handoverNotes,
    });
    if (result.error) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }
    return NextResponse.json({ success: true });
  }

  if (parsed.data.action === "confirm_owner") {
    const result = await confirmOwnerReceipt({
      claimId: parsed.data.claimId,
      userId: user.id,
    });
    if (result.error) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }
    return NextResponse.json({
      success: true,
      resolved: Boolean(result.resolved),
    });
  }

  const result = await confirmSafeReturn({
    claimId: parsed.data.claimId,
    userId: user.id,
    code: parsed.data.code,
  });

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({
    success: true,
    resolved: Boolean(result.resolved),
  });
}
