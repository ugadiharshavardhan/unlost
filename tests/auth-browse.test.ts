import assert from "node:assert/strict";
import {
  generateNumericOtp,
  hashAuthOtp,
  sealOtpToken,
  unsealOtpToken,
  verifyAuthOtpHash,
} from "../services/auth-otp.service";
import { normalizeItemCategory } from "../services/public-items.service";

function main() {
  console.log("1. Testing category normalization (keys, labels, case-insensitivity)...");
  assert.equal(normalizeItemCategory("electronics"), "electronics");
  assert.equal(normalizeItemCategory("Electronics"), "electronics");
  assert.equal(normalizeItemCategory("Bags & Backpacks"), "bags");
  assert.equal(normalizeItemCategory("wallets & ids"), "wallets");
  assert.equal(normalizeItemCategory("unknown_category"), null);

  console.log("2. Testing 6-digit OTP generation & HMAC verification...");
  const otp = generateNumericOtp();
  assert.match(otp, /^\d{6}$/);

  const regHash = hashAuthOtp(otp, "register", "harsha@example.com");
  assert.equal(
    verifyAuthOtpHash(otp, "register", "HARSHA@EXAMPLE.COM", regHash),
    true
  );
  assert.equal(
    verifyAuthOtpHash(
      otp === "000000" ? "111111" : "000000",
      "register",
      "harsha@example.com",
      regHash
    ),
    false
  );
  assert.equal(
    verifyAuthOtpHash(otp, "forgot_password", "harsha@example.com", regHash),
    false
  );

  console.log("3. Testing AES-256-GCM OTP cookie sealing & tamper detection...");
  const sealed = sealOtpToken({
    email: "harsha@example.com",
    otpHash: regHash,
    attempts: 0,
  });
  const unsealed = unsealOtpToken<{ email: string; otpHash: string; attempts: number }>(
    sealed
  );
  assert.ok(unsealed);
  assert.equal(unsealed.email, "harsha@example.com");
  assert.equal(unsealed.otpHash, regHash);

  const tampered = `${sealed.slice(0, -2)}AA`;
  assert.equal(unsealOtpToken(tampered), null);

  console.log("ALL AUTH OTP & CATEGORY BROWSE TESTS PASSED!");
}

main();
