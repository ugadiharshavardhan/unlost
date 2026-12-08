"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Check,
  CheckCheck,
  ClipboardList,
  Compass,
  FilePlus2,
  GitCompare,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  SearchCheck,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import {
  useRealtimeNotifications,
  type RealtimeNotificationRow,
} from "@/hooks/use-realtime-notifications";
import { LocalDateTime } from "@/components/shared/local-time";
import { cn } from "@/lib/utils";

const topNavLinks = [
  { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { label: "Browse Items", href: "/browse", icon: Compass },
  { label: "Report Lost", href: "/dashboard/report-lost", icon: SearchCheck },
  { label: "Report Found", href: "/dashboard/report-found", icon: FilePlus2 },
  { label: "My Reports", href: "/dashboard/reports", icon: ClipboardList },
  { label: "AI Matches", href: "/dashboard/matches", icon: GitCompare },
  { label: "Verification", href: "/dashboard/claims", icon: ShieldCheck },
  { label: "Recovery", href: "/dashboard/recovery", icon: PackageCheck },
];

const mobileQuickNav = [
  { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { label: "Browse", href: "/browse", icon: Compass },
  { label: "Report", href: "/dashboard/report-lost", icon: SearchCheck },
  { label: "Matches", href: "/dashboard/matches", icon: GitCompare },
  { label: "Reports", href: "/dashboard/reports", icon: ClipboardList },
];

interface DashboardShellProps {
  children: React.ReactNode;
  userProfile: {
    id: string;
    fullName: string;
    email: string;
  };
  unreadCount: number;
  initialNotifications?: RealtimeNotificationRow[];
}

export function DashboardShell({
  children,
  userProfile,
  unreadCount: initialUnreadCount,
  initialNotifications = [],
}: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  const { notifications, unreadCount, markAsRead, markAllAsRead } =
    useRealtimeNotifications({
      userId: userProfile.id,
      initialNotifications,
      initialUnreadCount,
    });

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Unified Minimal Public-Utility Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] lg:hidden"
              aria-label="Toggle workspace menu"
            >
              {mobileOpen ? (
                <X className="h-4 w-4" />
              ) : (
                <Menu className="h-4 w-4" />
              )}
            </button>
            <Logo href="/" />
          </div>

          {/* Desktop Navigation */}
          <nav
            aria-label="Workspace navigation"
            className="hidden items-center gap-1 lg:flex"
          >
            {topNavLinks.map((item) => {
              const isActive =
                pathname === item.href ||
                (item.href !== "/dashboard" &&
                  item.href !== "/browse" &&
                  pathname.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap",
                    isActive
                      ? "bg-[#EFF6FF] text-[#2563EB] font-semibold"
                      : "text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Right Controls: Realtime Notification Dropdown & Profile */}
          <div className="flex items-center gap-2">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((prev) => !prev);
                  setProfileOpen(false);
                }}
                className={cn(
                  "relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer",
                  (notifOpen || pathname.startsWith("/dashboard/notifications")) &&
                    "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
                )}
                aria-label="Toggle notifications dropdown"
                aria-expanded={notifOpen}
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2563EB] px-1 font-mono text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
                  <div className="flex items-center justify-between border-b border-[#E2E8F0] px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-[#0F172A]">
                      Notifications ({unreadCount} unread)
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => markAllAsRead()}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
                      >
                        <CheckCheck className="h-3 w-3" />
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="max-h-72 divide-y divide-[#E2E8F0] overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-[#475569]">
                        No notifications yet.
                      </p>
                    ) : (
                      notifications.slice(0, 6).map((notif) => (
                        <div
                          key={notif.id}
                          className={cn(
                            "flex items-start justify-between gap-2 px-3.5 py-2.5 text-xs",
                            !notif.is_read && "bg-[#EFF6FF]/40"
                          )}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0F172A] truncate">
                              {notif.title}
                            </p>
                            <p className="mt-0.5 line-clamp-2 text-[11px] text-[#475569]">
                              {notif.message}
                            </p>
                            <p className="mt-1 font-mono text-[10px] text-[#94A3B8]">
                              <LocalDateTime value={notif.created_at} />
                            </p>
                          </div>
                          {!notif.is_read && (
                            <button
                              type="button"
                              onClick={() => markAsRead(notif.id)}
                              className="mt-0.5 shrink-0 rounded p-1 text-[#2563EB] hover:bg-[#EFF6FF]"
                              aria-label="Mark notification as read"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="border-t border-[#E2E8F0] px-3.5 py-2 text-center">
                    <Link
                      href="/dashboard/notifications"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8]"
                    >
                      View all notifications
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                  setNotifOpen(false);
                }}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                aria-label="Open account menu"
                aria-expanded={profileOpen}
                aria-haspopup="menu"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#EFF6FF] text-[#2563EB]">
                  <User className="h-3.5 w-3.5" />
                </span>
                <span className="hidden sm:inline max-w-[120px] truncate text-xs">
                  {userProfile.fullName}
                </span>
              </button>

              {profileOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-56 rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-sm"
                >
                  <div className="border-b border-[#E2E8F0] px-2.5 py-2">
                    <p className="truncate text-xs font-semibold text-[#0F172A]">
                      {userProfile.fullName}
                    </p>
                    <p className="truncate text-[11px] text-[#475569]">
                      {userProfile.email}
                    </p>
                  </div>
                  <Link
                    href="/dashboard/investigations"
                    onClick={() => setProfileOpen(false)}
                    className="mt-1 block rounded-lg px-2.5 py-1.5 text-xs text-[#0F172A] hover:bg-[#F1F5F9]"
                  >
                    AI Investigation Centre
                  </Link>
                  <Link
                    href="/dashboard/notifications"
                    onClick={() => setProfileOpen(false)}
                    className="block rounded-lg px-2.5 py-1.5 text-xs text-[#0F172A] hover:bg-[#F1F5F9]"
                  >
                    Notifications &amp; Email Alerts
                  </Link>
                  <Link
                    href="/dashboard/settings"
                    onClick={() => setProfileOpen(false)}
                    className="block rounded-lg px-2.5 py-1.5 text-xs text-[#0F172A] hover:bg-[#F1F5F9]"
                  >
                    Settings
                  </Link>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={handleSignOut}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {signingOut ? "Signing out..." : "Sign Out"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile/Tablet Dropdown Nav */}
        {mobileOpen && (
          <div className="border-t border-[#E2E8F0] bg-white px-4 py-3 lg:hidden">
            <nav className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {topNavLinks.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium",
                      isActive
                        ? "bg-[#EFF6FF] text-[#2563EB]"
                        : "text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
              <Link
                href="/dashboard/investigations"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#475569] hover:bg-[#F1F5F9]"
              >
                AI Investigation Centre
              </Link>
              <Link
                href="/dashboard/settings"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#475569] hover:bg-[#F1F5F9]"
              >
                Settings
              </Link>
            </nav>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 sm:px-6 lg:py-8 lg:pb-12">
        <div className="space-y-6">{children}</div>
      </main>

      {/* Mobile & Tablet Quick Bottom Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#E2E8F0] bg-white lg:hidden"
      >
        {mobileQuickNav.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium",
                isActive ? "text-[#2563EB]" : "text-[#475569]"
              )}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
