import type { Metadata } from "next";
import { FilingSearchView } from "@/components/filings/filing-search-view";

export const metadata: Metadata = { title: "Filing Search" };

export default function FilingsPage() {
  return <FilingSearchView />;
}
