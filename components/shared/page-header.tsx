import { Badge } from "@/components/ui/badge";

interface PageHeaderProps {
  title: string;
  description: string;
  previewLabel?: string;
  actions?: React.ReactNode;
}

export function PageHeader({
  title,
  description,
  previewLabel,
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-3 border-b border-[#E2E8F0] pb-5 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A]">
            {title}
          </h1>
          {previewLabel && <Badge variant="outline">{previewLabel}</Badge>}
        </div>
        <p className="mt-1 text-sm text-[#64748B]">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
