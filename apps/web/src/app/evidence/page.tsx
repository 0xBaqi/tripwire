import type { Metadata } from "next";
import { EvidenceView } from "@/components/EvidenceView";

export const metadata: Metadata = { title: "Resolution evidence · Tripwire" };
export default function Page() {
  return <EvidenceView />;
}
