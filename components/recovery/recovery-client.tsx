"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  MapPin,
  PackageCheck,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { LocalDateTime } from "@/components/shared/local-time";
import type { RecoveryCaseSummary } from "@/services/recovery.service";

export function RecoveryClient({
  initialCases,
}: {
  initialCases: RecoveryCaseSummary[];
}) {
  const router = useRouter();
  const [cases, setCases] = React.useState<RecoveryCaseSummary[]>(initialCases);
  const [generatedCodes, setGeneratedCodes] = React.useState<
    Record<string, string>
  >({});
  const [confirmInputs, setConfirmInputs] = React.useState<
    Record<string, string>
  >({});

  React.useEffect(() => {
    const hasPending = cases.some((c) => c.confirmationStatus === "pending");
    if (!hasPending) return;

    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/recovery", { cache: "no-store" });
        if (!res.ok) return;
        const body = await res.json();
        if (Array.isArray(body.cases)) {
          setCases(body.cases);
        }
      } catch {
        // Ignore transient background refresh errors
      }
    }, 3000);

    return () => window.clearInterval(timer);
  }, [cases]);
  const [pickupEdits, setPickupEdits] = React.useState<
    Record<string, { location: string; time: string; notes: string }>
  >(() => {
    const map: Record<string, { location: string; time: string; notes: string }> =
      {};
    for (const c of initialCases) {
      map[c.claimId] = {
        location: c.pickupLocation ?? c.handoffLocation,
        time: c.pickupTime ? c.pickupTime.slice(0, 16) : "",
        notes: c.handoverNotes ?? "",
      };
    }
    return map;
  });
  const [loadingKey, setLoadingKey] = React.useState<string | null>(null);
  const [errorMap, setErrorMap] = React.useState<Record<string, string>>({});
  const [successMap, setSuccessMap] = React.useState<Record<string, string>>({});

  async function handleSavePickup(claimId: string) {
    const edit = pickupEdits[claimId];
    if (!edit?.location.trim()) {
      setErrorMap((p) => ({ ...p, [claimId]: "Enter a safe public pickup location." }));
      return;
    }

    setLoadingKey(`pickup:${claimId}`);
    setErrorMap((p) => ({ ...p, [claimId]: "" }));
    setSuccessMap((p) => ({ ...p, [claimId]: "" }));

    try {
      const response = await fetch("/api/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_pickup",
          claimId,
          pickupLocation: edit.location.trim(),
          pickupTime: edit.time ? new Date(edit.time).toISOString() : null,
          handoverNotes: edit.notes.trim() || null,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        setErrorMap((p) => ({ ...p, [claimId]: body.error ?? "Save failed." }));
      } else {
        setSuccessMap((p) => ({
          ...p,
          [claimId]: "Pickup details saved and shared.",
        }));
      }
    } catch {
      setErrorMap((p) => ({ ...p, [claimId]: "Network error saving pickup." }));
    } finally {
      setLoadingKey(null);
    }
  }

  async function handleGenerateCode(claimId: string) {
    setLoadingKey(`gen:${claimId}`);
    setErrorMap((p) => ({ ...p, [claimId]: "" }));

    try {
      const response = await fetch("/api/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate_code", claimId }),
      });
      const body = await response.json();
      if (!response.ok || !body.code) {
        setErrorMap((p) => ({
          ...p,
          [claimId]: body.error ?? "Unable to generate 6-digit pickup code.",
        }));
      } else {
        setGeneratedCodes((p) => ({ ...p, [claimId]: body.code }));
        setCases((p) =>
          p.map((c) =>
            c.claimId === claimId
              ? { ...c, handoffCodeReady: true, codeAttempts: 0, codeUsed: false }
              : c
          )
        );
      }
    } catch {
      setErrorMap((p) => ({ ...p, [claimId]: "Network error generating code." }));
    } finally {
      setLoadingKey(null);
    }
  }

  async function handleOwnerConfirm(claimId: string) {
    setLoadingKey(`owner:${claimId}`);
    setErrorMap((p) => ({ ...p, [claimId]: "" }));

    try {
      const response = await fetch("/api/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm_owner", claimId }),
      });
      const body = await response.json();
      if (!response.ok) {
        setErrorMap((p) => ({ ...p, [claimId]: body.error ?? "Failed." }));
      } else {
        setCases((p) =>
          p.map((c) =>
            c.claimId === claimId
              ? {
                  ...c,
                  claimantConfirmed: true,
                  finderConfirmed: body.resolved ? true : c.finderConfirmed,
                  confirmationStatus: body.resolved
                    ? "confirmed"
                    : c.confirmationStatus,
                  confirmedAt: body.resolved
                    ? new Date().toISOString()
                    : c.confirmedAt,
                }
              : c
          )
        );
        router.refresh();
      }
    } catch {
      setErrorMap((p) => ({ ...p, [claimId]: "Network error." }));
    } finally {
      setLoadingKey(null);
    }
  }

  async function handleFinderVerifyCode(claimId: string) {
    const code = (confirmInputs[claimId] ?? "").trim();
    if (!/^\d{6}$/.test(code)) {
      setErrorMap((p) => ({
        ...p,
        [claimId]: "Enter the 6-digit numeric pickup code from the owner.",
      }));
      return;
    }

    setLoadingKey(`finder:${claimId}`);
    setErrorMap((p) => ({ ...p, [claimId]: "" }));

    try {
      const response = await fetch("/api/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm_return", claimId, code }),
      });
      const body = await response.json();
      if (!response.ok) {
        setErrorMap((p) => ({
          ...p,
          [claimId]: body.error ?? "Invalid pickup code.",
        }));
      } else {
        setCases((p) =>
          p.map((c) =>
            c.claimId === claimId
              ? {
                  ...c,
                  finderConfirmed: true,
                  claimantConfirmed: body.resolved
                    ? true
                    : c.claimantConfirmed,
                  codeUsed: true,
                  confirmationStatus: body.resolved
                    ? "confirmed"
                    : c.confirmationStatus,
                  confirmedAt: body.resolved
                    ? new Date().toISOString()
                    : c.confirmedAt,
                }
              : c
          )
        );
        router.refresh();
      }
    } catch {
      setErrorMap((p) => ({
        ...p,
        [claimId]: "Network error confirming pickup code.",
      }));
    } finally {
      setLoadingKey(null);
    }
  }

  if (cases.length === 0) {
    return (
      <EmptyState
        icon={PackageCheck}
        title="No recovery handoffs scheduled"
        description="Once ownership verification passes and the finder approves the claim, safe recovery coordination starts here."
      />
    );
  }

  return (
    <div className="space-y-6">
      {cases.map((item) => {
        const isConfirmed = item.confirmationStatus === "confirmed";
        const isClaimant = item.role === "claimant";
        const isFinder = item.role === "finder";
        const err = errorMap[item.claimId];
        const okMsg = successMap[item.claimId];
        const generated = generatedCodes[item.claimId];
        const edit = pickupEdits[item.claimId] ?? {
          location: item.handoffLocation,
          time: "",
          notes: "",
        };

        const progressSteps = [
          { label: "Approved", done: true },
          {
            label: "Pickup Planned",
            done:
              isConfirmed ||
              Boolean(item.pickupLocation || item.handoffCodeReady),
          },
          {
            label: "Finder Verified Code",
            done: isConfirmed || item.finderConfirmed,
          },
          {
            label: "Owner Confirmed Receipt",
            done: isConfirmed || item.claimantConfirmed,
          },
          { label: "Resolved", done: isConfirmed },
        ];

        return (
          <Card key={item.claimId}>
            <CardHeader className="flex flex-col gap-3 border-b border-[#E2E8F0] sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                {item.itemPhotoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.itemPhotoUrl}
                    alt={item.foundTitle}
                    className="h-14 w-14 rounded-lg border border-[#E2E8F0] object-cover shrink-0"
                  />
                )}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#2563EB]">
                      {item.lostCode} ↔ {item.foundCode}
                    </span>
                    <Badge variant="success">Ownership Approved</Badge>
                    <Badge variant="outline">
                      {isFinder ? "Your Role: Finder" : "Your Role: Owner"}
                    </Badge>
                  </div>
                  <CardTitle className="mt-1 text-base">
                    {isFinder ? item.foundTitle : item.lostTitle}
                  </CardTitle>
                </div>
              </div>

              <Badge variant={isConfirmed ? "success" : "teal"}>
                {isConfirmed ? "Recovered & Resolved" : "Recovery Pending"}
              </Badge>
            </CardHeader>

            <CardContent className="space-y-5 p-5 text-xs">
              {/* Recovery Progress Bar */}
              <div className="grid grid-cols-5 gap-1.5">
                {progressSteps.map((s) => (
                  <div key={s.label} className="space-y-1">
                    <div
                      className={`h-1.5 rounded-full ${
                        s.done
                          ? isConfirmed
                            ? "bg-[#16A34A]"
                            : "bg-[#2563EB]"
                          : "bg-[#E2E8F0]"
                      }`}
                    />
                    <p
                      className={`truncate text-[10px] ${
                        s.done ? "font-medium text-[#0F172A]" : "text-[#94A3B8]"
                      }`}
                    >
                      {s.label}
                    </p>
                  </div>
                ))}
              </div>

              {err && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-[#DC2626]">
                  {err}
                </div>
              )}
              {okMsg && (
                <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-[#16A34A]">
                  {okMsg}
                </div>
              )}

              {isConfirmed ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-[#16A34A]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">
                      Safe Recovery Confirmed by Both Parties — Case Resolved
                    </p>
                    <p className="mt-0.5 text-[#0F172A]">
                      Completed{" "}
                      {item.confirmedAt ? (
                        <LocalDateTime value={item.confirmedAt} />
                      ) : (
                        "recently"
                      )}
                      . Both lost and found reports are now marked as recovered.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid gap-5 lg:grid-cols-12">
                  {/* Pickup Location, Time & Instructions */}
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3 lg:col-span-6">
                    <p className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                      <MapPin className="h-3.5 w-3.5 text-[#2563EB]" />
                      Safe Public Pickup Coordination
                    </p>
                    <p className="text-[#475569]">
                      Always meet in a well-lit public security desk or transit
                      hub during daytime hours.
                    </p>

                    <div className="space-y-2">
                      <label className="block font-medium text-[#0F172A]">
                        Public Pickup Location
                      </label>
                      <input
                        type="text"
                        value={edit.location}
                        onChange={(e) =>
                          setPickupEdits((p) => ({
                            ...p,
                            [item.claimId]: { ...edit, location: e.target.value },
                          }))
                        }
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs text-[#0F172A]"
                      />
                    </div>

                    <div className="space-y-2">
                      <label className="flex items-center gap-1 font-medium text-[#0F172A]">
                        <Calendar className="h-3 w-3" />
                        Proposed Pickup Time
                      </label>
                      <input
                        type="datetime-local"
                        value={edit.time}
                        onChange={(e) =>
                          setPickupEdits((p) => ({
                            ...p,
                            [item.claimId]: { ...edit, time: e.target.value },
                          }))
                        }
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs text-[#0F172A]"
                      />
                    </div>

                    <div className="space-y-2">
                      <label className="block font-medium text-[#0F172A]">
                        Handover Notes
                      </label>
                      <input
                        type="text"
                        value={edit.notes}
                        onChange={(e) =>
                          setPickupEdits((p) => ({
                            ...p,
                            [item.claimId]: { ...edit, notes: e.target.value },
                          }))
                        }
                        placeholder="e.g., Main reception security desk"
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs text-[#0F172A]"
                      />
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={loadingKey === `pickup:${item.claimId}`}
                      onClick={() => handleSavePickup(item.claimId)}
                    >
                      {loadingKey === `pickup:${item.claimId}` && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Save Pickup Arrangement
                    </Button>
                  </div>

                  {/* Role-Specific Pickup Code & Dual Confirmation */}
                  <div className="space-y-4 lg:col-span-6">
                    {isClaimant && (
                      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
                        <p className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                          <KeyRound className="h-3.5 w-3.5 text-[#2563EB]" />
                          1. Your 6-Digit Pickup Code (Owner Only)
                        </p>
                        <p className="text-[#475569]">
                          Generate your one-time 6-digit code and share it with
                          the finder in person when receiving your item.
                        </p>
                        {generated && (
                          <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2.5 text-center font-mono text-xl font-bold tracking-[0.25em] text-[#2563EB]">
                            {generated}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant={generated ? "outline" : "primary"}
                            disabled={loadingKey === `gen:${item.claimId}`}
                            onClick={() => handleGenerateCode(item.claimId)}
                          >
                            {loadingKey === `gen:${item.claimId}` && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            )}
                            {generated || item.handoffCodeReady
                              ? "Regenerate 6-Digit Code"
                              : "Generate 6-Digit Code"}
                          </Button>
                        </div>

                        <div className="border-t border-[#E2E8F0] pt-3 space-y-2">
                          <p className="font-semibold text-[#0F172A]">
                            2. Confirm Item Received
                          </p>
                          <p className="text-[#475569]">
                            {item.claimantConfirmed
                              ? "You confirmed item receipt. Waiting for finder code verification to finalize."
                              : "After inspecting and receiving your item in person, confirm receipt below."}
                          </p>
                          <Button
                            type="button"
                            size="sm"
                            disabled={
                              item.claimantConfirmed ||
                              loadingKey === `owner:${item.claimId}`
                            }
                            onClick={() => handleOwnerConfirm(item.claimId)}
                          >
                            {loadingKey === `owner:${item.claimId}` && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            )}
                            {item.claimantConfirmed
                              ? "Receipt Confirmed"
                              : "Confirm Item Received"}
                          </Button>
                        </div>
                      </div>
                    )}

                    {isFinder && (
                      <div className="rounded-xl border border-[#BFDBFE] bg-white p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                            <ShieldCheck className="h-3.5 w-3.5 text-[#16A34A]" />
                            Finder Code Verification
                          </p>
                          {item.finderConfirmed ? (
                            <Badge variant="success">Code Verified</Badge>
                          ) : item.handoffCodeReady ? (
                            <Badge variant="teal">Owner Code Ready</Badge>
                          ) : (
                            <Badge variant="warning">
                              <Clock className="h-3 w-3" />
                              Awaiting Owner Code
                            </Badge>
                          )}
                        </div>

                        <p className="text-[#475569]">
                          {item.finderConfirmed
                            ? "You verified the owner's 6-digit code. Waiting for the owner to click 'Confirm Item Received' to resolve the case."
                            : item.handoffCodeReady
                              ? "Ask the verified owner for their 6-digit pickup code at handoff and enter it below."
                              : "Waiting for the owner to generate their 6-digit pickup code."}
                        </p>

                        {!item.finderConfirmed && (
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={confirmInputs[item.claimId] ?? ""}
                              onChange={(e) =>
                                setConfirmInputs((p) => ({
                                  ...p,
                                  [item.claimId]: e.target.value
                                    .replace(/\D/g, "")
                                    .slice(0, 6),
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleFinderVerifyCode(item.claimId);
                                }
                              }}
                              placeholder="6-digit code"
                              aria-label="Enter 6-digit pickup code"
                              className="h-9 flex-1 rounded-lg border border-[#E2E8F0] px-3 font-mono text-sm tracking-widest text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                            />
                            <Button
                              type="button"
                              size="sm"
                              disabled={loadingKey === `finder:${item.claimId}`}
                              onClick={() => handleFinderVerifyCode(item.claimId)}
                            >
                              {loadingKey === `finder:${item.claimId}` && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              )}
                              Verify Code
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
