import crypto from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  CreateReportSchema,
  MAX_IMAGES_PER_REPORT,
  MAX_IMAGE_SIZE_BYTES,
  UpdateReportSchema,
  type DbItemReport,
} from "@/types/reports";
import { VisionAnalysisSchema } from "@/types/ai";
import { validateImageSignature } from "@/utils/image-security";

const BUCKET_NAME = "item-images";
const SIGNED_URL_TTL_SECONDS = 3600;
let bucketVerified = false;

function generateCaseCode(): string {
  const random = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `RC-${random}`;
}

function getExtensionFromMime(mimeType: string): string {
  switch (mimeType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return "bin";
  }
}

export async function signImagePaths(paths: string[]): Promise<string[]> {
  if (!paths || paths.length === 0) return [];
  const map = await signImagePathsBatch([paths]);
  return map.get(0) ?? [];
}

/**
 * Signs multiple lists of storage paths in a single Supabase Storage API roundtrip.
 */
export async function signImagePathsBatch(
  pathGroups: string[][]
): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  const flatPaths: string[] = [];
  const offsets: Array<{ groupIdx: number; start: number; count: number }> = [];

  pathGroups.forEach((paths, groupIdx) => {
    const clean = (paths ?? []).filter(Boolean);
    offsets.push({ groupIdx, start: flatPaths.length, count: clean.length });
    flatPaths.push(...clean);
  });

  if (flatPaths.length === 0) {
    return result;
  }

  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(BUCKET_NAME)
    .createSignedUrls(flatPaths, SIGNED_URL_TTL_SECONDS);

  if (error || !data) {
    return result;
  }

  for (const { groupIdx, start, count } of offsets) {
    const urls = data
      .slice(start, start + count)
      .map((entry) => entry.signedUrl)
      .filter((url): url is string => Boolean(url));
    result.set(groupIdx, urls);
  }

  return result;
}

async function ensurePrivateBucketExists() {
  if (bucketVerified) return;
  const admin = createAdminClient();
  const { data: bucket } = await admin.storage.getBucket(BUCKET_NAME);
  if (!bucket) {
    await admin.storage.createBucket(BUCKET_NAME, {
      public: false,
      fileSizeLimit: MAX_IMAGE_SIZE_BYTES,
      allowedMimeTypes: [...ALLOWED_IMAGE_MIME_TYPES],
    });
  }
  bucketVerified = true;
}

