export const CAPTION_ADJUSTMENTS = [
  {
    id: "longer",
    label: "Longer",
    instructions:
      "Rewrite only the social caption so it is longer. Add why the action matters and one extra practical step. Keep the same safety lesson. Do not change the headline or the words printed on the graphic. No hashtags, no SaferU promotion, and no invented facts.",
  },
  {
    id: "shorter",
    label: "Shorter",
    instructions:
      "Rewrite only the social caption so it is shorter and still complete. Keep the same safety lesson and one clear action. Do not change the headline or the words printed on the graphic. No hashtags and no invented facts.",
  },
  {
    id: "personal",
    label: "More personal",
    instructions:
      "Rewrite only the social caption so it sounds like a local police or fire department talking to neighbors. Warm, plain, and specific. Keep the same safety lesson. Do not change the headline or the words printed on the graphic. No hashtags, no slang, and no invented facts.",
  },
] as const

export type CaptionAdjustmentId = (typeof CAPTION_ADJUSTMENTS)[number]["id"]

export function captionAdjustment(id: string) {
  return CAPTION_ADJUSTMENTS.find((item) => item.id === id) || null
}
