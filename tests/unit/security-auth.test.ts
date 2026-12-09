import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import {
  getAuthOtpSecret,
  getRecoveryCodeSecret,
  validateRequiredEnvVars,
} from "../../lib/security/env";
import {
  generateNumericOtp,
  hashAuthOtp,
  sealOtpToken,
  signChallengeCookie,
  unsealOtpToken,
  verifyAuthOtpHash,
  verifyChallengeCookie,
} from "../../services/auth-otp.service";
import { normalizeItemCategory } from "../../services/public-items.service";
import { validateImageSignature } from "../../utils/image-security";
import {
  checkDistributedRateLimit,
  checkRateLimit,
  rateLimitResponse,
  resetInMemoryRateLimiter,
} from "../../utils/rate-limit";

function makeValidPng(width = 64, height = 64): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  function crc32(buf: Buffer): number {
    let c = 0xffffffff;
    for (const b of buf) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const tb = Buffer.from(type);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([tb, data])), 0);
    return Buffer.concat([len, tb, data, crc]);
  }

  const raw = Buffer.alloc((width * 3 + 1) * height);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("Security Secrets & Environment Validation", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.AUTH_OTP_SECRET = "test-auth-otp-secret-at-least-32-characters-long";
    process.env.RECOVERY_CODE_SECRET = "test-recovery-secret-at-least-32-characters-long";
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("rejects missing or short secrets in production", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.AUTH_OTP_SECRET;
    delete process.env.RECOVERY_CODE_SECRET;
    assert.throws(() => getAuthOtpSecret(), /Missing required security secret/);
    assert.throws(() => getRecoveryCodeSecret(), /Missing required security secret/);

    process.env.AUTH_OTP_SECRET = "too-short";
    assert.throws(() => getAuthOtpSecret(), /at least 32 characters/);
  });

  it("accepts 32+ character secrets in production and validates env set", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    process.env.GEMINI_API_KEY = "gemini-key";
    process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";

    assert.equal(getAuthOtpSecret().length >= 32, true);
    assert.equal(getRecoveryCodeSecret().length >= 32, true);
    const res = validateRequiredEnvVars();
    assert.equal(res.valid, true);
    assert.deepEqual(res.missing, []);
  });
});

describe("Auth OTP Cryptography & Challenge Cookies", () => {
  beforeEach(() => {
    process.env.AUTH_OTP_SECRET = "test-auth-otp-secret-at-least-32-characters-long";
  });

  it("generates 6-digit OTPs and verifies HMAC equality safely", () => {
    const otp = generateNumericOtp();
    assert.match(otp, /^\d{6}$/);

    const hash = hashAuthOtp(otp, "register", "harsha@example.com");
    assert.equal(verifyAuthOtpHash(otp, "register", "HARSHA@EXAMPLE.COM", hash), true);
    assert.equal(verifyAuthOtpHash(otp, "forgot_password", "harsha@example.com", hash), false);
    assert.equal(verifyAuthOtpHash(otp === "000000" ? "111111" : "000000", "register", "harsha@example.com", hash), false);
  });

  it("seals/unseals encrypted payloads and rejects tampering", () => {
    const token = sealOtpToken({ fullName: "Harsha", email: "harsha@example.com" });
    const decoded = unsealOtpToken<{ fullName: string; email: string }>(token);
    assert.deepEqual(decoded, { fullName: "Harsha", email: "harsha@example.com" });
    assert.equal(unsealOtpToken(`${token.slice(0, -3)}xxx`), null);
    assert.equal(unsealOtpToken("invalid"), null);
  });

  it("signs challenge cookies without passwords and detects purpose/MAC tampering", () => {
    const cookie = signChallengeCookie({
      challengeId: "11111111-1111-4111-8111-111111111111",
      email: "harsha@example.com",
      purpose: "register",
    });
    assert.ok(verifyChallengeCookie(cookie, "register"));
    assert.equal(verifyChallengeCookie(cookie, "forgot_password"), null);
    assert.equal(verifyChallengeCookie(`${cookie}tamper`, "register"), null);
  });
});

