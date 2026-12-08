import { AlertTriangle, CheckCircle2, Circle, Loader2 } from "lucide-react";
import type { InvestigationStep } from "@/types/domain";
import { cn } from "@/lib/utils";

interface InvestigationTimelineProps {
  steps: InvestigationStep[];
}

export function InvestigationTimeline({ steps }: InvestigationTimelineProps) {
  return (
    <ol className="space-y-4">
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        return (
          <li key={step.id} className="relative flex gap-3.5">
            {!isLast && (
              <span
                className="absolute left-[11px] top-6 bottom-[-16px] w-px bg-[#E2E8F0]"
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white border border-[#E2E8F0]">
              {step.status === "completed" && (
                <CheckCircle2 className="h-4 w-4 text-[#059669]" />
              )}
              {step.status === "active" && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB]" />
              )}
              {step.status === "flagged" && (
                <AlertTriangle className="h-3.5 w-3.5 text-[#DC2626]" />
              )}
              {step.status === "pending" && (
                <Circle className="h-3 w-3 text-[#94A3B8]" />
              )}
            </span>

            <div className="min-w-0 flex-1 pb-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#0F172A]">
                  {step.agentName}
                </p>
                <span className="font-mono text-[11px] text-[#64748B]">
                  {step.timestamp}
                </span>
              </div>
              <p
                className={cn(
                  "mt-0.5 text-xs font-medium",
                  step.status === "active"
                    ? "text-[#2563EB]"
                    : step.status === "flagged"
                      ? "text-[#DC2626]"
                      : "text-[#0B1220]"
                )}
              >
                {step.action}
              </p>
              <p className="mt-0.5 text-xs text-[#64748B] leading-relaxed">
                {step.detail}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
