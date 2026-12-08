import * as React from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { ItemCardSkeleton } from "@/components/ui/skeleton";

async function SettingsContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/settings");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, created_at")
    .eq("id", user.id)
    .maybeSingle();

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Authenticated Profile</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div>
            <p className="text-[#526077]">Full Name</p>
            <p className="mt-0.5 text-sm font-medium text-[#0B1220]">
              {profile?.full_name ?? "Not set"}
            </p>
          </div>
          <div>
            <p className="text-[#526077]">Email Address</p>
            <p className="mt-0.5 text-sm font-medium text-[#0B1220]">
              {user.email}
            </p>
          </div>
          <div>
            <p className="text-[#526077]">User ID</p>
            <p className="mt-0.5 font-mono text-[11px] text-[#526077]">
              {user.id}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Security &amp; Privacy</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 text-xs text-[#526077]">
          <p>
            Row Level Security is enforced on all user reports, claims, and
            notifications.
          </p>
          <p>
            Uploaded item photographs are stored in a private bucket and served
            exclusively via short-lived signed URLs.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Account profile details and security information."
      />
      <React.Suspense fallback={<ItemCardSkeleton />}>
        <SettingsContent />
      </React.Suspense>
    </div>
  );
}
