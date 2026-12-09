import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  consumeServerOtpChallenge,
  findAuthUserByEmail,
  REG_OTP_COOKIE,
  unsealOtpToken,
  verifyChallengeCookie,
  verifyServerOtpChallenge,
} from "@/services/auth-otp.service";
import {
  checkDistributedRateLimit,
  rateLimitResponse,
} from "@/utils/rate-limit";

const VerifyRegisterOtpSchema = z.object({
  otp: z.string().trim().regex(/^\d{6}$/, "Please enter the 6-digit OTP code."),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = VerifyRegisterOtpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid 6-digit OTP code." },
      { status: 400 }
    );
  }

  const cookieStore = await cookies();
  const signed = verifyChallengeCookie(
    cookieStore.get(REG_OTP_COOKIE)?.value,
    "register"
  );

  if (!signed) {
    return NextResponse.json(
      {
        error:
          "No active registration verification session found. Please submit your details again.",
      },
      { status: 400 }
    );
  }

  const rl = await checkDistributedRateLimit({
    key: `reg_verify:${signed.challengeId}`,
    limit: 10,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSeconds);
  }

  const verifyResult = await verifyServerOtpChallenge({
    challengeId: signed.challengeId,
    purpose: "register",
    email: signed.email,
    otp: parsed.data.otp,
  });

  if (verifyResult.status === "EXPIRED") {
    cookieStore.delete(REG_OTP_COOKIE);
    return NextResponse.json(
      { error: "This OTP has expired. Please request a new 6-digit code." },
      { status: 400 }
    );
  }

  if (verifyResult.status === "LOCKED") {
    cookieStore.delete(REG_OTP_COOKIE);
    return NextResponse.json(
      {
        error:
          "Maximum verification attempts reached. Please request a new 6-digit code.",
      },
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
    cookieStore.delete(REG_OTP_COOKIE);
    return NextResponse.json(
      {
        error:
          "Verification challenge is invalid or already used. Please restart registration.",
      },
      { status: 400 }
    );
  }

  const consumed = await consumeServerOtpChallenge({
    challengeId: signed.challengeId,
    purpose: "register",
  });
  if (consumed.status !== "CONSUMED_OK") {
    cookieStore.delete(REG_OTP_COOKIE);
    return NextResponse.json(
      { error: "Verification session already consumed or expired." },
      { status: 400 }
    );
  }

  const registrationData = unsealOtpToken<{ fullName: string; password: string }>(
    consumed.encryptedPayload ?? undefined
  );
  if (!registrationData?.fullName || !registrationData?.password) {
    cookieStore.delete(REG_OTP_COOKIE);
    return NextResponse.json(
      { error: "Corrupted registration state. Please restart registration." },
      { status: 400 }
    );
  }

  const existing = await findAuthUserByEmail(consumed.email);
  if (existing) {
    cookieStore.delete(REG_OTP_COOKIE);
    return NextResponse.json(
      {
        error:
          "This email is already registered. Please sign in or use Forgot Password.",
        code: "EMAIL_ALREADY_REGISTERED",
      },
      { status: 409 }
    );
  }

  const admin = createAdminClient();
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: consumed.email,
    password: registrationData.password,
    email_confirm: true,
    user_metadata: {
      full_name: registrationData.fullName,
    },
  });

  if (createErr || !created?.user) {
    const msg = createErr?.message ?? "Failed to create verified account.";
    const alreadyExists = msg.toLowerCase().includes("already");
    cookieStore.delete(REG_OTP_COOKIE);
    return NextResponse.json(
      {
        error: alreadyExists
          ? "This email is already registered. Please sign in."
          : msg,
      },
      { status: alreadyExists ? 409 : 500 }
    );
  }

  await admin
    .from("profiles")
    .upsert(
      {
        id: created.user.id,
        full_name: registrationData.fullName,
      },
      { onConflict: "id" }
    )
    .then(() => {});

  const supabase = await createClient();
  const { error: signInErr } = await supabase.auth.signInWithPassword({
    email: consumed.email,
    password: registrationData.password,
  });

  cookieStore.delete(REG_OTP_COOKIE);

  if (signInErr) {
    return NextResponse.json({
      success: true,
      redirectTo: "/login",
      message: "Account verified! Please sign in with your credentials.",
    });
  }

  return NextResponse.json({
    success: true,
    redirectTo: "/",
  });
}
