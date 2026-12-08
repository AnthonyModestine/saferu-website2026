import "server-only"

import { CAMPAIGN_COST_ESTIMATES, budgetBlocksGeneration } from "@/lib/weekly-campaigns/campaign-models"
import {
  acquireAutomationLock,
  commitAutomation,
  loadAutomation,
  type CampaignAutomationState,
} from "@/lib/weekly-campaigns/automation-store"
import { reviewCampaignEditorially } from "@/lib/weekly-campaigns/editorial-plan"
import { planWeeklyCampaignBatch } from "@/lib/weekly-campaigns/plan"
import { renderWeeklyCampaignPost } from "@/lib/weekly-campaigns/render-post"
import { decideAutomationAction, nextMondayNineLabel, weekKeyFor } from "@/lib/weekly-campaigns/schedule"
import {
  getWeeklyCampaignBatch,
  listWeeklyCampaignBatches,
  saveWeeklyCampaignBatch,
} from "@/lib/weekly-campaigns/store"
import { sanitizeCampaignError } from "@/lib/weekly-campaigns/sanitize"
import {
  CONSECUTIVE_GRAPHIC_FAILURE_WARNING,
  shouldWarnConsecutiveGraphicFailures,
} from "@/lib/weekly-campaigns/graphic-streak"
import type { WeeklyCampaignBatch, WeeklyCampaignPost } from "@/lib/weekly-campaigns/types"

export type AutomationStepResult = {
  ok: boolean
  action: "started" | "rendered" | "reviewed" | "skipped" | "busy" | "stopped" | "failed"
  continue: boolean
  message: string
  state: CampaignAutomationState | null
  batch: WeeklyCampaignBatch | null
}

function rememberModel(state: CampaignAutomationState, model?: string | null) {
  if (!model) return
  if (!state.usage.models.includes(model)) state.usage.models.push(model)
}

function batchIncomplete(batch: WeeklyCampaignBatch): boolean {
  return batch.campaigns.some((campaign) =>
    campaign.posts.some((post) => post.status !== "ready" || !post.imageUrl)
  )
}

function nextPost(batch: WeeklyCampaignBatch): { campaignId: string; post: WeeklyCampaignPost } | null {
  for (const campaign of batch.campaigns) {
    if (campaign.status === "approved" || campaign.status === "rejected") continue
    const post = campaign.posts.find((item) => {
      if (item.status === "ready" && item.imageUrl) return false
      if ((item.renderAttempts || 0) >= 2 && item.status === "failed") return false
      return item.status === "planned" || item.status === "failed" || item.status === "rendering"
    })
    if (post) return { campaignId: campaign.id, post }
  }
  return null
}

function editorSummary(batch: WeeklyCampaignBatch): string {
  return batch.campaigns
    .map((campaign) => {
      const posts = campaign.posts
        .map((post) => `- ${post.headline}: ${post.message}\n  Caption: ${post.caption}`)
        .join("\n")
      return `${campaign.title} (${campaign.agencyAudience || "general"}, ${campaign.publicationStart || "this week"} to ${campaign.publicationEnd || "this week"})\n${campaign.timingReason || campaign.whyThisWeek}\n${posts}`
    })
    .join("\n\n")
}

async function findWeekBatch(weekKey: string): Promise<WeeklyCampaignBatch | null> {
  const batches = await listWeeklyCampaignBatches()
  return batches.find((batch) => batch.weekKey === weekKey) || null
}

