export const SAFERU_CAMPAIGN_LOGO_PATH = "/images/saferu-logo.png"

/** Max posts per campaign (raised from 10 for fuller weekly packs). */
export const MAX_CAMPAIGN_POSTS = 15

/** Keep a short history of prior graphics for undo/compare. */
export const MAX_POST_IMAGE_VERSIONS = 5

export type CampaignAgencyAudience = "police" | "fire" | "emergency_management" | "general"

export type CampaignSource = { name: string; url: string }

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
  /** Kept in library; never auto-publishes. Fully editable. */
  | "saved"

/** Optional intended publish window for Save for Later — never auto-publishes. */
export type CampaignIntendedPublishPreset =
  | "next_week"
  | "two_weeks"
  | "next_month"
  | "custom"
  | "none"

export type CampaignLogoPlacement = "bottom-left" | "bottom-right" | "auto"

/** SaferU logo scale for programmatic composite. Medium (~16% visible width) is the default. */
export type CampaignLogoSize = "small" | "medium" | "large"

/**
 * How SaferU branding landed on the final graphic.
 * Prefer programmatic_composite — exact official PNG pasted by SaferU (OpenAI must not redraw it).
 * ai_reference / last_resort remain for older drafts.
 */
export type CampaignLogoSource =
  | "programmatic_composite"
  | "ai_reference"
  | "programmatic_composite_last_resort"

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
  /**
   * Across-post style variety (photo, illustration, checklist, typography, etc.).
   * Optional — planners should vary layouts while keeping campaign cohesion.
   */
  layoutVarietyNotes?: string
}

export type CampaignImageVersion = {
  imageUrl: string
  unbrandedImageUrl?: string | null
  logoPlacement: CampaignLogoPlacement
  logoSize?: CampaignLogoSize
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
  /** Preferred SaferU logo corner (AI-embedded; bottom L/R). */
  logoPlacement?: CampaignLogoPlacement
  /** Preferred logo scale (visible-bounds fraction). Default medium. */
  logoSize?: CampaignLogoSize
  /** Resolved corner after auto placement (never "auto"). */
  logoPlacementResolved?: "bottom-left" | "bottom-right"
  /** Base artwork before any last-resort composite (when available). */
  unbrandedImageUrl?: string | null
  /** Bounded prior versions for recovery / compare. */
  imageVersions?: CampaignImageVersion[]
  /** One-shot revision instructions for the next regenerate. */
  revisionInstructions?: string
  /** True when copy/visual edits are pending and graphic may be stale. */
  graphicStale?: boolean
  /** SaferU branding present on the current imageUrl (AI or last-resort). */
  logoComposited?: boolean
  /** How branding was applied — prefer programmatic_composite (exact asset). */
  logoSource?: CampaignLogoSource
  /** Image model that produced the current graphic. */
  imageModel?: string
  /** Vision model that inspected the current graphic. */
  visualQaModel?: string
  /**
   * Pending replacement proposal (entire post). Original stays until accept.
   */
  pendingReplacement?: {
    topic: string
    headline: string
    message: string
    messageFormat: "paragraph" | "callout" | "bullets"
    visualConcept: string
    importantVisualDetails: string[]
    caption: string
    proposedAt: string
  } | null
  /**
   * Pending graphic preview URL (revise/upload/regen) awaiting accept.
   */
  pendingGraphicPreview?: {
    imageUrl: string
    unbrandedImageUrl?: string | null
    note?: string
    proposedAt: string
  } | null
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
  /** When status is saved — never triggers auto-publish. */
  savedAt?: string
  /** Optional intended publish window (informational only). */
  intendedPublishPreset?: CampaignIntendedPublishPreset
  /** ISO date for custom intended window (date-only preferred). */
  intendedPublishAt?: string | null
  /** Soft-deleted posts for undo (bounded). */
  deletedPostsDraft?: WeeklyCampaignPost[]
  /** Default logo corner for new / regenerating posts in this campaign. */
  defaultLogoPlacement?: CampaignLogoPlacement
  /** Default logo size for new / regenerating posts in this campaign. */
  defaultLogoSize?: CampaignLogoSize
  /** Who should publish this education in their own voice. */
  agencyAudience?: CampaignAgencyAudience
  /** Recommended first day to share, YYYY-MM-DD Eastern. */
  publicationStart?: string
  /** Recommended last day to share, YYYY-MM-DD Eastern. */
  publicationEnd?: string
  relevantEvent?: string
  timingReason?: string
  evergreen?: boolean
  /** Internal source list for editorial review. Not shown on the public article. */
  sources?: CampaignSource[]
  /** Unresolved editorial issues. Does not block saving. */
  reviewFlags?: string[]
  /** Subject for the Contacts email about this article. Signature is added at send time. */
  outreachSubject?: string
  /** Body for the Contacts email. May include {{name}}, {{agency}}, {{email}}, and {{articleUrl}}. */
  outreachMessage?: string
  /**
   * Proposed posts from Add Posts (review step) — not yet appended.
   */
  pendingPostProposals?: Array<{
    topic: string
    headline: string
    message: string
    messageFormat: "paragraph" | "callout" | "bullets"
    visualConcept: string
    importantVisualDetails: string[]
    caption: string
  }> | null
}

export type WeeklyCampaignBatch = {
  id: string
  weekLabel: string
  createdAt: string
  updatedAt: string
  status: "open" | "closed"
  campaigns: WeeklyCampaign[]
  /**
   * Campaign last focused for editing / generation progress.
   * Select-to-generate: graphics run per campaign when the admin chooses.
   */
  selectedCampaignId?: string | null
  /**
   * Soft lock so only one graphic render runs at a time for this batch
   * (cost control — no duplicate concurrent gens).
   */
  generationLock?: {
    campaignId: string
    postId: string
    startedAt: string
  } | null
  /** Writer model that planned this batch. */
  plannerModel?: string
  /** Monday (America/New_York) this batch belongs to, YYYY-MM-DD. */
  weekKey?: string
  /** Saved campaigns the planner says are already useful this week. */
  savedRecommendations?: {
    batchId: string
    campaignId: string
    title: string
    reason: string
  }[]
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
  | { op: "set_logo_size"; postId?: string; size: CampaignLogoSize }
  | { op: "delete_post"; postId: string }
  | { op: "reorder_posts"; postIds: string[] }
  | { op: "mark_graphic_stale"; postId: string }
  | { op: "set_revision_instructions"; postId: string; instructions: string }
  | {
      op: "update_creative_brief"
      patch: Partial<CampaignCreativeBrief>
    }
  | {
      op: "update_post_caption"
      postId: string
      caption: string
    }
