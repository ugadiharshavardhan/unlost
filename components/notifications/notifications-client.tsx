"use client";

import * as React from "react";
import {
  Bell,
  Check,
  CheckCheck,
  Loader2,
  Mail,
  Send,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import {
  useRealtimeNotifications,
  type RealtimeNotificationRow,
} from "@/hooks/use-realtime-notifications";
import { LocalDateTime } from "@/components/shared/local-time";

export interface EmailPreferences {
  matchAlerts: boolean;
  verificationPrompts: boolean;
  recoveryUpdates: boolean;
}

interface NotificationsClientProps {
  userId: string;
  initialNotifications: RealtimeNotificationRow[];
  userEmail: string;
  initialPreferences: EmailPreferences;
}

export function NotificationsClient({
  userId,
  initialNotifications,
  userEmail,
  initialPreferences,
}: NotificationsClientProps) {
  const { notifications, unreadCount, markAsRead, markAllAsRead } =
    useRealtimeNotifications({
      userId,
      initialNotifications,
    });

  const [filter, setFilter] = React.useState<"all" | "unread">("all");
  const [preferences, setPreferences] =
    React.useState<EmailPreferences>(initialPreferences);
  const [savingPrefs, setSavingPrefs] = React.useState(false);
  const [sendingTest, setSendingTest] = React.useState(false);
  const [markingAll, setMarkingAll] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<{
    tone: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const visibleNotifications =
    filter === "unread"
      ? notifications.filter((n) => !n.is_read)
      : notifications;

  async function handleMarkAll() {
    setMarkingAll(true);
    await markAllAsRead();
    setMarkingAll(false);
  }

  async function handleSavePreferences() {
    setSavingPrefs(true);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_preferences",
          preferences,
        }),
      });
      if (!response.ok) {
        const body = await response.json();
        setStatusMessage({
          tone: "error",
          text: body.error ?? "Failed to save email preferences.",
        });
      } else {
        setStatusMessage({
          tone: "success",
          text: "Email notification preferences saved.",
        });
      }
    } catch {
      setStatusMessage({
        tone: "error",
        text: "Network error while saving preferences.",
      });
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleSendTestEmail() {
    setSendingTest(true);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_test_email" }),
      });
      const body = await response.json();
      if (!response.ok) {
        setStatusMessage({
          tone: "error",
          text: body.error ?? "Failed to trigger test email.",
        });
      } else {
        const result = body.emailResult;
        setStatusMessage({
          tone: result?.sent ? "success" : "info",
          text: result?.message ?? "Checked email delivery configuration.",
        });
      }
    } catch {
      setStatusMessage({
        tone: "error",
        text: "Network error while sending test email.",
      });
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Realtime In-App Notifications Feed */}
      <div className="space-y-4 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-1">
            <button
              type="button"
              onClick={() => setFilter("all")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                filter === "all"
                  ? "bg-[#2563EB] text-white"
                  : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter("unread")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                filter === "unread"
                  ? "bg-[#2563EB] text-white"
                  : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {unreadCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={markingAll}
              onClick={handleMarkAll}
            >
              {markingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCheck className="h-3.5 w-3.5" />
              )}
              Mark all read
            </Button>
          )}
        </div>

        {visibleNotifications.length === 0 ? (
          <EmptyState
            icon={Bell}
            title={
              filter === "unread"
                ? "No unread notifications"
                : "No notifications yet"
            }
            description="Live match alerts, verification updates, and recovery handoff notifications appear here in real time."
          />
        ) : (
          <Card>
            <CardContent className="divide-y divide-[#E2E8F0] p-0">
              {visibleNotifications.map((notif) => (
                <div
                  key={notif.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5"
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#2563EB]">
                      <Bell className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-[#0F172A]">
                          {notif.title}
                        </p>
                        {!notif.is_read && <Badge variant="teal">Unread</Badge>}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                        {notif.message}
                      </p>
                      <p className="mt-1.5 font-mono text-[11px] text-[#94A3B8]">
                        <LocalDateTime value={notif.created_at} />
                      </p>
                    </div>
                  </div>
                  {!notif.is_read && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => markAsRead(notif.id)}
                      className="self-start shrink-0"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Mark read
                    </Button>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Email Notifications Preferences */}
      <div className="lg:col-span-5">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#2563EB]" />
              Email Notification Delivery
            </CardTitle>
            <CardDescription>
              Optional email alerts for{" "}
              <span className="font-medium text-[#0F172A]">{userEmail}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {statusMessage && (
              <div
                className={`rounded-lg border p-3 text-xs ${
                  statusMessage.tone === "success"
                    ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#16A34A]"
                    : statusMessage.tone === "error"
                      ? "border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]"
                      : "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
                }`}
              >
                {statusMessage.text}
              </div>
            )}

            <div className="space-y-3">
              {(
                [
                  {
                    key: "matchAlerts",
                    title: "Potential Match Alerts",
                    desc: "Notify when AI identifies a strong potential match.",
                  },
                  {
                    key: "verificationPrompts",
                    title: "Ownership Verification Updates",
                    desc: "Notify when verification questions or approvals are ready.",
                  },
                  {
                    key: "recoveryUpdates",
                    title: "Recovery Handoff Updates",
                    desc: "Notify when handoff codes and safe returns are confirmed.",
                  },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#0F172A]">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#475569]">
                      {item.desc}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={preferences[item.key]}
                    onChange={(e) =>
                      setPreferences((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="mt-1 h-4 w-4 accent-[#2563EB]"
                  />
                </label>
              ))}
            </div>

            <div className="flex flex-col gap-2 pt-2 sm:flex-row">
              <Button
                type="button"
                disabled={savingPrefs}
                onClick={handleSavePreferences}
                className="flex-1"
              >
                {savingPrefs && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Save Preferences
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={sendingTest}
                onClick={handleSendTestEmail}
                className="flex-1"
              >
                {sendingTest ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Send Test Email
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