export async function createReportWithImages(params: {
  userId: string;
  userFallbackName?: string;
  payload: unknown;
  files: File[];
}): Promise<{ report?: DbItemReport; error?: string; status: number }> {
  const parsed = CreateReportSchema.safeParse(params.payload);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid report data.",
      status: 400,
    };
  }

  const data = parsed.data;
  if (
    data.reportType === "FOUND" &&
    (!data.privateIdentifyingDetails ||
      data.privateIdentifyingDetails.trim().length < 3)
  ) {
    return {
      error:
        "Found reports require private identifying characteristics for ownership verification.",
      status: 400,
    };
  }

  if (params.files.length > MAX_IMAGES_PER_REPORT) {
    return {
      error: `You can upload at most ${MAX_IMAGES_PER_REPORT} photographs per report.`,
      status: 400,
    };
  }

  for (const file of params.files) {
    if (
      !ALLOWED_IMAGE_MIME_TYPES.includes(
        file.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number]
      )
    ) {
      return {
        error: `Unsupported image type "${file.type}". Allowed types: JPEG, PNG, WebP.`,
        status: 400,
      };
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      return {
        error: `Image "${file.name}" exceeds the 5 MB size limit.`,
        status: 400,
      };
    }
    const headerBuf = Buffer.from(await file.arrayBuffer());
    const sigCheck = validateImageSignature(headerBuf, file.type);
    if (!sigCheck.valid) {
      return {
        error: sigCheck.error ?? `Invalid image signature for "${file.name}".`,
        status: 400,
      };
    }
  }

  const admin = createAdminClient();
  const reportId = crypto.randomUUID();
  const uploadedPaths: string[] = [];

  try {
    // 0. Ensure storage bucket exists and user has a profile row
    if (params.files.length > 0) {
      await ensurePrivateBucketExists();
    }

    const { error: profileErr } = await admin.from("profiles").upsert(
      {
        id: params.userId,
        full_name: params.userFallbackName || "Investigator",
      },
      { onConflict: "id", ignoreDuplicates: true }
    );

    if (
      profileErr &&
      (profileErr.code === "PGRST205" ||
        profileErr.message.toLowerCase().includes("schema cache") ||
        profileErr.message.toLowerCase().includes("does not exist"))
    ) {
      return {
        error:
          "Supabase database tables are not initialized yet. Run migrations 0001, 0002, and 0003 in your Supabase SQL Editor.",
        status: 503,
      };
    }

    // 1. Upload photographs to private Supabase Storage
    for (const file of params.files) {
      const ext = getExtensionFromMime(file.type);
      const storagePath = `${params.userId}/${reportId}/${crypto.randomUUID()}.${ext}`;
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      const { error: uploadError } = await admin.storage
        .from(BUCKET_NAME)
        .upload(storagePath, buffer, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadError) {
        if (uploadedPaths.length > 0) {
          await admin.storage.from(BUCKET_NAME).remove(uploadedPaths);
        }
        return {
          error: `Image upload failed: ${uploadError.message}`,
          status: 500,
        };
      }

      uploadedPaths.push(storagePath);
    }

    // 2. Insert report via authenticated user client (enforces RLS)
    const supabase = await createClient();
    const caseCode = generateCaseCode();
    const validatedExtracted = data.extractedAttributes
      ? VisionAnalysisSchema.safeParse(data.extractedAttributes)
      : null;

    const { data: insertedReport, error: insertError } = await supabase
      .from("item_reports")
      .insert({
        id: reportId,
        case_code: caseCode,
        owner_id: params.userId,
        report_type: data.reportType,
        title: data.title,
        description: data.description,
        category: data.category,
        colour: data.colour || null,
        brand: data.brand || null,
        distinctive_characteristics: data.distinctiveCharacteristics || null,
        image_paths: uploadedPaths,
        location_name: data.locationName,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        event_timestamp: new Date(data.eventTimestamp).toISOString(),
        extracted_attributes: validatedExtracted?.success
          ? validatedExtracted.data
          : null,
        processing_status: "pending",
        case_status: "open",
      })
      .select("*")
      .single();

    if (insertError || !insertedReport) {
      if (uploadedPaths.length > 0) {
        await admin.storage.from(BUCKET_NAME).remove(uploadedPaths);
      }
      const isMissingTable =
        insertError?.code === "PGRST205" ||
        insertError?.message.toLowerCase().includes("schema cache") ||
        insertError?.message.toLowerCase().includes("does not exist");
      return {
        error: isMissingTable
          ? "Supabase database tables are not initialized yet. Run migrations 0001, 0002, and 0003 in your Supabase SQL Editor."
          : (insertError?.message ?? "Failed to create report."),
        status: isMissingTable ? 503 : 500,
      };
    }

    // 3. Store private identifying details (server-only table)
    if (
      data.privateIdentifyingDetails &&
      data.privateIdentifyingDetails.trim().length >= 3
    ) {
      await admin.from("private_item_details").insert({
        report_id: reportId,
        identifying_characteristics: data.privateIdentifyingDetails.trim(),
      });
    }

    // 4. Initialize pending AI investigation record
    const { data: investigation } = await admin
      .from("investigations")
      .insert({
        report_id: reportId,
        current_stage: "intake",
        status: "pending",
        next_action: "Pending autonomous AI intake and matching",
      })
      .select("id")
      .single();

    if (investigation) {
      await admin.from("agent_logs").insert({
        investigation_id: investigation.id,
        agent_name: "Intake Queue",
        execution_status: "started",
        tools_used: [],
        safe_evidence_summary: validatedExtracted?.success
          ? "Report recorded with pre-reviewed Vision attributes; queued for Detective matching."
          : "Report recorded and queued for autonomous Vision & Detective processing.",
      });
    }

    const signedUrls = await signImagePaths(uploadedPaths);

    return {
      report: {
        ...(insertedReport as DbItemReport),
        signed_image_urls: signedUrls,
        private_identifying_details: data.privateIdentifyingDetails ?? null,
      },
      status: 201,
    };
  } catch (err) {
    if (uploadedPaths.length > 0) {
      await admin.storage.from(BUCKET_NAME).remove(uploadedPaths);
    }
    return {
      error:
        err instanceof Error ? err.message : "Unexpected error creating report.",
      status: 500,
    };
  }
}

