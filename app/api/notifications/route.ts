import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { sendNotificationEmail } from "@/services/email.service";

const PatchNotificationSchema = z.object({
  notificationId: z.string().uuid().optional(),
  markAll: z.boolean().optional(),
});

const PostNotificationActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save_preferences"),
    preferences: z.object({
      matchAlerts: z.boolean(),
      verificationPrompts: z.boolean(),
      recoveryUpdates: z.boolean(),
    }),
  }),
  z.object({
    action: z.literal("send_test_email"),
  }),
]);

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = PatchNotificationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  if (parsed.data.markAll) {
    const { error } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("recipient_id", user.id)
      .eq("is_read", false);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  }

  if (parsed.data.notificationId) {
    const { error } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("id", parsed.data.notificationId)
      .eq("recipient_id", user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  }

  return NextResponse.json(
    { error: "Specify notificationId or markAll." },
    { status: 400 }
  );
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = PostNotificationActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  if (parsed.data.action === "save_preferences") {
    const { error } = await supabase.auth.updateUser({
      data: {
        email_notifications: parsed.data.preferences,
      },
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      preferences: parsed.data.preferences,
    });
  }

  if (!user.email) {
    return NextResponse.json(
      { error: "No email address associated with this account." },
      { status: 400 }
    );
  }

  const emailResult = await sendNotificationEmail({
    to: user.email,
    subject: "Reclaim AI — Email Notification Test",
    title: "Email Alerts Active",
    body: "This is a verification test from Reclaim AI. You will receive updates here when potential matches, ownership verification prompts, or recovery handoffs are ready.",
  });

  return NextResponse.json({ emailResult });
}
