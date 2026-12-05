import { anthropicProvider } from "./anthropic";
import { deterministicProvider } from "./deterministic";
import type { LlmProvider } from "./types";

/** Claude is used only when both credentials and a model id (MERIDIAN_MODEL) are configured. */
export function llmConfigured(): boolean {
  return Boolean((process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) && process.env.MERIDIAN_MODEL);
}

/** Claude when credentials are configured; otherwise the deterministic rules engine. */
export function llm(): LlmProvider {
  return llmConfigured() && process.env.MERIDIAN_LLM !== "off" ? anthropicProvider : deterministicProvider;
}

export type { LlmProvider } from "./types";
