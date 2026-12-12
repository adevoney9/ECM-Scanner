import { Suspense } from "react";
import { CompanyView } from "@/components/company/company-view";
import { Skeleton } from "@/components/ui/states";

export default function CompanyPage({ params }: PageProps<"/companies/[ticker]">) {
  // The ticker is only known at request time, so read it inside a Suspense boundary.
  return (
    <Suspense
      fallback={
        <div className="space-y-4 p-8">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-28" />
          <Skeleton className="h-96" />
        </div>
      }
    >
      {params.then(({ ticker }) => (
        <CompanyView ticker={ticker} />
      ))}
    </Suspense>
  );
}
