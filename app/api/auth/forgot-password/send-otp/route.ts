import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createServerOtpChallenge,
  findAuthUserByEmail,
  generateNumericOtp,
  OTP_TTL_MS,
  RESET_OTP_COOKIE,
  signChallengeCookie,
} from "@/services/auth-otp.service";
import { sendOtpEmail } from "@/services/email.service";
import {
  checkDistributedRateLimit,
  rateLimitResponse,
} from "@/utils/rate-limit";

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
  const rl = await checkDistributedRateLimit({
    key: `forgot_otp:${normalizedEmail}`,
    limit: 5,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(
      rl.retryAfterSeconds,
      "Too many reset requests. Please wait a minute before retrying."
    );
  }

  const user = await findAuthUserByEmail(normalizedEmail);
  if (!user) {
    // Prevent account enumeration: return uniform generic 200 response
    return NextResponse.json({
      success: true,
      message: `If an account exists for ${normalizedEmail}, a 6-digit password reset code has been sent.`,
    });
  }

  const otp = generateNumericOtp();
  const challenge = await createServerOtpChallenge({
    purpose: "forgot_password",
    email: normalizedEmail,
    userId: user.id,
    otp,
  });

  if ("error" in challenge) {
    return NextResponse.json(
      { error: "Unable to initialize password reset challenge." },
      { status: 500 }
    );
  }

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

  const cookieStore = await cookies();
  cookieStore.set(
    RESET_OTP_COOKIE,
    signChallengeCookie({
      challengeId: challenge.challengeId,
      email: normalizedEmail,
      purpose: "forgot_password",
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
    message: `If an account exists for ${normalizedEmail}, a 6-digit password reset code has been sent.`,
  });
}
