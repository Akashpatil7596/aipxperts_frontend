import { AppShell } from "@/components/layout/app-shell";

/** Every page in this group requires a signed-in user (see proxy.ts and AppShell). */
export default function ProtectedLayout({ children }: LayoutProps<"/">) {
  return <AppShell>{children}</AppShell>;
}