export async function listUserReports(userId: string): Promise<DbItemReport[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("item_reports")
    .select("*")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false });

  if (error || !data) {
    return [];
  }

  const reports = data as DbItemReport[];
  const admin = createAdminClient();

  const reportIds = reports.map((r) => r.id);
  const { data: privateDetails } =
    reportIds.length > 0
      ? await admin
          .from("private_item_details")
          .select("report_id, identifying_characteristics")
          .in("report_id", reportIds)
      : { data: [] };

  const privateMap = new Map<string, string>();
  for (const row of privateDetails ?? []) {
    privateMap.set(row.report_id, row.identifying_characteristics);
  }

  const signedBatch = await signImagePathsBatch(
    reports.map((r) => r.image_paths ?? [])
  );

  return reports.map((report, idx) => ({
    ...report,
    signed_image_urls: signedBatch.get(idx) ?? [],
    private_identifying_details: privateMap.get(report.id) ?? null,
  }));
}

export async function updateUserReport(params: {
  userId: string;
  reportId: string;
  payload: unknown;
}): Promise<{ report?: DbItemReport; error?: string; status: number }> {
  const parsed = UpdateReportSchema.safeParse(params.payload);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid update payload.",
      status: 400,
    };
  }

  const supabase = await createClient();
  const { data: existing, error: fetchError } = await supabase
    .from("item_reports")
    .select("*")
    .eq("id", params.reportId)
    .eq("owner_id", params.userId)
    .single();

  if (fetchError || !existing) {
    return { error: "Report not found or access denied.", status: 404 };
  }

  const data = parsed.data;
  const updateFields: Record<string, unknown> = {};
  if (data.title !== undefined) updateFields.title = data.title;
  if (data.category !== undefined) updateFields.category = data.category;
  if (data.description !== undefined)
    updateFields.description = data.description;
  if (data.colour !== undefined) updateFields.colour = data.colour || null;
  if (data.brand !== undefined) updateFields.brand = data.brand || null;
  if (data.distinctiveCharacteristics !== undefined)
    updateFields.distinctive_characteristics =
      data.distinctiveCharacteristics || null;
  if (data.locationName !== undefined)
    updateFields.location_name = data.locationName;
  if (data.latitude !== undefined) updateFields.latitude = data.latitude;
  if (data.longitude !== undefined) updateFields.longitude = data.longitude;
  if (data.eventTimestamp !== undefined)
    updateFields.event_timestamp = new Date(data.eventTimestamp).toISOString();

  const { data: updated, error: updateError } = await supabase
    .from("item_reports")
    .update(updateFields)
    .eq("id", params.reportId)
    .eq("owner_id", params.userId)
    .select("*")
    .single();

  if (updateError || !updated) {
    return {
      error: updateError?.message ?? "Failed to update report.",
      status: 500,
    };
  }

  if (data.privateIdentifyingDetails !== undefined) {
    const admin = createAdminClient();
    const trimmed = data.privateIdentifyingDetails?.trim() ?? "";
    if (trimmed.length >= 3) {
      await admin.from("private_item_details").upsert(
        {
          report_id: params.reportId,
          identifying_characteristics: trimmed,
        },
        { onConflict: "report_id" }
      );
    }
  }

  const signedUrls = await signImagePaths(
    (updated as DbItemReport).image_paths
  );

  return {
    report: {
      ...(updated as DbItemReport),
      signed_image_urls: signedUrls,
      private_identifying_details: data.privateIdentifyingDetails ?? null,
    },
    status: 200,
  };
}

export async function cancelUserReport(params: {
  userId: string;
  reportId: string;
}): Promise<{ success?: boolean; error?: string; status: number }> {
  const supabase = await createClient();
  const { data: updated, error } = await supabase
    .from("item_reports")
    .update({ case_status: "cancelled" })
    .eq("id", params.reportId)
    .eq("owner_id", params.userId)
    .select("id")
    .single();

  if (error || !updated) {
    return {
      error: "Report not found or you are not authorized to cancel it.",
      status: 404,
    };
  }

  return { success: true, status: 200 };
}
