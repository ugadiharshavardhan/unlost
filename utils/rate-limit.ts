import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

const rateStore = new Map<string, number[]>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * In-memory sliding-window rate limiter fallback for unit tests and local checks.
 */
export function checkRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
}): RateLimitResult {
  const now = Date.now();
  const cutoff = now - params.windowMs;
  const timestamps = (rateStore.get(params.key) ?? []).filter(
    (t) => t > cutoff
  );

  if (timestamps.length >= params.limit) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + params.windowMs - now) / 1000)
    );
    rateStore.set(params.key, timestamps);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  timestamps.push(now);
  rateStore.set(params.key, timestamps);
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - timestamps.length),
    retryAfterSeconds: 0,
  };
}

/**
 * Persistent distributed rate limiter backed by PostgreSQL consume_rate_limit RPC.
 * Falls back cleanly to in-memory sliding window if Supabase env vars or RPC are absent.
 */
export async function checkDistributedRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
}): Promise<RateLimitResult> {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return checkRateLimit(params);
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("consume_rate_limit", {
      p_key: params.key,
      p_limit: params.limit,
      p_window_ms: params.windowMs,
    });

    if (error || !data) {
      return checkRateLimit(params);
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row.allowed !== "boolean") {
      return checkRateLimit(params);
    }

    return {
      allowed: row.allowed,
      remaining: Number(row.remaining ?? 0),
      retryAfterSeconds: Number(row.retry_after_seconds ?? 0),
    };
  } catch {
    return checkRateLimit(params);
  }
}

export function rateLimitResponse(
  retryAfterSeconds: number,
  message = "Too many requests. Please wait before trying again."
): NextResponse {
  return NextResponse.json(
    { error: message, retryAfterSeconds },
    {
      status: 429,
      headers: {
        "Retry-After": String(Math.max(1, retryAfterSeconds)),
      },
    }
  );
}

export function resetInMemoryRateLimiter(): void {
  rateStore.clear();
}
