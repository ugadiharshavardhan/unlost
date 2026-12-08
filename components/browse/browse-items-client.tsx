"use client";

import * as React from "react";
import Link from "next/link";
import {
  Calendar,
  MapPin,
  PackageOpen,
  Search,
  Tag,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { LocationViewer } from "@/components/maps/location-viewer";
import { LocalDateTime, LocalShortDate } from "@/components/shared/local-time";
import type { PublicItemCardData } from "@/services/public-items.service";
import {
  CATEGORY_LABELS,
  ITEM_CATEGORIES,
  type ItemCategory,
} from "@/types/reports";

interface BrowseItemsClientProps {
  initialItems: PublicItemCardData[];
  initialQuery?: string;
  initialCategory?: "all" | ItemCategory;
  initialType?: "ALL" | "LOST" | "FOUND";
  initialLocation?: string;
}

export function BrowseItemsClient({
  initialItems,
  initialQuery = "",
  initialCategory = "all",
  initialType = "ALL",
  initialLocation = "",
}: BrowseItemsClientProps) {
  const [items, setItems] = React.useState<PublicItemCardData[]>(initialItems);
  const [draftQuery, setDraftQuery] = React.useState(initialQuery);
  const [draftLocation, setDraftLocation] = React.useState(initialLocation);
  const [query, setQuery] = React.useState(initialQuery);
  const [reportType, setReportType] = React.useState<"ALL" | "LOST" | "FOUND">(
    initialType
  );
  const [category, setCategory] = React.useState<"all" | ItemCategory>(
    initialCategory
  );
  const [locationFilter, setLocationFilter] = React.useState(initialLocation);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setQuery(draftQuery);
    setLocationFilter(draftLocation);
  }
  const [selectedItem, setSelectedItem] =
    React.useState<PublicItemCardData | null>(null);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const isFirstRender = React.useRef(true);

  React.useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (reportType !== "ALL") params.set("type", reportType);
    if (category !== "all") params.set("category", category);
    if (locationFilter.trim()) params.set("location", locationFilter.trim());

    const nextQueryString = params.toString();
    const nextUrl = nextQueryString ? `/browse?${nextQueryString}` : "/browse";
    window.history.replaceState(null, "", nextUrl);

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsRefreshing(true);
      try {
        const res = await fetch(
          nextQueryString
            ? `/api/public/items?${nextQueryString}`
            : "/api/public/items",
          { signal: controller.signal }
        );
        if (res.ok) {
          const body = await res.json();
          if (Array.isArray(body.items)) {
            setItems(body.items);
          }
        }
      } catch {
        // Ignore aborted or transient fetch errors; client filter still works on existing items
      } finally {
        setIsRefreshing(false);
      }
    }, 180);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, reportType, category, locationFilter]);

  const filteredItems = React.useMemo(() => {
    return items.filter((item) => {
      if (reportType !== "ALL" && item.report_type !== reportType) {
        return false;
      }
      if (
        category !== "all" &&
        String(item.category).trim().toLowerCase() !== category.toLowerCase()
      ) {
        return false;
      }
      if (locationFilter.trim()) {
        if (
          !item.location_name
            .toLowerCase()
            .includes(locationFilter.trim().toLowerCase())
        ) {
          return false;
        }
      }
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        const text =
          `${item.case_code} ${item.title} ${item.description} ${item.category} ${item.colour ?? ""} ${item.brand ?? ""} ${item.location_name}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [items, reportType, category, locationFilter, query]);

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
        <form onSubmit={handleSearchSubmit} className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#64748B]" />
            <input
              type="text"
              value={draftQuery}
              onChange={(e) => setDraftQuery(e.target.value)}
              placeholder="Search item and press Enter..."
              aria-label="Search items"
              className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-9 pr-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="relative md:col-span-4">
            <MapPin className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#64748B]" />
            <input
              type="text"
              value={draftLocation}
              onChange={(e) => setDraftLocation(e.target.value)}
              placeholder="Filter by location and press Enter..."
              aria-label="Filter by location"
              className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-9 pr-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as "all" | ItemCategory)
              }
              aria-label="Filter by category"
              className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            >
              <option value="all">All Categories</option>
              {ITEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="sr-only">
            Apply search
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1">
            {(
              [
                { key: "ALL", label: `All (${items.length})` },
                {
                  key: "LOST",
                  label: `Lost (${items.filter((i) => i.report_type === "LOST").length})`,
                },
                {
                  key: "FOUND",
                  label: `Found (${items.filter((i) => i.report_type === "FOUND").length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setReportType(tab.key)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  reportType === tab.key
                    ? "bg-[#2563EB] text-white"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-[#475569]">
            {isRefreshing
              ? "Updating results..."
              : `Showing ${filteredItems.length} item(s)`}
          </span>
        </div>

        {/* Category Quick Pills */}
        <div
          className="flex flex-wrap items-center gap-1.5 pt-1"
          role="group"
          aria-label="Browse by category"
        >
          <button
            type="button"
            onClick={() => setCategory("all")}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              category === "all"
                ? "border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]"
                : "border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A]"
            }`}
          >
            All Categories
          </button>
          {ITEM_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                category === cat
                  ? "border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]"
                  : "border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {/* Results Grid */}
      {filteredItems.length === 0 ? (
        <EmptyState
          icon={PackageOpen}
          title="No matching items found"
          description="Try broadening your search or filters, or submit a new lost/found report so AI can alert you when a match arrives."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setDraftQuery("");
                  setDraftLocation("");
                  setQuery("");
                  setLocationFilter("");
                  setCategory("all");
                  setReportType("ALL");
                }}
              >
                Reset Filters
              </Button>
              <Link
                href="/dashboard/report-lost"
                className="inline-flex h-8 items-center justify-center rounded-lg bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                Report Lost Item
              </Link>
            </div>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredItems.map((item) => {
            const thumb = item.signed_image_urls[0];
            return (
              <Card
                key={item.id}
                className="flex flex-col overflow-hidden transition-colors hover:border-[#2563EB]"
              >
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

                <CardContent className="flex flex-1 flex-col justify-between p-4 space-y-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        variant={
                          item.report_type === "LOST" ? "warning" : "teal"
                        }
                      >
                        {item.report_type}
                      </Badge>
                      <span className="font-mono text-[11px] text-[#64748B]">
                        {item.case_code}
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-[#0F172A] leading-snug">
                      {item.title}
                    </h3>

                    <p className="line-clamp-2 text-xs text-[#475569] leading-relaxed">
                      {item.description}
                    </p>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-[#E2E8F0]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="inline-flex items-center gap-1 truncate font-medium text-[#2563EB] hover:underline"
                      >
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span className="truncate">{item.location_name}</span>
                      </button>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <Calendar className="h-3 w-3" />
                        <LocalShortDate value={item.event_timestamp} />
                      </span>
                    </div>

                    {item.latitude !== null && item.longitude !== null && (
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="flex w-full items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-left text-[11px] text-[#0F172A] transition-colors hover:border-[#2563EB] hover:bg-[#EFF6FF]/40"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#2563EB]">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          View {item.report_type === "LOST" ? "Lost" : "Found"} Map Location
                        </span>
                        <span className="font-mono text-[10px] text-[#64748B]">
                          {item.latitude.toFixed(4)}, {item.longitude.toFixed(4)}
                        </span>
                      </button>
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => setSelectedItem(item)}
                    >
                      View Details
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Detail Dialog */}
      <Dialog
        open={Boolean(selectedItem)}
        onOpenChange={(open) => !open && setSelectedItem(null)}
        title={selectedItem ? selectedItem.title : ""}
        description={
          selectedItem
            ? `${selectedItem.case_code} · ${selectedItem.report_type} · ${CATEGORY_LABELS[selectedItem.category]}`
            : undefined
        }
        className="max-w-xl max-h-[90vh] overflow-y-auto"
      >
        {selectedItem && (
          <div className="space-y-4 text-xs">
            {selectedItem.signed_image_urls.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5">
                {selectedItem.signed_image_urls.map((url, idx) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={idx}
                    src={url}
                    alt={`${selectedItem.title} ${idx + 1}`}
                    className="h-36 w-full rounded-lg border border-[#E2E8F0] object-cover"
                  />
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div>
                <p className="text-[#475569]">Location</p>
                <p className="mt-0.5 font-medium text-[#0F172A]">
                  {selectedItem.location_name}
                </p>
              </div>
              <div>
                <p className="text-[#475569]">Reported Date</p>
                <p className="mt-0.5 font-medium text-[#0F172A]">
                  <LocalDateTime value={selectedItem.event_timestamp} />
                </p>
              </div>
              <div>
                <p className="text-[#475569]">Colour</p>
                <p className="mt-0.5 font-medium text-[#0F172A]">
                  {selectedItem.colour ?? "Unspecified"}
                </p>
              </div>
              <div>
                <p className="text-[#475569]">Brand</p>
                <p className="mt-0.5 font-medium text-[#0F172A]">
                  {selectedItem.brand ?? "Unspecified"}
                </p>
              </div>
            </div>

            {selectedItem.latitude !== null &&
              selectedItem.longitude !== null && (
                <LocationViewer
                  latitude={selectedItem.latitude}
                  longitude={selectedItem.longitude}
                  locationName={selectedItem.location_name}
                  label={
                    selectedItem.report_type === "LOST"
                      ? "Exact Lost Location"
                      : "Exact Found Location"
                  }
                />
              )}

            <div>
              <p className="font-medium text-[#0F172A]">Description</p>
              <p className="mt-1 leading-relaxed text-[#475569]">
                {selectedItem.description}
              </p>
            </div>

            {selectedItem.distinctive_characteristics && (
              <div className="flex items-start gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <Tag className="mt-0.5 h-3.5 w-3.5 text-[#2563EB]" />
                <div>
                  <p className="font-medium text-[#0F172A]">
                    Distinctive Characteristics
                  </p>
                  <p className="mt-0.5 text-[#475569]">
                    {selectedItem.distinctive_characteristics}
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-[#E2E8F0] pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedItem(null)}
              >
                Close
              </Button>
              {selectedItem.is_owner ? (
                <Link
                  href="/my-reports"
                  className="inline-flex h-8 items-center justify-center rounded-lg bg-[#2457F5] px-4 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                >
                  Edit Details
                </Link>
              ) : (
                <Link
                  href={
                    selectedItem.report_type === "FOUND"
                      ? "/report-lost"
                      : "/report-found"
                  }
                  className="inline-flex h-8 items-center justify-center rounded-lg bg-[#2457F5] px-4 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                >
                  {selectedItem.report_type === "FOUND"
                    ? "Report My Lost Item to Match"
                    : "I Found This Item"}
                </Link>
              )}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
