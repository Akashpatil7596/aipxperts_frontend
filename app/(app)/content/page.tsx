import type { Metadata } from "next";
import { Suspense } from "react";
import { SkeletonRows } from "@/components/ui/loading";
import { ContentList } from "./content-list";

export const metadata: Metadata = { title: "Content" };

export default function ContentPage() {
  // ContentList reads the URL's search params, which are only known in the
  // browser for this prerendered route: it needs a Suspense boundary.
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-200 bg-white">
          <SkeletonRows rows={6} />
        </div>
      }
    >
      <ContentList />
    </Suspense>
  );
}
