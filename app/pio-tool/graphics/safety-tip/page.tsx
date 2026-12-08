"use client"

import { useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { ArrowLeft, Bookmark, BookmarkCheck, Copy, Download, Expand, Loader2, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { PostMediaLightbox } from "@/components/post-media-lightbox"
import { useAgency } from "@/lib/agency-context"
import { AGENCY_LOGO_SCALE_DEFAULT } from "@/lib/agency-logo-size"
import { AgencyLogoScaleControl } from "@/components/pio/agency-logo-scale-control"
import { GraphicStudioSelect } from "@/components/pio/graphic-studio-select"
import {
  SAFETY_GRAPHIC_STYLES,
  type SafetyGraphicStyle,
} from "@/lib/pio-graphic-studio-types"
import {
  CAPTION_ADJUST_LABELS,
  CAPTION_ADJUST_MODES,
  type CaptionAdjustMode,
} from "@/lib/graphic-studio/caption-adjust"
import { compressGraphicDataUrlForUpload } from "@/lib/graphic-studio/compress-for-upload"
import {
  GRAPHIC_GENERATE_EXPECTED_MS,
  GRAPHIC_REVISE_EXPECTED_MS,
  useEstimatedProgress,
} from "@/lib/graphic-studio/use-estimated-progress"
import { SAVED_GRAPHICS_PATH } from "@/lib/press-center-features"
import { GraphicStudioFeedback } from "@/components/pio/graphic-studio-feedback"
import { PIOPaywall } from "@/components/pio-paywall"
import { useTokenPackPurchase } from "@/components/pio/token-pack-provider"

type PreparedMessage = {
  headline: string
  message: string
  messageFormat: string
  visualConcept: string
  importantVisualDetails: string[]
  sourceRecords: Array<{ organization: string; url: string; claim_supported: string }>
  /** Phase 3 AI creative strategist output when enabled — opaque to UI. */
  creativeStrategy?: Record<string, unknown> | null
  researchConfidence?: string | null
}

const COPY_ADJUSTMENTS = [
  {
    id: "longer",
    label: "Longer",
    instruction:
      "Make the headline and on-graphic message longer. Keep the same safety fact and add a little more of the explanation.",
  },
  {
    id: "shorter",
    label: "Shorter",
    instruction: "Make the headline and on-graphic message shorter. Keep the same safety fact.",
  },
  {
    id: "warmer",
    label: "Warmer",
    instruction: "Make the headline and on-graphic message warmer. Keep the same safety fact.",
  },
  {
    id: "clearer",
    label: "Clearer",
    instruction:
      "Make the headline and on-graphic message clearer, like a practical safety tip. Keep the same safety fact.",
  },
] as const

export default function SafetyTipGraphicPage() {
  const { settings, updateSettings, persistSettings } = useAgency()
  const { handleTokenError } = useTokenPackPurchase()
  const [topic, setTopic] = useState("")
  const [style, setStyle] = useState<SafetyGraphicStyle>("Let SaferU Decide")
  const [visualNotes, setVisualNotes] = useState("")
  const [headline, setHeadline] = useState("")
  const [message, setMessage] = useState("")
  const [prepared, setPrepared] = useState<PreparedMessage | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [graphicId, setGraphicId] = useState<string | null>(null)
  const [caption, setCaption] = useState("")
  const [editRequest, setEditRequest] = useState("")
  const [messageChange, setMessageChange] = useState("")
  const [appliedChange, setAppliedChange] = useState("")
  const [applyingChange, setApplyingChange] = useState<string | null>(null)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [revising, setRevising] = useState(false)
  const [adjustingCaption, setAdjustingCaption] = useState<CaptionAdjustMode | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [feedbackKey, setFeedbackKey] = useState(0)
  const [logoWarning, setLogoWarning] = useState<string | null>(null)
  const [reviewWarning, setReviewWarning] = useState<string | null>(null)

  const imageProgress = useEstimatedProgress(
    generating || revising,
    revising ? GRAPHIC_REVISE_EXPECTED_MS : GRAPHIC_GENERATE_EXPECTED_MS
  )

  const agencyPayload = {
    agencyName: settings.agencyName,
    logoScale: settings.logoScale ?? AGENCY_LOGO_SCALE_DEFAULT,
    agencyLogoUrl: (() => {
      const url = settings.logoUrl?.trim() || ""
      if (!url) return null
      if (url.startsWith("/") || url.startsWith("data:")) return url
      // Blob logos from Agency Settings — server also resolves from stored settings.
      if (url.startsWith("https://") && url.includes(".public.blob.vercel-storage.com")) {
        return url
      }
      return null
    })(),
  }

  const prepareMessage = async () => {
    const need = topic.trim()
    if (need.length < 8) {
      setError("Tell us what you want residents to know — you do not need a finished headline.")
      return
    }
    setPreparing(true)
    setError(null)
    setPrepared(null)
    setPreview(null)
    setGraphicId(null)
    setCaption("")
    setEditRequest("")
    setMessageChange("")
    setAppliedChange("")
    setSaved(false)
    setSaveMessage(null)
    setLogoWarning(null)
    setReviewWarning(null)
    try {
      const res = await fetch("/api/pio/graphic-studio/prepare-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: need,
          style,
          visualNotes,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (handleTokenError(res.status, data)) return
        setError(String(data.error || "Could not prepare this message."))
        return
      }
      const next: PreparedMessage = {
        headline: String(data.headline || ""),
        message: String(data.message || ""),
        messageFormat: String(data.messageFormat || "paragraph"),
        visualConcept: String(data.visualConcept || ""),
        importantVisualDetails: Array.isArray(data.importantVisualDetails)
          ? data.importantVisualDetails.map(String)
          : [],
        sourceRecords: Array.isArray(data.sourceRecords) ? data.sourceRecords : [],
        creativeStrategy:
          data.creativeStrategy && typeof data.creativeStrategy === "object"
            ? (data.creativeStrategy as Record<string, unknown>)
            : null,
        researchConfidence:
          typeof data.researchConfidence === "string" ? data.researchConfidence : null,
      }
      setHeadline(next.headline)
      setMessage(next.message)
      setPrepared(next)
    } catch {
      setError("Something went wrong preparing the message. Please try again.")
    } finally {
      setPreparing(false)
    }
  }

  const applyMessageChange = async (presetId?: string) => {
    const preset = COPY_ADJUSTMENTS.find((item) => item.id === presetId)
    const notes = messageChange.trim()
    const request = [preset?.instruction, notes].filter(Boolean).join("\n")
    if (request.length < 4 || !headline.trim() || !message.trim()) {
      setError("Choose Longer, Shorter, Warmer, or Clearer, or enter more information.")
      return
    }
    setApplyingChange(preset?.id ?? "notes")
    setError(null)
    try {
      const res = await fetch("/api/pio/graphic-studio/adjust-copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ headline, message, editRequest: request }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (handleTokenError(res.status, data)) return
        setError(String(data.error || "Could not update the message."))
        return
      }
      if (typeof data.headline === "string" && data.headline.trim()) setHeadline(data.headline)
      if (typeof data.message === "string" && data.message.trim()) setMessage(data.message)
      setAppliedChange(notes)
    } catch {
      setError("Something went wrong updating the message. Please try again.")
    } finally {
      setApplyingChange(null)
    }
  }

  const generateGraphic = async () => {
    if (!headline.trim() || !message.trim() || !prepared?.visualConcept) {
      setError("Prepare and review the message before generating the graphic.")
      return
    }
    setGenerating(true)
    setError(null)
    try {
      let nextHeadline = headline
      let nextMessage = message
      const change = messageChange.trim()
      if (change.length >= 4 && change !== appliedChange) {
        const adjusted = await fetch("/api/pio/graphic-studio/adjust-copy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ headline, message, editRequest: change }),
        })
        const adjustedData = await adjusted.json()
        if (!adjusted.ok) {
          if (handleTokenError(adjusted.status, adjustedData)) return
          setError(String(adjustedData.error || "Could not update the message."))
          return
        }
        if (typeof adjustedData.headline === "string" && adjustedData.headline.trim()) {
          nextHeadline = adjustedData.headline
          setHeadline(adjustedData.headline)
        }
        if (typeof adjustedData.message === "string" && adjustedData.message.trim()) {
          nextMessage = adjustedData.message
          setMessage(adjustedData.message)
        }
        setAppliedChange(change)
      }
      const res = await fetch("/api/pio/graphic-studio/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic,
          style,
          headline: nextHeadline,
          message: nextMessage,
          messageFormat: prepared.messageFormat,
          visualConcept: prepared.visualConcept,
          importantVisualDetails: prepared.importantVisualDetails,
          visualNotes: [visualNotes, messageChange]
            .map((note) => note.trim())
            .filter(Boolean)
            .join("\n"),
          sourceRecords: prepared.sourceRecords,
          creativeStrategy: prepared.creativeStrategy || null,
          ...agencyPayload,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (handleTokenError(res.status, data)) return
        setError(String(data.error || "Could not generate graphic."))
        return
      }
      setGraphicId(typeof data.graphicId === "string" ? data.graphicId : null)
      setLogoWarning(typeof data.logoWarning === "string" && data.logoWarning ? data.logoWarning : null)
      const generateReviewWarning =
        typeof data.reviewWarning === "string" && data.reviewWarning ? data.reviewWarning : null
      setReviewWarning(generateReviewWarning)
      if (typeof data.imageDataUrl === "string") {
        setPreview(data.imageDataUrl)
        setSaved(false)
        setSaveMessage(null)
        setFeedbackKey((k) => k + 1)
      } else {
        setError("Could not generate graphic. Please try again.")
        return
      }
      if (typeof data.caption === "string" && data.caption.trim()) {
        setCaption(data.caption.trim())
      } else if (data.charged !== false) {
        // Uncharged review-required graphics skip the (billable) auto caption.
        await refreshCaption()
      }
    } catch {
      setError("Something went wrong generating the graphic. Please try again.")
    } finally {
      setGenerating(false)
    }
  }

  const refreshCaption = async () => {
    try {
      const res = await fetch("/api/pio/graphic-studio/caption", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          topic,
          headline,
          message,
          agencyName: settings.agencyName,
        }),
      })
      const data = await res.json()
      if (res.ok && typeof data.caption === "string") {
        setCaption(data.caption)
      } else if (!res.ok) {
        handleTokenError(res.status, data)
      }
    } catch {
      // Caption is secondary — graphic can still succeed without it.
    }
  }

  const adjustCaption = async (mode: CaptionAdjustMode) => {
    if (!caption.trim()) {
      setError("Generate the graphic first so we can craft a social caption.")
      return
    }
    setAdjustingCaption(mode)
    setError(null)
    try {
      const res = await fetch("/api/pio/graphic-studio/caption", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "adjust",
          mode,
          caption,
          headline,
          message,
          agencyName: settings.agencyName,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (handleTokenError(res.status, data)) return
        setError(String((data as { error?: string }).error || "Could not adjust caption."))
        return
      }
      if (typeof (data as { caption?: string }).caption === "string") {
        setCaption((data as { caption: string }).caption)
      }
    } catch {
      setError("Could not adjust the caption. Please try again.")
    } finally {
      setAdjustingCaption(null)
    }
  }

  const reviseGraphic = async () => {
    if (!preview) {
      setError("Generate a graphic before requesting an edit.")
      return
    }
    const notes = editRequest.trim()
    if (notes.length < 4) {
      setError("Describe the specific change you want (example: make the pan larger).")
      return
    }
    setRevising(true)
    setError(null)
    try {
      // Prefer full-res PNG when under body limit — avoid lossy JPEG for revisions.
      const compressed = await compressGraphicDataUrlForUpload(preview, {
        maxWidth: 2048,
        quality: 0.92,
        preferPngMaxChars: 3_500_000,
      })
      const res = await fetch("/api/pio/graphic-studio/revise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageDataUrl: compressed,
          editRequest: notes,
          headline,
          message,
          graphicId,
          ...agencyPayload,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 413) {
        setError("That graphic file is too large to edit in one request. Please try again.")
        return
      }
      if (!res.ok) {
        if (handleTokenError(res.status, data)) return
        setError(String((data as { error?: string }).error || "Could not revise graphic."))
        return
      }
      if (typeof (data as { imageDataUrl?: string }).imageDataUrl === "string") {
        setPreview((data as { imageDataUrl: string }).imageDataUrl)
        const nextHeadline = (data as { headline?: unknown }).headline
        const nextMessage = (data as { message?: unknown }).message
        if (typeof nextHeadline === "string" && nextHeadline.trim()) setHeadline(nextHeadline)
        if (typeof nextMessage === "string" && nextMessage.trim()) setMessage(nextMessage)
        const reviseWarning = (data as { reviewWarning?: unknown }).reviewWarning
        setReviewWarning(typeof reviseWarning === "string" && reviseWarning ? reviseWarning : null)
        setEditRequest("")
        setSaved(false)
        setSaveMessage(null)
        setFeedbackKey((k) => k + 1)
      } else {
        setError("Could not revise graphic. Please try again.")
      }
    } catch {
      setError("Could not revise the graphic. Please try again.")
    } finally {
      setRevising(false)
    }
  }

  const download = () => {
    if (!preview) return
    const a = document.createElement("a")
    a.href = preview
    a.download = `safety-graphic-${Date.now()}.png`
    a.click()
  }

  const saveGraphic = async () => {
    if (!preview || !graphicId) {
      setError("Generate a graphic before saving.")
      return
    }
    setSaving(true)
    setError(null)
    setSaveMessage(null)
    try {
      const compressed = await compressGraphicDataUrlForUpload(preview, 2048, 0.9)
      const res = await fetch("/api/pio/graphic-studio/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          graphicId,
          imageDataUrl: compressed,
          headline,
          message,
          caption,
          topic,
          style,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(String((data as { error?: string }).error || "Could not save graphic."))
        return
      }
      setSaved(true)
      setSaveMessage("Saved to AI Assistant → Saved Graphics.")
    } catch {
      setError("Could not save this graphic. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  const copyCaption = async () => {
    if (!caption.trim()) return
    await navigator.clipboard.writeText(caption)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  const busy = preparing || generating || revising || Boolean(applyingChange) || saving || Boolean(adjustingCaption)

  return (
    <PIOPaywall>
    <div className="mx-auto max-w-5xl space-y-6 p-6 md:p-8">
      <div>
        <Button asChild variant="ghost" className="-ml-2 mb-3 text-[#475569]">
          <Link href="/pio-tool/graphics">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Graphic Studio
          </Link>
        </Button>
        <h1 className="text-3xl font-bold text-[#0f1c3f]">Safety Graphic</h1>
        <p className="mt-2 text-[#64748B]">
          Describe what residents should know, approve the short message, then generate a 16:9
          safety graphic with your agency logo.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
        <section className="space-y-5 rounded-2xl border border-[#e2e8f5] bg-white p-5 shadow-sm">
          <div className="space-y-2">
            <Label htmlFor="topic">What do you want residents to know?</Label>
            <Textarea
              id="topic"
              rows={5}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Example: E-scooter charging — keep hallways and exits clear because of battery fire risk"
              maxLength={800}
            />
            <p className="text-xs text-[#94A3B8]">
              Jot the topic in your own words. We&apos;ll turn it into the on-graphic headline and
              message.
            </p>
          </div>

          <GraphicStudioSelect
            id="safety-style"
            label="Graphic style"
            value={style}
            options={SAFETY_GRAPHIC_STYLES}
            onChange={(value) => setStyle(value as SafetyGraphicStyle)}
          />

          <div className="space-y-2">
            <Label htmlFor="visualNotes">Enter anything you want on the graphic</Label>
            <Textarea
              id="visualNotes"
              rows={2}
              value={visualNotes}
              onChange={(e) => setVisualNotes(e.target.value)}
              placeholder="Example: I want an officer talking with a family outside their home."
              maxLength={300}
            />
          </div>

          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
          )}

          <Button
            type="button"
            onClick={() => void prepareMessage()}
            disabled={busy || topic.trim().length < 8}
            className="w-full bg-[#0f1c3f] hover:bg-[#1e293b]"
          >
            {preparing ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Crafting your safety message…
              </>
            ) : (
              "Craft message from my notes"
            )}
          </Button>

          {prepared && (
            <div className="space-y-3 rounded-xl border border-[#e2e8f5] bg-[#F8FAFC] p-3">
              <div className="space-y-1">
                <Label htmlFor="headline">Headline (on the graphic)</Label>
                <Input
                  id="headline"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  maxLength={80}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="message">On-graphic message</Label>
                <Textarea
                  id="message"
                  rows={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={420}
                />
                <p className="text-xs text-[#94A3B8]">Edit freely before generating graphic</p>
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {COPY_ADJUSTMENTS.map((item) => (
                    <Button
                      key={item.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void applyMessageChange(item.id)}
                      disabled={busy || !headline.trim() || !message.trim()}
                    >
                      {applyingChange === item.id ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : null}
                      {item.label}
                    </Button>
                  ))}
                </div>
                <Label htmlFor="message-change">Enter more information</Label>
                <Textarea
                  id="message-change"
                  rows={3}
                  value={messageChange}
                  onChange={(e) => setMessageChange(e.target.value)}
                  placeholder="I need the words to be this, or the layout to be this. I want them more festive for Christmas, jolly but still educational."
                  maxLength={400}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void applyMessageChange()}
                  disabled={busy || messageChange.trim().length < 4}
                  className="w-full"
                >
                  {applyingChange === "notes" ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Applying…
                    </>
                  ) : (
                    "Apply"
                  )}
                </Button>
              </div>
              <AgencyLogoScaleControl
                logoUrl={settings.logoUrl}
                value={settings.logoScale ?? AGENCY_LOGO_SCALE_DEFAULT}
                disabled={busy}
                onChange={(scale) => updateSettings({ logoScale: scale })}
                onChangeCommitted={() => {
                  void persistSettings()
                }}
              />
              <Button
                type="button"
                onClick={() => void generateGraphic()}
                disabled={busy || !headline.trim() || !message.trim()}
                className="w-full bg-[#2563EB] hover:bg-[#1d4ed8]"
              >
                {generating ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Generating 16:9 graphic…
                  </>
                ) : (
                  <>
                    <Sparkles className="mr-2 h-4 w-4" />
                    Generate graphic
                  </>
                )}
              </Button>
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="overflow-hidden rounded-2xl border border-[#e2e8f5] bg-[#0d1526] shadow-sm">
            <div className="relative aspect-video w-full">
              {generating || revising ? (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-gradient-to-br from-[#0d1526] via-[#132038] to-[#1a2744] px-6 text-center"
                  role="status"
                  aria-live="polite"
                  aria-busy="true"
                >
                  <div className="relative flex h-20 w-20 items-center justify-center">
                    <span className="absolute inset-0 animate-ping rounded-full bg-[#3B82F6]/25" />
                    <span className="absolute inset-2 animate-pulse rounded-full border-2 border-[#60A5FA]/40" />
                    <Loader2 className="relative h-10 w-10 animate-spin text-[#93C5FD]" />
                  </div>
                  <div className="space-y-2">
                    <p className="text-xl font-semibold tracking-tight text-white">
                      {revising ? "Applying your edit…" : "Creating your graphic…"}
                    </p>
                    {revising ? null : (
                      <p className="max-w-sm text-sm leading-relaxed text-[#94A3B8]">
                        This may take a moment — Rome wasn&apos;t built in a day.
                      </p>
                    )}
                  </div>
                  <div className="w-56 space-y-2">
                    <div
                      className="h-1.5 overflow-hidden rounded-full bg-white/10"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(imageProgress)}
                      aria-label={revising ? "Edit progress" : "Graphic creation progress"}
                    >
                      <div
                        className="h-full rounded-full bg-[#60A5FA] transition-[width] duration-150 ease-out"
                        style={{ width: `${imageProgress}%` }}
                      />
                    </div>
                    <p className="text-xs text-[#64748B]">{Math.round(imageProgress)}%</p>
                  </div>
                </div>
              ) : preparing ? (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-gradient-to-br from-[#0d1526] via-[#132038] to-[#1a2744] px-6 text-center"
                  role="status"
                  aria-live="polite"
                  aria-busy="true"
                >
                  <div className="relative flex h-20 w-20 items-center justify-center">
                    <span className="absolute inset-0 animate-ping rounded-full bg-[#3B82F6]/25" />
                    <Loader2 className="relative h-10 w-10 animate-spin text-[#93C5FD]" />
                  </div>
                  <div className="space-y-2">
                    <p className="text-xl font-semibold tracking-tight text-white">
                      Crafting your message…
                    </p>
                    <p className="max-w-sm text-sm leading-relaxed text-[#94A3B8]">
                      Turning your notes into a clear headline and actionable on-graphic copy.
                    </p>
                  </div>
                </div>
              ) : preview ? (
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  className="absolute inset-0 block w-full cursor-zoom-in"
                  aria-label="Preview graphic larger"
                >
                  <Image
                    src={preview}
                    alt="Safety graphic preview"
                    fill
                    className="object-contain"
                    unoptimized
                  />
                </button>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-sm text-[#94A3B8]">
                  <Sparkles className="h-5 w-5" />
                  Describe your topic → craft the message → generate the graphic.
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => setLightboxOpen(true)}
              disabled={!preview}
              variant="outline"
            >
              <Expand className="mr-2 h-4 w-4" />
              Preview
            </Button>
            <Button type="button" onClick={download} disabled={!preview} className="bg-[#0f1c3f]">
              <Download className="mr-2 h-4 w-4" />
              Download PNG
            </Button>
            <Button
              type="button"
              onClick={() => void saveGraphic()}
              disabled={!preview || !graphicId || saving || saved}
              variant="outline"
              className={
                saved
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border-[#F59E0B]/40 text-[#B45309]"
              }
            >
              {saving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : saved ? (
                <BookmarkCheck className="mr-2 h-4 w-4" />
              ) : (
                <Bookmark className="mr-2 h-4 w-4" />
              )}
              {saving ? "Saving…" : saved ? "Saved" : "Save graphic"}
            </Button>
            <Button asChild type="button" variant="outline">
              <Link href="/pio-tool/settings">Agency logo settings</Link>
            </Button>
          </div>

          {preview && reviewWarning && (
            <div
              role="alert"
              data-testid="graphic-review-warning"
              className="rounded-lg border-2 border-red-400 bg-red-50 px-4 py-3 text-sm font-medium text-red-900"
            >
              {reviewWarning}
            </div>
          )}

          {preview && logoWarning && (
            <p
              role="alert"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
            >
              {logoWarning}{" "}
              <Link href="/pio-tool/settings" className="font-semibold underline underline-offset-2">
                Agency settings
              </Link>
            </p>
          )}

          {saveMessage && (
            <p className="text-sm text-emerald-700">
              {saveMessage}{" "}
              <Link href={SAVED_GRAPHICS_PATH} className="font-semibold underline underline-offset-2">
                View saved graphics
              </Link>
            </p>
          )}

          {preview && graphicId && (
            <GraphicStudioFeedback key={`${graphicId}-${feedbackKey}`} graphicId={graphicId} />
          )}

          {preview && (
            <>
              <div className="space-y-3 rounded-2xl border border-[#e2e8f5] bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="social-caption">Social media caption</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void copyCaption()}
                    disabled={!caption.trim()}
                  >
                    <Copy className="mr-2 h-3.5 w-3.5" />
                    {copied ? "Copied" : "Copy caption"}
                  </Button>
                </div>
                <Textarea
                  id="social-caption"
                  rows={5}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Your ready-to-post caption will appear here after the graphic is created."
                  maxLength={1200}
                />
                <p className="text-xs text-[#94A3B8]">
                  Ready for Facebook/Instagram with the graphic. Adjust tone or length, then copy.
                </p>
                <div className="flex flex-wrap gap-2">
                  {CAPTION_ADJUST_MODES.map((mode) => (
                    <Button
                      key={mode}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || !caption.trim()}
                      onClick={() => void adjustCaption(mode)}
                    >
                      {adjustingCaption === mode ? (
                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      ) : null}
                      {CAPTION_ADJUST_LABELS[mode]}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-3 rounded-2xl border border-[#e2e8f5] bg-white p-4 shadow-sm">
                <Label htmlFor="edit-request">Need a change to the graphic?</Label>
                <Textarea
                  id="edit-request"
                  rows={3}
                  value={editRequest}
                  onChange={(e) => setEditRequest(e.target.value)}
                  placeholder="Example: Make the words festive for the holiday season — keep the picture"
                  maxLength={400}
                />
                <p className="text-xs text-[#94A3B8]">
                  Describe only what to change. We keep the rest of the graphic and never alter
                  your agency logo.
                </p>
                <Button
                  type="button"
                  onClick={() => void reviseGraphic()}
                  disabled={busy || editRequest.trim().length < 4}
                  className="w-full bg-[#0f1c3f] hover:bg-[#1e293b]"
                >
                  {revising ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Applying edit…
                    </>
                  ) : (
                    "Apply edit"
                  )}
                </Button>
              </div>
            </>
          )}

          {graphicId && preview && (
            <p className="text-xs text-[#94A3B8]">Graphic ID: {graphicId}</p>
          )}
        </section>
      </div>

      {preview && (
        <PostMediaLightbox
          src={preview}
          alt="Safety graphic preview"
          open={lightboxOpen}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
    </PIOPaywall>
  )
}
