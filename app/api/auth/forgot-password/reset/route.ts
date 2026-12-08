import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  RESET_OTP_COOKIE,
  unsealOtpToken,
  type PendingResetToken,
} from "@/services/auth-otp.service";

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
  const verifiedToken = unsealOtpToken<PendingResetToken>(
    cookieStore.get(RESET_OTP_COOKIE)?.value
  );

  if (!verifiedToken || !verifiedToken.verified) {
    return NextResponse.json(
      { error: "OTP verification is required before resetting your password." },
      { status: 403 }
    );
  }

  if (Date.now() > verifiedToken.expiresAt) {
    cookieStore.delete(RESET_OTP_COOKIE);
    return NextResponse.json(
      { error: "Password reset session expired. Please request a new OTP." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { error: updateErr } = await admin.auth.admin.updateUserById(
    verifiedToken.userId,
    { password: parsed.data.password }
  );

  cookieStore.delete(RESET_OTP_COOKIE);

  if (updateErr) {
    return NextResponse.json(
      { error: updateErr.message || "Failed to update password." },
      { status: 500 }
    );
  }

  const supabase = await createClient();
  const { error: signInErr } = await supabase.auth.signInWithPassword({
    email: verifiedToken.email,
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
