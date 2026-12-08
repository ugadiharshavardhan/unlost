import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  MAX_OTP_ATTEMPTS,
  RESET_OTP_COOKIE,
  RESET_VERIFIED_TTL_MS,
  sealOtpToken,
  unsealOtpToken,
  verifyAuthOtpHash,
  type PendingResetToken,
} from "@/services/auth-otp.service";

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
  const pending = unsealOtpToken<PendingResetToken>(
    cookieStore.get(RESET_OTP_COOKIE)?.value
  );

  if (!pending) {
    return NextResponse.json(
      { error: "No active password reset session found. Please request a new OTP." },
      { status: 400 }
    );
  }

  if (Date.now() > pending.expiresAt) {
    cookieStore.delete(RESET_OTP_COOKIE);
    return NextResponse.json(
      { error: "This reset code has expired. Please request a new 6-digit code." },
      { status: 400 }
    );
  }

  if (pending.attempts >= MAX_OTP_ATTEMPTS) {
    cookieStore.delete(RESET_OTP_COOKIE);
    return NextResponse.json(
      { error: "Maximum OTP attempts reached. Please request a new code." },
      { status: 429 }
    );
  }

  const isValid = verifyAuthOtpHash(
    parsed.data.otp,
    "forgot_password",
    pending.email,
    pending.otpHash
  );

  if (!isValid) {
    const nextAttempts = pending.attempts + 1;
    const remaining = Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts);
    if (remaining === 0) {
      cookieStore.delete(RESET_OTP_COOKIE);
      return NextResponse.json(
        {
          error:
            "Invalid 6-digit OTP and maximum attempts reached. Please request a new code.",
        },
        { status: 429 }
      );
    }

    const updated: PendingResetToken = {
      ...pending,
      attempts: nextAttempts,
    };
    const remainingSec = Math.max(
      30,
      Math.floor((pending.expiresAt - Date.now()) / 1000)
    );
    cookieStore.set(RESET_OTP_COOKIE, sealOtpToken(updated), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: remainingSec,
    });

    return NextResponse.json(
      {
        error: `Invalid 6-digit OTP code. ${remaining} attempt(s) remaining.`,
      },
      { status: 400 }
    );
  }

  const verifiedToken: PendingResetToken = {
    ...pending,
    verified: true,
    expiresAt: Date.now() + RESET_VERIFIED_TTL_MS,
  };

  cookieStore.set(RESET_OTP_COOKIE, sealOtpToken(verifiedToken), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(RESET_VERIFIED_TTL_MS / 1000),
  });

  return NextResponse.json({
    success: true,
    message: "OTP verified. You can now set your new password.",
  });
}
