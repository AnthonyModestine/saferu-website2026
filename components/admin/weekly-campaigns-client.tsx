"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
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
  Check,
  X,
  Sparkles,
  RefreshCw,
  ExternalLink,
  Trash2,
  Plus,
  RotateCcw,
  Replace,
  Undo2,
  Copy,
  ChevronUp,
  ChevronDown,
  Eye,
  Pencil,
  Download,
  ImageIcon,
  MessageSquare,
  Wand2,
  MoreHorizontal,
  Maximize2,
} from "lucide-react"
import type {
  CampaignIntendedPublishPreset,
  CampaignLogoPlacement,
  CampaignLogoSize,
  WeeklyCampaign,
  WeeklyCampaignBatch,
  WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"
import { MAX_CAMPAIGN_POSTS } from "@/lib/weekly-campaigns/types"
import type { CampaignTimelinessReport } from "@/lib/weekly-campaigns/timeliness"

const THEME_LABEL: Record<string, string> = {
  seasonal: "Seasonal",
  weather: "Weather",
  crime_trend: "Crime trend",
  holiday: "Holiday",
  community_safety: "Community safety",
}

const GRAPHIC_REVISE_OPTIONS = [
  "Make it more festive",
  "Make it more professional",
  "Change the background",
  "Change the layout",
  "Use less text",
  "Make the text larger",
  "Use realistic photography",
  "Use an illustrated design",
  "Simplify the graphic",
  "Create something completely different",
]

const MESSAGE_REWRITE_OPTIONS = [
  "Make it more educational",
  "Make it more professional",
  "Make it shorter",
  "Make it more engaging",
  "Provide more actionable safety advice",
  "Make it more community-focused",
  "Make it more appropriate for police departments",
  "Make it more appropriate for fire departments",
  "Write something completely different",
]

const REPLACE_OPTIONS = [
  { id: "suggest", label: "Suggest a different safety topic" },
  { id: "topic", label: "Enter my own safety topic" },
  { id: "seasonal", label: "Create a more relevant seasonal post" },
  { id: "different", label: "Create something completely different" },
] as const

const ADD_INTENT_OPTIONS = [
  { id: "suggest", label: "Let AI suggest additional safety topics" },
  { id: "topics", label: "I have specific topics in mind" },
  { id: "related", label: "More posts related to the existing campaign" },
  { id: "different", label: "Explore different safety concerns" },
  { id: "custom", label: "Custom instructions" },
] as const

type AddIntent = (typeof ADD_INTENT_OPTIONS)[number]["id"]

type LibrarySection = "current" | "saved" | "published"

export function WeeklyCampaignsClient() {
  const [batch, setBatch] = useState<WeeklyCampaignBatch | null>(null)
  const [batches, setBatches] = useState<WeeklyCampaignBatch[]>([])
  const [timeliness, setTimeliness] = useState<CampaignTimelinessReport[]>([])
  const [loading, setLoading] = useState(true)
  const [planning, setPlanning] = useState(false)
  const [renderingId, setRenderingId] = useState<string | null>(null)
  const [autoGenerating, setAutoGenerating] = useState(false)
  const [genProgress, setGenProgress] = useState<{
    overallReady: number
    overallTotal: number
    perCampaign: Array<{ id: string; title: string; ready: number; total: number }>
  } | null>(null)
  const [decidingId, setDecidingId] = useState<string | null>(null)
  const [expandingId, setExpandingId] = useState<string | null>(null)
  const [busyPostId, setBusyPostId] = useState<string | null>(null)
  const [nlBusyId, setNlBusyId] = useState<string | null>(null)
  const [logoBusyId, setLogoBusyId] = useState<string | null>(null)
  const [nlDraft, setNlDraft] = useState<Record<string, string>>({})
  const [previewCampaignId, setPreviewCampaignId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [librarySection, setLibrarySection] = useState<LibrarySection>("current")
  const [saveDialogCampaign, setSaveDialogCampaign] = useState<WeeklyCampaign | null>(null)
  const [saveDialogBatchId, setSaveDialogBatchId] = useState<string | null>(null)
  const [savePreset, setSavePreset] = useState<CampaignIntendedPublishPreset>("none")
  const [saveCustomDate, setSaveCustomDate] = useState("")
  const autoResumeRef = useRef(false)

  // Add Posts dialog
  const [addPostsCampaign, setAddPostsCampaign] = useState<WeeklyCampaign | null>(null)
  const [addCount, setAddCount] = useState(3)
  const [addCustomCount, setAddCustomCount] = useState("")
  const [addIntent, setAddIntent] = useState<AddIntent>("suggest")
  const [addInstructions, setAddInstructions] = useState("")
  const [addTopics, setAddTopics] = useState("")
  const [addProposing, setAddProposing] = useState(false)
  const [addSkipReview, setAddSkipReview] = useState(false)

  // Per-post panels
  const [messageEditId, setMessageEditId] = useState<string | null>(null)
  const [messageDraft, setMessageDraft] = useState({
    headline: "",
    message: "",
    caption: "",
  })
  const [rewriteOpenId, setRewriteOpenId] = useState<string | null>(null)
  const [rewriteInstructions, setRewriteInstructions] = useState("")
  const [rewriteFields, setRewriteFields] = useState<Array<"headline" | "message" | "caption">>([
    "headline",
    "message",
    "caption",
  ])
  const [reviseOpenId, setReviseOpenId] = useState<string | null>(null)
  const [reviseInstructions, setReviseInstructions] = useState("")
  const [replaceOpenId, setReplaceOpenId] = useState<string | null>(null)
  const [replaceMode, setReplaceMode] = useState<"suggest" | "topic" | "seasonal" | "different">(
    "suggest"
  )
  const [replaceTopic, setReplaceTopic] = useState("")
  const [replaceInstructions, setReplaceInstructions] = useState("")
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploadPostTarget, setUploadPostTarget] = useState<{
    campaign: WeeklyCampaign
    post: WeeklyCampaignPost
  } | null>(null)
  const [lightbox, setLightbox] = useState<{
    src: string
    headline: string
    editable: boolean
    campaignId: string
    postId: string
  } | null>(null)
  const [moreOpenId, setMoreOpenId] = useState<string | null>(null)
  const [duplicatingDraftId, setDuplicatingDraftId] = useState<string | null>(null)

  const progressFromBatch = useCallback((b: WeeklyCampaignBatch) => {
    const active = b.campaigns.filter(
      (c) => c.status !== "approved" && c.status !== "rejected"
    )
    const perCampaign = active.map((c) => ({
      id: c.id,
      title: c.title,
      ready: c.posts.filter((p) => p.status === "ready" && p.imageUrl).length,
      total: c.posts.length,
    }))
    return {
      overallReady: perCampaign.reduce((s, c) => s + c.ready, 0),
      overallTotal: perCampaign.reduce((s, c) => s + c.total, 0),
      perCampaign,
    }
  }, [])

  const pendingInBatch = useCallback((b: WeeklyCampaignBatch) => {
    return b.campaigns.reduce((sum, c) => {
      if (c.status === "approved" || c.status === "rejected") return sum
      return (
        sum +
        c.posts.filter((p) => p.status === "planned" || p.status === "failed").length
      )
    }, 0)
  }, [])

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns", { credentials: "same-origin" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not load campaigns")
      const latest = (data.latest as WeeklyCampaignBatch | null) || null
      setBatch(latest)
      setBatches(Array.isArray(data.batches) ? (data.batches as WeeklyCampaignBatch[]) : [])
      setTimeliness(
        Array.isArray(data.timeliness) ? (data.timeliness as CampaignTimelinessReport[]) : []
      )
      return latest
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load campaigns")
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  const generateAllGraphics = useCallback(
    async (startBatch: WeeklyCampaignBatch) => {
      setAutoGenerating(true)
      setRenderingId("__all__")
      setError(null)
      let current = startBatch
      setGenProgress(progressFromBatch(current))
      setNotice(
        "Generating every campaign graphic + caption. Keep this browser tab open — progress is saved and can resume if you return."
      )
      try {
        let guard = 0
        while (pendingInBatch(current) > 0 && guard < 200) {
          guard += 1
          const res = await fetch("/api/admin/weekly-campaigns/render", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ batchId: current.id, scope: "all" }),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) {
            // Isolated failure — reload and continue siblings when possible.
            setError(data.error || "A graphic failed; retrying remaining…")
            const refreshed = await load()
            if (!refreshed) break
            current = refreshed
            setGenProgress(progressFromBatch(current))
            if (pendingInBatch(current) === 0) break
            continue
          }
          current = data.batch as WeeklyCampaignBatch
          setBatch(current)
          setGenProgress(progressFromBatch(current))
          if (data.busy) {
            await new Promise((r) => setTimeout(r, 2500))
            continue
          }
          if (!data.rendered) break
        }
        const failed = current.campaigns.reduce(
          (s, c) => s + c.posts.filter((p) => p.status === "failed").length,
          0
        )
        setNotice(
          failed
            ? `Batch graphics finished with ${failed} failed post(s). Retry Failed on those posts — siblings were preserved.`
            : `All campaign graphics ready (${progressFromBatch(current).overallReady}/${progressFromBatch(current).overallTotal}).`
        )
      } catch (err) {
        setError(err instanceof Error ? err.message : "Graphic generation failed")
        await load()
      } finally {
        setAutoGenerating(false)
        setRenderingId(null)
      }
    },
    [load, pendingInBatch, progressFromBatch]
  )

  useEffect(() => {
    void load()
  }, [load])

  // Resume unfinished generation when returning to the page.
  useEffect(() => {
    if (loading || autoResumeRef.current || autoGenerating || !batch) return
    if (pendingInBatch(batch) > 0 && batch.status === "open") {
      autoResumeRef.current = true
      setNotice(
        "Unfinished graphics found — resuming automatic generation. Keep this tab open; progress is saved."
      )
      void generateAllGraphics(batch)
    }
  }, [loading, batch, autoGenerating, pendingInBatch, generateAllGraphics])

  const planWeek = async () => {
    setPlanning(true)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns", {
        method: "POST",
        credentials: "same-origin",
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not plan campaigns")
      const next = data.batch as WeeklyCampaignBatch
      setBatch(next)
      setBatches((prev) => [next, ...prev.filter((b) => b.id !== next.id)])
      setLibrarySection("current")
      setNotice(
        "Campaign options planned — automatically generating every graphic + caption for all campaigns. Keep this tab open."
      )
      autoResumeRef.current = true
      void generateAllGraphics(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not plan campaigns")
    } finally {
      setPlanning(false)
    }
  }

  const selectCampaign = async (campaign: WeeklyCampaign) => {
    if (!batch) return
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "select",
          batchId: batch.id,
          campaignId: campaign.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not select campaign")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(`Selected “${campaign.title}”. Generate graphics when ready.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not select campaign")
    }
  }

  const runNlEdit = async (campaign: WeeklyCampaign) => {
    if (!batch) return
    const instruction = (nlDraft[campaign.id] || "").trim()
    if (!instruction) {
      setError("Describe the campaign edit in plain language first.")
      return
    }
    setNlBusyId(campaign.id)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          instruction,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Edit failed")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(data.summary || "Campaign updated from your instruction.")
      setNlDraft((prev) => ({ ...prev, [campaign.id]: "" }))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Edit failed")
    } finally {
      setNlBusyId(null)
    }
  }

  const deletePost = async (campaign: WeeklyCampaign, postId: string) => {
    if (!batch) return
    if (campaign.posts.length <= 1) {
      setError("Keep at least one post, or reject the whole campaign with NO.")
      return
    }
    setBusyPostId(postId)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/delete-post", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          postId,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not delete post")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice("Post removed. Use Undo delete if that was a mistake.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete post")
    } finally {
      setBusyPostId(null)
    }
  }

  const undoDelete = async (campaign: WeeklyCampaign) => {
    if (!batch) return
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "undo-delete",
          batchId: batch.id,
          campaignId: campaign.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Nothing to undo")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice("Post restored.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nothing to undo")
    }
  }

  const retryPost = async (
    campaign: WeeklyCampaign,
    post: WeeklyCampaignPost,
    revision?: string
  ) => {
    if (!batch) return
    setBusyPostId(post.id)
    setError(null)
    setNotice(`Updating graphic for “${post.headline}”…`)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/retry", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          postId: post.id,
          revisionInstructions: revision || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Retry failed")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(`Graphic ready for “${post.headline}”.`)
      setReviseOpenId(null)
      setReviseInstructions("")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Retry failed")
      await load()
    } finally {
      setBusyPostId(null)
    }
  }

  const setLogo = async (
    campaign: WeeklyCampaign,
    post: WeeklyCampaignPost,
    patch: { placement?: CampaignLogoPlacement; size?: CampaignLogoSize }
  ) => {
    if (!batch) return
    setBusyPostId(post.id)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/logo-placement", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          postId: post.id,
          placement: patch.placement,
          size: patch.size,
          recompose: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not update logo")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice("Logo updated (no AI regen).")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update logo")
    } finally {
      setBusyPostId(null)
    }
  }

  const batchUpdateLogos = async (campaign: WeeklyCampaign) => {
    if (!batch) return
    setLogoBusyId(campaign.id)
    setError(null)
    setNotice("Updating SaferU logo size on all draft graphics…")
    try {
      const res = await fetch("/api/admin/weekly-campaigns/logo-placement", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "batch-update",
          batchId: batch.id,
          campaignId: campaign.id,
          size: "medium",
          placement: campaign.defaultLogoPlacement || "auto",
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Batch logo update failed")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(
        `Logo sizes updated on ${data.updated ?? 0} posts` +
          (data.skipped ? ` (${data.skipped} skipped — no unbranded base).` : ".")
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "Batch logo update failed")
    } finally {
      setLogoBusyId(null)
    }
  }

  const duplicatePost = async (campaign: WeeklyCampaign, post: WeeklyCampaignPost) => {
    if (!batch) return
    if (campaign.posts.length >= MAX_CAMPAIGN_POSTS) {
      setError(`Campaign already has the maximum number of posts (${MAX_CAMPAIGN_POSTS})`)
      return
    }
    setBusyPostId(post.id)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "duplicate",
          batchId: batch.id,
          campaignId: campaign.id,
          postId: post.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not duplicate post")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(`Duplicated “${post.headline}” (graphic cleared).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not duplicate post")
    } finally {
      setBusyPostId(null)
    }
  }

  const movePost = async (
    campaign: WeeklyCampaign,
    postId: string,
    direction: "up" | "down"
  ) => {
    if (!batch) return
    const ids = campaign.posts.map((p) => p.id)
    const idx = ids.indexOf(postId)
    if (idx < 0) return
    const swapWith = direction === "up" ? idx - 1 : idx + 1
    if (swapWith < 0 || swapWith >= ids.length) return
    const next = [...ids]
    ;[next[idx], next[swapWith]] = [next[swapWith]!, next[idx]!]
    setBusyPostId(postId)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reorder",
          batchId: batch.id,
          campaignId: campaign.id,
          postIds: next,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not reorder posts")
      setBatch(data.batch as WeeklyCampaignBatch)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reorder posts")
    } finally {
      setBusyPostId(null)
    }
  }

  const buildGraphics = async (
    campaign: WeeklyCampaign,
    only?: "missing" | "failed" | "stale",
    batchOverride?: WeeklyCampaignBatch
  ) => {
    const start = batchOverride || batch
    if (!start) return
    setBatch(start)
    setRenderingId(campaign.id)
    setError(null)
    const filter = (p: WeeklyCampaignPost) => {
      if (only === "failed") return p.status === "failed"
      if (only === "stale") return Boolean(p.graphicStale) || p.status === "planned"
      if (only === "missing") return p.status === "planned" || p.status === "failed"
      return p.status === "planned" || p.status === "failed" || Boolean(p.graphicStale)
    }
    let remaining = campaign.posts.filter(filter).length
    if (remaining === 0) {
      setNotice(`Nothing to generate for “${campaign.title}”.`)
      setRenderingId(null)
      return
    }
    setNotice(
      `Generating SaferU graphics for “${campaign.title}”… Keep this tab open — progress is saved.`
    )
    try {
      let current = start
      const live = current.campaigns.find((c) => c.id === campaign.id)
      if (live) {
        for (const post of live.posts) {
          if (post.graphicStale && post.status === "ready") {
            await retryPost(live, post, post.revisionInstructions || undefined)
            const refreshed = await load()
            if (refreshed) current = refreshed
          }
        }
      }
      remaining = (
        current.campaigns.find((c) => c.id === campaign.id)?.posts || []
      ).filter((p) => p.status === "planned" || p.status === "failed").length
      while (remaining > 0) {
        const res = await fetch("/api/admin/weekly-campaigns/render", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ batchId: current.id, campaignId: campaign.id }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || "Graphic render failed")
        current = data.batch as WeeklyCampaignBatch
        setBatch(current)
        setGenProgress(progressFromBatch(current))
        remaining = Number(data.remaining ?? 0)
        if (data.busy) {
          await new Promise((r) => setTimeout(r, 2000))
          continue
        }
        if (!data.rendered) break
      }
      setNotice(`Graphics ready for “${campaign.title}”.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Graphic render failed")
      await load()
    } finally {
      setRenderingId(null)
    }
  }

  const decide = async (
    campaign: WeeklyCampaign,
    decision: "approve" | "reject" | "save",
    extras?: {
      intendedPublishPreset?: CampaignIntendedPublishPreset
      intendedPublishAt?: string | null
      batchId?: string
    }
  ) => {
    const batchId = extras?.batchId || batch?.id
    if (!batchId) return
    setDecidingId(campaign.id)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/decide", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId,
          campaignId: campaign.id,
          decision,
          intendedPublishPreset: extras?.intendedPublishPreset,
          intendedPublishAt: extras?.intendedPublishAt,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not save decision")
      const next = data.batch as WeeklyCampaignBatch
      setBatch(next)
      setBatches((prev) => prev.map((b) => (b.id === next.id ? next : b)))
      if (decision === "approve" && data.articlePath) {
        setNotice(
          "Published to What's New. Sibling campaigns were NOT rejected — Save for Later or edit them anytime."
        )
      } else if (decision === "save") {
        setNotice(
          "Saved for later — will not auto-publish. Find it under Saved Campaigns."
        )
        setLibrarySection("saved")
        setSaveDialogCampaign(null)
      } else {
        setNotice("Campaign discarded. You can recover it as a draft from Published/Discarded history.")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save decision")
    } finally {
      setDecidingId(null)
    }
  }

  const recoverCampaign = async (campaign: WeeklyCampaign, batchId: string) => {
    setDecidingId(campaign.id)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/decide", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recover",
          batchId,
          campaignId: campaign.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not recover campaign")
      const next = data.batch as WeeklyCampaignBatch
      setBatch(next)
      setBatches((prev) => prev.map((b) => (b.id === next.id ? next : b)))
      setLibrarySection("current")
      setNotice("Recovered as editable draft. Publishing one still won’t discard the others.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not recover campaign")
    } finally {
      setDecidingId(null)
    }
  }

  const confirmSaveForLater = async () => {
    if (!saveDialogCampaign || !saveDialogBatchId) return
    await decide(saveDialogCampaign, "save", {
      batchId: saveDialogBatchId,
      intendedPublishPreset: savePreset,
      intendedPublishAt: savePreset === "custom" ? saveCustomDate || null : null,
    })
  }

  const saveMessageEdit = async (campaign: WeeklyCampaign, postId: string) => {
    if (!batch) return
    setBusyPostId(postId)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-message",
          batchId: batch.id,
          campaignId: campaign.id,
          postId,
          headline: messageDraft.headline,
          message: messageDraft.message,
          caption: messageDraft.caption,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not save message")
      setBatch(data.batch as WeeklyCampaignBatch)
      setMessageEditId(null)
      const updated = (data.batch as WeeklyCampaignBatch).campaigns
        .find((c) => c.id === campaign.id)
        ?.posts.find((p) => p.id === postId)
      setNotice(
        updated?.graphicStale
          ? "Message saved. Graphic marked stale — regenerate when ready."
          : "Caption/message saved (graphic preserved)."
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save message")
    } finally {
      setBusyPostId(null)
    }
  }

  const runRewrite = async (campaign: WeeklyCampaign, postId: string) => {
    if (!batch) return
    setBusyPostId(postId)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-message",
          batchId: batch.id,
          campaignId: campaign.id,
          postId,
          rewrite: true,
          instructions: rewriteInstructions || undefined,
          fields: rewriteFields,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Rewrite failed")
      setBatch(data.batch as WeeklyCampaignBatch)
      setRewriteOpenId(null)
      setRewriteInstructions("")
      setNotice("Message rewritten.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rewrite failed")
    } finally {
      setBusyPostId(null)
    }
  }

  const proposeReplace = async (campaign: WeeklyCampaign, post: WeeklyCampaignPost) => {
    if (!batch) return
    setBusyPostId(post.id)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/replace-post", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "propose",
          batchId: batch.id,
          campaignId: campaign.id,
          postId: post.id,
          mode: replaceMode,
          topic: replaceMode === "topic" ? replaceTopic : undefined,
          instructions: replaceInstructions || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not propose replacement")
      setBatch(data.batch as WeeklyCampaignBatch)
      setReplaceOpenId(null)
      setNotice("Replacement proposed — review and Accept or Reject below the post.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not propose replacement")
    } finally {
      setBusyPostId(null)
    }
  }

  const acceptReplace = async (
    campaign: WeeklyCampaign,
    post: WeeklyCampaignPost,
    accept: boolean
  ) => {
    if (!batch) return
    setBusyPostId(post.id)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/replace-post", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: accept ? "accept" : "reject",
          batchId: batch.id,
          campaignId: campaign.id,
          postId: post.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not update replacement")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(
        accept
          ? "Replacement accepted. Generate a new graphic when ready."
          : "Replacement discarded — original post kept."
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update replacement")
    } finally {
      setBusyPostId(null)
    }
  }

  const acceptGraphicPreview = async (
    campaign: WeeklyCampaign,
    post: WeeklyCampaignPost,
    accept: boolean
  ) => {
    if (!batch) return
    setBusyPostId(post.id)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/upload-graphic", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: accept ? "accept" : "reject",
          batchId: batch.id,
          campaignId: campaign.id,
          postId: post.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not update preview")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(accept ? "New graphic accepted." : "Graphic preview discarded.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update preview")
    } finally {
      setBusyPostId(null)
    }
  }

  const onUploadFile = async (file: File) => {
    if (!batch || !uploadPostTarget) return
    const { campaign, post } = uploadPostTarget
    setBusyPostId(post.id)
    setError(null)
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ""))
        reader.onerror = () => reject(new Error("Could not read file"))
        reader.readAsDataURL(file)
      })
      const res = await fetch("/api/admin/weekly-campaigns/upload-graphic", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          postId: post.id,
          imageDataUrl: dataUrl,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Upload failed")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice("Upload ready — review before/after and Accept or Reject.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed")
    } finally {
      setBusyPostId(null)
      setUploadPostTarget(null)
    }
  }

  const openAddPosts = (campaign: WeeklyCampaign) => {
    if (campaign.posts.length >= MAX_CAMPAIGN_POSTS) {
      setError(
        `This campaign already has the maximum of ${MAX_CAMPAIGN_POSTS} posts. Delete a post before adding more.`
      )
      return
    }
    setAddPostsCampaign(campaign)
    setAddCount(Math.min(3, MAX_CAMPAIGN_POSTS - campaign.posts.length))
    setAddCustomCount("")
    setAddIntent("suggest")
    setAddInstructions("")
    setAddTopics("")
    setAddSkipReview(false)
  }

  const submitAddPosts = async () => {
    if (!batch || !addPostsCampaign) return
    const room = MAX_CAMPAIGN_POSTS - addPostsCampaign.posts.length
    const count = addCustomCount.trim()
      ? Math.min(Math.max(1, Number(addCustomCount) || 1), room)
      : Math.min(addCount, room)
    if (count < 1) {
      setError(
        `This campaign already has the maximum of ${MAX_CAMPAIGN_POSTS} posts.`
      )
      return
    }
    setAddProposing(true)
    setExpandingId(addPostsCampaign.id)
    setError(null)
    try {
      if (addSkipReview) {
        const notes =
          addIntent === "topics"
            ? `Create posts for:\n${addTopics
                .split(/\n|,/)
                .map((t) => t.trim())
                .filter(Boolean)
                .map((t) => `- ${t}`)
                .join("\n")}`
            : addInstructions || `Suggest ${count} additional posts.`
        const res = await fetch("/api/admin/weekly-campaigns/expand", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            batchId: batch.id,
            campaignId: addPostsCampaign.id,
            editorNotes: `${notes}\nGenerate exactly ${count} posts.`,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || "Could not add posts")
        setBatch(data.batch as WeeklyCampaignBatch)
        setAddPostsCampaign(null)
        setNotice("Posts added. Generate graphics when ready.")
      } else {
        const res = await fetch("/api/admin/weekly-campaigns/add-post", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "propose",
            batchId: batch.id,
            campaignId: addPostsCampaign.id,
            count,
            intent: addIntent,
            instructions: addInstructions || undefined,
            topics:
              addIntent === "topics"
                ? addTopics
                    .split(/\n|,/)
                    .map((t) => t.trim())
                    .filter(Boolean)
                : undefined,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || "Could not propose posts")
        setBatch(data.batch as WeeklyCampaignBatch)
        setAddPostsCampaign(null)
        setNotice("Proposed posts ready — review and confirm below.")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add posts")
    } finally {
      setAddProposing(false)
      setExpandingId(null)
    }
  }

  const confirmProposals = async (campaign: WeeklyCampaign) => {
    if (!batch) return
    setExpandingId(campaign.id)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/add-post", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm",
          batchId: batch.id,
          campaignId: campaign.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not confirm posts")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice("Posts appended. Generate Missing Graphics when ready.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm posts")
    } finally {
      setExpandingId(null)
    }
  }

  const clearProposals = async (campaign: WeeklyCampaign) => {
    if (!batch) return
    const res = await fetch("/api/admin/weekly-campaigns/add-post", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "clear-proposals",
        batchId: batch.id,
        campaignId: campaign.id,
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) setBatch(data.batch as WeeklyCampaignBatch)
  }

  const flagStaleYear = async (campaign: WeeklyCampaign) => {
    if (!batch) return
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "flag-stale-year",
          batchId: batch.id,
          campaignId: campaign.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not flag posts")
      setBatch(data.batch as WeeklyCampaignBatch)
      const n = Array.isArray(data.flagged) ? data.flagged.length : 0
      setNotice(
        n
          ? `Flagged ${n} post(s) with stale year (expect ${data.expectedYear}). Use Generate Missing / Regenerate on those posts.`
          : `No stale year text found in copy (expect New Year ${data.expectedYear}).`
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not flag posts")
    }
  }

  const duplicateAsEditableDraft = async (campaign: WeeklyCampaign) => {
    if (!batch) return
    setDuplicatingDraftId(campaign.id)
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/edit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "duplicate-as-draft",
          batchId: batch.id,
          campaignId: campaign.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not create editable draft")
      setBatch(data.batch as WeeklyCampaignBatch)
      setPreviewCampaignId(null)
      setNotice(
        "Editable draft created in a new open batch. Published article is unchanged — edit freely, then Approve and Publish when ready."
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create editable draft")
    } finally {
      setDuplicatingDraftId(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading campaigns…
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void onUploadFile(file)
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Weekly Safety Campaigns</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Plan 2–3 options, auto-generate every graphic, edit freely, then Approve and Publish,
            Save for Later, or Discard — siblings stay available.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => void load()}
            disabled={planning || autoGenerating || Boolean(renderingId)}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
          <Button
            onClick={() => void planWeek()}
            disabled={planning || autoGenerating || Boolean(renderingId)}
          >
            {planning ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="mr-2 h-4 w-4" />
            )}
            Generate Weekly Campaigns
          </Button>
        </div>
      </div>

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

      {(autoGenerating || genProgress) && genProgress && (
        <Card className="border-sky-200 bg-sky-50/70">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              Graphic generation {autoGenerating ? "in progress" : "status"}
            </CardTitle>
            <CardDescription>
              Overall {genProgress.overallReady}/{genProgress.overallTotal}
              {autoGenerating
                ? " — keep this browser tab open. Progress is saved; return later to resume."
                : "."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {genProgress.perCampaign.map((c) => (
              <div key={c.id} className="flex justify-between gap-3">
                <span className="truncate text-slate-700">{c.title}</span>
                <span className="shrink-0 font-medium tabular-nums">
                  {c.ready}/{c.total}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {timeliness.some((t) => t.issues.length > 0) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p className="font-semibold">Timeliness check</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {timeliness.flatMap((t) =>
              t.issues.map((issue, i) => (
                <li key={`${t.campaignId}-${issue.code}-${i}`}>{issue.message}</li>
              ))
            )}
          </ul>
          <p className="mt-2 text-xs text-amber-800">
            Nothing was auto-regenerated or deleted. Use Edit / Generate Missing when you want an
            update.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["current", "Current Campaigns"],
            ["saved", "Saved Campaigns"],
            ["published", "Published Campaigns"],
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

      {!batch && librarySection === "current" ? (
        <Card>
          <CardHeader>
            <CardTitle>No campaigns yet</CardTitle>
            <CardDescription>
              Click “Generate Weekly Campaigns” to plan 2–3 options and automatically generate
              every graphic.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="space-y-4">
          {librarySection === "current" && batch && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="font-semibold text-gray-900">{batch.weekLabel}</span>
              <Badge variant="secondary">{batch.status}</Badge>
              <span>Created {new Date(batch.createdAt).toLocaleString()}</span>
              {autoGenerating && (
                <Badge className="bg-sky-600">Generating all graphics…</Badge>
              )}
            </div>
          )}

          <div className="grid gap-5">
            {(librarySection === "current"
              ? (batch?.campaigns || [])
                  .filter((c) => c.status !== "saved" && c.status !== "approved")
                  .map((c) => ({ campaign: c, sourceBatch: batch! }))
              : librarySection === "saved"
                ? batches.flatMap((b) =>
                    b.campaigns
                      .filter((c) => c.status === "saved")
                      .map((c) => ({ campaign: c, sourceBatch: b }))
                  )
                : batches.flatMap((b) =>
                    b.campaigns
                      .filter((c) => c.status === "approved" || c.status === "rejected")
                      .map((c) => ({ campaign: c, sourceBatch: b }))
                  )
            ).map(({ campaign, sourceBatch }) => {
              const readyCount = campaign.posts.filter((p) => p.status === "ready").length
              const pendingCount = campaign.posts.filter(
                (p) => p.status === "planned" || p.status === "failed"
              ).length
              const failedCount = campaign.posts.filter((p) => p.status === "failed").length
              const total = campaign.posts.length
              const remaining = Math.max(0, MAX_CAMPAIGN_POSTS - total)
              const canApprove =
                (campaign.status === "ready" || campaign.status === "saved") &&
                readyCount === total &&
                total > 0
              const selected = sourceBatch.selectedCampaignId === campaign.id
              const decided =
                campaign.status === "approved" || campaign.status === "rejected"
              const editable = !decided
              const campaignBusy =
                renderingId === campaign.id ||
                renderingId === "__all__" ||
                decidingId === campaign.id ||
                expandingId === campaign.id ||
                nlBusyId === campaign.id ||
                logoBusyId === campaign.id ||
                duplicatingDraftId === campaign.id
              const busy = campaignBusy || busyPostId !== null || autoGenerating
              const inPreview = previewCampaignId === campaign.id
              const brief = campaign.creativeBrief
              const needsAttention = campaign.posts.filter(
                (p) =>
                  p.status === "failed" ||
                  p.graphicStale ||
                  !p.imageUrl ||
                  !p.message?.trim() ||
                  !p.caption?.trim()
              ).length
              const modeLabel = decided
                ? campaign.status === "approved"
                  ? "Published (locked)"
                  : "Discarded (locked)"
                : campaign.status === "saved"
                  ? "Saved for Later (editable)"
                  : inPreview
                    ? "Preview Article (read-only)"
                    : campaign.status === "ready"
                      ? "Edit Campaign — Ready (not locked)"
                      : "Edit Campaign"
              // Ensure edits target the campaign's real batch (saved library rows).
              const ensureActiveBatch = () => {
                if (!batch || batch.id !== sourceBatch.id) setBatch(sourceBatch)
              }

              return (
                <Card
                  key={`${sourceBatch.id}-${campaign.id}`}
                  className={selected ? "ring-2 ring-emerald-500" : ""}
                >
                  <CardHeader className="space-y-3 border-b bg-slate-50/80">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="text-xl">{campaign.title}</CardTitle>
                          <Badge>{THEME_LABEL[campaign.theme] || campaign.theme}</Badge>
                          <Badge variant="outline">{campaign.status}</Badge>
                          {selected && <Badge className="bg-emerald-600">Selected</Badge>}
                          <Badge variant="secondary">
                            {total}/{MAX_CAMPAIGN_POSTS} posts
                            {remaining > 0 ? ` · ${remaining} left` : " · full"}
                          </Badge>
                          {needsAttention > 0 && editable && (
                            <Badge className="bg-amber-500">
                              {needsAttention} need attention
                            </Badge>
                          )}
                        </div>
                        <p
                          className={`text-xs font-semibold ${
                            decided
                              ? "text-slate-700"
                              : inPreview
                                ? "text-sky-800"
                                : "text-emerald-800"
                          }`}
                        >
                          Mode: {modeLabel}
                          {inPreview
                            ? " — does not publish or lock. Use Return to Editor to edit."
                            : decided
                              ? " — public article is locked. Duplicate as Editable Draft to keep working."
                              : " — Ready ≠ locked. Only Approve and Publish locks the public article."}
                        </p>
                        <CardDescription className="max-w-3xl text-sm leading-relaxed">
                          {campaign.summary}
                        </CardDescription>
                        <p className="text-xs text-muted-foreground">
                          <span className="font-semibold">Why this week:</span>{" "}
                          {campaign.whyThisWeek}
                        </p>
                        {brief && (
                          <p className="text-xs text-muted-foreground">
                            <span className="font-semibold">Creative brief:</span>{" "}
                            {brief.holidaySeasonalContext} · {brief.palette}
                          </p>
                        )}
                      </div>
                    </div>

                    {decided && (
                      <div className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2.5 text-sm text-slate-800">
                        <p className="font-semibold">
                          {campaign.status === "approved"
                            ? "Published — editing is locked on this campaign."
                            : "Rejected — editing is locked on this campaign."}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          Preview Article is read-only and does not unlock edits. Create an
                          editable draft to revise graphics/messages without changing the live
                          article.
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {campaign.status === "rejected" && (
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() => {
                                ensureActiveBatch()
                                void recoverCampaign(campaign, sourceBatch.id)
                              }}
                            >
                              Recover as Draft
                            </Button>
                          )}
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              ensureActiveBatch()
                              void duplicateAsEditableDraft(campaign)
                            }}
                          >
                            {duplicatingDraftId === campaign.id ? (
                              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                            ) : (
                              <Copy className="mr-1.5 h-4 w-4" />
                            )}
                            Duplicate as Editable Draft
                          </Button>
                          {campaign.publishedArticleId && (
                            <Button asChild size="sm" variant="secondary">
                              <Link
                                href={`/whats-new/${campaign.publishedArticleId}`}
                                target="_blank"
                              >
                                View published article{" "}
                                <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                              </Link>
                            </Button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Campaign chrome */}
                    <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
                      {editable && (
                        <>
                          <Button
                            size="sm"
                            disabled={busy || remaining === 0}
                            onClick={() => openAddPosts(campaign)}
                          >
                            <Plus className="mr-1.5 h-4 w-4" />
                            Add Posts
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy || pendingCount === 0}
                            onClick={() =>
                              void buildGraphics(campaign, "missing", sourceBatch)
                            }
                          >
                            {renderingId === campaign.id ? (
                              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                            ) : (
                              <Sparkles className="mr-1.5 h-4 w-4" />
                            )}
                            Generate Missing ({readyCount}/{total})
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy || failedCount === 0}
                            onClick={() =>
                              void buildGraphics(campaign, "failed", sourceBatch)
                            }
                          >
                            <RotateCcw className="mr-1.5 h-4 w-4" />
                            Retry Failed
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void batchUpdateLogos(campaign)}
                          >
                            {logoBusyId === campaign.id ? (
                              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                            ) : (
                              <ImageIcon className="mr-1.5 h-4 w-4" />
                            )}
                            Update All Logo Sizes
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void flagStaleYear(campaign)}
                          >
                            Fix stale year (flag)
                          </Button>
                          {(campaign.deletedPostsDraft?.length || 0) > 0 && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => void undoDelete(campaign)}
                            >
                              <Undo2 className="mr-1.5 h-4 w-4" />
                              Undo delete
                            </Button>
                          )}
                          <Button
                            size="sm"
                            disabled={!canApprove || busy}
                            className="bg-emerald-600 hover:bg-emerald-700"
                            onClick={() => {
                              ensureActiveBatch()
                              void decide(campaign, "approve", {
                                batchId: sourceBatch.id,
                              })
                            }}
                          >
                            {decidingId === campaign.id ? (
                              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                            ) : (
                              <Check className="mr-1.5 h-4 w-4" />
                            )}
                            Approve and Publish
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy}
                            onClick={() => {
                              ensureActiveBatch()
                              setSavePreset(campaign.intendedPublishPreset || "none")
                              setSaveCustomDate(
                                campaign.intendedPublishAt
                                  ? campaign.intendedPublishAt.slice(0, 10)
                                  : ""
                              )
                              setSaveDialogBatchId(sourceBatch.id)
                              setSaveDialogCampaign(campaign)
                            }}
                          >
                            Save for Later
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => {
                              ensureActiveBatch()
                              void decide(campaign, "reject", {
                                batchId: sourceBatch.id,
                              })
                            }}
                          >
                            <X className="mr-1.5 h-4 w-4" />
                            Discard
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant={inPreview ? "default" : "outline"}
                        disabled={busy}
                        onClick={() =>
                          setPreviewCampaignId((prev) =>
                            prev === campaign.id ? null : campaign.id
                          )
                        }
                      >
                        {inPreview ? (
                          <>
                            <Pencil className="mr-1.5 h-4 w-4" />
                            Return to Editor
                          </>
                        ) : (
                          <>
                            <Eye className="mr-1.5 h-4 w-4" />
                            Preview Article
                          </>
                        )}
                      </Button>
                      {campaign.publishedArticleId && !decided && (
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
                  </CardHeader>

                  <CardContent className="space-y-4 p-4">
                    {inPreview ? (
                      <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-4">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold uppercase tracking-wide text-sky-800">
                            Article preview (read-only) — does not publish or lock
                          </p>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setPreviewCampaignId(null)}
                          >
                            <Pencil className="mr-1.5 h-4 w-4" />
                            Return to Editor
                          </Button>
                        </div>
                        <h2 className="text-lg font-bold text-slate-900">{campaign.title}</h2>
                        <p className="mt-1 text-sm text-slate-600">
                          {campaign.summary} {campaign.whyThisWeek}
                        </p>
                        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                          {campaign.posts.map((post) => (
                            <div
                              key={`preview-${post.id}`}
                              className="rounded-lg border border-slate-200 bg-white"
                            >
                              <div className="flex items-center justify-center bg-slate-50 p-2">
                                {post.imageUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={post.imageUrl}
                                    alt={post.headline}
                                    className="h-auto w-full object-contain"
                                  />
                                ) : (
                                  <div className="flex min-h-[120px] items-center justify-center text-[11px] text-muted-foreground">
                                    No graphic yet
                                  </div>
                                )}
                              </div>
                              <div className="space-y-1 p-2.5">
                                <p className="text-sm font-semibold">{post.headline}</p>
                                <p className="text-[11px] text-slate-600">{post.message}</p>
                                <p className="text-[11px] text-slate-500">
                                  Caption: {post.caption || "—"}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                        {editable && (
                          <>
                            <div className="rounded-lg border border-violet-200 bg-violet-50/50 p-3">
                              <label
                                htmlFor={`campaign-nl-${campaign.id}`}
                                className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-violet-800"
                              >
                                <Wand2 className="h-3.5 w-3.5" />
                                AI Editorial Assistant
                              </label>
                              <Textarea
                                id={`campaign-nl-${campaign.id}`}
                                value={nlDraft[campaign.id] ?? ""}
                                onChange={(e) =>
                                  setNlDraft((prev) => ({
                                    ...prev,
                                    [campaign.id]: e.target.value,
                                  }))
                                }
                                placeholder='e.g. "Make headlines shorter" or "Move logos to bottom-left"'
                                rows={2}
                                className="bg-white text-sm"
                                disabled={busy}
                              />
                              <div className="mt-2 flex justify-end">
                                <Button
                                  size="sm"
                                  disabled={busy || !(nlDraft[campaign.id] || "").trim()}
                                  onClick={() => void runNlEdit(campaign)}
                                >
                                  {nlBusyId === campaign.id ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                  ) : null}
                                  Apply edit
                                </Button>
                              </div>
                            </div>

                            {campaign.pendingPostProposals &&
                              campaign.pendingPostProposals.length > 0 && (
                                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                                  <p className="mb-2 text-sm font-semibold text-amber-900">
                                    Review proposed posts (
                                    {campaign.pendingPostProposals.length})
                                  </p>
                                  <ul className="mb-3 space-y-2">
                                    {campaign.pendingPostProposals.map((p, i) => (
                                      <li
                                        key={`${p.headline}-${i}`}
                                        className="rounded border border-amber-100 bg-white p-2 text-xs"
                                      >
                                        <p className="font-semibold">{p.headline}</p>
                                        <p className="text-slate-600">{p.topic}</p>
                                        <p className="mt-1 text-slate-500">{p.message}</p>
                                      </li>
                                    ))}
                                  </ul>
                                  <div className="flex flex-wrap gap-2">
                                    <Button
                                      size="sm"
                                      disabled={busy}
                                      onClick={() => void confirmProposals(campaign)}
                                    >
                                      Confirm &amp; append
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={busy}
                                      onClick={() => void clearProposals(campaign)}
                                    >
                                      Discard proposals
                                    </Button>
                                  </div>
                                </div>
                              )}

                            <div className="flex justify-center">
                              <Button
                                variant="secondary"
                                disabled={busy || remaining === 0}
                                onClick={() => openAddPosts(campaign)}
                              >
                                <Plus className="mr-2 h-4 w-4" />
                                Add Posts ({remaining} remaining capacity)
                              </Button>
                            </div>
                          </>
                        )}

                        {/* Post editors — visible for READY posts too */}
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                          {campaign.posts.map((post, postIndex) => {
                            const postBusy = busyPostId === post.id
                            const moreOpen = moreOpenId === post.id
                            const openLightbox = () => {
                              if (!post.imageUrl) return
                              setLightbox({
                                src: post.imageUrl,
                                headline: post.headline,
                                editable,
                                campaignId: campaign.id,
                                postId: post.id,
                              })
                            }
                            return (
                              <div
                                key={post.id}
                                className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm"
                              >
                                {/* Graphic — full image, all four edges visible */}
                                <div className="flex items-center justify-center bg-slate-50 p-2">
                                  {post.imageUrl ? (
                                    <div className="flex w-full flex-col items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={openLightbox}
                                        className="block w-full cursor-zoom-in"
                                        aria-label={`Open full preview: ${post.headline}`}
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={post.imageUrl}
                                          alt={post.headline}
                                          className="h-auto w-full max-h-none object-contain"
                                        />
                                      </button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 text-[11px]"
                                        onClick={openLightbox}
                                      >
                                        <Maximize2 className="mr-1 h-3 w-3" />
                                        Full preview
                                      </Button>
                                    </div>
                                  ) : (
                                    <div className="py-16 text-xs text-muted-foreground">
                                      {post.status === "rendering"
                                        ? "Rendering…"
                                        : post.status === "failed"
                                          ? "Failed — use Retry"
                                          : "Waiting for graphic"}
                                    </div>
                                  )}
                                </div>

                                <div className="flex flex-1 flex-col space-y-3 p-4">
                                  <div className="flex flex-wrap gap-1">
                                    <Badge variant="outline">{post.status}</Badge>
                                    {post.graphicStale && (
                                      <Badge className="bg-amber-500">Needs graphic update</Badge>
                                    )}
                                    {post.logoComposited && (
                                      <Badge variant="secondary">
                                        Logo{" "}
                                        {post.logoPlacementResolved ||
                                          post.logoPlacement ||
                                          "—"}{" "}
                                        · {post.logoSize || "medium"}
                                      </Badge>
                                    )}
                                  </div>

                                  <div>
                                    <p className="text-base font-semibold text-slate-900">
                                      {postIndex + 1}. {post.headline}
                                    </p>
                                    <p className="text-xs text-muted-foreground">{post.topic}</p>
                                  </div>

                                  <p className="text-sm text-slate-700">{post.message}</p>
                                  <p className="border-t pt-2 text-xs text-slate-500">
                                    <span className="font-semibold text-slate-700">Caption:</span>{" "}
                                    {post.caption}
                                  </p>
                                  {(post.failureReason || post.error) && (
                                    <p className="text-xs text-red-600">
                                      {post.failureReason || post.error}
                                    </p>
                                  )}

                                  {post.pendingGraphicPreview && (
                                    <div className="rounded border border-sky-200 bg-sky-50 p-2">
                                      <p className="mb-2 text-xs font-semibold text-sky-900">
                                        Graphic preview — accept or reject
                                      </p>
                                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                        <div>
                                          <p className="mb-1 text-[10px] uppercase text-slate-500">
                                            Current
                                          </p>
                                          <div className="flex items-center justify-center rounded bg-slate-100 p-1">
                                            {post.imageUrl && (
                                              // eslint-disable-next-line @next/next/no-img-element
                                              <img
                                                src={post.imageUrl}
                                                alt="Current"
                                                className="h-auto w-full max-h-none object-contain"
                                              />
                                            )}
                                          </div>
                                        </div>
                                        <div>
                                          <p className="mb-1 text-[10px] uppercase text-slate-500">
                                            Proposed
                                          </p>
                                          <div className="flex items-center justify-center rounded bg-slate-100 p-1">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                              src={post.pendingGraphicPreview.imageUrl}
                                              alt="Proposed"
                                              className="h-auto w-full max-h-none object-contain"
                                            />
                                          </div>
                                        </div>
                                      </div>
                                      <div className="mt-2 flex gap-2">
                                        <Button
                                          size="sm"
                                          disabled={busy}
                                          onClick={() =>
                                            void acceptGraphicPreview(campaign, post, true)
                                          }
                                        >
                                          Accept
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          disabled={busy}
                                          onClick={() =>
                                            void acceptGraphicPreview(campaign, post, false)
                                          }
                                        >
                                          Reject
                                        </Button>
                                      </div>
                                    </div>
                                  )}

                                  {post.pendingReplacement && (
                                    <div className="rounded border border-amber-200 bg-amber-50 p-2 text-xs">
                                      <p className="font-semibold text-amber-900">
                                        Proposed replacement (original kept until accept)
                                      </p>
                                      <p className="mt-1 font-medium">
                                        {post.pendingReplacement.headline}
                                      </p>
                                      <p className="text-slate-600">
                                        {post.pendingReplacement.topic}
                                      </p>
                                      <p className="mt-1">{post.pendingReplacement.message}</p>
                                      <div className="mt-2 flex gap-2">
                                        <Button
                                          size="sm"
                                          disabled={busy}
                                          onClick={() => void acceptReplace(campaign, post, true)}
                                        >
                                          Accept replacement
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          disabled={busy}
                                          onClick={() => void acceptReplace(campaign, post, false)}
                                        >
                                          Keep original
                                        </Button>
                                      </div>
                                    </div>
                                  )}

                                  {editable && (
                                    <div className="mt-auto space-y-3 border-t pt-3">
                                      {/* PRIMARY controls — always visible */}
                                      <div className="grid grid-cols-2 gap-2">
                                        <Button
                                          size="sm"
                                          className="h-9 text-xs"
                                          disabled={busy}
                                          onClick={() => {
                                            setReviseOpenId(post.id)
                                            setReviseInstructions("")
                                          }}
                                        >
                                          <Wand2 className="mr-1 h-3.5 w-3.5" />
                                          Revise Graphic
                                        </Button>
                                        <Button
                                          size="sm"
                                          className="h-9 text-xs"
                                          disabled={busy}
                                          onClick={() => {
                                            setMessageEditId(post.id)
                                            setMessageDraft({
                                              headline: post.headline,
                                              message: post.message,
                                              caption: post.caption,
                                            })
                                          }}
                                        >
                                          <MessageSquare className="mr-1 h-3.5 w-3.5" />
                                          Edit Message
                                        </Button>
                                        <Button
                                          size="sm"
                                          className="h-9 text-xs"
                                          disabled={busy}
                                          onClick={() => {
                                            setReplaceOpenId(post.id)
                                            setReplaceMode("suggest")
                                            setReplaceTopic("")
                                            setReplaceInstructions("")
                                          }}
                                        >
                                          <Replace className="mr-1 h-3.5 w-3.5" />
                                          Replace Entire Post
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="destructive"
                                          className="h-9 text-xs"
                                          disabled={busy || campaign.posts.length <= 1}
                                          onClick={() => void deletePost(campaign, post.id)}
                                        >
                                          <Trash2 className="mr-1 h-3.5 w-3.5" />
                                          Delete Post
                                        </Button>
                                      </div>

                                      {messageEditId === post.id && (
                                        <div className="space-y-2 rounded border bg-slate-50 p-2">
                                          <div>
                                            <Label className="text-[11px]">
                                              Headline (on graphic)
                                            </Label>
                                            <Input
                                              value={messageDraft.headline}
                                              onChange={(e) =>
                                                setMessageDraft((d) => ({
                                                  ...d,
                                                  headline: e.target.value,
                                                }))
                                              }
                                              className="h-8 text-sm"
                                            />
                                          </div>
                                          <div>
                                            <Label className="text-[11px]">
                                              Educational text (on graphic)
                                            </Label>
                                            <Textarea
                                              value={messageDraft.message}
                                              onChange={(e) =>
                                                setMessageDraft((d) => ({
                                                  ...d,
                                                  message: e.target.value,
                                                }))
                                              }
                                              rows={2}
                                              className="text-sm"
                                            />
                                          </div>
                                          <div>
                                            <Label className="text-[11px]">
                                              Social caption (no regen if only this changes)
                                            </Label>
                                            <Textarea
                                              value={messageDraft.caption}
                                              onChange={(e) =>
                                                setMessageDraft((d) => ({
                                                  ...d,
                                                  caption: e.target.value,
                                                }))
                                              }
                                              rows={2}
                                              className="text-sm"
                                            />
                                          </div>
                                          <div className="flex gap-2">
                                            <Button
                                              size="sm"
                                              disabled={busy}
                                              onClick={() =>
                                                void saveMessageEdit(campaign, post.id)
                                              }
                                            >
                                              Save
                                            </Button>
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              onClick={() => setMessageEditId(null)}
                                            >
                                              Cancel
                                            </Button>
                                          </div>
                                        </div>
                                      )}

                                      {/* SECONDARY controls — under More */}
                                      <div>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          className="h-8 w-full text-xs"
                                          aria-expanded={moreOpen}
                                          onClick={() => setMoreOpenId(moreOpen ? null : post.id)}
                                        >
                                          <MoreHorizontal className="mr-1 h-3.5 w-3.5" />
                                          More
                                        </Button>
                                        {moreOpen && (
                                          <div className="mt-2 space-y-3 rounded border border-slate-200 bg-slate-50 p-2">
                                            <div className="flex flex-wrap gap-1.5">
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-8 text-xs"
                                                disabled={busy}
                                                onClick={() => void retryPost(campaign, post)}
                                              >
                                                {postBusy ? (
                                                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                                                ) : (
                                                  <RotateCcw className="mr-1 h-3 w-3" />
                                                )}
                                                Regenerate
                                              </Button>
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-8 text-xs"
                                                disabled={busy}
                                                onClick={() => {
                                                  setRewriteOpenId(post.id)
                                                  setRewriteInstructions("")
                                                  setRewriteFields([
                                                    "headline",
                                                    "message",
                                                    "caption",
                                                  ])
                                                }}
                                              >
                                                Rewrite Message
                                              </Button>
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-8 text-xs"
                                                disabled={busy}
                                                onClick={() => {
                                                  setUploadPostTarget({ campaign, post })
                                                  fileInputRef.current?.click()
                                                }}
                                              >
                                                Upload Replacement
                                              </Button>
                                              {post.imageUrl && (
                                                <Button
                                                  asChild
                                                  size="sm"
                                                  variant="outline"
                                                  className="h-8 text-xs"
                                                >
                                                  <a
                                                    href={post.imageUrl}
                                                    download
                                                    target="_blank"
                                                    rel="noreferrer"
                                                  >
                                                    <Download className="mr-1 h-3 w-3" />
                                                    Download
                                                  </a>
                                                </Button>
                                              )}
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-8 text-xs"
                                                disabled={
                                                  busy ||
                                                  campaign.posts.length >= MAX_CAMPAIGN_POSTS
                                                }
                                                onClick={() => void duplicatePost(campaign, post)}
                                              >
                                                <Copy className="mr-1 h-3 w-3" />
                                                Duplicate
                                              </Button>
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-8 px-2 text-xs"
                                                disabled={busy || postIndex === 0}
                                                onClick={() =>
                                                  void movePost(campaign, post.id, "up")
                                                }
                                                title="Move up"
                                              >
                                                <ChevronUp className="mr-1 h-4 w-4" />
                                                Move up
                                              </Button>
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-8 px-2 text-xs"
                                                disabled={
                                                  busy || postIndex >= campaign.posts.length - 1
                                                }
                                                onClick={() =>
                                                  void movePost(campaign, post.id, "down")
                                                }
                                                title="Move down"
                                              >
                                                <ChevronDown className="mr-1 h-4 w-4" />
                                                Move down
                                              </Button>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-2">
                                              <span className="text-[11px] text-slate-500">
                                                Logo placement:
                                              </span>
                                              {(["auto", "bottom-left", "bottom-right"] as const).map(
                                                (p) => (
                                                  <Button
                                                    key={p}
                                                    size="sm"
                                                    variant={
                                                      (post.logoPlacement || "auto") === p
                                                        ? "default"
                                                        : "outline"
                                                    }
                                                    className="h-7 text-[11px]"
                                                    disabled={busy || !post.unbrandedImageUrl}
                                                    title={
                                                      post.unbrandedImageUrl
                                                        ? "Recompose without AI"
                                                        : "Needs unbranded base"
                                                    }
                                                    onClick={() =>
                                                      void setLogo(campaign, post, {
                                                        placement: p,
                                                      })
                                                    }
                                                  >
                                                    {p === "auto"
                                                      ? "Auto"
                                                      : p === "bottom-left"
                                                        ? "Bottom left"
                                                        : "Bottom right"}
                                                  </Button>
                                                )
                                              )}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                              <span className="text-[11px] text-slate-500">
                                                Logo size:
                                              </span>
                                              {(["small", "medium", "large"] as const).map((s) => (
                                                <Button
                                                  key={s}
                                                  size="sm"
                                                  variant={
                                                    (post.logoSize || "medium") === s
                                                      ? "default"
                                                      : "outline"
                                                  }
                                                  className="h-7 text-[11px] capitalize"
                                                  disabled={busy || !post.unbrandedImageUrl}
                                                  onClick={() =>
                                                    void setLogo(campaign, post, { size: s })
                                                  }
                                                >
                                                  {s}
                                                </Button>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>

                        {editable && (
                          <div className="flex justify-center border-t pt-4">
                            <Button
                              disabled={busy || remaining === 0}
                              onClick={() => openAddPosts(campaign)}
                            >
                              <Plus className="mr-2 h-4 w-4" />
                              Add Posts
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>
      )}

      <Dialog
        open={Boolean(saveDialogCampaign)}
        onOpenChange={(open) => {
          if (!open) setSaveDialogCampaign(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save for Later</DialogTitle>
            <DialogDescription>
              Keeps the full campaign editable. Never auto-publishes — set an optional intended
              date as a reminder only.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Label>Intended publish window</Label>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["none", "No date"],
                  ["next_week", "Next week"],
                  ["two_weeks", "In 2 weeks"],
                  ["next_month", "Next month"],
                  ["custom", "Custom"],
                ] as const
              ).map(([id, label]) => (
                <Button
                  key={id}
                  size="sm"
                  variant={savePreset === id ? "default" : "outline"}
                  onClick={() => setSavePreset(id)}
                >
                  {label}
                </Button>
              ))}
            </div>
            {savePreset === "custom" && (
              <Input
                type="date"
                value={saveCustomDate}
                onChange={(e) => setSaveCustomDate(e.target.value)}
              />
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveDialogCampaign(null)}>
              Cancel
            </Button>
            <Button onClick={() => void confirmSaveForLater()}>Save for Later</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Posts dialog */}
      <Dialog
        open={Boolean(addPostsCampaign)}
        onOpenChange={(open) => {
          if (!open) setAddPostsCampaign(null)
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Posts</DialogTitle>
            <DialogDescription>
              {addPostsCampaign
                ? `${addPostsCampaign.posts.length}/${MAX_CAMPAIGN_POSTS} posts · ${Math.max(0, MAX_CAMPAIGN_POSTS - addPostsCampaign.posts.length)} remaining`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label className="mb-2 block text-sm">How many additional posts?</Label>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Button
                    key={n}
                    size="sm"
                    variant={addCount === n && !addCustomCount ? "default" : "outline"}
                    onClick={() => {
                      setAddCount(n)
                      setAddCustomCount("")
                    }}
                  >
                    {n}
                  </Button>
                ))}
                <Input
                  className="h-8 w-24 text-sm"
                  placeholder="Custom"
                  value={addCustomCount}
                  onChange={(e) => setAddCustomCount(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label className="mb-2 block text-sm">What are you looking for?</Label>
              <div className="space-y-1.5">
                {ADD_INTENT_OPTIONS.map((opt) => (
                  <label
                    key={opt.id}
                    className="flex cursor-pointer items-start gap-2 rounded border border-transparent px-1 py-1 text-sm hover:bg-slate-50"
                  >
                    <input
                      type="radio"
                      className="mt-1"
                      checked={addIntent === opt.id}
                      onChange={() => setAddIntent(opt.id)}
                    />
                    {opt.label}
                  </label>
                ))}
              </div>
            </div>
            {addIntent === "topics" && (
              <div>
                <Label className="text-sm">Specific topics (one per line)</Label>
                <Textarea
                  value={addTopics}
                  onChange={(e) => setAddTopics(e.target.value)}
                  rows={3}
                  placeholder="Don't Drink and Drive&#10;Lock your vehicle"
                />
              </div>
            )}
            <div>
              <Label className="text-sm">Natural-language instructions</Label>
              <Textarea
                value={addInstructions}
                onChange={(e) => setAddInstructions(e.target.value)}
                rows={3}
                placeholder="e.g. Add three more posts about preventing impaired driving."
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={addSkipReview}
                onChange={(e) => setAddSkipReview(e.target.checked)}
              />
              Skip review — generate posts immediately
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddPostsCampaign(null)}>
              Cancel
            </Button>
            <Button disabled={addProposing} onClick={() => void submitAddPosts()}>
              {addProposing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {addSkipReview ? "Add posts" : "Propose posts"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revise graphic dialog */}
      <Dialog
        open={Boolean(reviseOpenId)}
        onOpenChange={(open) => {
          if (!open) setReviseOpenId(null)
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Revise Graphic</DialogTitle>
            <DialogDescription>What would you like to change about this graphic?</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-1.5 py-2">
            {GRAPHIC_REVISE_OPTIONS.map((opt) => (
              <Button
                key={opt}
                size="sm"
                variant={reviseInstructions === opt ? "default" : "outline"}
                className="h-8 text-xs"
                onClick={() => setReviseInstructions(opt)}
              >
                {opt}
              </Button>
            ))}
          </div>
          <Textarea
            value={reviseInstructions}
            onChange={(e) => setReviseInstructions(e.target.value)}
            placeholder="Custom instructions…"
            rows={3}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setReviseOpenId(null)}>
              Cancel
            </Button>
            <Button
              disabled={!reviseInstructions.trim() || !batch}
              onClick={() => {
                const camp = batch?.campaigns.find((c) =>
                  c.posts.some((p) => p.id === reviseOpenId)
                )
                const post = camp?.posts.find((p) => p.id === reviseOpenId)
                if (camp && post) void retryPost(camp, post, reviseInstructions.trim())
              }}
            >
              Apply revision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rewrite message dialog */}
      <Dialog
        open={Boolean(rewriteOpenId)}
        onOpenChange={(open) => {
          if (!open) setRewriteOpenId(null)
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Rewrite Message</DialogTitle>
            <DialogDescription>What would you like to change about this message?</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <p className="text-xs font-semibold text-slate-600">Fields to rewrite</p>
            <div className="flex flex-wrap gap-3 text-sm">
              {(
                [
                  ["headline", "Headline (on graphic)"],
                  ["message", "Educational text (on graphic)"],
                  ["caption", "Social caption only"],
                ] as const
              ).map(([id, label]) => (
                <label key={id} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={rewriteFields.includes(id)}
                    onChange={(e) => {
                      setRewriteFields((prev) =>
                        e.target.checked
                          ? [...prev, id]
                          : prev.filter((f) => f !== id)
                      )
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MESSAGE_REWRITE_OPTIONS.map((opt) => (
                <Button
                  key={opt}
                  size="sm"
                  variant={rewriteInstructions === opt ? "default" : "outline"}
                  className="h-8 text-xs"
                  onClick={() => setRewriteInstructions(opt)}
                >
                  {opt}
                </Button>
              ))}
            </div>
            <Textarea
              value={rewriteInstructions}
              onChange={(e) => setRewriteInstructions(e.target.value)}
              placeholder="Custom instructions…"
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRewriteOpenId(null)}>
              Cancel
            </Button>
            <Button
              disabled={!rewriteFields.length || !batch}
              onClick={() => {
                const camp = batch?.campaigns.find((c) =>
                  c.posts.some((p) => p.id === rewriteOpenId)
                )
                if (camp && rewriteOpenId) void runRewrite(camp, rewriteOpenId)
              }}
            >
              Rewrite
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Replace post dialog */}
      <Dialog
        open={Boolean(replaceOpenId)}
        onOpenChange={(open) => {
          if (!open) setReplaceOpenId(null)
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Replace Post</DialogTitle>
            <DialogDescription>What would you like instead?</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            {REPLACE_OPTIONS.map((opt) => (
              <label
                key={opt.id}
                className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-sm hover:bg-slate-50"
              >
                <input
                  type="radio"
                  className="mt-1"
                  checked={replaceMode === opt.id}
                  onChange={() => setReplaceMode(opt.id)}
                />
                {opt.label}
              </label>
            ))}
            {replaceMode === "topic" && (
              <Input
                value={replaceTopic}
                onChange={(e) => setReplaceTopic(e.target.value)}
                placeholder="e.g. Don't Drink and Drive"
              />
            )}
            <Textarea
              value={replaceInstructions}
              onChange={(e) => setReplaceInstructions(e.target.value)}
              placeholder='e.g. "I don&apos;t want this carbon monoxide safety post. Replace it with a Don&apos;t Drink and Drive post."'
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReplaceOpenId(null)}>
              Cancel
            </Button>
            <Button
              disabled={!batch}
              onClick={() => {
                const camp = batch?.campaigns.find((c) =>
                  c.posts.some((p) => p.id === replaceOpenId)
                )
                const post = camp?.posts.find((p) => p.id === replaceOpenId)
                if (camp && post) void proposeReplace(camp, post)
              }}
            >
              Propose replacement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Graphic lightbox */}
      <Dialog
        open={Boolean(lightbox)}
        onOpenChange={(open) => {
          if (!open) setLightbox(null)
        }}
      >
        <DialogContent className="max-h-[95vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{lightbox?.headline || "Graphic preview"}</DialogTitle>
            <DialogDescription>Full graphic preview</DialogDescription>
          </DialogHeader>
          {lightbox?.src && (
            <div className="flex items-center justify-center rounded bg-slate-50 p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightbox.src}
                alt={lightbox.headline}
                className="h-auto max-h-[75vh] w-full object-contain"
              />
            </div>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {lightbox?.src && (
                <Button asChild variant="outline">
                  <a href={lightbox.src} download target="_blank" rel="noreferrer">
                    <Download className="mr-2 h-4 w-4" />
                    Download
                  </a>
                </Button>
              )}
              {lightbox?.editable && (
                <Button
                  onClick={() => {
                    setReviseOpenId(lightbox.postId)
                    setReviseInstructions("")
                    setLightbox(null)
                  }}
                >
                  <Wand2 className="mr-2 h-4 w-4" />
                  Revise Graphic
                </Button>
              )}
            </div>
            <Button variant="outline" onClick={() => setLightbox(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
