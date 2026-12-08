"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Briefcase,
  Calendar,
  FileText,
  Gem,
  KeyRound,
  Laptop,
  MapPin,
  PackageOpen,
  Search,
  Shirt,
  ShieldCheck,
  Wallet,
  Watch,
} from "lucide-react";
import { SiteHeader } from "@/components/layout/site-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { LocalShortDate } from "@/components/shared/local-time";
import type { PublicItemCardData } from "@/services/public-items.service";
import { CATEGORY_LABELS, type ItemCategory } from "@/types/reports";

const categoryTiles: Array<{
  key: ItemCategory;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "electronics", label: "Electronics", icon: Laptop },
  { key: "bags", label: "Bags & Backpacks", icon: Briefcase },
  { key: "wallets", label: "Wallets & IDs", icon: Wallet },
  { key: "keys", label: "Keys", icon: KeyRound },
  { key: "documents", label: "Documents", icon: FileText },
  { key: "jewellery", label: "Jewellery", icon: Gem },
  { key: "clothing", label: "Clothing", icon: Shirt },
  { key: "accessories", label: "Accessories", icon: Watch },
];

const steps = [
  {
    num: "1",
    title: "Report in under a minute",
    desc: "Upload a photo and let AI fill in the item name, category, colour, and description.",
  },
  {
    num: "2",
    title: "AI finds candidate matches",
    desc: "Our matching engine compares photos, descriptions, locations, and timestamps.",
  },
  {
    num: "3",
    title: "Verify rightful ownership",
    desc: "Answer private verification questions without exposing hidden item details.",
  },
  {
    num: "4",
    title: "Confirm safe recovery",
    desc: "Use a secure one-time handoff code so the finder confirms safe return.",
  },
];

interface LandingPageProps {
  recentItems: PublicItemCardData[];
  isAuthenticated: boolean;
}

