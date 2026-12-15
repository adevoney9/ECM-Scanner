import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportBuilder } from "@/components/reports/report-builder";
import { Skeleton } from "@/components/ui/states";

export const metadata: Metadata = { title: "New report" };

export default function NewReportPage() {
  return (
    <Suspense fallback={<Skeleton className="m-8 h-96" />}>
      <ReportBuilder />
    </Suspense>
  );
}
