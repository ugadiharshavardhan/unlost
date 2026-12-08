"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Loader2, Lock } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") ?? "/";
  const safeNext = nextPath.startsWith("/") ? nextPath : "/";

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(
    searchParams.get("error") ? "Authentication failed. Please try again." : null
  );
  const [loading, setLoading] = React.useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        setError(signInError.message);
        setLoading(false);
        return;
      }

      router.push(safeNext);
      router.refresh();
    } catch {
      setError("Unable to sign in right now. Please try again.");
      setLoading(false);
    }
  }

  return (
    <Card className="w-full max-w-md bg-white">
      <CardHeader className="space-y-2 pb-4">
        <div className="flex items-center justify-between">
          <Logo href="/" />
          <span className="inline-flex items-center gap-1 text-xs text-[#64748B]">
            <Lock className="h-3.5 w-3.5 text-[#2563EB]" />
            Secure Sign In
          </span>
        </div>
        <CardTitle className="pt-2 text-lg">Sign in to Unlost</CardTitle>
        <p className="text-xs text-[#64748B]">
          Access your investigation console, active reports, and recovery alerts.
        </p>
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-md border border-[#FEE2E2] bg-[#FEF2F2] p-3 text-xs text-[#DC2626]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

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
            <div className="flex items-center justify-between">
              <label
                htmlFor="password"
                className="text-xs font-medium text-[#0B1220]"
              >
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8]"
              >
                Forgot password?
              </Link>
            </div>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm text-[#0B1220] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
            />
          </div>

          <Button type="submit" disabled={loading} className="w-full">
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Sign In
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-[#64748B]">
          New to Unlost?{" "}
          <Link
            href="/register"
            className="font-medium text-[#2563EB] hover:text-[#1D4ED8]"
          >
            Create an account
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F6FA] px-4 py-12">
      <React.Suspense
        fallback={
          <div className="h-80 w-full max-w-md animate-pulse rounded-lg border border-[#E2E8F0] bg-white" />
        }
      >
        <LoginForm />
      </React.Suspense>
    </div>
  );
}
