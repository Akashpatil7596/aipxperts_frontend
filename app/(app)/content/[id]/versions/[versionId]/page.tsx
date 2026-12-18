import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui/loading";
import { VersionViewRoute } from "./version-view";

export const metadata: Metadata = { title: "Version" };

export default function VersionPage() {
  // Params are request-time data here (no generateStaticParams): read them behind Suspense.
  return (
    <Suspense fallback={<Loading label="Loading version…" />}>
      <VersionViewRoute />
    </Suspense>
  );
}
