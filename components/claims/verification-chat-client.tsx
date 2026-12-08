"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Loader2,
  Lock,
  PackageCheck,
  Send,
  ShieldCheck,
  User,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SafeClaimDetail } from "@/services/claims.service";

export function VerificationChatClient({
  initialClaim,
}: {
  initialClaim: SafeClaimDetail;
}) {
  const [claim, setClaim] = React.useState<SafeClaimDetail>(initialClaim);
  const [answers, setAnswers] = React.useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const q of initialClaim.questions) {
      map[q.id] = q.user_answer ?? "";
    }
    return map;
  });
  const [activeIndex, setActiveIndex] = React.useState(() => {
    const firstUnanswered = initialClaim.questions.findIndex(
      (q) => !q.user_answer
    );
    return firstUnanswered === -1
      ? Math.max(0, initialClaim.questions.length - 1)
      : firstUnanswered;
  });
  const [submitting, setSubmitting] = React.useState(false);
  const [finderActing, setFinderActing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const totalQuestions = claim.questions.length;
  const answeredCount = claim.questions.filter(
    (q) => (answers[q.id] ?? "").trim().length > 0
  ).length;
  const progressPercent =
    totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;

  const isLocked =
    claim.approval_status === "approved" ||
    claim.approval_status === "rejected" ||
    claim.attemptCount >= claim.maxAttempts;

  const hasSubmittedAnswers = claim.questions.some((q) => Boolean(q.user_answer));

  async function handleSubmitAll(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const payloadAnswers = claim.questions.map((q) => ({
      questionId: q.id,
      answer: (answers[q.id] ?? "").trim(),
    }));

    if (payloadAnswers.some((a) => !a.answer)) {
      setError("Please answer all verification questions before submitting.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(`/api/claims/${claim.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: payloadAnswers }),
      });
      const body = await response.json();
      if (!response.ok || !body.claim) {
        setError(body.error ?? "Failed to evaluate verification answers.");
        setSubmitting(false);
        return;
      }
      setClaim(body.claim as SafeClaimDetail);
      setSubmitting(false);
    } catch {
      setError("Network error while submitting answers.");
      setSubmitting(false);
    }
  }

  async function handleFinderDecision(decision: "approve" | "reject") {
    setFinderActing(true);
    setError(null);
    try {
      const response = await fetch(`/api/claims/${claim.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const body = await response.json();
      if (!response.ok || !body.claim) {
        setError(body.error ?? "Unable to record finder decision.");
        setFinderActing(false);
        return;
      }
      setClaim(body.claim as SafeClaimDetail);
      setFinderActing(false);
    } catch {
      setError("Network error while saving finder decision.");
      setFinderActing(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Item & Progress Header */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-[#2563EB] font-semibold">
                {claim.lostItem?.case_code ?? "LOST"} ↔{" "}
                {claim.foundItem?.case_code ?? "FOUND"}
              </span>
              <Badge
                variant={
                  claim.approval_status === "approved"
                    ? "success"
                    : claim.approval_status === "flagged" ||
                        claim.approval_status === "rejected"
                      ? "error"
                      : "warning"
                }
              >
                {claim.approval_status}
              </Badge>
              <Badge variant="outline">
                Attempt {claim.attemptCount}/{claim.maxAttempts}
              </Badge>
            </div>
            <CardTitle className="mt-1 text-base">
              {claim.foundItem?.title ?? "Found Item Verification"}
            </CardTitle>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#475569]">
            <Lock className="h-3.5 w-3.5 text-[#2563EB]" />
            <span>Protected evidence never exposed</span>
          </div>
        </CardHeader>

        {totalQuestions > 0 && (
          <CardContent className="space-y-2 pt-0">
            <div className="flex items-center justify-between text-xs text-[#475569]">
              <span>
                Verification Progress ({answeredCount} of {totalQuestions}{" "}
                answered)
              </span>
              <span className="font-mono font-medium text-[#0F172A]">
                {progressPercent}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
              <div
                className="h-full rounded-full bg-[#2563EB] transition-all"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </CardContent>
        )}
      </Card>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#DC2626]"
        >
          {error}
        </div>
      )}

      {/* Finder Approval Panel (Visible ONLY to Finder) */}
      {claim.isFinder && claim.approval_status !== "approved" && (
        <Card className="border-[#BFDBFE] bg-[#EFF6FF]/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldCheck className="h-4 w-4 text-[#2563EB]" />
              Finder Review &amp; Final Ownership Approval
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-[#475569]">
              AI consistency checks never establish legal ownership on their own.
              Review the claimant&apos;s responses below before approving safe
              recovery.
            </p>

            {claim.consistencyScore !== null && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#E2E8F0] bg-white p-3">
                <div>
                  <p className="text-[#475569]">Semantic Consistency</p>
                  <p className="font-mono text-base font-bold text-[#2563EB]">
                    {Math.round(claim.consistencyScore)}%
                  </p>
                </div>
                {claim.recommendedAction && (
                  <Badge
                    variant={
                      claim.recommendedAction === "ELIGIBLE_FOR_FINDER_APPROVAL"
                        ? "success"
                        : claim.recommendedAction === "REJECT_OR_FLAG_CLAIM"
                          ? "error"
                          : "warning"
                    }
                  >
                    {claim.recommendedAction}
                  </Badge>
                )}
              </div>
            )}

            {claim.contradictions.length > 0 && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-[#DC2626]">
                <p className="font-semibold">Contradictions Detected</p>
                <ul className="mt-1 list-disc pl-4">
                  {claim.contradictions.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              </div>
            )}

            {claim.fraud_risk_indicators.length > 0 && (
              <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[#D97706]">
                <p className="font-semibold">Suspicious Claim Indicators</p>
                <ul className="mt-1 list-disc pl-4">
                  {claim.fraud_risk_indicators.map((ind, idx) => (
                    <li key={idx}>{ind}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                disabled={
                  finderActing ||
                  (!hasSubmittedAnswers && totalQuestions > 0)
                }
                onClick={() => handleFinderDecision("approve")}
              >
                {finderActing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Approve Claim &amp; Enable Recovery
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={finderActing}
                onClick={() => handleFinderDecision("reject")}
              >
                <XCircle className="h-3.5 w-3.5" />
                Reject Claim
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Insufficient Private Evidence State */}
      {totalQuestions === 0 ? (
        <Card>
          <CardContent className="p-6 text-xs text-[#475569] space-y-2">
            <p className="font-semibold text-[#0F172A]">
              Manual Finder Review Required
            </p>
            <p>
              {claim.verification_result ??
                "Insufficient private evidence was provided on the found report to generate automated questions."}
            </p>
          </CardContent>
        </Card>
      ) : (
        /* Conversational Thread */
        <Card>
          <CardContent className="p-5 space-y-5">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EFF6FF] text-[#2563EB]">
                <Bot className="h-4 w-4" />
              </span>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-xs leading-relaxed text-[#0F172A]">
                Answer the {totalQuestions} verification questions below based
                on non-public details of your item. After AI evaluation, the
                finder reviews and approves before recovery handoff begins.
              </div>
            </div>

            <form onSubmit={handleSubmitAll} className="space-y-5">
              {claim.questions.map((q, index) => {
                const showQuestion =
                  isLocked ||
                  !claim.isClaimant ||
                  index <= activeIndex ||
                  Boolean(answers[q.id]);
                if (!showQuestion) return null;

                return (
                  <div key={q.id} className="space-y-3">
                    <div className="flex items-start gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EFF6FF] text-[#2563EB] text-xs font-semibold">
                        Q{index + 1}
                      </span>
                      <div className="flex-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm text-[#0F172A]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-medium leading-snug">
                            {q.question}
                          </p>
                          {q.evaluation_result !== "pending" && (
                            <Badge
                              variant={
                                q.evaluation_result === "pass"
                                  ? "success"
                                  : q.evaluation_result === "partial"
                                    ? "warning"
                                    : "error"
                              }
                            >
                              {q.evaluation_result}
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 pl-4 sm:pl-11">
                      <div className="flex-1 space-y-2">
                        <textarea
                          rows={2}
                          disabled={!claim.isClaimant || isLocked || submitting}
                          value={answers[q.id] ?? ""}
                          onChange={(e) =>
                            setAnswers((prev) => ({
                              ...prev,
                              [q.id]: e.target.value,
                            }))
                          }
                          placeholder={
                            claim.isClaimant
                              ? "Type your specific answer..."
                              : "Awaiting claimant answer..."
                          }
                          aria-label={`Answer for question ${index + 1}`}
                          className="w-full rounded-xl border border-[#E2E8F0] bg-white p-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 disabled:bg-[#F8FAFC]"
                        />
                        {claim.isClaimant &&
                          !isLocked &&
                          index === activeIndex &&
                          index < totalQuestions - 1 && (
                            <div className="flex justify-end">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={!(answers[q.id] ?? "").trim()}
                                onClick={() => setActiveIndex((i) => i + 1)}
                              >
                                Next Question
                              </Button>
                            </div>
                          )}
                      </div>
                      <span className="hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569]">
                        <User className="h-4 w-4" />
                      </span>
                    </div>
                  </div>
                );
              })}

              {claim.isClaimant && !isLocked && (
                <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-4">
                  <span className="text-xs text-[#475569]">
                    {answeredCount < totalQuestions
                      ? "Answer all questions to submit."
                      : `Submit for AI verification (${claim.maxAttempts - claim.attemptCount} attempt(s) remaining).`}
                  </span>
                  <Button
                    type="submit"
                    disabled={submitting || answeredCount < totalQuestions}
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    {submitting
                      ? "Evaluating..."
                      : hasSubmittedAnswers
                        ? "Re-submit Answers"
                        : "Submit Answers"}
                  </Button>
                </div>
              )}
            </form>

            {/* Claimant Outcome Banners */}
            {claim.approval_status === "approved" && (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5 text-xs text-[#16A34A]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">
                      Claim Approved by Finder — Ready for Safe Recovery
                    </p>
                    <p className="mt-0.5 text-[#0F172A]">
                      {claim.verification_result}
                    </p>
                  </div>
                </div>
                <Link
                  href="/dashboard/recovery"
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#16A34A] px-4 text-xs font-medium text-white hover:bg-[#15803D]"
                >
                  <PackageCheck className="h-4 w-4" />
                  Open Recovery Centre
                </Link>
              </div>
            )}

            {claim.approval_status === "verifying" &&
              claim.verification_result && (
                <div className="flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs text-[#D97706]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">
                      Evaluation Complete — Awaiting Finder Approval
                    </p>
                    <p className="mt-0.5 text-[#0F172A]">
                      {claim.verification_result}
                    </p>
                  </div>
                </div>
              )}

            {(claim.approval_status === "flagged" ||
              claim.approval_status === "rejected") && (
              <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs space-y-1.5">
                <div className="flex items-center gap-2 font-semibold text-[#DC2626]">
                  <AlertTriangle className="h-4 w-4" />
                  {claim.approval_status === "flagged"
                    ? "Claim Flagged for Manual Review"
                    : "Verification Not Approved"}
                </div>
                {claim.verification_result && (
                  <p className="text-[#0F172A]">{claim.verification_result}</p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
