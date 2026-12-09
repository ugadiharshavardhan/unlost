import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  consumeServerOtpChallenge,
  RESET_OTP_COOKIE,
  verifyChallengeCookie,
} from "@/services/auth-otp.service";
import {
  checkDistributedRateLimit,
  rateLimitResponse,
} from "@/utils/rate-limit";

const ResetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, "New password must be at least 8 characters.")
      .max(128, "Password must be 128 characters or fewer."),
    confirmPassword: z.string().min(8),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = ResetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid password details." },
      { status: 400 }
    );
  }

  const cookieStore = await cookies();
  const signed = verifyChallengeCookie(
    cookieStore.get(RESET_OTP_COOKIE)?.value,
    "forgot_password"
  );

  if (!signed) {
    return NextResponse.json(
      { error: "OTP verification is required before resetting your password." },
      { status: 403 }
    );
  }

  const rl = await checkDistributedRateLimit({
    key: `forgot_reset:${signed.challengeId}`,
    limit: 5,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSeconds);
  }

  const consumed = await consumeServerOtpChallenge({
    challengeId: signed.challengeId,
    purpose: "forgot_password",
  });

  cookieStore.delete(RESET_OTP_COOKIE);

  if (consumed.status !== "CONSUMED_OK" || !consumed.userId) {
    return NextResponse.json(
      {
        error:
          "Password reset session expired, unverified, or already used. Please request a new OTP.",
      },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const { error: updateErr } = await admin.auth.admin.updateUserById(
    consumed.userId,
    { password: parsed.data.password }
  );

  if (updateErr) {
    return NextResponse.json(
      { error: updateErr.message || "Failed to update password." },
      { status: 500 }
    );
  }

  const supabase = await createClient();
  const { error: signInErr } = await supabase.auth.signInWithPassword({
    email: consumed.email,
    password: parsed.data.password,
  });

  if (signInErr) {
    return NextResponse.json({
      success: true,
      redirectTo: "/login",
      message: "Your password has been updated. Please sign in.",
    });
  }

  return NextResponse.json({
    success: true,
    redirectTo: "/",
    message: "Your password has been updated.",
  });
}
