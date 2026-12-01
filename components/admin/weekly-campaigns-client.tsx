"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Loader2,
  Sparkles,
  RefreshCw,
  ExternalLink,
  Trash2,
  Plus,
  Maximize2,
  ImageIcon,
} from "lucide-react"
import { isChoosableCampaign } from "@/lib/weekly-campaigns/campaign-choices"
import {
  CAPTION_ADJUSTMENTS,
  type CaptionAdjustmentId,
} from "@/lib/weekly-campaigns/caption-adjustments"
import type {
  WeeklyCampaign,
  WeeklyCampaignBatch,
  WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"
import { MAX_CAMPAIGN_POSTS } from "@/lib/weekly-campaigns/types"

const THEME_LABEL: Record<string, string> = {
  seasonal: "Seasonal",
  weather: "Weather",
  crime_trend: "Crime trend",
  holiday: "Holiday",
  community_safety: "Community safety",
}

type LibrarySection = "current" | "saved" | "published"

/** Per-post row on the Generate graphics loadboard. */
type LoadboardRowStatus = "queued" | "generating" | "complete" | "failed" | "skipped"

type LoadboardRow = {
  postId: string
  headline: string
  status: LoadboardRowStatus
  /** Client-measured duration when this graphic finished (ms). */
  durationMs?: number
}

type GenLoadboard = {
  campaignId: string
  title: string
  ready: number
  total: number
  rows: LoadboardRow[]
  /** Rolling average of completed gens this run (ms). */
  avgMs: number
  /** Durations collected this run for rolling average. */
  completedDurationsMs: number[]
  /** When the current in-flight graphic request started (client clock). */
  currentStartedAt: number | null
  /** Wall-clock start of this Generate run (continuous elapsed timer). */
  runStartedAt: number
  /** Wall clock for live ETA/elapsed refresh every second. */
  tick: number
}

/** Default estimate before any completed gens this run (~45–90s mid). */
const DEFAULT_GEN_MS = 60_000

function formatDurationShort(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000))
  if (sec < 60) return `~${sec}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s > 0 ? `~${m}m ${s}s` : `~${m}m`
}

/** Continuous elapsed clock (no tilde — real time). */
function formatElapsedClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${s.toString().padStart(2, "0")}`
}

function loadboardStatusLabel(status: LoadboardRowStatus): string {
  switch (status) {
    case "queued":
      return "Queued"
    case "generating":
      return "Generating"
    case "complete":
      return "Complete"
    case "failed":
      return "Failed"
    case "skipped":
      return "Already ready"
    default:
      return status
  }
}

function buildLoadboardFromCampaign(campaign: WeeklyCampaign): GenLoadboard {
  const rows: LoadboardRow[] = campaign.posts.map((p) => {
    if (p.status === "ready" && p.imageUrl) {
      return { postId: p.id, headline: p.headline, status: "complete" }
    }
    if (p.status === "rendering") {
      return { postId: p.id, headline: p.headline, status: "generating" }
    }
    if (p.status === "failed") {
      return { postId: p.id, headline: p.headline, status: "queued" }
    }
    return { postId: p.id, headline: p.headline, status: "queued" }
  })
  const ready = rows.filter((r) => r.status === "complete").length
  const now = Date.now()
  return {
    campaignId: campaign.id,
    title: campaign.title,
    ready,
    total: campaign.posts.length,
    rows,
    avgMs: DEFAULT_GEN_MS,
    completedDurationsMs: [],
    currentStartedAt: null,
    runStartedAt: now,
    tick: now,
  }
}

function syncLoadboardRows(
  board: GenLoadboard,
  campaign: WeeklyCampaign,
  opts?: { generatingPostId?: string | null; keepGeneratingAsQueued?: boolean }
): GenLoadboard {
  const generatingPostId = opts?.generatingPostId
  const rows: LoadboardRow[] = campaign.posts.map((p) => {
    const prev = board.rows.find((r) => r.postId === p.id)
    if (p.status === "ready" && p.imageUrl) {
      return {
        postId: p.id,
        headline: p.headline,
        status: "complete",
        durationMs: prev?.durationMs,
      }
    }
    if (generatingPostId && p.id === generatingPostId) {
      return { postId: p.id, headline: p.headline, status: "generating", durationMs: prev?.durationMs }
    }
    if (p.status === "rendering") {
      return { postId: p.id, headline: p.headline, status: "generating", durationMs: prev?.durationMs }
    }
    if (p.status === "failed" && !opts?.keepGeneratingAsQueued) {
      // After a failed request, mark that post failed if we were generating it;
      // otherwise leave pending posts queued for retry.
      if (prev?.status === "generating" || prev?.status === "failed") {
        return { postId: p.id, headline: p.headline, status: "failed", durationMs: prev?.durationMs }
      }
      return { postId: p.id, headline: p.headline, status: "queued", durationMs: prev?.durationMs }
    }
    if (p.status === "failed") {
      return { postId: p.id, headline: p.headline, status: "queued", durationMs: prev?.durationMs }
    }
    return { postId: p.id, headline: p.headline, status: "queued", durationMs: prev?.durationMs }
  })
  const ready = rows.filter((r) => r.status === "complete").length
  return { ...board, title: campaign.title, ready, total: campaign.posts.length, rows }
}

function estimateRemainingMs(board: GenLoadboard, now = Date.now()): number {
  const avg = board.avgMs > 0 ? board.avgMs : DEFAULT_GEN_MS
  const queued = board.rows.filter((r) => r.status === "queued").length
  const generating = board.rows.find((r) => r.status === "generating")
  let remaining = queued * avg
  if (generating && board.currentStartedAt) {
    const elapsed = Math.max(0, now - board.currentStartedAt)
    remaining += Math.max(avg * 0.15, avg - elapsed)
  } else if (generating) {
    remaining += avg
  }
  return remaining
}

