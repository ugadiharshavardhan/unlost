if (typeof window !== "undefined") {
  throw new Error(
    "Server security environment helpers must never be imported on the client."
  );
}

const MIN_SECRET_LENGTH = 32;

function resolveSecret(
  envVarName: string,
  allowServiceRoleFallbackInNonProd = true
): string {
  const explicit = process.env[envVarName]?.trim();
  const isProd = process.env.NODE_ENV === "production";

  if (explicit) {
    if (isProd && explicit.length < MIN_SECRET_LENGTH) {
      throw new Error(
        `${envVarName} must be at least ${MIN_SECRET_LENGTH} characters in production.`
      );
    }
    return explicit;
  }

  if (!isProd && allowServiceRoleFallbackInNonProd) {
    const devFallback = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (devFallback && devFallback.length >= 16) {
      return devFallback;
    }
  }

  throw new Error(
    `Missing required security secret: ${envVarName}. Generate a high-entropy 32+ character secret and configure it in your environment.`
  );
}

export function getAuthOtpSecret(): string {
  return resolveSecret("AUTH_OTP_SECRET", true);
}

export function getRecoveryCodeSecret(): string {
  return resolveSecret("RECOVERY_CODE_SECRET", true);
}

export function validateRequiredEnvVars(): {
  valid: boolean;
  missing: string[];
} {
  const required = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
  ];
  if (process.env.NODE_ENV === "production") {
    required.push("AUTH_OTP_SECRET", "RECOVERY_CODE_SECRET");
  }
  const missing = required.filter((k) => !process.env[k]?.trim());
  return { valid: missing.length === 0, missing };
}
