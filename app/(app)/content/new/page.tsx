import type { Metadata } from "next";
import { NewContent } from "./new-content";

export const metadata: Metadata = { title: "New content" };

export default function NewContentPage() {
  return <NewContent />;
}
