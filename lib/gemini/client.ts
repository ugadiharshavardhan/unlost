import { GoogleGenAI } from "@google/genai";

if (typeof window !== "undefined") {
  throw new Error(
    "Gemini client must only be imported and executed on the server."
  );
}

let geminiClient: GoogleGenAI | null = null;

/**
 * Returns a singleton GoogleGenAI client configured with the server-side GEMINI_API_KEY.
 */
export function getGeminiClient(): GoogleGenAI {
  if (geminiClient) {
    return geminiClient;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Missing GEMINI_API_KEY environment variable.");
  }

  geminiClient = new GoogleGenAI({ apiKey });
  return geminiClient;
}

/**
 * Returns the configured Gemini model ID from GEMINI_MODEL.
 */
export function getConfiguredGeminiModel(): string {
  const model = process.env.GEMINI_MODEL?.trim();
  if (!model) {
    throw new Error("Missing GEMINI_MODEL environment variable.");
  }
  return model;
}
