import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthOtpSecret } from "@/lib/security/env";

if (typeof window !== "undefined") {
  throw new Error(
    "Auth OTP service must only be imported and executed on the server."
  );
}

export const REG_OTP_COOKIE = "unlost_reg_challenge";
export const RESET_OTP_COOKIE = "unlost_reset_challenge";
export const OTP_TTL_MS = 10 * 60 * 1000;
export const RESET_VERIFIED_TTL_MS = 5 * 60 * 1000;
export const MAX_OTP_ATTEMPTS = 5;

function getSecretKey(): Buffer {
  return crypto.createHash("sha256").update(getAuthOtpSecret()).digest();
}

export function generateNumericOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashAuthOtp(
  otp: string,
  purpose: "register" | "forgot_password",
  email: string
): string {
  return crypto
    .createHmac("sha256", getSecretKey())
    .update(`${purpose}:${email.trim().toLowerCase()}:${otp.trim()}`)
    .digest("hex");
}

export function verifyAuthOtpHash(
  otp: string,
  purpose: "register" | "forgot_password",
  email: string,
  expectedHash: string
): boolean {
  const actual = hashAuthOtp(otp, purpose, email);
  const a = Buffer.from(actual, "hex");
  const b = Buffer.from(expectedHash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function sealOtpToken<T extends object>(payload: T): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getSecretKey(), iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function unsealOtpToken<T>(token: string | undefined): T | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const encrypted = Buffer.from(parts[2], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getSecretKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString("utf8")) as T;
  } catch {
    return null;
  }
}

export interface SignedChallengeCookie {
  challengeId: string;
  email: string;
  purpose: "register" | "forgot_password";
}

export function signChallengeCookie(payload: SignedChallengeCookie): string {
  const data = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const mac = crypto
    .createHmac("sha256", getSecretKey())
    .update(data)
    .digest("base64url");
  return `${data}.${mac}`;
}

export function verifyChallengeCookie(
  raw: string | undefined,
  expectedPurpose: "register" | "forgot_password"
): SignedChallengeCookie | null {
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;

  const [data, mac] = parts;
  const expectedMac = crypto
    .createHmac("sha256", getSecretKey())
    .update(data)
    .digest("base64url");

  const a = Buffer.from(mac, "utf8");
  const b = Buffer.from(expectedMac, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(data, "base64url").toString("utf8")
    ) as SignedChallengeCookie;
    if (
      !parsed.challengeId ||
      !parsed.email ||
      parsed.purpose !== expectedPurpose
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function createServerOtpChallenge(params: {
  purpose: "register" | "forgot_password";
  email: string;
  otp: string;
  userId?: string | null;
  encryptedPayload?: string | null;
}): Promise<{ challengeId: string } | { error: string }> {
  const admin = createAdminClient();
  const normalizedEmail = params.email.trim().toLowerCase();
  const otpHash = hashAuthOtp(params.otp, params.purpose, normalizedEmail);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

  // Invalidate prior unused challenges for this email & purpose
  await admin
    .from("auth_otp_challenges")
    .update({ consumed_at: new Date().toISOString() })
    .eq("email", normalizedEmail)
    .eq("purpose", params.purpose)
    .is("consumed_at", null);

  const { data, error } = await admin
    .from("auth_otp_challenges")
    .insert({
      purpose: params.purpose,
      email: normalizedEmail,
      user_id: params.userId ?? null,
      otp_hash: otpHash,
      encrypted_payload: params.encryptedPayload ?? null,
      expires_at: expiresAt,
      max_attempts: MAX_OTP_ATTEMPTS,
    })
    .select("id")
    .single();

  if (error || !data?.id) {
    return {
      error: error?.message ?? "Failed to initialize OTP challenge.",
    };
  }

  return { challengeId: data.id };
}

export type VerifyChallengeResult =
  | {
      status: "VERIFIED";
      email: string;
      userId: string | null;
      encryptedPayload: string | null;
    }
  | { status: "INVALID"; attemptsRemaining: number }
  | { status: "LOCKED" | "EXPIRED" | "CONSUMED" | "NOT_FOUND" };

export async function verifyServerOtpChallenge(params: {
  challengeId: string;
  purpose: "register" | "forgot_password";
  email: string;
  otp: string;
}): Promise<VerifyChallengeResult> {
  const admin = createAdminClient();
  const otpHash = hashAuthOtp(params.otp, params.purpose, params.email);
  const { data, error } = await admin.rpc("verify_auth_otp_challenge", {
    p_challenge_id: params.challengeId,
    p_purpose: params.purpose,
    p_otp_hash: otpHash,
    p_verified_ttl_ms: RESET_VERIFIED_TTL_MS,
  });

  if (error || !data) {
    return { status: "NOT_FOUND" };
  }

  const res = data as Record<string, unknown>;
  if (res.status === "VERIFIED") {
    return {
      status: "VERIFIED",
      email: String(res.email ?? params.email),
      userId: res.user_id ? String(res.user_id) : null,
      encryptedPayload: res.encrypted_payload
        ? String(res.encrypted_payload)
        : null,
    };
  }
  if (res.status === "INVALID") {
    return {
      status: "INVALID",
      attemptsRemaining: Number(res.attempts_remaining ?? 0),
    };
  }
  return {
    status: (res.status as "LOCKED" | "EXPIRED" | "CONSUMED" | "NOT_FOUND") ?? "NOT_FOUND",
  };
}

export async function consumeServerOtpChallenge(params: {
  challengeId: string;
  purpose: "register" | "forgot_password";
}): Promise<
  | {
      status: "CONSUMED_OK";
      email: string;
      userId: string | null;
      encryptedPayload: string | null;
    }
  | { status: "NOT_FOUND" | "CONSUMED" | "NOT_VERIFIED" | "EXPIRED" }
> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("consume_auth_otp_challenge", {
    p_challenge_id: params.challengeId,
    p_purpose: params.purpose,
  });

  if (error || !data) {
    return { status: "NOT_FOUND" };
  }

  const res = data as Record<string, unknown>;
  if (res.status === "CONSUMED_OK") {
    return {
      status: "CONSUMED_OK",
      email: String(res.email ?? ""),
      userId: res.user_id ? String(res.user_id) : null,
      encryptedPayload: res.encrypted_payload
        ? String(res.encrypted_payload)
        : null,
    };
  }

  return {
    status:
      (res.status as "NOT_FOUND" | "CONSUMED" | "NOT_VERIFIED" | "EXPIRED") ??
      "NOT_FOUND",
  };
}

/**
 * Checks whether an email already exists in Supabase Auth (case-insensitive).
 */
export async function findAuthUserByEmail(
  rawEmail: string
): Promise<{ id: string; email: string } | null> {
  const target = rawEmail.trim().toLowerCase();
  const admin = createAdminClient();
  const perPage = 200;

  for (let page = 1; page <= 25; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error || !data?.users) {
      return null;
    }

    const match = data.users.find(
      (u) => u.email?.trim().toLowerCase() === target
    );
    if (match && match.email) {
      return { id: match.id, email: match.email };
    }

    if (data.users.length < perPage) {
      break;
    }
  }

  return null;
}
