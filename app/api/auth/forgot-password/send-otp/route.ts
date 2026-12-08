import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  findAuthUserByEmail,
  generateNumericOtp,
  hashAuthOtp,
  OTP_TTL_MS,
  RESET_OTP_COOKIE,
  sealOtpToken,
  type PendingResetToken,
} from "@/services/auth-otp.service";
import { sendOtpEmail } from "@/services/email.service";
import { checkRateLimit } from "@/utils/rate-limit";

const ForgotSendSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address.").max(160),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = ForgotSendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid email address." },
      { status: 400 }
    );
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const rl = checkRateLimit({
    key: `forgot_otp:${normalizedEmail}`,
    limit: 5,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many reset requests. Please wait a minute before retrying." },
      { status: 429 }
    );
  }

  const user = await findAuthUserByEmail(normalizedEmail);
  if (!user) {
    return NextResponse.json(
      { error: "No account is registered with this email address." },
      { status: 404 }
    );
  }

  const otp = generateNumericOtp();
  const emailResult = await sendOtpEmail({
    to: normalizedEmail,
    otp,
    purpose: "forgot_password",
  });

  if (!emailResult.sent) {
    return NextResponse.json(
      { error: emailResult.message, provider: emailResult.provider },
      { status: 503 }
    );
  }

  const pending: PendingResetToken = {
    userId: user.id,
    email: normalizedEmail,
    otpHash: hashAuthOtp(otp, "forgot_password", normalizedEmail),
    expiresAt: Date.now() + OTP_TTL_MS,
    attempts: 0,
    verified: false,
  };

  const cookieStore = await cookies();
  cookieStore.set(RESET_OTP_COOKIE, sealOtpToken(pending), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(OTP_TTL_MS / 1000),
  });

  return NextResponse.json({
    success: true,
    message: `A 6-digit password reset code was sent to ${normalizedEmail}.`,
  });
}
