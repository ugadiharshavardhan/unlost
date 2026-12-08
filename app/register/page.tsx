"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  MailCheck,
  ShieldCheck,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function RegisterPage() {
  const router = useRouter();
  const [step, setStep] = React.useState<"details" | "otp">("details");
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [otp, setOtp] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [alreadyRegistered, setAlreadyRegistered] = React.useState(false);
  const [infoMessage, setInfoMessage] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function requestRegistrationOtp() {
    setError(null);
    setAlreadyRegistered(false);
    setInfoMessage(null);

    if (fullName.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/register/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
        }),
      });
      const body = await response.json();

      if (!response.ok) {
        if (response.status === 409 || body.code === "EMAIL_ALREADY_REGISTERED") {
          setAlreadyRegistered(true);
        }
        setError(body.error ?? "Unable to send verification OTP.");
        setLoading(false);
        return;
      }

      setInfoMessage(
        body.message ?? `A 6-digit OTP was sent to ${email.trim()}.`
      );
      setStep("otp");
      setLoading(false);
    } catch {
      setError("Unable to create account right now. Please try again.");
      setLoading(false);
    }
  }

  async function handleSendOtpSubmit(e: React.FormEvent) {
    e.preventDefault();
    await requestRegistrationOtp();
  }

  async function handleVerifyOtpSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Please enter the 6-digit verification code from your email.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/register/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp: cleanOtp }),
      });
      const body = await response.json();

      if (!response.ok) {
        if (response.status === 409 || body.code === "EMAIL_ALREADY_REGISTERED") {
          setAlreadyRegistered(true);
        }
        setError(body.error ?? "Invalid verification code.");
        setLoading(false);
        return;
      }

      router.push(body.redirectTo || "/");
      router.refresh();
    } catch {
      setError("Network error verifying OTP. Please try again.");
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
              <ShieldCheck className="h-3.5 w-3.5 text-[#2563EB]" />
              {step === "details" ? "Account Setup" : "Email Verification"}
            </span>
          </div>
          <CardTitle className="pt-2 text-lg">
            {step === "details"
              ? "Create your Unlost account"
              : "Verify your email address"}
          </CardTitle>
          <p className="text-xs text-[#64748B]">
            {step === "details"
              ? "Report lost or found items and track autonomous investigations."
              : `Enter the 6-digit OTP code sent to ${email.trim()}.`}
          </p>
        </CardHeader>

        <CardContent>
          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-md border border-[#FEE2E2] bg-[#FEF2F2] p-3 text-xs text-[#DC2626]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <p>{error}</p>
                {alreadyRegistered && (
                  <p className="flex flex-wrap gap-3 pt-1 font-medium text-[#2563EB]">
                    <Link href="/login" className="hover:underline">
                      Go to Sign In
                    </Link>
                    <Link href="/forgot-password" className="hover:underline">
                      Forgot Password?
                    </Link>
                  </p>
                )}
              </div>
            </div>
          )}

          {infoMessage && (
            <div className="mb-4 flex items-start gap-2 rounded-md border border-[#DCFCE7] bg-[#F0FDF4] p-3 text-xs text-[#16A34A]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{infoMessage}</span>
            </div>
          )}

          {step === "details" ? (
            <form onSubmit={handleSendOtpSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="fullName"
                  className="text-xs font-medium text-[#0B1220]"
                >
                  Full Name
                </label>
                <input
                  id="fullName"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="harsha"
                  className="h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-[#0B1220] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="email"
                  className="text-xs font-medium text-[#0B1220]"
                >
                  Email Address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-[#0B1220] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="password"
                  className="text-xs font-medium text-[#0B1220]"
                >
                  Password
                </label>
                <input
                  id="password"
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

              <Button type="submit" disabled={loading} className="w-full">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Send Verification OTP
              </Button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtpSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="registerOtp"
                  className="text-xs font-medium text-[#0B1220]"
                >
                  6-Digit OTP Code
                </label>
                <input
                  id="registerOtp"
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
                  <MailCheck className="h-4 w-4" />
                )}
                Verify OTP &amp; Continue
              </Button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setStep("details");
                    setOtp("");
                    setError(null);
                    setInfoMessage(null);
                  }}
                  className="inline-flex items-center gap-1 font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Edit details
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => requestRegistrationOtp()}
                  className="font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
                >
                  Resend 6-digit OTP
                </button>
              </div>
            </form>
          )}

          <p className="mt-5 text-center text-xs text-[#64748B]">
            Already have an account?{" "}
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
