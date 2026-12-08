import { z } from "zod";

export const ITEM_CATEGORIES = [
  "electronics",
  "bags",
  "wallets",
  "keys",
  "documents",
  "jewellery",
  "clothing",
  "accessories",
] as const;

export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<ItemCategory, string> = {
  electronics: "Electronics",
  bags: "Bags & Backpacks",
  wallets: "Wallets & IDs",
  keys: "Keys",
  documents: "Documents",
  jewellery: "Jewellery",
  clothing: "Clothing",
  accessories: "Accessories",
};

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMAGES_PER_REPORT = 4;

export const ReportTypeSchema = z.enum(["LOST", "FOUND"]);
export type ReportType = z.infer<typeof ReportTypeSchema>;

export const CreateReportSchema = z.object({
  reportType: ReportTypeSchema,
  title: z
    .string()
    .trim()
    .min(3, "Item name must be at least 3 characters.")
    .max(160, "Item name must be 160 characters or fewer."),
  category: z.enum(ITEM_CATEGORIES),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters.")
    .max(2000, "Description must be 2000 characters or fewer."),
  colour: z.string().trim().max(60).optional().nullable(),
  brand: z.string().trim().max(80).optional().nullable(),
  distinctiveCharacteristics: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable(),
  locationName: z
    .string()
    .trim()
    .min(2, "Location name must be at least 2 characters.")
    .max(200, "Location name must be 200 characters or fewer."),
  latitude: z
    .number({ error: "Please pin the exact location on the map." })
    .min(-90, "Invalid latitude.")
    .max(90, "Invalid latitude."),
  longitude: z
    .number({ error: "Please pin the exact location on the map." })
    .min(-180, "Invalid longitude.")
    .max(180, "Invalid longitude."),
  eventTimestamp: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: "Please provide a valid date and time.",
    }),
  privateIdentifyingDetails: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .nullable(),
  extractedAttributes: z.record(z.string(), z.unknown()).optional().nullable(),
});

export const UpdateReportSchema = CreateReportSchema.partial().omit({
  reportType: true,
});

export interface DbItemReport {
  id: string;
  case_code: string;
  owner_id: string;
  report_type: ReportType;
  title: string;
  description: string;
  category: ItemCategory;
  colour: string | null;
  brand: string | null;
  distinctive_characteristics: string | null;
  image_paths: string[];
  signed_image_urls?: string[];
  location_name: string;
  latitude: number | null;
  longitude: number | null;
  event_timestamp: string;
  processing_status: "pending" | "processing" | "completed" | "failed";
  extracted_attributes?: Record<string, unknown> | null;
  case_status:
    | "open"
    | "investigating"
    | "matched"
    | "verifying"
    | "flagged"
    | "recovered"
    | "cancelled"
    | "closed";
  private_identifying_details?: string | null;
  created_at: string;
  updated_at: string;
}
