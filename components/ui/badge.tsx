import * as React from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "teal" | "success" | "warning" | "error" | "outline";
}

const badgeVariants: Record<NonNullable<BadgeProps["variant"]>, string> = {
  default: "bg-[#F1F5F9] text-[#0F172A] border-[#E2E8F0]",
  teal: "bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]",
  success: "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]",
  warning: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
  error: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  outline: "bg-white text-[#475569] border-[#E2E8F0]",
};

export function Badge({
  className,
  variant = "default",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-lg border px-2.5 py-0.5 text-xs font-medium",
        badgeVariants[variant],
        className
      )}
      {...props}
    />
  );
}
