export const CAPTION_ADJUSTMENTS = [
  {
    id: "longer",
    label: "Say more",
    instructions:
      "Rewrite only the social message so the department says a little more, in their own words. Add why this action matters for the goal of this article, and one practical step. Keep the same safety lesson. Do not change the headline or the words printed on the graphic. Sound like a person at the department, not a template. No hashtags, no SaferU promotion, and no invented facts.",
  },
  {
    id: "shorter",
    label: "Say less",
    instructions:
      "Rewrite only the social message so it is shorter and still sounds like the department wrote it. Keep the goal of this article and one clear action. Do not change the headline or the words on the graphic. No hashtags and no invented facts.",
  },
  {
    id: "personal",
    label: "More like us",
    instructions:
      "Rewrite only the social message so it sounds like someone at this department talking to people in their town. Plain, specific, and aimed at the goal of this article. Do not change the headline or the words on the graphic. No hashtags, no slogans, and no invented facts.",
  },
] as const

export type CaptionAdjustmentId = (typeof CAPTION_ADJUSTMENTS)[number]["id"]

export function captionAdjustment(id: string) {
  return CAPTION_ADJUSTMENTS.find((item) => item.id === id) || null
}
