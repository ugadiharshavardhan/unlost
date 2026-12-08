"use client";

import * as React from "react";
import { createClient } from "@/lib/supabase/client";

export interface RealtimeNotificationRow {
  id: string;
  title: string;
  message: string;
  entity_type?: string;
  entity_id?: string;
  is_read: boolean;
  created_at: string;
}

/**
 * Subscribes to Supabase Realtime notifications for the authenticated user
 * and cleans up the channel on unmount.
 */
export function useRealtimeNotifications(params: {
  userId: string;
  initialNotifications?: RealtimeNotificationRow[];
  initialUnreadCount?: number;
}) {
  const instanceId = React.useId();

  const [notifications, setNotifications] = React.useState<
    RealtimeNotificationRow[]
  >(params.initialNotifications ?? []);
  const [unreadCount, setUnreadCount] = React.useState<number>(
    params.initialUnreadCount ??
      (params.initialNotifications ?? []).filter((n) => !n.is_read).length
  );

  React.useEffect(() => {
    if (!params.userId) return;

    const supabase = createClient();
    const channel = supabase
      .channel(`notifications:${params.userId}:${instanceId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${params.userId}`,
        },
        (payload) => {
          const row = payload.new as RealtimeNotificationRow;
          setNotifications((prev) => {
            if (prev.some((item) => item.id === row.id)) return prev;
            return [row, ...prev];
          });
          if (!row.is_read) {
            setUnreadCount((c) => c + 1);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${params.userId}`,
        },
        (payload) => {
          const row = payload.new as RealtimeNotificationRow;
          setNotifications((prev) => {
            const next = prev.map((item) =>
              item.id === row.id ? { ...item, ...row } : item
            );
            setUnreadCount(next.filter((n) => !n.is_read).length);
            return next;
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [params.userId, instanceId]);

  const markAsRead = React.useCallback(async (id: string) => {
    setNotifications((prev) => {
      const next = prev.map((n) => (n.id === id ? { ...n, is_read: true } : n));
      setUnreadCount(next.filter((n) => !n.is_read).length);
      return next;
    });
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId: id }),
    });
  }, []);

  const markAllAsRead = React.useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
  }, []);

  return {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
  };
}
