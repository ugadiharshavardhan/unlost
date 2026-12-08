const rateStore = new Map<string, number[]>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Simple in-memory sliding-window rate limiter for authenticated server endpoints.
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
