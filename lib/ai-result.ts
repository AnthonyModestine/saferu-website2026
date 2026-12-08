import { graphicQaFailureMessage } from "@/lib/graphic-studio/graphic-billing"

export type AiFailureReason =
  | "missing_api_key"
  | "openai_error"
  | "empty_response"
  | "invalid_json"
  | "empty_input"
  | "qa_failed"

export type AiResult<T> =
  | { ok: true; data: T; tokensUsed?: number }
  | { ok: false; reason: AiFailureReason; detail?: string }

export function aiErrorMessage(reason: AiFailureReason): string {
  if (reason === "missing_api_key") {
    return "Press Center drafting is not configured on the server. Add OPENAI_API_KEY in Vercel and redeploy."
  }
  if (reason === "openai_error") {
    return "OpenAI returned an error. Check your API key, billing, and rate limits in the OpenAI dashboard, then try again."
  }
  if (reason === "empty_input") {
    return "Nothing to translate."
  }
  if (reason === "invalid_json" || reason === "empty_response") {
    return "Drafting returned an incomplete response. Please try again."
  }
  if (reason === "qa_failed") {
    return "Quality review could not approve this draft. Please try again."
  }
  return "Drafting is temporarily unavailable. Please try again in a few minutes."
}

export function aiErrorPayload(reason: AiFailureReason, detail?: string) {
  return {
    error: aiErrorMessage(reason),
    code: reason,
    ...(process.env.NODE_ENV === "development" && detail ? { detail } : {}),
  }
}

export function graphicStudioErrorMessage(
  reason: AiFailureReason,
  detail?: string,
  context: "generate" | "revise" = "generate"
): string {
  // Customer-facing: never expose vendor/ops instructions (API keys, provider billing).
  // Callers abandon the token reservation on every failure, so say so.
  if (reason === "missing_api_key") {
    return "Graphic Studio is temporarily unavailable. You were not charged. Please try again later or contact support."
  }
  if (reason === "openai_error") {
    const lower = detail?.toLowerCase() || ""
    if (lower.includes("credit") || lower.includes("billing") || lower.includes("insufficient")) {
      return "Graphic Studio is temporarily unavailable. You were not charged. Please try again later or contact support."
    }
    if (lower.includes("429")) {
      return "Graphic Studio is busy right now. You were not charged. Wait a minute and try again."
    }
    // Only blame Agency Settings when we truly could not load/paste the logo file.
    // Do not map every OpenAI failure that happens to mention "logo".
    if (
      /could not place the agency logo file|could not (?:load|generate).*agency logo|agency logo file/i.test(
        detail || ""
      )
    ) {
      return "We couldn't place your agency logo on the graphic. You were not charged. Check your logo in Agency Settings, then try again."
    }
    return "We couldn't create this right now. You were not charged. Please try again."
  }
  if (reason === "empty_input") {
    return "Tell us what residents should know in your own words."
  }
  if (reason === "invalid_json" || reason === "empty_response") {
    return "We could not finish this graphic brief. Please try again."
  }
  if (reason === "qa_failed") {
    return graphicQaFailureMessage(detail, context)
  }
  return "Graphic Studio is temporarily unavailable. Please try again in a few minutes."
}

export function graphicStudioErrorPayload(
  reason: AiFailureReason,
  detail?: string,
  context: "generate" | "revise" = "generate"
) {
  return {
    error: graphicStudioErrorMessage(reason, detail, context),
    code: reason,
    ...(process.env.NODE_ENV === "development" && detail ? { detail } : {}),
  }
}
