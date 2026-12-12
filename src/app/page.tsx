import { Suspense } from "react";
import { DashboardView } from "@/components/dashboard/dashboard-view";

export default function DashboardPage() {
  // DashboardView reads ?symbol= from the URL, which needs a Suspense boundary.
  return (
    <Suspense>
      <DashboardView />
    </Suspense>
  );
}
