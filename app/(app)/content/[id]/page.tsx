import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui/loading";
import { EditContentRoute } from "./edit-content";

export const metadata: Metadata = { title: "Edit content" };

export default function EditContentPage() {
  // The id is only known at request time (no generateStaticParams), so the
  // part that reads it sits behind a Suspense boundary.
  return (
    <Suspense fallback={<Loading label="Loading content…" />}>
      <EditContentRoute />
    </Suspense>
  );
}
