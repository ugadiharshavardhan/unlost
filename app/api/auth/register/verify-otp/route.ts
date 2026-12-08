import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  findAuthUserByEmail,
  MAX_OTP_ATTEMPTS,
  REG_OTP_COOKIE,
  sealOtpToken,
  unsealOtpToken,
  verifyAuthOtpHash,
  type PendingRegisterToken,
} from "@/services/auth-otp.service";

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
  const pending = unsealOtpToken<PendingRegisterToken>(
    cookieStore.get(REG_OTP_COOKIE)?.value
  );

  if (!pending) {
    return NextResponse.json(
      {
        error:
          "No active registration verification session found. Please submit your details again.",
      },
      { status: 400 }
    );
  }

  if (Date.now() > pending.expiresAt) {
    cookieStore.delete(REG_OTP_COOKIE);
    return NextResponse.json(
      { error: "This OTP has expired. Please request a new 6-digit code." },
      { status: 400 }
    );
  }

  if (pending.attempts >= MAX_OTP_ATTEMPTS) {
    cookieStore.delete(REG_OTP_COOKIE);
    return NextResponse.json(
      {
        error:
          "Maximum verification attempts reached. Please request a new 6-digit code.",
      },
      { status: 429 }
    );
  }

  const isValid = verifyAuthOtpHash(
    parsed.data.otp,
    "register",
    pending.email,
    pending.otpHash
  );

  if (!isValid) {
    const nextAttempts = pending.attempts + 1;
    const remaining = Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts);
    if (remaining === 0) {
      cookieStore.delete(REG_OTP_COOKIE);
      return NextResponse.json(
        {
          error:
            "Invalid 6-digit OTP and maximum attempts reached. Please restart registration.",
        },
        { status: 429 }
      );
    }

    const updated: PendingRegisterToken = {
      ...pending,
      attempts: nextAttempts,
    };
    const remainingSec = Math.max(
      30,
      Math.floor((pending.expiresAt - Date.now()) / 1000)
    );
    cookieStore.set(REG_OTP_COOKIE, sealOtpToken(updated), {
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

  const existing = await findAuthUserByEmail(pending.email);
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
    email: pending.email,
    password: pending.password,
    email_confirm: true,
    user_metadata: {
      full_name: pending.fullName,
    },
  });

  if (createErr || !created?.user) {
    const msg = createErr?.message ?? "Failed to create verified account.";
    const alreadyExists = msg.toLowerCase().includes("already");
    if (alreadyExists) {
      cookieStore.delete(REG_OTP_COOKIE);
    }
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
        full_name: pending.fullName,
      },
      { onConflict: "id" }
    )
    .then(() => {});

  const supabase = await createClient();
  const { error: signInErr } = await supabase.auth.signInWithPassword({
    email: pending.email,
    password: pending.password,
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