export function WeeklyCampaignsClient() {
  const [batch, setBatch] = useState<WeeklyCampaignBatch | null>(null)
  const [batches, setBatches] = useState<WeeklyCampaignBatch[]>([])
  const [loading, setLoading] = useState(true)
  const [planning, setPlanning] = useState(false)
  const [retryingFailed, setRetryingFailed] = useState(false)
  const [renderingId, setRenderingId] = useState<string | null>(null)
  const [decidingId, setDecidingId] = useState<string | null>(null)
  const [busyPostId, setBusyPostId] = useState<string | null>(null)
  const [addingId, setAddingId] = useState<string | null>(null)
  const [redoingId, setRedoingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [librarySection, setLibrarySection] = useState<LibrarySection>("current")
  const [genProgress, setGenProgress] = useState<GenLoadboard | null>(null)
  const [automation, setAutomation] = useState<{
    state?: {
      enabled?: boolean
      phase?: string
      postsCompleted?: number
      postsFailed?: number
      lastSuccessAt?: string | null
      lastError?: string | null
      stopReason?: string | null
      reviewSummary?: string | null
      usage?: { imageCalls?: number; estimatedUsd?: number; models?: string[] }
    }
    nextRun?: string
    scheduler?: string
    cronConfigured?: boolean
    models?: { writer?: string; image?: string; vision?: string }
    budget?: { imageCap?: number; usd?: number }
  } | null>(null)
  const [addTarget, setAddTarget] = useState<{
    campaign: WeeklyCampaign
    sourceBatch: WeeklyCampaignBatch
  } | null>(null)
  const [addCount, setAddCount] = useState(1)
  const [addDirection, setAddDirection] = useState("")
  const [editTarget, setEditTarget] = useState<{
    campaign: WeeklyCampaign
    post: WeeklyCampaignPost
    batchId: string
  } | null>(null)
  const [editHeadline, setEditHeadline] = useState("")
  const [editMessage, setEditMessage] = useState("")
  const [editCaption, setEditCaption] = useState("")
  const [editVisual, setEditVisual] = useState("")

  const [lightbox, setLightbox] = useState<{
    src: string
    headline: string
  } | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns", { credentials: "same-origin" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not load campaigns")
      const latest = (data.latest as WeeklyCampaignBatch | null) || null
      setBatch(latest)
      setBatches(Array.isArray(data.batches) ? (data.batches as WeeklyCampaignBatch[]) : [])
      return latest
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load campaigns")
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  const loadAutomation = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/weekly-campaigns/automation", {
        credentials: "same-origin",
      })
      if (!res.ok) return
      setAutomation(await res.json())
    } catch {
      /* status card is optional */
    }
  }, [])

  useEffect(() => {
    void load()
    void loadAutomation()
  }, [load, loadAutomation])

  const fillAttempt = useRef<string | null>(null)
  const choiceCount = batch
    ? batch.campaigns.filter((campaign) => isChoosableCampaign(campaign.status)).length
    : 0

  useEffect(() => {
    if (loading || !batch || decidingId || planning) return
    if (choiceCount === 0 || choiceCount >= 3) return
    const key = `${batch.id}:${choiceCount}`
    if (fillAttempt.current === key) return
    fillAttempt.current = key
    const batchId = batch.id
    void (async () => {
      setNotice("Writing the missing article so you still have three to choose from…")
      setError(null)
      try {
        const res = await fetch("/api/admin/weekly-campaigns/ensure-choices", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ batchId }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || "Could not add the missing article")
        setNotice(data.message || "You have three articles to choose from.")
        await load()
        await loadAutomation()
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not add the missing article")
      }
    })()
  }, [batch, choiceCount, decidingId, planning, loading, load, loadAutomation])

  const serverBusy =
    automation?.state?.phase === "planning" ||
    automation?.state?.phase === "rendering" ||
    automation?.state?.phase === "editorial" ||
    Boolean(batch?.generationLock) ||
    Boolean(batch?.campaigns.some((campaign) => campaign.posts.some((post) => post.status === "rendering")))

  useEffect(() => {
    if (!serverBusy) return
    const id = window.setInterval(() => {
      void load()
      void loadAutomation()
    }, 4000)
    return () => window.clearInterval(id)
  }, [serverBusy, load, loadAutomation])

  const campaignProgress = (campaign: WeeklyCampaign) => {
    const ready = campaign.posts.filter((p) => p.status === "ready" && p.imageUrl).length
    return { ready, total: campaign.posts.length }
  }

  const pendingForCampaign = (campaign: WeeklyCampaign) =>
    campaign.posts.filter(
      (p) =>
        p.status === "planned" || p.status === "failed" || p.status === "rendering"
    ).length

  // Live elapsed + ETA tick — keeps moving every second even while a slow API call is in flight.
  useEffect(() => {
    if (!renderingId) return
    const id = window.setInterval(() => {
      setGenProgress((prev) => (prev ? { ...prev, tick: Date.now() } : prev))
    }, 1000)
    return () => window.clearInterval(id)
  }, [renderingId])

  /** Generate graphics for ONE article, one post at a time, using Graphic Studio. */
  const generateGraphicsForCampaign = useCallback(
    async (campaign: WeeklyCampaign, sourceBatch: WeeklyCampaignBatch) => {
      setRenderingId(campaign.id)
      setError(null)
      setBatch(sourceBatch)
      let current = sourceBatch
      let board = buildLoadboardFromCampaign(
        current.campaigns.find((c) => c.id === campaign.id) || campaign
      )
      setGenProgress(board)
      setNotice(
        `Generating graphics for “${campaign.title}” one at a time. Keep this tab open.`
      )

      const markRow = (postId: string, status: LoadboardRowStatus, durationMs?: number) => {
        board = {
          ...board,
          currentStartedAt: status === "generating" ? board.currentStartedAt : null,
          tick: Date.now(),
          rows: board.rows.map((r) =>
            r.postId === postId ? { ...r, status, durationMs: durationMs ?? r.durationMs } : r
          ),
          ready: board.rows.filter((r) =>
            r.postId === postId ? status === "complete" : r.status === "complete"
          ).length,
        }
        setGenProgress(board)
      }

      try {
        const liveCampaign =
          current.campaigns.find((c) => c.id === campaign.id) || campaign
        const queue = liveCampaign.posts.filter(
          (p) => !(p.status === "ready" && p.imageUrl)
        )

        for (const post of queue) {
          const postStarted = Date.now()
          let finished = false
          let networkTries = 0

          while (!finished && Date.now() - postStarted < 8 * 60 * 1000) {
            const requestStartedAt = Date.now()
            board = syncLoadboardRows(
              board,
              current.campaigns.find((c) => c.id === campaign.id) || liveCampaign,
              { generatingPostId: post.id }
            )
            board = { ...board, currentStartedAt: requestStartedAt, tick: Date.now() }
            setGenProgress(board)

            const controller = new AbortController()
            const timeout = window.setTimeout(() => controller.abort(), 270_000)
            try {
              const res = await fetch("/api/admin/weekly-campaigns/render", {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                signal: controller.signal,
                body: JSON.stringify({
                  batchId: current.id,
                  campaignId: campaign.id,
                  postId: post.id,
                }),
              })
              const durationMs = Date.now() - requestStartedAt
              const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
              if (data.batch && typeof data.batch === "object") {
                current = data.batch as WeeklyCampaignBatch
                setBatch(current)
              }

              if (data.busy === true) {
                setNotice(
                  "The server is already generating a graphic. This page will update as each one finishes."
                )
                finished = true
                return
              }

              const live = current.campaigns.find((c) => c.id === campaign.id)
              const livePost = live?.posts.find((p) => p.id === post.id)
              const ready = Boolean(livePost?.status === "ready" && livePost.imageUrl)

              if (!res.ok || data.failed === true || !ready) {
                setError(
                  (typeof data.error === "string" && data.error) ||
                    "This graphic failed. Continuing with the next post."
                )
                markRow(post.id, "failed")
                finished = true
                continue
              }

              const durations = [...board.completedDurationsMs, durationMs]
              const avgMs = Math.round(
                durations.reduce((sum, n) => sum + n, 0) / durations.length
              )
              board = {
                ...syncLoadboardRows(board, live || liveCampaign),
                completedDurationsMs: durations,
                avgMs: Math.max(15_000, Math.min(avgMs, 180_000)),
                currentStartedAt: null,
                tick: Date.now(),
              }
              board = {
                ...board,
                rows: board.rows.map((r) =>
                  r.postId === post.id
                    ? { ...r, status: "complete" as const, durationMs }
                    : r
                ),
                ready: board.rows.filter((r) =>
                  r.postId === post.id ? true : r.status === "complete"
                ).length,
              }
              setGenProgress(board)
              finished = true
            } catch (networkErr) {
              const refreshed = await load()
              if (refreshed) {
                current = refreshed
                setBatch(current)
                const livePost = current.campaigns
                  .find((c) => c.id === campaign.id)
                  ?.posts.find((p) => p.id === post.id)
                if (livePost?.status === "ready" && livePost.imageUrl) {
                  markRow(post.id, "complete", Date.now() - requestStartedAt)
                  finished = true
                  continue
                }
              }
              networkTries += 1
              const aborted = networkErr instanceof Error && networkErr.name === "AbortError"
              setError(
                aborted
                  ? "That graphic took too long. Continuing with the next post."
                  : networkErr instanceof Error
                    ? networkErr.message
                    : "Network error on one graphic. Continuing."
              )
              if (aborted || networkTries >= 2) {
                markRow(post.id, "failed")
                finished = true
              } else {
                await new Promise((r) => setTimeout(r, 4000))
              }
            } finally {
              window.clearTimeout(timeout)
            }
          }

          if (!finished) markRow(post.id, "failed")
        }

        const live = current.campaigns.find((c) => c.id === campaign.id)
        if (live) {
          board = syncLoadboardRows(board, live)
          board = { ...board, currentStartedAt: null, tick: Date.now() }
          setGenProgress(board)
        }
        const failed = live?.posts.filter((p) => p.status === "failed").length || 0
        setNotice(
          failed
            ? `Finished “${campaign.title}” with ${failed} failed post(s). Use Retry on those posts.`
            : `Graphics ready for “${campaign.title}”.`
        )
      } catch (err) {
        setError(err instanceof Error ? err.message : "Graphic generation failed")
        await load()
      } finally {
        setRenderingId(null)
      }
    },
    [load]
  )

  const planWeek = async () => {
    setPlanning(true)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/automation", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not start generation")
      if (data.batch) {
        const next = data.batch as WeeklyCampaignBatch
        setBatch(next)
        setBatches((prev) => [next, ...prev.filter((b) => b.id !== next.id)])
      }
      setLibrarySection("current")
      setNotice(data.message || "Generation is running on the server. You can leave this page.")
      await loadAutomation()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start generation")
    } finally {
      setPlanning(false)
    }
  }

  const retryFailedGraphics = async () => {
    if (!batch) {
      setError("There is no campaign batch to retry.")
      return
    }
    setRetryingFailed(true)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/automation", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry", batchId: batch.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not retry graphics")
      if (data.batch) setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(data.message || "Retrying unfinished graphics.")
      await loadAutomation()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not retry graphics")
    } finally {
      setRetryingFailed(false)
    }
  }

  const setAutomationEnabled = async (enabled: boolean) => {
    setError(null)
    const res = await fetch("/api/admin/weekly-campaigns/automation", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "enabled", enabled }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(data.error || "Could not update automatic generation")
      return
    }
    await loadAutomation()
  }

  const decide = async (
    campaign: WeeklyCampaign,
    decision: "approve" | "reject" | "save" | "unsave",
    batchId: string
  ) => {
    setDecidingId(campaign.id)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/decide", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId, campaignId: campaign.id, decision }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not save decision")
      const next = data.batch as WeeklyCampaignBatch
      setBatch(next)
      setBatches((prev) => prev.map((b) => (b.id === next.id ? next : b)))
      if (decision === "approve") {
        setNotice(
          "Published to What’s New. Sibling campaigns were kept — Save for Later or edit them anytime."
        )
      } else if (decision === "save") {
        setNotice("Saved. Only articles you choose appear under Saved.")
        setLibrarySection("saved")
      } else if (decision === "unsave") {
        setNotice("Removed from Saved.")
        setLibrarySection("current")
      } else {
        setNotice("Article discarded. Other campaigns were not touched.")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save decision")
    } finally {
      setDecidingId(null)
    }
  }

  const openAddPosts = (campaign: WeeklyCampaign, sourceBatch: WeeklyCampaignBatch) => {
    if (campaign.posts.length >= MAX_CAMPAIGN_POSTS) {
      setError(`This article already has the maximum of ${MAX_CAMPAIGN_POSTS} posts.`)
      return
    }
    setAddTarget({ campaign, sourceBatch })
    setAddCount(1)
    setAddDirection("")
    setError(null)
  }

  const submitAddPosts = async () => {
    if (!addTarget) return
    const { campaign, sourceBatch } = addTarget
    const room = MAX_CAMPAIGN_POSTS - campaign.posts.length
    const count = Math.min(Math.max(1, addCount), room, 8)
    setAddingId(campaign.id)
    setBatch(sourceBatch)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/add-post", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: sourceBatch.id,
          campaignId: campaign.id,
          mode: "suggest",
          count,
          instructions: addDirection.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not add posts")
      if (data.batch) setBatch(data.batch as WeeklyCampaignBatch)
      setAddTarget(null)
      setNotice(
        `Added ${count} safety post${count === 1 ? "" : "s"}. Their graphics are generating on the server.`
      )
      await loadAutomation()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add posts")
    } finally {
      setAddingId(null)
    }
  }

  const openEditGraphic = (
    campaign: WeeklyCampaign,
    post: WeeklyCampaignPost,
    batchId: string
  ) => {
    setEditTarget({ campaign, post, batchId })
    setEditHeadline(post.headline)
    setEditMessage(post.message)
    setEditCaption(post.caption)
    setEditVisual("")
    setError(null)
  }

  const saveGraphicEdits = async (regenerate: boolean) => {
    if (!editTarget) return
    const { campaign, post, batchId } = editTarget
    if (!editHeadline.trim() || !editMessage.trim()) {
      setError("A graphic needs a headline and a safety message.")
      return
    }
    setBusyPostId(post.id)
    setError(null)
    setNotice(regenerate ? `Updating the graphic for “${editHeadline.trim()}”…` : "Saving wording…")
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-message",
          batchId,
          campaignId: campaign.id,
          postId: post.id,
          headline: editHeadline.trim(),
          message: editMessage.trim(),
          caption: editCaption.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not save the graphic text")
      let next = data.batch as WeeklyCampaignBatch
      setBatch(next)
      if (!regenerate) {
        setEditTarget(null)
        setNotice("Wording saved. Use Update graphic when you want the picture to match.")
        return
      }
      const renderRes = await fetch("/api/admin/weekly-campaigns/render", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: next.id,
          campaignId: campaign.id,
          postId: post.id,
          revisionInstructions:
            editVisual.trim() ||
            "Update the graphic so the headline and safety message are large, high-contrast, and easy to read on a phone. Show the specific safety action. Keep the official SaferU logo.",
        }),
      })
      const renderData = await renderRes.json().catch(() => ({}))
      if (!renderRes.ok || renderData.busy) {
        throw new Error(renderData.error || "Could not update the graphic")
      }
      if (renderData.batch) setBatch(renderData.batch as WeeklyCampaignBatch)
      setEditTarget(null)
      setNotice(`Graphic updated for “${editHeadline.trim()}”.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not edit the graphic")
      await load()
    } finally {
      setBusyPostId(null)
    }
  }

  const deletePost = async (
    campaign: WeeklyCampaign,
    post: WeeklyCampaignPost,
    sourceBatch: WeeklyCampaignBatch
  ) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `Delete “${post.headline}”? A new post will take its place and its image will start.`
      )
    ) {
      return
    }
    setBusyPostId(post.id)
    setBatch(sourceBatch)
    setError(null)
    setNotice("Writing a new post…")
    try {
      const res = await fetch("/api/admin/weekly-campaigns/delete-post", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: sourceBatch.id,
          campaignId: campaign.id,
          postId: post.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not replace the post")
      if (data.batch) setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(data.message || "A new post is in its place and its image is starting.")
      await loadAutomation()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not replace the post")
    } finally {
      setBusyPostId(null)
    }
  }

  const replaceArticle = async (campaign: WeeklyCampaign, sourceBatch: WeeklyCampaignBatch) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `Delete “${campaign.title}”? A new article will take its place so you still have three to choose from. Its images will start.`
      )
    ) {
      return
    }
    setDecidingId(campaign.id)
    setError(null)
    setNotice("Writing a new article…")
    try {
      const res = await fetch("/api/admin/weekly-campaigns/replace-article", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: sourceBatch.id, campaignId: campaign.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not replace the article")
      setLibrarySection("current")
      setNotice(data.message || "A new article is in its place. Its images are starting.")
      await load()
      await loadAutomation()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not replace the article")
    } finally {
      setDecidingId(null)
    }
  }

  const redoImage = async (
    campaign: WeeklyCampaign,
    post: WeeklyCampaignPost,
    sourceBatch: WeeklyCampaignBatch
  ) => {
    setBusyPostId(post.id)
    setBatch(sourceBatch)
    setError(null)
    setNotice(`Making a new image for “${post.headline}”…`)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/retry", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: sourceBatch.id,
          campaignId: campaign.id,
          postId: post.id,
          redo: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not redo the image")
      if (data.batch) setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(
        data.queued
          ? data.message || "This image is queued and will start next."
          : `New image ready for “${post.headline}”.`
      )
      await loadAutomation()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not redo the image")
      await load()
    } finally {
      setBusyPostId(null)
    }
  }

  const redoArticleImages = async (campaign: WeeklyCampaign, sourceBatch: WeeklyCampaignBatch) => {
    setRedoingId(campaign.id)
    setBatch(sourceBatch)
    setError(null)
    setNotice("Starting new images for this article…")
    try {
      const res = await fetch("/api/admin/weekly-campaigns/retry", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: sourceBatch.id,
          campaignId: campaign.id,
          scope: "campaign",
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not redo the images")
      if (data.batch) setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(data.message || "New images for this article are starting.")
      await loadAutomation()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not redo the images")
    } finally {
      setRedoingId(null)
    }
  }

  const adjustCaption = async (
    campaign: WeeklyCampaign,
    post: WeeklyCampaignPost,
    sourceBatch: WeeklyCampaignBatch,
    style: CaptionAdjustmentId
  ) => {
    setBusyPostId(post.id)
    setBatch(sourceBatch)
    setError(null)
    setNotice("Updating the social message…")
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "adjust-caption",
          batchId: sourceBatch.id,
          campaignId: campaign.id,
          postId: post.id,
          style,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not update the social message")
      if (data.batch) setBatch(data.batch as WeeklyCampaignBatch)
      setNotice("Social message updated.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the social message")
    } finally {
      setBusyPostId(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading campaigns…
      </div>
    )
  }

  const savedRows = batches.flatMap((b) =>
    b.campaigns
      .filter((c) => c.status === "saved" && Boolean(c.savedAt))
      .map((c) => ({ campaign: c, sourceBatch: b }))
  )
  const publishedRows = batches.flatMap((b) =>
    b.campaigns
      .filter((c) => c.status === "approved")
      .map((c) => ({ campaign: c, sourceBatch: b }))
  )
  const currentRows = (batch?.campaigns || [])
    .filter((c) => c.status !== "saved" && c.status !== "approved" && c.status !== "rejected")
    .map((c) => ({ campaign: c, sourceBatch: batch! }))
  const rows =
    librarySection === "current"
      ? currentRows
      : librarySection === "saved"
        ? savedRows
        : publishedRows

  return (
    <div className="w-full px-6 py-8 sm:px-8 lg:px-10">
      <div className="mx-auto w-full max-w-[1440px] space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Weekly Safety Campaigns</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Campaigns are prepared automatically on Mondays at 9:00 AM Eastern. Review them
            here, then publish one to What’s New when you are ready. Publishing one does not
            discard the others.
          </p>
          <p className="mt-2 text-sm text-slate-600">
            Redo image makes a new picture for one post. Redo all images does the whole article.
            Delete article replaces it and keeps three articles to choose from. Say more, Say less,
            and More like us rewrite the social message in that department’s voice, still aimed at
            the goal of the article.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => void load()}
            disabled={planning || Boolean(renderingId)}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
          <Button onClick={() => void planWeek()} disabled={planning || Boolean(renderingId)}>
            {planning ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="mr-2 h-4 w-4" />
            )}
            Generate now
          </Button>
        </div>
      </div>

      {serverBusy ? (
        <div className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950">
          <Loader2 className="h-4 w-4 animate-spin" />
          Graphics are generating on the server. You can leave this page. It updates as each one finishes.
        </div>
      ) : null}

      {automation && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-4 text-sm text-slate-800">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-slate-900">Automatic weekly generation</p>
              <p className="mt-1 text-slate-600">
                {automation.state?.enabled ? "On" : "Off"} · Next run {automation.nextRun}
              </p>
              <p className="mt-1 text-slate-600">
                Status: {automation.state?.phase || "idle"}
                {typeof automation.state?.postsCompleted === "number"
                  ? ` · ${automation.state.postsCompleted} graphics ready`
                  : ""}
                {automation.state?.postsFailed
                  ? ` · ${automation.state.postsFailed} failed`
                  : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {batch ? (
                <Button
                  variant="outline"
                  disabled={retryingFailed}
                  onClick={() => void retryFailedGraphics()}
                >
                  {retryingFailed ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Retry failed graphics
                </Button>
              ) : null}
              <Button
                variant="outline"
                onClick={() => void setAutomationEnabled(!automation.state?.enabled)}
              >
                {automation.state?.enabled ? "Turn off" : "Turn on"}
              </Button>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">{automation.scheduler}</p>
          <p className="mt-1 text-xs text-slate-500">
            Writer {automation.models?.writer} · Images {automation.models?.image} · Visual check{" "}
            {automation.models?.vision}. Estimated budget ${automation.budget?.usd} or{" "}
            {automation.budget?.imageCap} images. Last success{" "}
            {automation.state?.lastSuccessAt
              ? new Date(automation.state.lastSuccessAt).toLocaleString()
              : "not yet"}.
          </p>
          {automation.state?.stopReason ? (
            <p className="mt-2 text-amber-800">{automation.state.stopReason}</p>
          ) : null}
          {automation.state?.lastError ? (
            <p className="mt-2 text-red-700">{automation.state.lastError}</p>
          ) : null}
          {automation.state?.reviewSummary ? (
            <p className="mt-2 whitespace-pre-wrap text-slate-700">{automation.state.reviewSummary}</p>
          ) : null}
          {!automation.cronConfigured ? (
            <p className="mt-2 text-amber-800">
              Server continuation is not configured yet, so unattended generation cannot finish
              after the first step.
            </p>
          ) : null}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {genProgress && (renderingId === genProgress.campaignId || renderingId === null) && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-4 text-sm text-sky-950 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-semibold">
              {renderingId ? "Generating graphics" : "Generation summary"} —{" "}
              {genProgress.title}
            </p>
            <p className="text-xs text-sky-800">
              {genProgress.ready}/{genProgress.total} complete
              {renderingId ? (
                <>
                  {" · "}
                  Elapsed {formatElapsedClock(genProgress.tick - genProgress.runStartedAt)}
                  {" · "}
                  ETA {formatDurationShort(estimateRemainingMs(genProgress, genProgress.tick))}
                </>
              ) : null}
            </p>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-sky-100">
            <div
              className="h-full rounded-full bg-sky-500 transition-all duration-500"
              style={{
                width: `${
                  genProgress.total
                    ? Math.min(100, Math.round((genProgress.ready / genProgress.total) * 100))
                    : 0
                }%`,
              }}
            />
          </div>
          <ul className="mt-3 space-y-1.5">
            {genProgress.rows.map((row, i) => {
              const avg = genProgress.avgMs || DEFAULT_GEN_MS
              const elapsed = genProgress.currentStartedAt
                ? Math.max(0, genProgress.tick - genProgress.currentStartedAt)
                : 0
              const currentLeft = Math.max(avg * 0.15, avg - elapsed)
              let etaText = ""
              if (row.status === "generating") {
                etaText = `${formatDurationShort(currentLeft)} left`
              } else if (row.status === "queued") {
                const queuedAhead = genProgress.rows.filter(
                  (r, idx) =>
                    idx < i && (r.status === "queued" || r.status === "generating")
                ).length
                const hasGenerating = genProgress.rows.some((r) => r.status === "generating")
                const untilStart =
                  queuedAhead * avg + (hasGenerating ? currentLeft : 0)
                etaText = `starts in ${formatDurationShort(untilStart)}`
              } else if (row.status === "complete" && row.durationMs) {
                etaText = `took ${formatDurationShort(row.durationMs)}`
              }
              return (
                <li
                  key={row.postId}
                  className="flex flex-wrap items-center gap-2 rounded-md bg-white/60 px-2.5 py-1.5"
                >
                  <span className="w-5 text-xs font-medium text-sky-700">{i + 1}.</span>
                  {row.status === "generating" ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-600" />
                  ) : null}
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-800">
                    {row.headline}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      row.status === "complete"
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                        : row.status === "failed"
                          ? "border-red-300 bg-red-50 text-red-800"
                          : row.status === "generating"
                            ? "border-sky-300 bg-sky-100 text-sky-900"
                            : "border-slate-200 bg-white text-slate-600"
                    }
                  >
                    {loadboardStatusLabel(row.status)}
                  </Badge>
                  {etaText ? (
                    <span className="text-xs text-sky-800/80">{etaText}</span>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <p className="mt-2 text-xs text-sky-800/80">
            {genProgress.completedDurationsMs.length > 0
              ? `Avg this run ${formatDurationShort(genProgress.avgMs)} per graphic.`
              : `Estimates start at ~${formatDurationShort(DEFAULT_GEN_MS)} per graphic until the first finishes.`}{" "}
            Progress is saved; return later to resume this article only.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["current", `This week (${currentRows.length})`],
            ["saved", `Saved (${savedRows.length})`],
            ["published", `Published (${publishedRows.length})`],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant={librarySection === id ? "default" : "outline"}
            onClick={() => setLibrarySection(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      {librarySection === "current" && batch && (
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold text-gray-900">{batch.weekLabel}</span>
          {" · "}
          {new Date(batch.createdAt).toLocaleString()}
        </p>
      )}

      {librarySection === "saved" ? (
        <p className="text-sm text-muted-foreground">
          Only articles you choose with Save for later appear here. Generating a week does not
          save the other articles.
        </p>
      ) : null}

      {!rows.length ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-base font-semibold text-slate-900">
            {librarySection === "saved"
              ? "No saved articles"
              : librarySection === "published"
                ? "No published articles"
                : "No campaigns yet"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {librarySection === "saved"
              ? "Open This week and choose Save for later on the articles you want to keep."
              : librarySection === "published"
                ? "Published articles appear here after you explicitly approve one."
                : "Use Generate now to prepare this week’s campaigns. Graphics are created on the server."}
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {rows.map(({ campaign, sourceBatch }, sectionIndex) => {
            const { ready, total } = campaignProgress(campaign)
            const pending = pendingForCampaign(campaign)
            const decided =
              campaign.status === "approved" || campaign.status === "rejected"
            const editable = !decided
            const canPublish =
              (campaign.status === "ready" || campaign.status === "saved") &&
              ready === total &&
              total > 0
            const campaignActionBusy =
              decidingId === campaign.id || addingId === campaign.id || redoingId === campaign.id
            const generatingThisCampaign = renderingId === campaign.id
            const logoFallbackCount = campaign.posts.filter(
              (p) => p.logoSource === "programmatic_composite_last_resort"
            ).length

            return (
              <section
                key={`${sourceBatch.id}-${campaign.id}`}
                className="rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                <header className="space-y-4 border-b border-slate-100 px-6 py-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Article {sectionIndex + 1}
                        </span>
                        <Badge variant="outline">
                          {THEME_LABEL[campaign.theme] || campaign.theme}
                        </Badge>
                        <Badge variant="secondary">{campaign.status}</Badge>
                        <Badge variant="outline">
                          Graphics {ready}/{total}
                        </Badge>
                      </div>
                      <h2 className="text-xl font-bold text-slate-900">{campaign.title}</h2>
                      <p className="max-w-3xl text-sm text-slate-600">{campaign.summary}</p>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-semibold">Why this week:</span>{" "}
                        {campaign.whyThisWeek}
                      </p>
                      {logoFallbackCount > 0 && (
                        <p className="text-xs font-medium text-amber-800">
                          {logoFallbackCount} graphic(s) used a backup logo. Use Redo image for a new picture.
                        </p>
                      )}
                    </div>
                  </div>

                  {genProgress &&
                    genProgress.campaignId === campaign.id &&
                    renderingId === campaign.id && (
                      <div className="rounded-lg border border-sky-200 bg-sky-50/80 px-3 py-2 text-xs text-sky-900">
                        Loadboard: {genProgress.ready}/{genProgress.total} complete
                        {" · "}
                        Elapsed{" "}
                        {formatElapsedClock(genProgress.tick - genProgress.runStartedAt)}
                        {" · "}
                        ETA{" "}
                        {formatDurationShort(
                          estimateRemainingMs(genProgress, genProgress.tick)
                        )}
                        {" — see full status above."}
                      </div>
                    )}

                  {editable && (
                    <div className="flex flex-wrap items-center gap-2">
                      {campaign.status === "saved" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={campaignActionBusy}
                          onClick={() => void decide(campaign, "unsave", sourceBatch.id)}
                        >
                          Remove from saved
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={campaignActionBusy}
                          onClick={() => void decide(campaign, "save", sourceBatch.id)}
                        >
                          Save for later
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={campaignActionBusy || campaign.posts.length >= MAX_CAMPAIGN_POSTS}
                        onClick={() => openAddPosts(campaign, sourceBatch)}
                      >
                        {addingId === campaign.id ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Plus className="mr-1.5 h-4 w-4" />
                        )}
                        Add a post
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={generatingThisCampaign || pending === 0}
                        onClick={() => void generateGraphicsForCampaign(campaign, sourceBatch)}
                      >
                        {renderingId === campaign.id ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <ImageIcon className="mr-1.5 h-4 w-4" />
                        )}
                        Generate graphics ({ready}/{total})
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={campaignActionBusy}
                        onClick={() => void redoArticleImages(campaign, sourceBatch)}
                      >
                        {redoingId === campaign.id ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="mr-1.5 h-4 w-4" />
                        )}
                        Redo all images
                      </Button>
                      <Button
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-700"
                        disabled={!canPublish || campaignActionBusy}
                        onClick={() => void decide(campaign, "approve", sourceBatch.id)}
                      >
                        {decidingId === campaign.id ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : null}
                        Publish
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={campaignActionBusy}
                        onClick={() => void replaceArticle(campaign, sourceBatch)}
                      >
                        <Trash2 className="mr-1.5 h-4 w-4" />
                        Delete article
                      </Button>
                    </div>
                  )}

                  {decided && (
                    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                      <span>
                        {campaign.status === "approved" ? "Published" : "Discarded"}
                      </span>
                      {campaign.publishedArticleId && (
                        <Button asChild size="sm" variant="secondary">
                          <Link
                            href={`/whats-new/${campaign.publishedArticleId}`}
                            target="_blank"
                          >
                            View article <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      )}
                    </div>
                  )}
                </header>

                <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2 xl:grid-cols-3">
                  {campaign.posts.map((post, postIndex) => {
                    const postBusy = busyPostId === post.id
                    return (
                      <article
                        key={post.id}
                        className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50/40"
                      >
                        <div className="flex items-center justify-center bg-white p-2">
                          {post.imageUrl ? (
                            <button
                              type="button"
                              className="block w-full cursor-zoom-in"
                              onClick={() =>
                                setLightbox({ src: post.imageUrl!, headline: post.headline })
                              }
                              aria-label={`Enlarge ${post.headline}`}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={post.imageUrl}
                                alt={post.headline}
                                className="h-auto w-full max-h-none object-contain"
                              />
                            </button>
                          ) : (
                            <div className="flex min-h-[160px] items-center justify-center px-4 text-center text-xs text-muted-foreground">
                              {post.status === "rendering"
                                ? "Making the image…"
                                : post.status === "planned"
                                  ? "A new image is starting."
                                  : post.status === "failed"
                                    ? "The image failed. Use Redo image."
                                    : "No image yet."}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-1 flex-col gap-2 p-4">
                          <div className="flex flex-wrap gap-1">
                            <Badge variant="outline">{post.status}</Badge>
                            {post.logoSource === "ai_reference" && (
                              <Badge variant="secondary">AI logo</Badge>
                            )}
                            {post.logoSource === "programmatic_composite_last_resort" && (
                              <Badge className="bg-amber-500">Logo overlay fallback</Badge>
                            )}
                          </div>
                          <h3 className="text-base font-semibold text-slate-900">
                            {postIndex + 1}. {post.headline}
                          </h3>
                          <p className="text-xs text-muted-foreground">{post.topic}</p>
                          <p className="text-sm text-slate-700">{post.message}</p>
                          <div className="space-y-2 border-t border-slate-200 pt-2">
                            <p className="text-xs text-slate-500">
                              <span className="font-semibold text-slate-700">Social message:</span>{" "}
                              {post.caption || "—"}
                            </p>
                            {editable ? (
                              <div className="flex flex-wrap gap-1">
                                {CAPTION_ADJUSTMENTS.map((item) => (
                                  <Button
                                    key={item.id}
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    className="h-7 px-2 text-xs"
                                    disabled={busyPostId === post.id}
                                    onClick={() =>
                                      void adjustCaption(campaign, post, sourceBatch, item.id)
                                    }
                                  >
                                    {item.label}
                                  </Button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                          {(post.failureReason || post.error) && (
                            <p className="text-xs text-red-600">
                              {post.failureReason || post.error}
                            </p>
                          )}

                          {post.graphicStale ? (
                            <p className="text-xs font-medium text-amber-800">
                              The wording changed. Update the graphic so the picture matches.
                            </p>
                          ) : null}

                          {post.status === "planned" && post.imageUrl ? (
                            <p className="text-xs font-medium text-sky-800">
                              A new image is being made. This picture stays until it is ready.
                            </p>
                          ) : null}

                          {post.imageUrl && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 self-start px-2 text-xs"
                              onClick={() =>
                                setLightbox({ src: post.imageUrl!, headline: post.headline })
                              }
                            >
                              <Maximize2 className="mr-1 h-3 w-3" />
                              Enlarge
                            </Button>
                          )}

                          {editable && (
                            <div className="mt-auto flex flex-wrap gap-2 border-t border-slate-200 pt-3">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyPostId === post.id}
                                onClick={() => void redoImage(campaign, post, sourceBatch)}
                              >
                                {postBusy ? (
                                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                ) : (
                                  <RefreshCw className="mr-1.5 h-4 w-4" />
                                )}
                                Redo image
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyPostId === post.id}
                                onClick={() => openEditGraphic(campaign, post, sourceBatch.id)}
                              >
                                Edit graphic
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={busyPostId === post.id}
                                onClick={() => void deletePost(campaign, post, sourceBatch)}
                              >
                                <Trash2 className="mr-1.5 h-4 w-4" />
                                Delete
                              </Button>
                            </div>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      )}

      <Dialog
        open={Boolean(addTarget)}
        onOpenChange={(open) => {
          if (!open && addingId === null) setAddTarget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add posts</DialogTitle>
            <DialogDescription>
              Choose how many safety posts to add and what they should cover. Each one gets a
              graphic and a social message.
            </DialogDescription>
          </DialogHeader>
          <label className="block text-sm font-medium text-slate-800">
            How many
            <select
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              value={addCount}
              onChange={(e) => setAddCount(Number(e.target.value))}
            >
              {Array.from(
                {
                  length: Math.min(
                    8,
                    Math.max(1, MAX_CAMPAIGN_POSTS - (addTarget?.campaign.posts.length || 0))
                  ),
                },
                (_, index) => index + 1
              ).map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
          <Textarea
            value={addDirection}
            onChange={(e) => setAddDirection(e.target.value)}
            placeholder="What should they be? For example: three posts on holiday package theft — workplace delivery, delivery alerts, and asking a neighbor to bring packages inside."
            rows={5}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddTarget(null)} disabled={addingId !== null}>
              Cancel
            </Button>
            <Button disabled={addingId !== null} onClick={() => void submitAddPosts()}>
              {addingId ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Add posts
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open && busyPostId === null) setEditTarget(null)
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit graphic</DialogTitle>
            <DialogDescription>
              Change the headline, the safety message printed on the graphic, the social caption,
              or what the picture should show. Update graphic rebuilds the image.
            </DialogDescription>
          </DialogHeader>
          <label className="block text-sm font-medium text-slate-800">
            Headline
            <Textarea
              className="mt-1"
              value={editHeadline}
              onChange={(e) => setEditHeadline(e.target.value)}
              rows={2}
            />
          </label>
          <label className="block text-sm font-medium text-slate-800">
            On-graphic safety message
            <Textarea
              className="mt-1"
              value={editMessage}
              onChange={(e) => setEditMessage(e.target.value)}
              rows={4}
            />
          </label>
          <label className="block text-sm font-medium text-slate-800">
            Social media message
            <Textarea
              className="mt-1"
              value={editCaption}
              onChange={(e) => setEditCaption(e.target.value)}
              rows={5}
            />
          </label>
          <label className="block text-sm font-medium text-slate-800">
            What should change in the picture
            <Textarea
              className="mt-1"
              value={editVisual}
              onChange={(e) => setEditVisual(e.target.value)}
              placeholder="Optional. For example: show a resident bringing a package inside, and make the safety message much larger."
              rows={3}
            />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={busyPostId !== null}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={busyPostId !== null}
              onClick={() => void saveGraphicEdits(false)}
            >
              Save wording
            </Button>
            <Button disabled={busyPostId !== null} onClick={() => void saveGraphicEdits(true)}>
              {busyPostId ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Update graphic
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(lightbox)} onOpenChange={(open) => !open && setLightbox(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{lightbox?.headline}</DialogTitle>
          </DialogHeader>
          {lightbox && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={lightbox.src}
              alt={lightbox.headline}
              className="h-auto w-full object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
      </div>
    </div>
  )
}
