import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  RESET_OTP_COOKIE,
  verifyChallengeCookie,
  verifyServerOtpChallenge,
} from "@/services/auth-otp.service";
import {
  checkDistributedRateLimit,
  rateLimitResponse,
} from "@/utils/rate-limit";

const ForgotVerifySchema = z.object({
  otp: z.string().trim().regex(/^\d{6}$/, "Please enter the 6-digit OTP code."),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = ForgotVerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid 6-digit OTP code." },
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
      {
        error:
          "No active password reset session found. Please request a new OTP.",
      },
      { status: 400 }
    );
  }

  const rl = await checkDistributedRateLimit({
    key: `forgot_verify:${signed.challengeId}`,
    limit: 10,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSeconds);
  }

  const verifyResult = await verifyServerOtpChallenge({
    challengeId: signed.challengeId,
    purpose: "forgot_password",
    email: signed.email,
    otp: parsed.data.otp,
  });

  if (verifyResult.status === "EXPIRED") {
    cookieStore.delete(RESET_OTP_COOKIE);
    return NextResponse.json(
      { error: "This reset code has expired. Please request a new 6-digit code." },
      { status: 400 }
    );
  }

  if (verifyResult.status === "LOCKED") {
    cookieStore.delete(RESET_OTP_COOKIE);
    return NextResponse.json(
      { error: "Maximum OTP attempts reached. Please request a new code." },
      { status: 429 }
    );
  }

  if (verifyResult.status === "INVALID") {
    return NextResponse.json(
      {
        error: `Invalid 6-digit OTP code. ${verifyResult.attemptsRemaining} attempt(s) remaining.`,
      },
      { status: 400 }
    );
  }

  if (verifyResult.status !== "VERIFIED") {
    cookieStore.delete(RESET_OTP_COOKIE);
    return NextResponse.json(
      { error: "Reset challenge is invalid or already consumed." },
      { status: 400 }
    );
  }

  return NextResponse.json({
    success: true,
    message: "OTP verified. You can now set your new password.",
  });
}
