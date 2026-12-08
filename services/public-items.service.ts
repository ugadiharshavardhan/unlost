import { createAdminClient } from "@/lib/supabase/admin";
import { signImagePathsBatch } from "@/services/reports.service";
import {
  CATEGORY_LABELS,
  ITEM_CATEGORIES,
  type ItemCategory,
  type ReportType,
} from "@/types/reports";

if (typeof window !== "undefined") {
  throw new Error(
    "Public items service must only be imported and executed on the server."
  );
}

export function normalizeItemCategory(
  value: string | null | undefined
): ItemCategory | null {
  if (!value) return null;
  const clean = value.trim().toLowerCase();
  if ((ITEM_CATEGORIES as readonly string[]).includes(clean)) {
    return clean as ItemCategory;
  }
  for (const cat of ITEM_CATEGORIES) {
    if (CATEGORY_LABELS[cat].toLowerCase() === clean) {
      return cat;
    }
  }
  return null;
}

export interface PublicItemCardData {
  id: string;
  case_code: string;
  report_type: ReportType;
  title: string;
  description: string;
  category: ItemCategory;
  colour: string | null;
  brand: string | null;
  distinctive_characteristics: string | null;
  location_name: string;
  latitude: number | null;
  longitude: number | null;
  event_timestamp: string;
  case_status: string;
  created_at: string;
  signed_image_urls: string[];
  is_owner?: boolean;
}

export interface PublicItemsFilter {
  q?: string;
  reportType?: "ALL" | "LOST" | "FOUND";
  category?: "all" | ItemCategory;
  location?: string;
  limit?: number;
}

/**
 * Fetches active non-sensitive public item summaries for Homepage and Browse Items.
 * Never exposes owner_id, private_item_details, or verification answers.
 */
export async function getPublicItems(
  filter: PublicItemsFilter = {},
  currentUserId?: string | null
): Promise<{ items: PublicItemCardData[]; schemaMissing: boolean }> {
  try {
    const admin = createAdminClient();
    let query = admin
      .from("item_reports")
      .select(
        "id, owner_id, case_code, report_type, title, description, category, colour, brand, distinctive_characteristics, image_paths, location_name, latitude, longitude, event_timestamp, case_status, created_at"
      )
      .not("case_status", "in", "(cancelled,closed)")
      .order("created_at", { ascending: false })
      .limit(filter.limit ?? 30);

    if (filter.reportType === "LOST" || filter.reportType === "FOUND") {
      query = query.eq("report_type", filter.reportType);
    }

    if (filter.category && filter.category !== "all") {
      query = query.ilike("category", filter.category);
    }

    const { data, error } = await query;

    if (error) {
      const msg = error.message.toLowerCase();
      if (
        error.code === "PGRST205" ||
        msg.includes("schema cache") ||
        msg.includes("does not exist")
      ) {
        return { items: [], schemaMissing: true };
      }
      return { items: [], schemaMissing: false };
    }

    let rows = data ?? [];

    if (filter.q && filter.q.trim()) {
      const q = filter.q.trim().toLowerCase();
      rows = rows.filter((r) =>
        `${r.case_code} ${r.title} ${r.description} ${r.category} ${r.colour ?? ""} ${r.brand ?? ""} ${r.location_name}`
          .toLowerCase()
          .includes(q)
      );
    }

    if (filter.location && filter.location.trim()) {
      const loc = filter.location.trim().toLowerCase();
      rows = rows.filter((r) => r.location_name.toLowerCase().includes(loc));
    }

    // Deduplicate paired recovered/claimed items so only one item shows with Claimed status
    const recoveredIds = rows
      .filter((r) => r.case_status === "recovered")
      .map((r) => r.id);
    if (recoveredIds.length > 0) {
      const { data: pairedMatches } = await admin
        .from("matches")
        .select("lost_report_id, found_report_id")
        .in("status", ["approved", "recovered"])
        .or(
          `lost_report_id.in.(${recoveredIds.join(",")}),found_report_id.in.(${recoveredIds.join(",")})`
        );

      const hiddenPairedIds = new Set<string>();
      for (const m of pairedMatches ?? []) {
        if (
          !hiddenPairedIds.has(m.lost_report_id) &&
          !hiddenPairedIds.has(m.found_report_id)
        ) {
          hiddenPairedIds.add(m.lost_report_id);
        }
      }
      if (hiddenPairedIds.size > 0) {
        rows = rows.filter((r) => !hiddenPairedIds.has(r.id));
      }
    }

    const signedBatch = await signImagePathsBatch(
      rows.map((r) => r.image_paths ?? [])
    );

    const items = rows.map((r, idx) => ({
      id: r.id,
      case_code: r.case_code,
      report_type: r.report_type as ReportType,
      title: r.title,
      description: r.description,
      category: r.category as ItemCategory,
      colour: r.colour,
      brand: r.brand,
      distinctive_characteristics: r.distinctive_characteristics,
      location_name: r.location_name,
      latitude: r.latitude ?? null,
      longitude: r.longitude ?? null,
      event_timestamp: r.event_timestamp,
      case_status: r.case_status,
      created_at: r.created_at,
      signed_image_urls: signedBatch.get(idx) ?? [],
      is_owner: Boolean(currentUserId && r.owner_id === currentUserId),
    }));

    return { items, schemaMissing: false };
  } catch {
    return { items: [], schemaMissing: false };
  }
}
