import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";

if (typeof window !== "undefined") {
  throw new Error(
    "Auth OTP service must only be imported and executed on the server."
  );
}

export const REG_OTP_COOKIE = "reclaim_reg_otp";
export const RESET_OTP_COOKIE = "reclaim_reset_otp";
export const OTP_TTL_MS = 10 * 60 * 1000;
export const RESET_VERIFIED_TTL_MS = 5 * 60 * 1000;
export const MAX_OTP_ATTEMPTS = 5;

function getSecretKey(): Buffer {
  const secret =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.GEMINI_API_KEY ||
    "reclaim-local-auth-otp-secret";
  return crypto.createHash("sha256").update(secret).digest();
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

export interface PendingRegisterToken {
  email: string;
  fullName: string;
  password: string;
  otpHash: string;
  expiresAt: number;
  attempts: number;
}

export interface PendingResetToken {
  userId: string;
  email: string;
  otpHash: string;
  expiresAt: number;
  attempts: number;
  verified: boolean;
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
