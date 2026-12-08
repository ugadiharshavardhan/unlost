import * as React from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DashboardShell } from "@/components/layout/dashboard-shell";

async function DashboardAuthShell({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard");
  }

  const [{ data: profile }, { count: unreadCount }, { data: recentNotifs }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle(),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("recipient_id", user.id)
        .eq("is_read", false),
      supabase
        .from("notifications")
        .select("id, title, message, entity_type, entity_id, is_read, created_at")
        .eq("recipient_id", user.id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

  const userProfile = {
    id: user.id,
    fullName:
      profile?.full_name || user.email?.split("@")[0] || "Investigator",
    email: user.email ?? "",
  };

  return (
    <DashboardShell
      userProfile={userProfile}
      unreadCount={unreadCount ?? 0}
      initialNotifications={recentNotifs ?? []}
    >
      {children}
    </DashboardShell>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] p-6">
          <div className="mx-auto max-w-6xl space-y-4">
            <div className="h-10 w-48 animate-pulse rounded-md bg-[#E2E8F0]" />
            <div className="h-64 w-full animate-pulse rounded-lg bg-white border border-[#E2E8F0]" />
          </div>
        </div>
      }
    >
      <DashboardAuthShell>{children}</DashboardAuthShell>
    </React.Suspense>
  );
}
