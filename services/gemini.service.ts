import type { Part } from "@google/genai";
import { z } from "zod";
import {
  getConfiguredGeminiModel,
  getGeminiClient,
} from "@/lib/gemini/client";

if (typeof window !== "undefined") {
  throw new Error(
    "Gemini service must only be imported and executed on the server."
  );
}

export class GeminiServiceError extends Error {
  readonly code:
    | "MISSING_CREDENTIALS"
    | "MODEL_UNAVAILABLE"
    | "INVALID_INPUT"
    | "RATE_LIMITED"
    | "TIMEOUT"
    | "INVALID_RESPONSE"
    | "UPSTREAM_ERROR";
  readonly statusCode: number;
  readonly retryable: boolean;

  constructor(params: {
    message: string;
    code: GeminiServiceError["code"];
    statusCode: number;
    retryable?: boolean;
  }) {
    super(params.message);
    this.name = "GeminiServiceError";
    this.code = params.code;
    this.statusCode = params.statusCode;
    this.retryable = Boolean(params.retryable);
  }
}

const verifiedModelsCache = new Set<string>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyGeminiError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) {
    return err;
  }

  const rawMsg = err instanceof Error ? err.message : String(err);
  const lower = rawMsg.toLowerCase();

  if (
    lower.includes("missing gemini_api_key") ||
    lower.includes("api key not valid") ||
    lower.includes("permission_denied") ||
    lower.includes("401") ||
    lower.includes("403")
  ) {
    return new GeminiServiceError({
      message: "Gemini API credentials are missing or invalid.",
      code: "MISSING_CREDENTIALS",
      statusCode: 500,
      retryable: false,
    });
  }

  if (lower.includes("abort") || lower.includes("timeout")) {
    return new GeminiServiceError({
      message: "AI analysis timed out. Please retry.",
      code: "TIMEOUT",
      statusCode: 504,
      retryable: true,
    });
  }

  if (
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota") ||
    lower.includes("rate limit")
  ) {
    return new GeminiServiceError({
      message: "AI service rate limit reached. Please wait a moment and retry.",
      code: "RATE_LIMITED",
      statusCode: 429,
      retryable: true,
    });
  }

  if (lower.includes("404") || lower.includes("not_found")) {
    verifiedModelsCache.clear();
    return new GeminiServiceError({
      message:
        "Configured Gemini model is unavailable or deprecated for this API key. Update GEMINI_MODEL (for example, gemini-3.5-flash-lite).",
      code: "MODEL_UNAVAILABLE",
      statusCode: 502,
      retryable: false,
    });
  }

  if (
    lower.includes("invalid_argument") ||
    lower.includes("unable to process input image") ||
    lower.includes("400")
  ) {
    return new GeminiServiceError({
      message: "Uploaded image could not be processed by the AI vision model.",
      code: "INVALID_INPUT",
      statusCode: 400,
      retryable: false,
    });
  }

  if (
    lower.includes("500") ||
    lower.includes("502") ||
    lower.includes("503") ||
    lower.includes("504") ||
    lower.includes("unavailable") ||
    lower.includes("fetch failed") ||
    lower.includes("econnreset")
  ) {
    return new GeminiServiceError({
      message: "AI service is temporarily unavailable. Please retry.",
      code: "UPSTREAM_ERROR",
      statusCode: 503,
      retryable: true,
    });
  }

  return new GeminiServiceError({
    message: "Unexpected AI processing failure. Please retry.",
    code: "UPSTREAM_ERROR",
    statusCode: 502,
    retryable: false,
  });
}

/**
 * Verifies that the configured GEMINI_MODEL exists and supports generateContent.
 */
