"use client"

import { useCallback, useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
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
  EyeOff,
} from "lucide-react"
import type {
  CampaignLogoPlacement,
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

export function WeeklyCampaignsClient() {
  const [batch, setBatch] = useState<WeeklyCampaignBatch | null>(null)
  const [loading, setLoading] = useState(true)
  const [planning, setPlanning] = useState(false)
  const [renderingId, setRenderingId] = useState<string | null>(null)
  const [decidingId, setDecidingId] = useState<string | null>(null)
  const [expandingId, setExpandingId] = useState<string | null>(null)
  const [busyPostId, setBusyPostId] = useState<string | null>(null)
  const [nlBusyId, setNlBusyId] = useState<string | null>(null)
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({})
  const [nlDraft, setNlDraft] = useState<Record<string, string>>({})
  const [revisionDraft, setRevisionDraft] = useState<Record<string, string>>({})
  const [previewCampaignId, setPreviewCampaignId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const syncNotesDraft = useCallback((next: WeeklyCampaignBatch | null) => {
    if (!next) {
      setNotesDraft({})
      return
    }
    setNotesDraft((prev) => {
      const merged: Record<string, string> = { ...prev }
      for (const c of next.campaigns) {
        if (merged[c.id] === undefined) {
          merged[c.id] = c.editorNotes ?? ""
        }
      }
      return merged
    })
  }, [])

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns", { credentials: "same-origin" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not load campaigns")
      const latest = (data.latest as WeeklyCampaignBatch | null) || null
      setBatch(latest)
      syncNotesDraft(latest)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load campaigns")
    } finally {
      setLoading(false)
    }
  }, [syncNotesDraft])

  useEffect(() => {
    void load()
  }, [load])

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
      setNotesDraft(
        Object.fromEntries(next.campaigns.map((c) => [c.id, c.editorNotes ?? ""]))
      )
      setNotice(
        "Campaign options ready (copy + creative brief only). Select one campaign, then generate its graphics."
      )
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
      setNotice(`Selected “${campaign.title}”. Generate graphics for this campaign when ready.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not select campaign")
    }
  }

  const expandFromNotes = async (campaign: WeeklyCampaign) => {
    if (!batch) return
    const notes = (notesDraft[campaign.id] ?? campaign.editorNotes ?? "").trim()
    if (!notes) {
      setError(
        "Add notes first — e.g. extra posts about carbon monoxide, porch pirates, and ice on sidewalks."
      )
      return
    }
    setExpandingId(campaign.id)
    setError(null)
    setNotice(`Adding posts from your notes for “${campaign.title}”…`)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/expand", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          editorNotes: notes,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not add posts from notes")
      const next = data.batch as WeeklyCampaignBatch
      setBatch(next)
      setNotesDraft((prev) => ({
        ...prev,
        [campaign.id]:
          next.campaigns.find((c) => c.id === campaign.id)?.editorNotes ?? notes,
      }))
      setNotice(`Extra posts added to “${campaign.title}”. Generate graphics when ready.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add posts from notes")
    } finally {
      setExpandingId(null)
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

  const replacePost = async (campaign: WeeklyCampaign, post: WeeklyCampaignPost) => {
    if (!batch) return
    setBusyPostId(post.id)
    setError(null)
    setNotice(`Replacing “${post.headline}”…`)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/replace-post", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          postId: post.id,
          instructions: revisionDraft[post.id] || undefined,
          keepTopic: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not replace post")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(`Replaced “${post.headline}”. Generate a new graphic when ready.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not replace post")
    } finally {
      setBusyPostId(null)
    }
  }

  const retryPost = async (campaign: WeeklyCampaign, post: WeeklyCampaignPost) => {
    if (!batch) return
    setBusyPostId(post.id)
    setError(null)
    setNotice(`Retrying graphic for “${post.headline}”…`)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/retry", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          postId: post.id,
          revisionInstructions: revisionDraft[post.id] || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Retry failed")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(`Graphic ready for “${post.headline}”.`)
      setRevisionDraft((prev) => ({ ...prev, [post.id]: "" }))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Retry failed")
      await load()
    } finally {
      setBusyPostId(null)
    }
  }

  const setLogoPlacement = async (
    campaign: WeeklyCampaign,
    post: WeeklyCampaignPost,
    placement: CampaignLogoPlacement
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
          placement,
          recompose: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not move logo")
      setBatch(data.batch as WeeklyCampaignBatch)
      setNotice(`Logo moved to ${placement} (no AI regen).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not move logo")
    } finally {
      setBusyPostId(null)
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
      setNotice(`Duplicated “${post.headline}” (graphic cleared — regenerate when ready).`)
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

  const buildGraphics = async (campaign: WeeklyCampaign) => {
    if (!batch) return
    // Select first, then generate only this campaign's pending posts
    await selectCampaign(campaign)
    setRenderingId(campaign.id)
    setError(null)
    setNotice(`Generating SaferU graphics for “${campaign.title}” only…`)
    try {
      let remaining = campaign.posts.filter(
        (p) => p.status === "planned" || p.status === "failed"
      ).length
      // If all ready and user clicked rebuild, re-queue failed/stale only; otherwise rebuild all planned/failed
      if (remaining === 0) {
        // Force rebuild of all by retrying each ready post? Prefer only pending — show notice
        setNotice(
          `All graphics already ready for “${campaign.title}”. Use Retry on individual posts to regenerate.`
        )
        return
      }
      let current = batch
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
        remaining = Number(data.remaining ?? 0)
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

  const decide = async (campaign: WeeklyCampaign, decision: "approve" | "reject") => {
    if (!batch) return
    setDecidingId(campaign.id)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch("/api/admin/weekly-campaigns/decide", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: batch.id,
          campaignId: campaign.id,
          decision,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not save decision")
      setBatch(data.batch)
      if (decision === "approve" && data.articlePath) {
        setNotice(`Published to What's New.`)
      } else {
        setNotice("Campaign rejected.")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save decision")
    } finally {
      setDecidingId(null)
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Weekly Safety Campaigns</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Plan 2–3 timely SaferU campaign options (no graphics yet). Select one, generate
            branded graphics, then YES to publish into What&apos;s New.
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
            Plan this week&apos;s options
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

      {!batch ? (
        <Card>
          <CardHeader>
            <CardTitle>No campaigns yet</CardTitle>
            <CardDescription>
              Click “Plan this week&apos;s options” to draft 2–3 campaign choices. Graphics are
              generated only after you select a campaign.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-semibold text-gray-900">{batch.weekLabel}</span>
            <Badge variant="secondary">{batch.status}</Badge>
            <span>Created {new Date(batch.createdAt).toLocaleString()}</span>
            {batch.selectedCampaignId && (
              <Badge variant="outline">
                Selected:{" "}
                {batch.campaigns.find((c) => c.id === batch.selectedCampaignId)?.title ||
                  batch.selectedCampaignId}
              </Badge>
            )}
          </div>

          <div className="grid gap-5">
            {batch.campaigns.map((campaign) => {
              const readyCount = campaign.posts.filter((p) => p.status === "ready").length
              const pendingCount = campaign.posts.filter(
                (p) => p.status === "planned" || p.status === "failed"
              ).length
              const total = campaign.posts.length
              const canApprove = campaign.status === "ready"
              const selected = batch.selectedCampaignId === campaign.id
              const busy =
                renderingId === campaign.id ||
                decidingId === campaign.id ||
                expandingId === campaign.id ||
                nlBusyId === campaign.id ||
                busyPostId !== null
              const brief = campaign.creativeBrief

              return (
                <Card
                  key={campaign.id}
                  className={`overflow-hidden ${selected ? "ring-2 ring-emerald-500" : ""}`}
                >
                  <CardHeader className="space-y-3 border-b bg-slate-50/80">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="text-xl">{campaign.title}</CardTitle>
                          <Badge>{THEME_LABEL[campaign.theme] || campaign.theme}</Badge>
                          <Badge variant="outline">{campaign.status}</Badge>
                          {selected && <Badge className="bg-emerald-600">Selected</Badge>}
                        </div>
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
                      <div className="flex flex-wrap gap-2">
                        {campaign.status !== "approved" &&
                          campaign.status !== "rejected" && (
                            <>
                              <Button
                                variant={selected ? "secondary" : "outline"}
                                disabled={busy}
                                onClick={() => void selectCampaign(campaign)}
                              >
                                {selected ? "Selected" : "Select campaign"}
                              </Button>
                              <Button
                                variant="outline"
                                disabled={busy || pendingCount === 0}
                                onClick={() => void buildGraphics(campaign)}
                              >
                                {renderingId === campaign.id ? (
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                  <Sparkles className="mr-2 h-4 w-4" />
                                )}
                                Generate graphics ({readyCount}/{total})
                              </Button>
                              <Button
                                disabled={!canApprove || busy}
                                className="bg-emerald-600 hover:bg-emerald-700"
                                onClick={() => void decide(campaign, "approve")}
                              >
                                {decidingId === campaign.id ? (
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                  <Check className="mr-2 h-4 w-4" />
                                )}
                                YES — publish
                              </Button>
                              <Button
                                variant="destructive"
                                disabled={busy}
                                onClick={() => void decide(campaign, "reject")}
                              >
                                <X className="mr-2 h-4 w-4" />
                                NO
                              </Button>
                            </>
                          )}
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            setPreviewCampaignId((prev) =>
                              prev === campaign.id ? null : campaign.id
                            )
                          }
                        >
                          {previewCampaignId === campaign.id ? (
                            <EyeOff className="mr-2 h-4 w-4" />
                          ) : (
                            <Eye className="mr-2 h-4 w-4" />
                          )}
                          {previewCampaignId === campaign.id
                            ? "Hide preview"
                            : "Preview article"}
                        </Button>
                        {campaign.publishedArticleId && (
                          <Button asChild variant="secondary">
                            <Link
                              href={`/whats-new/${campaign.publishedArticleId}`}
                              target="_blank"
                            >
                              View article <ExternalLink className="ml-2 h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4 p-4">
                    {previewCampaignId === campaign.id && (
                      <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-4">
                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-sky-800">
                          What&apos;s New article preview (draft)
                        </p>
                        <h2 className="text-lg font-bold text-slate-900">{campaign.title}</h2>
                        <p className="mt-1 text-sm text-slate-600">
                          {campaign.summary} {campaign.whyThisWeek}
                        </p>
                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                          {campaign.posts.map((post) => (
                            <div
                              key={`preview-${post.id}`}
                              className="overflow-hidden rounded-lg border border-slate-200 bg-white"
                            >
                              <div className="relative aspect-video bg-slate-100">
                                {post.imageUrl ? (
                                  <Image
                                    src={post.imageUrl}
                                    alt={post.headline}
                                    fill
                                    className="object-cover"
                                    unoptimized
                                  />
                                ) : (
                                  <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
                                    No graphic yet
                                  </div>
                                )}
                              </div>
                              <div className="space-y-1 p-2.5">
                                <p className="text-sm font-semibold text-slate-900">
                                  {post.headline}
                                </p>
                                <p className="text-[11px] leading-relaxed text-slate-600">
                                  {post.caption || post.message}
                                </p>
                                {post.logoComposited ? (
                                  <p className="text-[10px] text-emerald-700">
                                    Branded · {post.logoPlacement || "bottom-right"}
                                  </p>
                                ) : post.imageUrl ? (
                                  <p className="text-[10px] text-amber-700">
                                    Legacy / unbranded flag missing
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {campaign.status !== "approved" && campaign.status !== "rejected" && (
                      <>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                          <label
                            htmlFor={`campaign-notes-${campaign.id}`}
                            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                          >
                            Add posts (notes)
                          </label>
                          <Textarea
                            id={`campaign-notes-${campaign.id}`}
                            value={notesDraft[campaign.id] ?? campaign.editorNotes ?? ""}
                            onChange={(e) =>
                              setNotesDraft((prev) => ({
                                ...prev,
                                [campaign.id]: e.target.value,
                              }))
                            }
                            placeholder="e.g. Also add posts about carbon monoxide detectors, porch package theft, and icy sidewalks."
                            rows={2}
                            className="bg-white text-sm"
                            disabled={busy}
                          />
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[11px] text-muted-foreground">
                              Extra posts are added on top — existing posts stay.
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {(campaign.deletedPostsDraft?.length || 0) > 0 && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busy}
                                  onClick={() => void undoDelete(campaign)}
                                >
                                  <Undo2 className="mr-2 h-4 w-4" />
                                  Undo delete
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={
                                  busy ||
                                  !(notesDraft[campaign.id] ?? campaign.editorNotes ?? "").trim()
                                }
                                onClick={() => void expandFromNotes(campaign)}
                              >
                                {expandingId === campaign.id ? (
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                  <Plus className="mr-2 h-4 w-4" />
                                )}
                                Add posts from notes
                              </Button>
                            </div>
                          </div>
                        </div>

                        <div className="rounded-lg border border-slate-200 bg-white p-3">
                          <label
                            htmlFor={`campaign-nl-${campaign.id}`}
                            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                          >
                            Natural-language edit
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
                            placeholder='e.g. "Make headlines shorter" or "Move logos to bottom-left" or "Delete the porch pirate post"'
                            rows={2}
                            className="text-sm"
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
                      </>
                    )}

                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                      {campaign.posts.map((post, postIndex) => {
                        const postBusy = busyPostId === post.id
                        const decided =
                          campaign.status === "approved" || campaign.status === "rejected"
                        return (
                          <div
                            key={post.id}
                            className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                          >
                            <div className="relative aspect-video bg-slate-100">
                              {post.imageUrl ? (
                                <Image
                                  src={post.imageUrl}
                                  alt={post.headline}
                                  fill
                                  className="object-cover"
                                  unoptimized
                                />
                              ) : (
                                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                                  {post.status === "rendering"
                                    ? "Rendering…"
                                    : post.status === "failed"
                                      ? "Failed — use Retry"
                                      : "Waiting for graphic"}
                                </div>
                              )}
                              {!decided && campaign.posts.length > 1 && (
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="destructive"
                                  className="absolute right-2 top-2 h-8 w-8 shadow-md"
                                  disabled={busy}
                                  title="Delete this post"
                                  onClick={() => void deletePost(campaign, post.id)}
                                >
                                  {postBusy ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-4 w-4" />
                                  )}
                                </Button>
                              )}
                            </div>
                            <div className="space-y-2 p-3">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-sm font-semibold text-slate-900">
                                  {post.headline}
                                </p>
                                <Badge variant="outline" className="shrink-0 text-[10px]">
                                  {post.status}
                                  {post.graphicStale ? " · stale" : ""}
                                </Badge>
                              </div>
                              <p className="text-xs leading-relaxed text-slate-600">
                                {post.message}
                              </p>
                              <p className="border-t pt-2 text-[11px] leading-relaxed text-slate-500">
                                <span className="font-semibold text-slate-700">Caption:</span>{" "}
                                {post.caption}
                              </p>
                              {(post.failureReason || post.error) && (
                                <p className="text-[11px] text-red-600">
                                  {post.failureReason || post.error}
                                </p>
                              )}
                              {post.logoComposited && (
                                <p className="text-[10px] text-emerald-700">
                                  SaferU logo · {post.logoPlacement || "bottom-right"}
                                </p>
                              )}

                              {!decided && (
                                <div className="space-y-2 border-t pt-2">
                                  <Input
                                    value={revisionDraft[post.id] ?? ""}
                                    onChange={(e) =>
                                      setRevisionDraft((prev) => ({
                                        ...prev,
                                        [post.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Revision note (optional)"
                                    className="h-8 text-xs"
                                    disabled={busy}
                                  />
                                  <div className="flex flex-wrap gap-1.5">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 text-[11px]"
                                      disabled={busy}
                                      onClick={() => void retryPost(campaign, post)}
                                    >
                                      {postBusy ? (
                                        <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                                      ) : (
                                        <RotateCcw className="mr-1 h-3 w-3" />
                                      )}
                                      {post.status === "failed" ? "Retry" : "Regenerate"}
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 text-[11px]"
                                      disabled={busy}
                                      onClick={() => void replacePost(campaign, post)}
                                    >
                                      <Replace className="mr-1 h-3 w-3" />
                                      Replace
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 text-[11px]"
                                      disabled={busy || campaign.posts.length >= MAX_CAMPAIGN_POSTS}
                                      onClick={() => void duplicatePost(campaign, post)}
                                      title="Duplicate post (clears graphic)"
                                    >
                                      <Copy className="mr-1 h-3 w-3" />
                                      Dup
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-1.5 text-[11px]"
                                      disabled={busy || postIndex === 0}
                                      onClick={() => void movePost(campaign, post.id, "up")}
                                      title="Move up"
                                    >
                                      <ChevronUp className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-1.5 text-[11px]"
                                      disabled={busy || postIndex >= campaign.posts.length - 1}
                                      onClick={() => void movePost(campaign, post.id, "down")}
                                      title="Move down"
                                    >
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 text-[11px]"
                                      disabled={busy || !post.unbrandedImageUrl}
                                      title={
                                        post.unbrandedImageUrl
                                          ? "Move logo without regenerating"
                                          : "Generate a graphic first"
                                      }
                                      onClick={() =>
                                        void setLogoPlacement(
                                          campaign,
                                          post,
                                          (post.logoPlacement || "bottom-right") ===
                                            "bottom-right"
                                            ? "bottom-left"
                                            : "bottom-right"
                                        )
                                      }
                                    >
                                      Logo{" "}
                                      {(post.logoPlacement || "bottom-right") === "bottom-right"
                                        ? "→ L"
                                        : "→ R"}
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
