import type { Metadata } from "next";
import { EnrichView } from "@/components/enrich/enrich-view";

export const metadata: Metadata = { title: "Upload & Enrich" };

export default function EnrichPage() {
  return <EnrichView />;
}