export async function verifyGeminiModel(modelOverride?: string): Promise<{
  model: string;
  supportedActions: string[];
}> {
  let model: string;
  try {
    model = modelOverride?.trim() || getConfiguredGeminiModel();
  } catch (err) {
    throw new GeminiServiceError({
      message:
        err instanceof Error
          ? err.message
          : "Missing GEMINI_MODEL environment variable.",
      code: "MISSING_CREDENTIALS",
      statusCode: 500,
    });
  }

  let ai;
  try {
    ai = getGeminiClient();
  } catch (err) {
    throw classifyGeminiError(err);
  }

  if (verifiedModelsCache.has(model)) {
    return { model, supportedActions: ["generateContent"] };
  }

  try {
    const info = await ai.models.get({ model });
    const actions = info.supportedActions ?? [];
    if (!actions.includes("generateContent")) {
      throw new GeminiServiceError({
        message: `Model "${model}" does not support generateContent.`,
        code: "MODEL_UNAVAILABLE",
        statusCode: 502,
      });
    }
    verifiedModelsCache.add(model);
    return { model, supportedActions: actions };
  } catch (err) {
    throw classifyGeminiError(err);
  }
}

export function buildZodJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  delete jsonSchema.$schema;
  return jsonSchema;
}

export interface StructuredGeminiOptions<T extends z.ZodType> {
  parts: Part[];
  schema: T;
  systemInstruction: string;
  timeoutMs?: number;
  maxRetries?: number;
  modelOverride?: string;
  deadlineMs?: number;
}

/**
 * Executes a bounded, retry-capable, schema-validated multimodal Gemini request.
 */
export async function generateStructuredJson<T extends z.ZodType>(
  options: StructuredGeminiOptions<T>
): Promise<{
  data: z.infer<T>;
  model: string;
  attempts: number;
  durationMs: number;
}> {
  const startedAt = Date.now();
  const baseTimeoutMs = options.timeoutMs ?? 25000;
  const maxRetries = options.maxRetries ?? 2;

  const { model } = await verifyGeminiModel(options.modelOverride);
  const ai = getGeminiClient();
  const responseJsonSchema = buildZodJsonSchema(options.schema);

  let lastError: GeminiServiceError | null = null;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    const remainingBudgetMs =
      typeof options.deadlineMs === "number"
        ? options.deadlineMs - Date.now()
        : baseTimeoutMs;

    if (remainingBudgetMs <= 500) {
      throw (
        lastError ??
        new GeminiServiceError({
          message: "Investigation time budget exceeded before AI request.",
          code: "TIMEOUT",
          statusCode: 504,
          retryable: true,
        })
      );
    }

    const attemptTimeoutMs = Math.max(
      1000,
      Math.min(baseTimeoutMs, remainingBudgetMs)
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);

    try {
      const response = await ai.models.generateContent({
        model,
        contents: options.parts,
        config: {
          systemInstruction: options.systemInstruction,
          responseMimeType: "application/json",
          responseJsonSchema,
          temperature: 0.1,
          abortSignal: controller.signal,
        },
      });

      clearTimeout(timer);

      const rawText = response.text?.trim();
      if (!rawText) {
        throw new GeminiServiceError({
          message: "AI returned an empty response.",
          code: "INVALID_RESPONSE",
          statusCode: 502,
          retryable: true,
        });
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        throw new GeminiServiceError({
          message: "AI response was not valid JSON.",
          code: "INVALID_RESPONSE",
          statusCode: 502,
          retryable: true,
        });
      }

      const validated = options.schema.safeParse(parsedJson);
      if (!validated.success) {
        throw new GeminiServiceError({
          message: "AI response failed schema validation.",
          code: "INVALID_RESPONSE",
          statusCode: 502,
          retryable: true,
        });
      }

      verifiedModelsCache.add(model);

      return {
        data: validated.data,
        model,
        attempts: attempt,
        durationMs: Date.now() - startedAt,
      };
    } catch (err) {
      clearTimeout(timer);
      const classified = classifyGeminiError(err);
      lastError = classified;
      console.error(
        `[GeminiService] attempt=${attempt} model=${model} code=${classified.code}: ${classified.message}`
      );

      if (!classified.retryable || attempt > maxRetries) {
        throw classified;
      }

      const backoffMs =
        classified.code === "RATE_LIMITED"
          ? 1200 * attempt
          : 500 * Math.pow(2, attempt - 1);

      if (
        typeof options.deadlineMs === "number" &&
        Date.now() + backoffMs + 1500 >= options.deadlineMs
      ) {
        throw classified;
      }
      await sleep(backoffMs);
    }
  }

  throw (
    lastError ??
    new GeminiServiceError({
      message: "AI request failed after retries.",
      code: "UPSTREAM_ERROR",
      statusCode: 502,
    })
  );
}