export function LandingPage({
  recentItems,
  isAuthenticated,
}: LandingPageProps) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = React.useState("");

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    router.push(trimmed ? `/browse?q=${encodeURIComponent(trimmed)}` : "/browse");
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      <SiteHeader isAuthenticated={isAuthenticated} />

      <main className="flex-1">
        {/* Hero with Prominent Search & Primary Actions */}
        <section className="border-b border-[#E2E8F0] bg-white">
          <div className="mx-auto max-w-4xl px-4 py-14 text-center sm:px-6 sm:py-20">
            <h1 className="text-3xl font-bold tracking-tight text-[#0F172A] sm:text-4xl">
              Lost doesn&apos;t mean gone.
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-base leading-relaxed text-[#475569]">
              An intelligent lost and found platform that connects people with
              their belongings through AI-powered image, voice and description
              matching.
            </p>

            {/* Prominent Search Bar */}
            <form
              onSubmit={handleSearch}
              className="mx-auto mt-8 flex max-w-2xl flex-col gap-2.5 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[#64748B]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search lost or found items (e.g., black headphones, keys, Central Library)..."
                  aria-label="Search lost and found items"
                  className="h-11 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] pl-10 pr-4 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>
              <button
                type="submit"
                className="inline-flex h-11 items-center justify-center rounded-xl bg-[#0F172A] px-5 text-sm font-medium text-white hover:bg-[#1E293B] transition-colors cursor-pointer"
              >
                Search Items
              </button>
            </form>

            {/* Primary CTAs */}
            <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href="/dashboard/report-lost"
                className="inline-flex h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-6 text-sm font-semibold text-white hover:bg-[#1D4ED8] transition-colors"
              >
                Report Lost Item
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/dashboard/report-found"
                className="inline-flex h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-6 text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] transition-colors"
              >
                Report Found Item
              </Link>
            </div>
          </div>
        </section>

        {/* Item Categories */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-lg font-semibold text-[#0F172A]">
              Browse by Category
            </h2>
            <Link
              href="/browse"
              className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8]"
            >
              View all items
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {categoryTiles.map((cat) => {
              const Icon = cat.icon;
              return (
                <Link
                  key={cat.key}
                  href={`/browse?category=${cat.key}`}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white p-4 text-center transition-colors hover:border-[#2563EB] hover:bg-[#EFF6FF]/40"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#F8FAFC] text-[#2563EB] border border-[#E2E8F0]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="text-xs font-medium text-[#0F172A]">
                    {cat.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Recently Reported Items */}
        <section className="mx-auto max-w-6xl px-4 pb-12 sm:px-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-lg font-semibold text-[#0F172A]">
                Recently Reported Items
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Publicly listed reports with private verification details hidden
              </p>
            </div>
            <Link
              href="/browse"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8]"
            >
              Browse all
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {recentItems.length === 0 ? (
            <EmptyState
              icon={PackageOpen}
              title="No active public reports yet"
              description="Be the first to report a lost or found item so Reclaim AI can begin matching."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link
                    href="/report-lost"
                    className="inline-flex h-9 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                  >
                    Report Lost Item
                  </Link>
                  <Link
                    href="/report-found"
                    className="inline-flex h-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-4 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    Report Found Item
                  </Link>
                </div>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {recentItems.map((item) => {
                const thumb = item.signed_image_urls[0];
                return (
                  <Link
                    key={item.id}
                    href={`/browse?q=${encodeURIComponent(item.case_code)}`}
                    className="block"
                  >
                    <Card className="h-full overflow-hidden transition-colors hover:border-[#2563EB]">
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumb}
                          alt={item.title}
                          className="h-44 w-full border-b border-[#E2E8F0] object-cover"
                        />
                      ) : (
                        <div className="flex h-36 w-full items-center justify-center border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#64748B]">
                          No photo provided
                        </div>
                      )}
                      <CardContent className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <Badge
                              variant={
                                item.report_type === "LOST" ? "warning" : "teal"
                              }
                            >
                              {item.report_type}
                            </Badge>
                            {item.case_status === "recovered" && (
                              <Badge variant="success">Claimed</Badge>
                            )}
                          </div>
                          <span className="text-[11px] text-[#475569]">
                            {CATEGORY_LABELS[item.category]}
                          </span>
                        </div>
                        <h3 className="truncate text-sm font-semibold text-[#0F172A]">
                          {item.title}
                        </h3>
                        <p className="line-clamp-2 text-xs text-[#475569]">
                          {item.description}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] text-[11px] text-[#475569]">
                          <span className="inline-flex items-center gap-1 truncate">
                            <MapPin className="h-3 w-3 shrink-0" />
                            {item.location_name}
                          </span>
                          <span className="inline-flex items-center gap-1 shrink-0">
                            <Calendar className="h-3 w-3" />
                            <LocalShortDate value={item.event_timestamp} />
                          </span>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Simple How It Works Strip */}
        <section className="border-t border-[#E2E8F0] bg-white py-12">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex items-center gap-2 mb-6">
              <ShieldCheck className="h-4 w-4 text-[#2563EB]" />
              <h2 className="text-base font-semibold text-[#0F172A]">
                How Unlost Works
              </h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((s) => (
                <div
                  key={s.num}
                  className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"
                >
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#2563EB] text-xs font-semibold text-white">
                    {s.num}
                  </span>
                  <h3 className="mt-3 text-sm font-semibold text-[#0F172A]">
                    {s.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                    {s.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E2E8F0] bg-white py-6">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 text-xs text-[#475569] sm:flex-row sm:items-center sm:px-6">
          <p className="font-medium text-[#0F172A]">
            Reclaim AI — Public Lost &amp; Found Utility
          </p>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/browse" className="hover:text-[#0F172A]">
              Browse Items
            </Link>
            <Link href="/dashboard/report-lost" className="hover:text-[#0F172A]">
              Report Lost
            </Link>
            <Link href="/dashboard/report-found" className="hover:text-[#0F172A]">
              Report Found
            </Link>
            <Link href="/dashboard" className="hover:text-[#0F172A]">
              My Workspace
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
