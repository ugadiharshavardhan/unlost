import { PageHeader } from "@/components/shared/page-header";
import { ItemReportForm } from "@/components/reports/item-report-form";

export default function ReportLostPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Report Lost Item"
        description="Submit photographs, item details, timestamp, and last known location to initialize an autonomous investigation."
      />
      <ItemReportForm reportType="LOST" />
    </div>
  );
}
