"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Loader2,
  RotateCcw,
  Sparkles,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { useAgency } from "@/lib/agency-context"
import { useTokenPackPurchase } from "@/components/pio/token-pack-provider"
import { useMemberSession } from "@/lib/use-member-session"
import { useSubscription } from "@/lib/use-subscription"
import { isLocalGuestPreviewClient } from "@/lib/local-preview"
import type { PostOpportunity } from "@/lib/post-generator/types"
import {
  loadStashedOpportunity,
  markOpportunityPosted,
} from "@/lib/post-generator/opportunity-store"
import {
  opportunityFingerprint,
  topicKey,
} from "@/lib/post-generator/rank-opportunities"
import { formatPostingTimeDisplay } from "@/lib/post-generator/posting-time-display"

const CUSTOMIZE_OPTIONS = [
  { mode: "shorten", label: "Shorten" },
  { mode: "conversational", label: "More conversational" },
  { mode: "formal", label: "More formal" },
  { mode: "facebook", label: "Facebook version" },
  { mode: "instagram", label: "Instagram version" },
  { mode: "twitter", label: "X version" },
  { mode: "add_emojis", label: "Add emojis" },
  { mode: "remove_emojis", label: "Remove emojis" },
] as const

export default function UsePostPage() {
  const router = useRouter()
  const { settings } = useAgency()
  const { handleTokenError } = useTokenPackPurchase()
  const { member, isLoading: sessionLoading } = useMemberSession()
  const { isSubscribed, isLoading: subLoading } = useSubscription()
  const guestPreview = isLocalGuestPreviewClient()
  const canCustomize =
    !guestPreview && !sessionLoading && !subLoading && Boolean(member && (member.paid || isSubscribed))

  const [opp, setOpp] = useState<PostOpportunity | null>(null)
  const [message, setMessage] = useState("")
  const [originalMessage, setOriginalMessage] = useState("")
  const [customizing, setCustomizing] = useState<string | null>(null)
  const [customizeError, setCustomizeError] = useState<string | null>(null)
  const [customizeNotice, setCustomizeNotice] = useState<string | null>(null)
  const [translating, setTranslating] = useState(false)
  const [copied, setCopied] = useState(false)
  const [markedPosted, setMarkedPosted] = useState(false)
  const [graphicFailed, setGraphicFailed] = useState(false)
  const [generatedGraphic, setGeneratedGraphic] = useState<string | null>(null)
  const [packageLoading, setPackageLoading] = useState(false)
  const [packageError, setPackageError] = useState<string | null>(null)
  const [packageTokenBlocked, setPackageTokenBlocked] = useState(false)
  const [packageReady, setPackageReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    void loadStashedOpportunity().then((stashed) => {
      if (cancelled || !stashed) return
      setOpp(stashed)
      if (guestPreview) {
        const msg = stashed.curatedMessage || stashed.curated?.message || ""
        setMessage(msg)
        setOriginalMessage(msg)
        setPackageReady(true)
      }
    })
    return () => {
      cancelled = true
    }
  }, [guestPreview])

  useEffect(() => {
    if (!opp || guestPreview || packageReady || packageLoading || packageTokenBlocked) return
    if (!canCustomize) return

    let cancelled = false
    setPackageLoading(true)
    setPackageError(null)

    void fetch("/api/pio/generate-post-package", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        title: opp.title,
        whyItMatters: opp.whyItMatters || opp.summary || opp.title,
        summary: opp.summary || "",
        verifiedFacts: opp.verifiedFacts ?? [],
        doNotClaim: opp.doNotClaim ?? [],
        publicCallToAction: opp.publicCallToAction ?? [],
        recommendedAction: opp.recommendedAction || "",
        sourceLabel: opp.sourceLabel || "",
        category: opp.category || opp.curated?.category || "",
        messagingAngle: opp.whyThisAgency || "",
        jurisdictionFit: opp.jurisdictionFit,
        visualConcept: opp.summary || opp.whyItMatters || opp.title,
        seedMessage: opp.curatedMessage || opp.curated?.message || "",
        agencyName: settings.agencyName,
        agencyType: settings.agencyType,
        agencyTypeOther: settings.agencyTypeOther,
        city: settings.city,
        state: settings.state,
        agencyLogoUrl: settings.logoUrl?.startsWith("/") ? settings.logoUrl : null,
      }),
    })
      .then(async (res) => {
        const data = (await res.json()) as {
          message?: string
          imageDataUrl?: string
          error?: string
        }
        if (cancelled) return
        if (!res.ok) {
          if (handleTokenError(res.status, data)) {
            // Stop the auto-generate effect from re-firing until the customer retries.
            setPackageTokenBlocked(true)
            setPackageError(data.error || "Not enough AI tokens to generate this post.")
            return
          }
          setPackageError(data.error || "Could not generate this post package.")
          return
        }
        const nextMessage = data.message?.trim()
        const nextGraphic = data.imageDataUrl?.startsWith("data:") ? data.imageDataUrl : null
        if (!nextMessage || !nextGraphic) {
          setPackageError("OpenAI did not return a complete message and graphic.")
          return
        }
        setMessage(nextMessage)
        setOriginalMessage(nextMessage)
        setGeneratedGraphic(nextGraphic)
        setOpp((prev) => (prev ? { ...prev, curatedMessage: nextMessage } : prev))
        setPackageReady(true)
      })
      .catch(() => {
        if (!cancelled) setPackageError("Network error while generating this post.")
      })
      .finally(() => {
        if (!cancelled) setPackageLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    opp,
    guestPreview,
    packageReady,
    packageLoading,
    packageTokenBlocked,
    canCustomize,
    settings.agencyName,
    settings.agencyType,
    settings.agencyTypeOther,
    settings.city,
    settings.state,
    settings.logoUrl,
  ])

  const graphic =
    generatedGraphic ||
    (guestPreview
      ? opp?.graphicUrl ||
        opp?.graphicThumbnailUrl ||
        opp?.curated?.graphicUrl ||
        opp?.curated?.graphicThumbnailUrl
      : null)

  useEffect(() => {
    setGraphicFailed(false)
  }, [graphic])

  async function handleCustomize(mode: string) {
    setCustomizeError(null)
    setCustomizeNotice(null)
    if (!message.trim()) {
      setCustomizeError("Add a message before customizing.")
      return
    }
    if (!canCustomize) {
      setCustomizeError("Sign in with an active Press Center subscription to customize posts.")
      return
    }
    setCustomizing(mode)
    try {
      const res = await fetch("/api/pio/customize-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          action: "customize",
          mode,
          message,
          agencyName: settings.agencyName,
          agencyType: settings.agencyType,
          agencyTypeOther: settings.agencyTypeOther,
          city: settings.city,
          county: settings.county,
          state: settings.state,
          verifiedFacts: opp?.verifiedFacts ?? [],
        }),
      })
      let data: { message?: string; error?: string; code?: string } = {}
      try {
        data = (await res.json()) as typeof data
      } catch {
        setCustomizeError("Could not read the server response. Try again.")
        return
      }
      if (!res.ok) {
        if (handleTokenError(res.status, data)) return
        const rateLimited = res.status === 429 || data.code === "rate_limited"
        setCustomizeError(
          rateLimited
            ? "Hourly AI edit limit reached. You can still edit the message below, or try again in a few minutes."
            : data.error || "Could not customize this message. Try again."
        )
        return
      }
      const next = data.message?.trim()
      if (!next) {
        setCustomizeError("AI returned an empty response. Try again.")
        return
      }
      setMessage(next)
      setCustomizeNotice("Message updated.")
      window.setTimeout(() => setCustomizeNotice(null), 2500)
    } catch {
      setCustomizeError("Network error — check your connection and try again.")
    } finally {
      setCustomizing(null)
    }
  }

  async function handleTranslate() {
    if (!message.trim() || !canCustomize) return
    setTranslating(true)
    try {
      const res = await fetch("/api/pio/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: message }),
      })
      const data = await res.json()
      if (res.ok && data.translation) setMessage(data.translation)
      else handleTokenError(res.status, data)
    } finally {
      setTranslating(false)
    }
  }

  async function copyMessage() {
    await navigator.clipboard.writeText(message)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  function handleMarkPosted() {
    if (!opp) return
    markOpportunityPosted({
      opportunityId: opp.id,
      fingerprint: opportunityFingerprint(opp),
      topicKey: topicKey(opp),
      contentId: opp.curated?.contentId,
    })
    void fetch("/api/pio/recommendation-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "published",
        opportunityId: opp.id,
        title: opp.title,
        category: opp.category,
        sourceLabel: opp.sourceLabel,
        signals: opp.signals ?? [],
        topicKey: topicKey(opp),
        agencyName: settings.agencyName,
      }),
    }).catch(() => {})
    setMarkedPosted(true)
  }

  if (!opp) {
    return (
      <div className="mx-auto max-w-[720px] py-12 text-center">
        <p className="text-sm text-[#64748B]">No post selected.</p>
        <Button asChild className="mt-4" variant="outline">
          <Link href="/pio-tool/ideas">Back to Post Generator</Link>
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[880px] space-y-6 pb-10">
      <div>
        <Link
          href="/pio-tool/ideas"
          className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#64748b] hover:text-[#0f1c3f]"
        >
          <ArrowLeft className="h-4 w-4" />
          Post Generator
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-[#0f1c3f]">Review Post</h1>
        <p className="mt-1 text-sm text-[#7a8ab0]">{opp.title}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#e2e8f5] bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-[#0f1c3f]">Graphic</h2>
          {packageLoading ? (
            <div className="mt-3 flex items-center gap-2 text-sm text-[#64748B]">
              <Loader2 className="h-4 w-4 animate-spin" />
              OpenAI is creating your paired graphic…
            </div>
          ) : packageError ? (
            <div className="mt-3 space-y-2">
              <p className="text-sm text-red-600">{packageError}</p>
              {packageTokenBlocked && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPackageError(null)
                    setPackageTokenBlocked(false)
                  }}
                >
                  Try again
                </Button>
              )}
            </div>
          ) : graphic && !graphicFailed ? (
            <div className="relative mt-3 aspect-video overflow-hidden rounded-xl bg-[#0d1526]">
              <Image
                src={graphic}
                alt={opp.graphicAltText || opp.curated?.title || opp.title}
                fill
                className="object-contain"
                sizes="(max-width: 880px) 50vw"
                unoptimized={graphic.startsWith("http")}
                onError={() => setGraphicFailed(true)}
              />
            </div>
          ) : (
            <p className="mt-3 text-sm text-[#94A3B8]">
              {canCustomize ? "No graphic available for this post." : "Sign in to generate a paired graphic."}
            </p>
          )}
          {graphic && !graphicFailed && (
            <Button asChild variant="outline" size="sm" className="mt-3">
              <a href={graphic} download target="_blank" rel="noopener noreferrer">
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Download graphic
              </a>
            </Button>
          )}
          {graphic && !graphicFailed && opp.graphicSourceName && (
            <p className="mt-3 text-xs text-[#64748B]">
              Image source:{" "}
              {opp.graphicSourceUrl ? (
                <a
                  href={opp.graphicSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#2563EB] hover:underline"
                >
                  {opp.graphicSourceName}
                </a>
              ) : (
                opp.graphicSourceName
              )}
            </p>
          )}
          {opp.curated?.category && (
            <p className="mt-3 text-xs text-[#94A3B8]">Category: {opp.curated.category}</p>
          )}
          {(() => {
            const posting = formatPostingTimeDisplay(opp.recommendedPostTiming || "")
            if (!posting) return null
            return (
              <div className="mt-1 text-xs text-[#2563EB]">
                <p className="font-semibold">{posting.headline}</p>
                {posting.rationale && (
                  <p className="mt-0.5 font-normal text-[#334155]">{posting.rationale}</p>
                )}
              </div>
            )
          })()}
        </section>

        <section className="rounded-2xl border border-[#e2e8f5] bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0f1c3f]">Message</h2>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setMessage(originalMessage)}
              disabled={message === originalMessage}
            >
              <RotateCcw className="mr-1 h-3.5 w-3.5" />
              Restore original
            </Button>
          </div>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={10}
            disabled={packageLoading}
            className="mt-3 w-full resize-y rounded-xl border border-[#e2e8f5] bg-[#F8FAFC] p-3 text-sm leading-relaxed text-[#405172] focus:border-[#7C5CFC] focus:outline-none focus:ring-1 focus:ring-[#7C5CFC] disabled:opacity-60"
          />
          {packageLoading && (
            <p className="mt-2 flex items-center gap-2 text-xs text-[#64748B]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              OpenAI is writing your post message…
            </p>
          )}
          {packageError && !packageLoading && (
            <p className="mt-2 text-xs text-red-600">{packageError}</p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => void copyMessage()}>
              {copied ? (
                <>
                  <Check className="mr-1.5 h-3.5 w-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="mr-1.5 h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </Button>
            {!guestPreview && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={translating || !canCustomize}
                  onClick={() => void handleTranslate()}
                >
                  {translating ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  Translate to Spanish
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="bg-[#7C5CFC] hover:bg-[#6D28D9]"
                  disabled={markedPosted}
                  onClick={handleMarkPosted}
                >
                  {markedPosted ? "Published" : "Mark as published"}
                </Button>
              </>
            )}
          </div>

          {canCustomize && (
            <div className="mt-4 border-t border-[#e2e8f5] pt-4">
              <p className="mb-2 text-xs font-semibold text-[#64748B]">Customize with AI</p>
              {customizeError && (
                <p className="mb-2 text-xs font-medium text-[#DC2626]">{customizeError}</p>
              )}
              {customizeNotice && (
                <p className="mb-2 text-xs font-medium text-[#059669]">{customizeNotice}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {CUSTOMIZE_OPTIONS.map((opt) => (
                  <Button
                    key={opt.mode}
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={Boolean(customizing) || !message.trim()}
                    onClick={() => void handleCustomize(opt.mode)}
                  >
                    {customizing === opt.mode ? (
                      <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="mr-1 h-3 w-3" />
                    )}
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="flex justify-end">
        <Button type="button" variant="outline" onClick={() => router.push("/pio-tool/ideas")}>
          Done
        </Button>
      </div>
    </div>
  )
}
