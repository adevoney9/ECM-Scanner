import { Suspense } from "react";
import { ReportView } from "@/components/reports/report-view";
import { Skeleton } from "@/components/ui/states";

export default function ReportPage({ params }: PageProps<"/reports/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="m-8 h-[600px]" />}>
      {params.then(({ id }) => (
        <ReportView id={id} />
      ))}
    </Suspense>
  );
}
