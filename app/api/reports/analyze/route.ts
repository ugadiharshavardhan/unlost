import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runVisionAgent, type VisionImageInput } from "@/agents/vision.agent";
import { GeminiServiceError } from "@/services/gemini.service";
import { validateImageSignature } from "@/utils/image-security";
import {
  checkDistributedRateLimit,
  rateLimitResponse,
} from "@/utils/rate-limit";

export const maxDuration = 60;

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = await checkDistributedRateLimit({
    key: `vision_analyze:${user.id}`,
    limit: 15,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(
      rl.retryAfterSeconds,
      "Too many AI analysis requests. Please wait a minute."
    );
  }

  try {
    const formData = await request.formData();
    const reportTypeRaw = formData.get("reportType");
    const userHintRaw = formData.get("userHint");

    const reportType =
      reportTypeRaw === "LOST" || reportTypeRaw === "FOUND"
        ? reportTypeRaw
        : undefined;
    const userHint =
      typeof userHintRaw === "string" ? userHintRaw : undefined;

    const files = formData
      .getAll("images")
      .filter((entry): entry is File => entry instanceof File && entry.size > 0);

    const images: VisionImageInput[] = await Promise.all(
      files.map(async (file) => {
        const buffer = Buffer.from(await file.arrayBuffer());
        const sigCheck = validateImageSignature(buffer, file.type);
        if (!sigCheck.valid) {
          throw new GeminiServiceError({
            message: sigCheck.error ?? "Invalid image file signature.",
            code: "INVALID_INPUT",
            statusCode: 400,
          });
        }
        return {
          buffer,
          mimeType: sigCheck.detectedMime ?? file.type,
          filename: file.name,
        };
      })
    );

    const result = await runVisionAgent({
      images,
      reportType,
      userHint,
    });

    return NextResponse.json({
      analysis: result.analysis,
      metadata: {
        model: result.model,
        startedAt: result.startedAt,
        completedAt: result.completedAt,
        durationMs: result.durationMs,
        safeEvidenceSummary: result.safeEvidenceSummary,
      },
    });
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Unable to analyze images right now. Please try again." },
      { status: 500 }
    );
  }
}
