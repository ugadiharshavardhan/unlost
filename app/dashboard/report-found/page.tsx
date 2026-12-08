import { PageHeader } from "@/components/shared/page-header";
import { ItemReportForm } from "@/components/reports/item-report-form";

export default function ReportFoundPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Report Found Item"
        description="Log a found item with photographs and protected verification details to help reunite it with its owner."
      />
      <ItemReportForm reportType="FOUND" />
    </div>
  );
}
