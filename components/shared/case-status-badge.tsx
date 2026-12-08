import { Badge } from "@/components/ui/badge";
import type { CaseStatus } from "@/types/domain";

const statusConfig: Record<
  CaseStatus,
  {
    label: string;
    variant: "default" | "teal" | "success" | "warning" | "error" | "outline";
    dotColor: string;
  }
> = {
  lost: {
    label: "Lost",
    variant: "warning",
    dotColor: "bg-[#D97706]",
  },
  found: {
    label: "Found",
    variant: "teal",
    dotColor: "bg-[#2563EB]",
  },
  investigating: {
    label: "Investigating",
    variant: "teal",
    dotColor: "bg-[#2563EB]",
  },
  matched: {
    label: "Matched",
    variant: "teal",
    dotColor: "bg-[#2563EB]",
  },
  verifying: {
    label: "Verifying",
    variant: "warning",
    dotColor: "bg-[#D97706]",
  },
  flagged: {
    label: "Flagged",
    variant: "error",
    dotColor: "bg-[#DC2626]",
  },
  recovered: {
    label: "Recovered",
    variant: "success",
    dotColor: "bg-[#059669]",
  },
  closed: {
    label: "Closed",
    variant: "outline",
    dotColor: "bg-[#526077]",
  },
};

export function CaseStatusBadge({ status }: { status: CaseStatus }) {
  const config = statusConfig[status];
  return (
    <Badge variant={config.variant}>
      <span className={`h-1.5 w-1.5 rounded-full ${config.dotColor}`} />
      {config.label}
    </Badge>
  );
}