export async function runCampaignAutomationStep(opts: {
  manual?: boolean
}): Promise<AutomationStepResult> {
  const locked = await acquireAutomationLock()
  if (!locked) {
    const state = await loadAutomation()
    return {
      ok: true,
      action: "busy",
      continue: false,
      message: "A campaign worker is already running.",
      state,
      batch: null,
    }
  }

  const { token } = locked
  let state = locked.state
  const now = new Date()
  const weekKey = weekKeyFor(now)
  const existing = await findWeekBatch(weekKey)
  const decision = decideAutomationAction({
    enabled: state.enabled,
    manual: Boolean(opts.manual),
    now,
    phase: state.phase,
    weekKey: state.weekKey,
    weekBatchExists: Boolean(existing),
    weekBatchIncomplete: existing ? batchIncomplete(existing) : false,
  })

  const finish = async (
    result: Omit<AutomationStepResult, "state" | "batch"> & { batch?: WeeklyCampaignBatch | null }
  ): Promise<AutomationStepResult> => {
    const saved = await commitAutomation(token, state)
    return {
      ...result,
      continue: saved ? result.continue : false,
      state,
      batch: result.batch ?? (state.batchId ? await getWeeklyCampaignBatch(state.batchId) : null),
    }
  }

  try {
    if (decision === "skip") {
      return finish({
        ok: true,
        action: "skipped",
        continue: false,
        message: existing
          ? "This week's campaigns already exist. Nothing new was generated."
          : state.enabled
            ? `Automatic generation runs ${nextMondayNineLabel(now)}.`
            : "Automatic weekly generation is turned off.",
      })
    }

    if (decision === "start") {
      state.phase = "planning"
      state.weekKey = weekKey
      state.batchId = null
      state.startedAt = now.toISOString()
      state.postsCompleted = 0
      state.postsFailed = 0
      state.consecutiveGraphicFailures = 0
      state.planAttempts = 0
      state.stopReason = null
      state.lastError = null
      state.reviewSummary = null
      state.usage = {
        textCalls: 0,
        imageCalls: 0,
        corrections: 0,
        failures: 0,
        estimatedUsd: 0,
        models: [],
      }
    } else if (
      decision === "resume" &&
      state.phase !== "planning" &&
      state.phase !== "rendering" &&
      state.phase !== "editorial"
    ) {
      state.phase = "rendering"
      state.batchId = existing?.id || state.batchId
      state.weekKey = existing?.weekKey || state.weekKey || weekKey
      state.stopReason = null
    } else if (existing && !state.batchId) {
      state.batchId = existing.id
      state.weekKey = weekKey
      state.phase = "rendering"
    }

    if (state.phase === "planning") {
      state.planAttempts += 1
      const batch = await planWeeklyCampaignBatch()
      state.batchId = batch.id
      state.weekKey = batch.weekKey || weekKey
      state.phase = "rendering"
      state.usage.textCalls += 1
      state.usage.estimatedUsd += CAMPAIGN_COST_ESTIMATES.textUsd
      rememberModel(state, batch.plannerModel)
      return finish({
        ok: true,
        action: "started",
        continue: true,
        message: `Planned ${batch.campaigns.length} campaigns. Graphics are generating on the server.`,
        batch,
      })
    }

    if (state.phase === "rendering") {
      const budget = budgetBlocksGeneration(state.usage)
      if (budget.blocked) {
        state.phase = "stopped"
        state.stopReason = budget.reason || "Budget reached"
        return finish({
          ok: true,
          action: "stopped",
          continue: false,
          message: state.stopReason,
        })
      }
      const batch = state.batchId ? await getWeeklyCampaignBatch(state.batchId) : existing
      if (!batch) {
        state.phase = "failed"
        state.lastError = "Campaign batch disappeared before graphics finished."
        return finish({ ok: false, action: "failed", continue: false, message: state.lastError })
      }
      const next = nextPost(batch)
      if (!next) {
        state.phase = "editorial"
        return finish({
          ok: true,
          action: "rendered",
          continue: true,
          message: "Graphics finished. Running the editorial review.",
          batch,
        })
      }
      try {
        const updated = await renderWeeklyCampaignPost({
          batchId: batch.id,
          campaignId: next.campaignId,
          postId: next.post.id,
        })
        const post = updated.campaigns
          .find((campaign) => campaign.id === next.campaignId)
          ?.posts.find((item) => item.id === next.post.id)
        state.batchId = updated.id
        state.usage.imageCalls += 1
        state.usage.estimatedUsd += CAMPAIGN_COST_ESTIMATES.imageUsd
        rememberModel(state, post?.imageModel)
        rememberModel(state, post?.visualQaModel)
        if (post?.status === "ready") {
          state.postsCompleted += 1
          state.consecutiveGraphicFailures = 0
        } else {
          state.postsFailed += 1
          state.usage.failures += 1
          state.consecutiveGraphicFailures = (state.consecutiveGraphicFailures || 0) + 1
        }
        if (post?.logoSource === "programmatic_composite_last_resort") {
          state.usage.corrections += 1
          state.usage.estimatedUsd += CAMPAIGN_COST_ESTIMATES.correctionUsd
        }
        if (shouldWarnConsecutiveGraphicFailures(state.consecutiveGraphicFailures || 0)) {
          state.phase = "stopped"
          state.stopReason = CONSECUTIVE_GRAPHIC_FAILURE_WARNING
          state.lastError = state.stopReason
          return finish({
            ok: false,
            action: "stopped",
            continue: false,
            message: state.stopReason,
            batch: updated,
          })
        }
        return finish({
          ok: true,
          action: "rendered",
          continue: true,
          message: `Generated “${post?.headline || next.post.headline}”.`,
          batch: updated,
        })
      } catch (err) {
        const message = sanitizeCampaignError(err)
        if (/already generating/i.test(message)) {
          return finish({
            ok: true,
            action: "busy",
            continue: false,
            message: "A graphic is already generating.",
            batch,
          })
        }
        state.usage.imageCalls += 1
        state.usage.failures += 1
        state.usage.estimatedUsd += CAMPAIGN_COST_ESTIMATES.imageUsd
        state.postsFailed += 1
        state.consecutiveGraphicFailures = (state.consecutiveGraphicFailures || 0) + 1
        state.lastError = message
        const rateLimited = /429|rate limit/i.test(message)
        const streakStopped = shouldWarnConsecutiveGraphicFailures(
          state.consecutiveGraphicFailures || 0
        )
        if (streakStopped) {
          state.phase = "stopped"
          state.stopReason = CONSECUTIVE_GRAPHIC_FAILURE_WARNING
          state.lastError = state.stopReason
        }
        return finish({
          ok: false,
          action: rateLimited || streakStopped ? "stopped" : "rendered",
          continue: !rateLimited && !streakStopped,
          message: rateLimited
            ? "OpenAI rate limit reached. Generation will resume on the next scheduled check."
            : streakStopped
              ? state.stopReason || message
              : message,
        })
      }
    }

    if (state.phase === "editorial") {
      const batch = state.batchId ? await getWeeklyCampaignBatch(state.batchId) : null
      if (batch) {
        const review = await reviewCampaignEditorially(editorSummary(batch))
        state.reviewSummary = review.summary
        state.usage.textCalls += 1
        state.usage.estimatedUsd += CAMPAIGN_COST_ESTIMATES.textUsd
        rememberModel(state, review.model)
        batch.campaigns.forEach((campaign) => {
          if (campaign.status === "pending_graphics" || campaign.status === "planning") {
            const ready = campaign.posts.every((post) => post.status === "ready" && post.imageUrl)
            if (ready) campaign.status = "ready"
          }
        })
        await saveWeeklyCampaignBatch(batch)
      }
      state.phase = "complete"
      state.lastSuccessAt = new Date().toISOString()
      state.lastSuccessWeekKey = state.weekKey
      state.stopReason = null
      return finish({
        ok: true,
        action: "reviewed",
        continue: false,
        message: "Weekly campaigns are ready for review. Nothing was published.",
        batch,
      })
    }

    return finish({
      ok: true,
      action: "skipped",
      continue: false,
      message: "Nothing to do.",
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Weekly campaign automation failed"
    state.lastError = message
    state.phase = state.planAttempts >= 2 && state.phase === "planning" ? "failed" : state.phase
    if (state.phase === "planning") state.phase = "failed"
    return finish({
      ok: false,
      action: "failed",
      continue: false,
      message,
    })
  }
}

export async function setAutomationEnabled(enabled: boolean): Promise<CampaignAutomationState> {
  const locked = await acquireAutomationLock()
  if (!locked) throw new Error("A campaign worker is running. Try again in a minute.")
  locked.state.enabled = enabled
  await commitAutomation(locked.token, locked.state)
  return locked.state
}

export async function enqueueBatchGraphics(batchId: string): Promise<{ started: boolean }> {
  const locked = await acquireAutomationLock()
  if (!locked) return { started: false }
  const active =
    locked.state.phase === "planning" ||
    locked.state.phase === "rendering" ||
    locked.state.phase === "editorial"
  if (active && locked.state.batchId && locked.state.batchId !== batchId) {
    await commitAutomation(locked.token, locked.state)
    return { started: false }
  }
  locked.state.phase = "rendering"
  locked.state.batchId = batchId
  locked.state.stopReason = null
  locked.state.lastError = null
  await commitAutomation(locked.token, locked.state)
  return { started: true }
}
