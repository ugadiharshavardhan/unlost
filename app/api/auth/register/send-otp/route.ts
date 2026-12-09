import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createServerOtpChallenge,
  findAuthUserByEmail,
  generateNumericOtp,
  OTP_TTL_MS,
  REG_OTP_COOKIE,
  sealOtpToken,
  signChallengeCookie,
} from "@/services/auth-otp.service";
import { sendOtpEmail } from "@/services/email.service";
import {
  checkDistributedRateLimit,
  rateLimitResponse,
} from "@/utils/rate-limit";

const SendRegisterOtpSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name.").max(120),
  email: z.string().trim().email("Please enter a valid email address.").max(160),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password must be 128 characters or fewer."),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = SendRegisterOtpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid registration details." },
      { status: 400 }
    );
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const rl = await checkDistributedRateLimit({
    key: `reg_otp:${normalizedEmail}`,
    limit: 5,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(
      rl.retryAfterSeconds,
      "Too many OTP requests. Please wait a minute and try again."
    );
  }

  const existing = await findAuthUserByEmail(normalizedEmail);
  if (existing) {
    return NextResponse.json(
      {
        error:
          "This email is already registered. Please sign in or use Forgot Password.",
        code: "EMAIL_ALREADY_REGISTERED",
      },
      { status: 409 }
    );
  }

  const otp = generateNumericOtp();
  const encryptedPayload = sealOtpToken({
    fullName: parsed.data.fullName,
    password: parsed.data.password,
  });

  const challenge = await createServerOtpChallenge({
    purpose: "register",
    email: normalizedEmail,
    otp,
    encryptedPayload,
  });

  if ("error" in challenge) {
    return NextResponse.json(
      { error: "Unable to initialize verification challenge." },
      { status: 500 }
    );
  }

  const emailResult = await sendOtpEmail({
    to: normalizedEmail,
    otp,
    purpose: "register",
    fullName: parsed.data.fullName,
  });

  if (!emailResult.sent) {
    return NextResponse.json(
      { error: emailResult.message, provider: emailResult.provider },
      { status: 503 }
    );
  }

  const cookieStore = await cookies();
  cookieStore.set(
    REG_OTP_COOKIE,
    signChallengeCookie({
      challengeId: challenge.challengeId,
      email: normalizedEmail,
      purpose: "register",
    }),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: Math.floor(OTP_TTL_MS / 1000),
    }
  );

  return NextResponse.json({
    success: true,
    message: `A 6-digit verification code was sent to ${normalizedEmail}.`,
  });
}