describe("Image Upload Signature & Dimension Validation", () => {
  it("accepts valid PNG, JPEG, and WebP headers within bounds", () => {
    const pngRes = validateImageSignature(makeValidPng(100, 80), "image/png");
    assert.equal(pngRes.valid, true);
    assert.equal(pngRes.detectedMime, "image/png");
    assert.equal(pngRes.width, 100);
    assert.equal(pngRes.height, 80);

    // JPEG with SOF0 frame dimensions (320x240)
    const jpgSofBuf = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
      0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0xf0, 0x01, 0x40, 0x03, 0x01, 0x11, 0x00,
    ]);
    const jpgRes = validateImageSignature(jpgSofBuf, "image/jpeg");
    assert.equal(jpgRes.valid, true);
    assert.equal(jpgRes.detectedMime, "image/jpeg");
    assert.equal(jpgRes.width, 320);
    assert.equal(jpgRes.height, 240);

    // WebP VP8X dimensions
    const webpVp8x = Buffer.alloc(30);
    webpVp8x.write("RIFF", 0);
    webpVp8x.write("WEBP", 8);
    webpVp8x.write("VP8X", 12);
    webpVp8x[24] = 99; // width 100
    webpVp8x[27] = 49; // height 50
    const webpRes = validateImageSignature(webpVp8x, "image/webp");
    assert.equal(webpRes.valid, true);
    assert.equal(webpRes.detectedMime, "image/webp");
    assert.equal(webpRes.width, 100);
    assert.equal(webpRes.height, 50);

    // WebP VP8L dimensions
    const webpVp8l = Buffer.alloc(25);
    webpVp8l.write("RIFF", 0);
    webpVp8l.write("WEBP", 8);
    webpVp8l.write("VP8L", 12);
    webpVp8l.writeUInt32LE((63 & 0x3fff) | ((31 & 0x3fff) << 14), 21);
    const vp8lRes = validateImageSignature(webpVp8l, "image/webp");
    assert.equal(vp8lRes.valid, true);
    assert.equal(vp8lRes.width, 64);
    assert.equal(vp8lRes.height, 32);
  });

  it("rejects empty files, invalid signatures, MIME spoofing, and oversized dimensions", () => {
    assert.equal(validateImageSignature(Buffer.alloc(0), "image/png").valid, false);
    assert.equal(validateImageSignature(Buffer.alloc(5 * 1024 * 1024 + 1), "image/png").valid, false);
    assert.equal(validateImageSignature(Buffer.from("<html>xss</html>"), "image/png").valid, false);
    assert.equal(validateImageSignature(makeValidPng(50, 50), "image/jpeg").valid, false);
    assert.equal(validateImageSignature(makeValidPng(12000, 12000), "image/png").valid, false);

    // WebP VP8 lossy chunk dimensions
    const webpVp8 = Buffer.alloc(30);
    webpVp8.write("RIFF", 0);
    webpVp8.write("WEBP", 8);
    webpVp8.write("VP8 ", 12);
    webpVp8.writeUInt16LE(120, 26);
    webpVp8.writeUInt16LE(90, 28);
    const vp8Res = validateImageSignature(webpVp8, "image/webp");
    assert.equal(vp8Res.valid, true);
    assert.equal(vp8Res.width, 120);
    assert.equal(vp8Res.height, 90);
  });
});

describe("Distributed & In-Memory Rate Limiter", () => {
  beforeEach(() => {
    resetInMemoryRateLimiter();
  });

  it("enforces limit and returns HTTP 429 with Retry-After header", async () => {
    const key = "unit:rate-test";
    assert.equal(checkRateLimit({ key, limit: 2, windowMs: 60000 }).allowed, true);
    assert.equal(checkRateLimit({ key, limit: 2, windowMs: 60000 }).allowed, true);
    const blocked = checkRateLimit({ key, limit: 2, windowMs: 60000 });
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 1);

    const res = rateLimitResponse(blocked.retryAfterSeconds);
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get("Retry-After")) >= 1);

    // Distributed falls back gracefully offline when Supabase credentials are absent
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const distBlocked = await checkDistributedRateLimit({ key, limit: 2, windowMs: 60000 });
    assert.equal(distBlocked.allowed, false);

    // Distributed path calling mocked Supabase consume_rate_limit RPC
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
    const adminPath = require.resolve("../../lib/supabase/admin");
    const rlPath = require.resolve("../../utils/rate-limit");
    const prevAdmin = require.cache[adminPath];
    require.cache[adminPath] = {
      id: adminPath,
      filename: adminPath,
      loaded: true,
      exports: {
        createAdminClient: () => ({
          rpc: async () => ({
            data: [{ allowed: false, remaining: 0, retry_after_seconds: 15 }],
            error: null,
          }),
        }),
      },
    } as NodeJS.Module;
    delete require.cache[rlPath];
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const freshRl = require(rlPath);
      const rpcRes = await freshRl.checkDistributedRateLimit({ key: "rpc:test", limit: 5, windowMs: 60000 });
      assert.equal(rpcRes.allowed, false);
      assert.equal(rpcRes.retryAfterSeconds, 15);
    } finally {
      if (prevAdmin) require.cache[adminPath] = prevAdmin;
      else delete require.cache[adminPath];
      delete require.cache[rlPath];
    }
  });

  it("normalizes categories cleanly", () => {
    assert.equal(normalizeItemCategory("Electronics"), "electronics");
    assert.equal(normalizeItemCategory("Bags & Backpacks"), "bags");
    assert.equal(normalizeItemCategory("unknown"), null);
  });
});
