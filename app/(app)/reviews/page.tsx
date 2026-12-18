import type { Metadata } from "next";
import { ReviewQueue } from "./review-queue";

export const metadata: Metadata = { title: "Reviews" };

export default function ReviewsPage() {
  return <ReviewQueue />;
}
