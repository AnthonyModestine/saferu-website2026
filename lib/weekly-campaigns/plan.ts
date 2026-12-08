import "server-only"

import { defaultCreativeBrief } from "@/lib/weekly-campaigns/creative-brief"
import { buildCampaignDateContext, parseWeekLabelDate } from "@/lib/weekly-campaigns/date-context"
import {
  asAudience,
  cleanSources,
  createWeeklyCampaignDraft,
} from "@/lib/weekly-campaigns/editorial-plan"
import { weekKeyFor } from "@/lib/weekly-campaigns/schedule"
import { gatherNationalCurrentEvents } from "@/lib/weekly-campaigns/current-events-search"
import { campaignTimingText, offSeasonReason } from "@/lib/weekly-campaigns/season-fit"
import { listWeeklyCampaignBatches, saveWeeklyCampaignBatch } from "@/lib/weekly-campaigns/store"
import { ensureCampaignCaptionHashtags } from "@/lib/weekly-campaigns/social-hashtags"
import type {
  CampaignCreativeBrief,
  CampaignTheme,
  WeeklyCampaign,
  WeeklyCampaignBatch,
  WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"

function id(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function weekContext(): string {
  const now = new Date()
  const month = now.toLocaleString("en-US", { month: "long", timeZone: "America/New_York" })
  const weekday = now.toLocaleString("en-US", { weekday: "long", timeZone: "America/New_York" })
  const day = now.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  })
  const dateCtx = buildCampaignDateContext({ now })
  return [
    `Today is ${weekday}, ${day} (US Eastern). Current month: ${month}.`,
    dateCtx.promptBlock,
  ].join("\n")
}

function mergeCreativeBrief(
  theme: CampaignTheme,
  title: string,
  whyThisWeek: string,
  summary: string,
  partial:
    | {
        holidaySeasonalContext?: string
        visualIdentity?: string
        palette?: string
        setting?: string
        motifs?: string[]
        photoIllustrationDirection?: string
        typography?: string
        tone?: string
        include?: string[]
        avoid?: string[]
        brandingRequirements?: string
      }
    | undefined,
  dateMeta: { weekLabel?: string; createdAt?: string }
): CampaignCreativeBrief {
  const base = defaultCreativeBrief({
    theme,
    title,
    whyThisWeek,
    summary,
    weekLabel: dateMeta.weekLabel,
    createdAt: dateMeta.createdAt,
  })
  if (!partial) return base
  return {
    theme,
    holidaySeasonalContext:
      partial.holidaySeasonalContext?.trim() || base.holidaySeasonalContext,
    visualIdentity: partial.visualIdentity?.trim() || base.visualIdentity,
    palette: partial.palette?.trim() || base.palette,
    setting: partial.setting?.trim() || base.setting,
    motifs:
      partial.motifs && partial.motifs.length > 0 ? partial.motifs : base.motifs,
    photoIllustrationDirection:
      partial.photoIllustrationDirection?.trim() || base.photoIllustrationDirection,
    typography: partial.typography?.trim() || base.typography,
    tone: partial.tone?.trim() || base.tone,
    include:
      partial.include && partial.include.length > 0 ? partial.include : base.include,
    avoid:
      partial.avoid && partial.avoid.length > 0
        ? [...new Set([...base.avoid, ...partial.avoid])]
        : base.avoid,
    brandingRequirements:
      partial.brandingRequirements?.trim() || base.brandingRequirements,
    layoutVarietyNotes: base.layoutVarietyNotes,
  }
}

async function inventoryForPlanner(): Promise<string> {
  const batches = await listWeeklyCampaignBatches()
  const lines: string[] = []
  for (const batch of batches) {
    for (const campaign of batch.campaigns) {
      if (campaign.status !== "saved" && campaign.status !== "approved") continue
      lines.push(
        `- ${campaign.status} | ${batch.id} | ${campaign.id} | ${campaign.title} | ${campaign.whyThisWeek}`
      )
    }
  }
  return lines.slice(0, 40).join("\n")
}

function weekLabelFor(now: Date): string {
  const key = weekKeyFor(now)
  const [year, month, day] = key.split("-").map(Number)
  const formatted = new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  }).format(new Date(Date.UTC(year, month - 1, day, 17)))
  return `Week of ${formatted}`
}

function labelMatchesNow(label: string, now: Date): boolean {
  const parsed = parseWeekLabelDate(label)
  if (!parsed) return false
  return Math.abs(parsed.getTime() - now.getTime()) < 40 * 24 * 60 * 60 * 1000
}

