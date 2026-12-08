import * as React from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/shared/page-header";
import { ItemCardSkeleton } from "@/components/ui/skeleton";
import {
  NotificationsClient,
  type EmailPreferences,
} from "@/components/notifications/notifications-client";

async function NotificationsContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/notifications");
  }

  const { data: notifications } = await supabase
    .from("notifications")
    .select("id, title, message, entity_type, entity_id, is_read, created_at")
    .eq("recipient_id", user.id)
    .order("created_at", { ascending: false });

  const metaPrefs = user.user_metadata?.email_notifications as
    | Partial<EmailPreferences>
    | undefined;

  const initialPreferences: EmailPreferences = {
    matchAlerts: metaPrefs?.matchAlerts ?? true,
    verificationPrompts: metaPrefs?.verificationPrompts ?? true,
    recoveryUpdates: metaPrefs?.recoveryUpdates ?? true,
  };

  return (
    <NotificationsClient
      userId={user.id}
      initialNotifications={notifications ?? []}
      userEmail={user.email ?? ""}
      initialPreferences={initialPreferences}
    />
  );
}

export default function NotificationsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications & Email Alerts"
        description="Real-time case alerts for match discoveries, verification prompts, and safe recovery updates."
      />
      <React.Suspense fallback={<ItemCardSkeleton />}>
        <NotificationsContent />
      </React.Suspense>
    </div>
  );
}
