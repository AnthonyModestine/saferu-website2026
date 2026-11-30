export const SAFERU_CAMPAIGN_LOGO_PATH = "/images/saferu-logo.png"

/** Max posts per campaign (raised from 10 for fuller weekly packs). */
export const MAX_CAMPAIGN_POSTS = 15

/** Keep a short history of prior graphics for undo/compare. */
export const MAX_POST_IMAGE_VERSIONS = 5

export type CampaignTheme =
  | "seasonal"
  | "weather"
  | "crime_trend"
  | "holiday"
  | "community_safety"

export type CampaignPostStatus = "planned" | "rendering" | "ready" | "failed"

export type CampaignStatus =
  | "planning"
  | "pending_graphics"
  | "ready"
  | "approved"
  | "rejected"

export type CampaignLogoPlacement = "bottom-left" | "bottom-right"

/**
 * Campaign-level creative direction passed into EVERY graphic generation path.
 * Optional on legacy saved batches — normalizeCampaignCreativeBrief fills defaults.
 */
export type CampaignCreativeBrief = {
  theme: CampaignTheme
  /** Holiday / seasonal timing context (e.g. "Christmas week", "July 4th travel"). */
  holidaySeasonalContext: string
  visualIdentity: string
  palette: string
  setting: string
  motifs: string[]
  photoIllustrationDirection: string
  typography: string
  tone: string
  include: string[]
  avoid: string[]
  brandingRequirements: string
}

export type CampaignImageVersion = {
  imageUrl: string
  unbrandedImageUrl?: string | null
  logoPlacement: CampaignLogoPlacement
  createdAt: string
  note?: string
}

export type WeeklyCampaignPost = {
  id: string
  topic: string
  headline: string
  message: string
  messageFormat: "paragraph" | "callout" | "bullets"
  visualConcept: string
  importantVisualDetails: string[]
  caption: string
  imageUrl: string | null
  status: CampaignPostStatus
  /** Legacy free-form error; prefer failureReason for new writes. */
  error?: string
  /** Sanitized failure detail safe for admin UI. */
  failureReason?: string
  renderAttempts?: number
  renderStartedAt?: string
  renderCompletedAt?: string
  /** Token used to ignore stale in-flight renders. */
  renderToken?: string
  /** Preferred SaferU logo corner after programmatic composite. */
  logoPlacement?: CampaignLogoPlacement
  /** Base artwork before SaferU logo composite (when available). */
  unbrandedImageUrl?: string | null
  /** Bounded prior versions for recovery / compare. */
  imageVersions?: CampaignImageVersion[]
  /** One-shot revision instructions for the next regenerate. */
  revisionInstructions?: string
  /** True when copy/visual edits are pending and graphic may be stale. */
  graphicStale?: boolean
  /** Programmatic branding applied on the current imageUrl. */
  logoComposited?: boolean
}

export type WeeklyCampaign = {
  id: string
  title: string
  summary: string
  theme: CampaignTheme
  whyThisWeek: string
  /** Campaign-level creative brief — holiday relevance, palette, motifs, etc. */
  creativeBrief?: CampaignCreativeBrief
  /** Admin notes: request extra posts (topics a/b/c) on top of existing ones. */
  editorNotes?: string
  posts: WeeklyCampaignPost[]
  status: CampaignStatus
  publishedArticleId?: string
  decidedAt?: string
  /** Soft-deleted posts for undo (bounded). */
  deletedPostsDraft?: WeeklyCampaignPost[]
  /** Default logo corner for new / regenerating posts in this campaign. */
  defaultLogoPlacement?: CampaignLogoPlacement
}

export type WeeklyCampaignBatch = {
  id: string
  weekLabel: string
  createdAt: string
  updatedAt: string
  status: "open" | "closed"
  campaigns: WeeklyCampaign[]
  /** Campaign the admin selected for graphic generation (select-then-generate). */
  selectedCampaignId?: string | null
}

/** Structured ops for natural-language campaign editing. */
export type CampaignEditOp =
  | {
      op: "update_post_copy"
      postId: string
      headline?: string
      message?: string
      caption?: string
      visualConcept?: string
      importantVisualDetails?: string[]
    }
  | { op: "set_logo_placement"; postId?: string; placement: CampaignLogoPlacement }
  | { op: "delete_post"; postId: string }
  | { op: "reorder_posts"; postIds: string[] }
  | { op: "mark_graphic_stale"; postId: string }
  | { op: "set_revision_instructions"; postId: string; instructions: string }
  | {
      op: "update_creative_brief"
      patch: Partial<CampaignCreativeBrief>
    }
