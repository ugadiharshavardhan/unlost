"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = React.useState<"email" | "otp" | "reset" | "done">(
    "email"
  );
  const [email, setEmail] = React.useState("");
  const [otp, setOtp] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [infoMessage, setInfoMessage] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function requestResetOtp() {
    setError(null);
    setInfoMessage(null);
    setLoading(true);

    try {
      const response = await fetch("/api/auth/forgot-password/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const body = await response.json();

      if (!response.ok) {
        setError(body.error ?? "Unable to send password reset code.");
        setLoading(false);
        return;
      }

      setInfoMessage(
        body.message ?? `A 6-digit password reset code was sent to ${email.trim()}.`
      );
      setStep("otp");
      setLoading(false);
    } catch {
      setError("Network error sending reset OTP. Please try again.");
      setLoading(false);
    }
  }

  async function handleSendOtp(e: React.FormEvent) {
    e.preventDefault();
    await requestResetOtp();
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Please enter the 6-digit OTP code.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/forgot-password/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp: cleanOtp }),
      });
      const body = await response.json();

      if (!response.ok) {
        setError(body.error ?? "Invalid OTP code.");
        setLoading(false);
        return;
      }

      setInfoMessage("OTP verified. Enter a new password below.");
      setStep("reset");
      setLoading(false);
    } catch {
      setError("Network error verifying OTP. Please try again.");
      setLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (password.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, confirmPassword }),
      });
      const body = await response.json();

      if (!response.ok) {
        setError(body.error ?? "Failed to update password.");
        setLoading(false);
        return;
      }

      router.push(body.redirectTo || "/");
      router.refresh();
    } catch {
      setError("Network error resetting password. Please try again.");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F6FA] px-4 py-12">
      <Card className="w-full max-w-md bg-white">
        <CardHeader className="space-y-2 pb-4">
          <div className="flex items-center justify-between">
            <Logo href="/" />
            <span className="inline-flex items-center gap-1 text-xs text-[#64748B]">
              <KeyRound className="h-3.5 w-3.5 text-[#2563EB]" />
              Password Reset
            </span>
          </div>
          <CardTitle className="pt-2 text-lg">
            {step === "email" && "Forgot your password?"}
            {step === "otp" && "Enter reset verification code"}
            {step === "reset" && "Create a new password"}
            {step === "done" && "Password updated"}
          </CardTitle>
          <p className="text-xs text-[#64748B]">
            {step === "email" &&
              "Enter your registered email address and we will send a 6-digit OTP code."}
            {step === "otp" &&
              `Enter the 6-digit OTP code sent to ${email.trim()}.`}
            {step === "reset" &&
              "Choose a strong new password (minimum 8 characters) for your account."}
            {step === "done" &&
              "Your new password is active. Sign in to access your Unlost workspace."}
          </p>
        </CardHeader>

        <CardContent>
          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-md border border-[#FEE2E2] bg-[#FEF2F2] p-3 text-xs text-[#DC2626]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {infoMessage && (
            <div className="mb-4 flex items-start gap-2 rounded-md border border-[#DCFCE7] bg-[#F0FDF4] p-3 text-xs text-[#16A34A]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{infoMessage}</span>
            </div>
          )}

          {step === "email" && (
            <form onSubmit={handleSendOtp} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="resetEmail"
                  className="text-xs font-medium text-[#0B1220]"
                >
                  Registered Email Address
                </label>
                <input
                  id="resetEmail"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-[#0B1220] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <Button type="submit" disabled={loading} className="w-full">
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Mail className="h-4 w-4" />
                )}
                Send 6-Digit Reset OTP
              </Button>
            </form>
          )}

          {step === "otp" && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="resetOtp"
                  className="text-xs font-medium text-[#0B1220]"
                >
                  6-Digit OTP Code
                </label>
                <input
                  id="resetOtp"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={(e) =>
                    setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="••••••"
                  className="h-10 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-center font-mono text-base tracking-[0.35em] text-[#0B1220] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <Button type="submit" disabled={loading} className="w-full">
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                Verify OTP Code
              </Button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setStep("email");
                    setOtp("");
                    setError(null);
                    setInfoMessage(null);
                  }}
                  className="inline-flex items-center gap-1 font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Change email
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => requestResetOtp()}
                  className="font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
                >
                  Resend OTP
                </button>
              </div>
            </form>
          )}

          {step === "reset" && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="newPassword"
                  className="text-xs font-medium text-[#0B1220]"
                >
                  New Password
                </label>
                <input
                  id="newPassword"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-[#0B1220] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="confirmNewPassword"
                  className="text-xs font-medium text-[#0B1220]"
                >
                  Confirm New Password
                </label>
                <input
                  id="confirmNewPassword"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-[#0B1220] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <Button type="submit" disabled={loading} className="w-full">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Save New Password
              </Button>
            </form>
          )}

          {step === "done" && (
            <Button
              type="button"
              className="w-full"
              onClick={() => router.push("/login")}
            >
              Continue to Sign In
            </Button>
          )}

          <p className="mt-5 text-center text-xs text-[#64748B]">
            Remembered your password?{" "}
            <Link
              href="/login"
              className="font-medium text-[#2563EB] hover:text-[#1D4ED8]"
            >
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