function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`
}

export async function planWeeklyCampaignBatch(): Promise<WeeklyCampaignBatch> {
  const nowDate = new Date()
  const dateCtx = buildCampaignDateContext({ now: nowDate })
  const inventory = await inventoryForPlanner()
  const dateContext = `${weekContext()}\n${dateCtx.promptBlock}`
  const currentEvents = await gatherNationalCurrentEvents(dateContext)
  let { draft, model } = await createWeeklyCampaignDraft({ dateContext, inventory, currentEvents })
  const problems = draft.campaigns
    .map((campaign) => offSeasonReason(campaignTimingText(campaign), nowDate))
    .filter((reason): reason is string => Boolean(reason))
  if (problems.length > 0) {
    const retry = await createWeeklyCampaignDraft({
      dateContext: `${dateContext}\n\nThe previous draft was rejected because it used the wrong season:\n${problems.map((reason) => `- ${reason}`).join("\n")}\nRewrite all three articles for the date above.`,
      inventory,
      currentEvents,
    })
    draft = retry.draft
    model = retry.model
  }
  const parsed = {
    ...draft,
    campaigns: draft.campaigns.filter(
      (campaign) => !offSeasonReason(campaignTimingText(campaign), nowDate)
    ),
  }
  if (parsed.campaigns.length === 0) {
    throw new Error("The articles came back for the wrong season. Start this week again.")
  }
  const publicationStart = weekKeyFor(nowDate)
  const publicationEnd = addDays(publicationStart, 6)
  const now = new Date().toISOString()
  const knownSaved = new Map<string, { batchId: string; title: string }>()
  for (const existing of await listWeeklyCampaignBatches()) {
    for (const campaign of existing.campaigns) {
      if (campaign.status === "saved") {
        knownSaved.set(campaign.id, { batchId: existing.id, title: campaign.title })
      }
    }
  }
  const weekLabel = labelMatchesNow(parsed.weekLabel, nowDate)
    ? parsed.weekLabel.trim()
    : weekLabelFor(nowDate)
  const campaigns: WeeklyCampaign[] = parsed.campaigns.map((c) => {
    const posts: WeeklyCampaignPost[] = c.posts.map((p) => ({
      id: id("post"),
      topic: p.topic.trim(),
      headline: p.headline.trim(),
      message: p.message.trim(),
      messageFormat: p.messageFormat,
      visualConcept: p.visualConcept.trim(),
      importantVisualDetails: p.importantVisualDetails.map((d) => d.trim()).filter(Boolean),
      caption: ensureCampaignCaptionHashtags(p.caption.trim()),
      imageUrl: null,
      status: "planned",
      logoPlacement: "auto",
      logoSize: "medium",
      renderAttempts: 0,
    }))
    const theme = c.theme as CampaignTheme
    return {
      id: id("camp"),
      title: c.title.trim(),
      summary: c.summary.trim(),
      theme,
      whyThisWeek: c.whyThisWeek.trim(),
      creativeBrief: mergeCreativeBrief(
        theme,
        c.title.trim(),
        c.whyThisWeek.trim(),
        c.summary.trim(),
        c.creativeBrief,
        { weekLabel, createdAt: now }
      ),
      posts,
      status: "pending_graphics",
      defaultLogoPlacement: "auto",
      defaultLogoSize: "medium",
      agencyAudience: asAudience(c.agencyAudience),
      publicationStart,
      publicationEnd,
      relevantEvent: c.relevantEvent,
      timingReason: c.timingReason,
      evergreen: c.evergreen,
      sources: cleanSources(c.sources || []),
      outreachSubject: c.outreachSubject.trim() || undefined,
      outreachMessage: c.outreachMessage.trim() || undefined,
    }
  })

  const batch: WeeklyCampaignBatch = {
    id: id("week"),
    weekLabel,
    createdAt: now,
    updatedAt: now,
    status: "open",
    campaigns,
    selectedCampaignId: null,
    weekKey: weekKeyFor(),
    plannerModel: model,
    savedRecommendations: parsed.savedRecommendations
      .map((item) => {
        const known = knownSaved.get(item.campaignId)
        if (!known) return null
        return {
          batchId: known.batchId,
          campaignId: item.campaignId,
          title: known.title,
          reason: item.reason,
        }
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item)),
  }

  await saveWeeklyCampaignBatch(batch)
  return batch
}
