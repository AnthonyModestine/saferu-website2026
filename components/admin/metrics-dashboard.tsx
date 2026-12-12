"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
  Cell,
} from "recharts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { CircleHelp } from "lucide-react"
import { cn } from "@/lib/utils"
import { MetricsDecisions } from "@/components/admin/metrics-decisions"
import { SiteTrafficPanel } from "@/components/admin/site-traffic-panel"
import type { MetricsOutcomes } from "@/lib/metrics-outcomes-types"
import { METRIC_HELP } from "@/lib/metrics-help"
import { useIsMobile } from "@/hooks/use-mobile"
import type { PressCenterDashboard } from "@/lib/pio-analytics"
import type { ContentAnalyticsDashboard } from "@/lib/content-analytics"
import type { PaymentSegmentAnalytics } from "@/lib/payment-segment-analytics"
import {
  getMetricsStorageWarning,
  type MetricsStorageMeta,
} from "@/lib/metrics-storage-message"

type Preset = "7d" | "30d" | "90d" | "year" | "custom"
type SortKey = "lastActive" | "totalSessions" | "downloads" | "feedbackScore"
type SectionTab = "overview" | "traffic" | "agencies" | "feedback" | "content" | "segments"

interface DashboardData {
  meta?: MetricsStorageMeta
  pressCenter: PressCenterDashboard
  content: ContentAnalyticsDashboard
  paymentSegments?: PaymentSegmentAnalytics
  outcomes?: MetricsOutcomes
}

const EMPTY_SEGMENTS: PaymentSegmentAnalytics = { segments: [] }

function hasTrackedActivity(
  pc: PressCenterDashboard,
  content?: ContentAnalyticsDashboard,
  outcomes?: MetricsOutcomes
): boolean {
  return (
    (outcomes?.visits.pageOpens ?? 0) > 0 ||
    pc.summary.totalSessions > 0 ||
    pc.summary.newSignups > 0 ||
    pc.summary.totalCopyActions > 0 ||
    pc.feedback.positiveCount + pc.feedback.negativeCount > 0 ||
    (content?.totals.views ?? 0) +
      (content?.totals.copies ?? 0) +
      (content?.totals.downloads ?? 0) >
      0
  )
}

const EMPTY_CONTENT: ContentAnalyticsDashboard = {
  topArticles: [],
  topCategories: [],
  unusedArticles: [],
  totals: { views: 0, copies: 0, downloads: 0 },
  journeys: {
    pathsBeforeCopy: [],
    pathsBeforeDownload: [],
    topJourneysToCopy: [],
    topJourneysToDownload: [],
  },
}

function normalizeDashboard(raw: Partial<DashboardData> | null | undefined): DashboardData | null {
  if (!raw?.pressCenter) return null

  const pc = raw.pressCenter
  const content = raw.content ?? EMPTY_CONTENT

  return {
    meta: raw.meta,
    pressCenter: {
      ...pc,
      usageOverTime: pc.usageOverTime ?? [],
      incidentTypes: pc.incidentTypes ?? [],
      departmentSignups: pc.departmentSignups ?? [],
      signupsOverTime: pc.signupsOverTime ?? [],
      agencyTypeBreakdown: pc.agencyTypeBreakdown ?? [],
      planBreakdown: pc.planBreakdown ?? [],
      feedbackByReason: pc.feedbackByReason ?? [],
      agencyActivity: pc.agencyActivity ?? [],
      assetUtilization: pc.assetUtilization ?? {
        pressReleaseSessions: 0,
        pressReleaseCopies: 0,
        pressReleaseDownloads: 0,
        facebookCopies: 0,
        spanishGenerated: 0,
        spanishCopies: 0,
        xCopies: 0,
        talkingPointDownloads: 0,
        videoRequestSessions: 0,
        videoRequestCopies: 0,
        videoRequestDownloads: 0,
        pressReleaseCopySessions: 0,
        pressReleaseDownloadSessions: 0,
        facebookCopySessions: 0,
        spanishSessions: 0,
        spanishCopySessions: 0,
        xCopySessions: 0,
        talkingPointSessions: 0,
        videoRequestCopySessions: 0,
        videoRequestDownloadSessions: 0,
      },
      feedback: {
        positiveCount: pc.feedback?.positiveCount ?? 0,
        negativeCount: pc.feedback?.negativeCount ?? 0,
        positivePercent: pc.feedback?.positivePercent ?? 0,
        mostCommonComplaint: pc.feedback?.mostCommonComplaint ?? null,
        recent: pc.feedback?.recent ?? [],
      },
    },
    content: {
      topArticles: content.topArticles ?? [],
      topCategories: content.topCategories ?? [],
      unusedArticles: content.unusedArticles ?? [],
      totals: content.totals ?? EMPTY_CONTENT.totals,
      journeys: content.journeys ?? EMPTY_CONTENT.journeys,
    },
    paymentSegments: raw.paymentSegments ?? EMPTY_SEGMENTS,
    outcomes: raw.outcomes,
  }
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

function formatPeriod(period: string, groupBy: string): string {
  if (groupBy === "month" && period.length === 7) {
    const [y, m] = period.split("-")
    return new Date(parseInt(y, 10), parseInt(m, 10) - 1).toLocaleDateString("en-US", {
      month: "short",
      year: "2-digit",
    })
  }
  const d = new Date(period)
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
  }
  return period
}

function pct(used: number, total: number): number {
  if (total <= 0) return 0
  return Math.round((used / total) * 100)
}

function MetricHelp({ text, className }: { text: string; className?: string }) {
  const isMobile = useIsMobile()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex shrink-0 rounded-full p-0.5 text-gray-400 transition-colors hover:text-[#1470AF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1470AF]/40",
            className
          )}
          aria-label="What does this metric mean?"
        >
          <CircleHelp className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side={isMobile ? "bottom" : "top"}
        sideOffset={6}
        className="max-w-[min(280px,calc(100vw-2rem))] text-left leading-relaxed"
      >
        {text}
      </TooltipContent>
    </Tooltip>
  )
}

function ChartTitle({
  title,
  help,
  description,
  className,
}: {
  title: string
  help: string
  description?: string
  className?: string
}) {
  return (
    <>
      <CardTitle className={cn("flex items-center gap-1.5 text-base sm:text-lg", className)}>
        {title}
        <MetricHelp text={help} />
      </CardTitle>
      {description ? <CardDescription>{description}</CardDescription> : null}
    </>
  )
}

function SummaryCards({
  items,
}: {
  items: { label: string; value: number | string; help?: string }[]
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((c) => (
        <Card key={c.label}>
          <CardContent className="px-5 py-5">
            <p className="inline-flex items-start gap-2 text-sm font-medium leading-6 text-gray-500">
              {c.label}
              {c.help ? <MetricHelp text={c.help} className="mt-0.5" /> : null}
            </p>
            <p className="mt-1 text-xl font-bold text-gray-900 sm:text-2xl">{c.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

function ChartEmpty({ message }: { message: string }) {
  return (
    <div className="flex h-full min-h-[220px] items-center justify-center">
      <p className="text-sm text-gray-500">{message}</p>
    </div>
  )
}

function HorizontalBarChart({
  data,
  dataKey,
  categoryKey,
  color = "#1470AF",
  height = 280,
}: {
  data: Record<string, string | number>[]
  dataKey: string
  categoryKey: string
  color?: string
  height?: number
}) {
  const isMobile = useIsMobile()
  const chartHeight = isMobile ? Math.max(height, 240) : height

  if (data.length === 0) return <ChartEmpty message="No data in this period yet." />
  return (
    <div style={{ height: chartHeight }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 16, right: 24, top: 8, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: isMobile ? 10 : 11 }} />
          <YAxis
            type="category"
            dataKey={categoryKey}
            width={isMobile ? 112 : 168}
            tick={{ fontSize: isMobile ? 9 : 10 }}
          />
          <RechartsTooltip />
          <Bar dataKey={dataKey} fill={color} radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function VerticalBarChart({
  data,
  bars,
  categoryKey,
  height = 280,
}: {
  data: Record<string, string | number>[]
  bars: { dataKey: string; name: string; color: string }[]
  categoryKey: string
  height?: number
}) {
  const isMobile = useIsMobile()
  const chartHeight = isMobile ? Math.max(height, 260) : height

  if (data.length === 0) return <ChartEmpty message="No data in this period yet." />
  return (
    <div style={{ height: chartHeight }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, bottom: isMobile ? 64 : 48, left: 8, right: 24 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey={categoryKey}
            tick={{ fontSize: isMobile ? 9 : 10 }}
            interval={0}
            angle={isMobile ? -40 : -25}
            textAnchor="end"
            height={isMobile ? 72 : 60}
          />
          <YAxis allowDecimals={false} tick={{ fontSize: isMobile ? 10 : 11 }} width={isMobile ? 36 : 44} />
          <RechartsTooltip />
          <Legend wrapperStyle={{ fontSize: isMobile ? 11 : 12 }} />
          {bars.map((b) => (
            <Bar key={b.dataKey} dataKey={b.dataKey} name={b.name} fill={b.color} radius={[4, 4, 0, 0]} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function MetricsDashboardView() {
  const [preset, setPreset] = useState<Preset>("30d")
  const [customStart, setCustomStart] = useState("")
  const [customEnd, setCustomEnd] = useState("")
  const [groupBy, setGroupBy] = useState<"day" | "week" | "month">("day")
  const [section, setSection] = useState<SectionTab>("traffic")
  const [sortKey, setSortKey] = useState<SortKey>("lastActive")
  const [sortAsc, setSortAsc] = useState(false)
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const params = new URLSearchParams({ preset, groupBy })
    if (preset === "custom") {
      if (customStart) params.set("start", customStart)
      if (customEnd) params.set("end", customEnd)
    }
    try {
      const res = await fetch(`/api/metrics?${params}`)
      if (res.ok) {
        const json = (await res.json()) as Partial<DashboardData>
        setData(normalizeDashboard(json))
      } else {
        setData(null)
        setError(`Could not load metrics (${res.status})`)
      }
    } catch {
      setData(null)
      setError("Could not reach the server.")
    } finally {
      setLoading(false)
    }
  }, [preset, customStart, customEnd, groupBy])

  useEffect(() => {
    void load()
  }, [load])

  const pc = data?.pressCenter
  const content = data?.content
  const paymentSegments = data?.paymentSegments
  const storageWarning = data?.meta ? getMetricsStorageWarning(data.meta) : null

  const usageChart = useMemo(() => {
    if (!pc) return []
    return (pc.usageOverTime ?? []).map((d) => ({
      ...d,
      label: formatPeriod(d.period, groupBy),
    }))
  }, [pc, groupBy])

  const signupsChart = useMemo(() => {
    if (!pc) return []
    return (pc.signupsOverTime ?? []).map((d) => ({
      ...d,
      label: formatPeriod(d.period, groupBy),
    }))
  }, [pc, groupBy])

  const topAgenciesChart = useMemo(() => {
    if (!pc) return []
    return [...(pc.agencyActivity ?? [])]
      .filter((a) => a.totalSessions > 0)
      .sort((a, b) => b.totalSessions - a.totalSessions)
      .slice(0, 12)
      .map((a) => ({
        name: a.agencyName.length > 28 ? `${a.agencyName.slice(0, 28)}…` : a.agencyName,
        sessions: a.totalSessions,
      }))
  }, [pc])

  const assetUtilChart = useMemo(() => {
    if (!pc) return []
    const u = pc.assetUtilization
    return [
      { name: "PR copy", used: u.pressReleaseCopySessions, total: u.pressReleaseSessions },
      { name: "PR PDF", used: u.pressReleaseDownloadSessions, total: u.pressReleaseSessions },
      { name: "Facebook", used: u.facebookCopySessions, total: u.pressReleaseSessions },
      { name: "Spanish made", used: u.spanishSessions, total: u.pressReleaseSessions },
      { name: "Spanish copy", used: u.spanishCopySessions, total: u.pressReleaseSessions },
      { name: "X post", used: u.xCopySessions, total: u.pressReleaseSessions },
      { name: "Talking points", used: u.talkingPointSessions, total: u.pressReleaseSessions },
      { name: "Video copy", used: u.videoRequestCopySessions, total: u.videoRequestSessions },
      { name: "Video PDF", used: u.videoRequestDownloadSessions, total: u.videoRequestSessions },
    ].map((row) => ({ ...row, rate: pct(row.used, row.total) }))
  }, [pc])

  const agencyTypeChart = useMemo(() => {
    if (!pc) return []
    return (pc.agencyTypeBreakdown ?? []).slice(0, 12).map((row) => ({
      type: row.type,
      signups: row.signups,
      sessions: row.totalSessions,
      active: row.activeAgencies,
    }))
  }, [pc])

  const agencyTypeFeedbackChart = useMemo(() => {
    if (!pc) return []
    return (pc.agencyTypeBreakdown ?? [])
      .filter((r) => r.positiveFeedback + r.negativeFeedback > 0)
      .slice(0, 12)
      .map((row) => ({
        type: row.type,
        positive: row.positiveFeedback,
        negative: row.negativeFeedback,
      }))
  }, [pc])

  const contentArticlesChart = useMemo(() => {
    if (!content) return []
    return content.topArticles.slice(0, 10).map((a) => ({
      name: a.title.length > 32 ? `${a.title.slice(0, 32)}…` : a.title,
      views: a.views,
      copies: a.copies,
      downloads: a.downloads,
    }))
  }, [content])

  const contentCategoriesChart = useMemo(() => {
    if (!content) return []
    return content.topCategories.slice(0, 10).map((c) => ({
      category: c.category.replace(/-/g, " "),
      views: c.views,
      copies: c.copies,
    }))
  }, [content])

  const sortedAgencies = useMemo(() => {
    if (!pc) return []
    const rows = [...(pc.agencyActivity ?? [])]
    rows.sort((a, b) => {
      let av: number | null = 0
      let bv: number | null = 0
      switch (sortKey) {
        case "lastActive":
          av = a.lastActive
          bv = b.lastActive
          break
        case "totalSessions":
          av = a.totalSessions
          bv = b.totalSessions
          break
        case "downloads":
          av = a.downloads
          bv = b.downloads
          break
        case "feedbackScore":
          av = a.feedbackScore ?? -1
          bv = b.feedbackScore ?? -1
          break
      }
      return sortAsc ? (av as number) - (bv as number) : (bv as number) - (av as number)
    })
    return rows
  }, [pc, sortKey, sortAsc])

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc)
    else {
      setSortKey(key)
      setSortAsc(false)
    }
  }

  const groupByTabs = (
    <div className="w-full overflow-x-auto sm:w-auto">
      <Tabs value={groupBy} onValueChange={(v) => setGroupBy(v as typeof groupBy)}>
        <TabsList className="inline-flex w-max min-w-full sm:min-w-0">
          <TabsTrigger value="day" className="px-2.5 sm:px-3">Day</TabsTrigger>
          <TabsTrigger value="week" className="px-2.5 sm:px-3">Week</TabsTrigger>
          <TabsTrigger value="month" className="px-2.5 sm:px-3">Month</TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  )

  const feedbackSummaryChart = pc
    ? [
        { name: "Positive", count: pc.feedback.positiveCount },
        { name: "Negative", count: pc.feedback.negativeCount },
      ]
    : []

  const periodHasData = pc ? hasTrackedActivity(pc, content ?? undefined, data?.outcomes) : true

  return (
    <TooltipProvider delayDuration={200}>
    <div className="space-y-6 px-5 py-6 sm:px-8 sm:py-8 lg:px-10">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Analytics &amp; Metrics</h1>
        <p className="mt-1 text-sm text-gray-500 sm:text-base">
          Website traffic, pages viewed, signups, Press Center usage, and content performance.
        </p>
      </div>

      {storageWarning && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {storageWarning} Until then, metrics and CMS data may reset on deploy and won&apos;t match real site activity.
        </div>
      )}

      <Tabs value={section} onValueChange={(v) => setSection(v as SectionTab)}>
        <div className="overflow-x-auto pb-1">
          <TabsList className="inline-flex h-auto w-max min-w-full flex-nowrap gap-1 sm:min-w-0">
            <TabsTrigger value="traffic" className="px-3 text-xs sm:px-3.5 sm:text-sm">Website Traffic</TabsTrigger>
            <TabsTrigger value="overview" className="px-2.5 text-xs sm:px-3 sm:text-sm">Product Overview</TabsTrigger>
            <TabsTrigger value="agencies" className="px-2.5 text-xs sm:px-3 sm:text-sm">
              <span className="sm:hidden">Agencies</span>
              <span className="hidden sm:inline">Agencies &amp; Signups</span>
            </TabsTrigger>
            <TabsTrigger value="feedback" className="px-2.5 text-xs sm:px-3 sm:text-sm">Feedback</TabsTrigger>
            <TabsTrigger value="content" className="px-2.5 text-xs sm:px-3 sm:text-sm">
              <span className="sm:hidden">Content</span>
              <span className="hidden sm:inline">Curated Content</span>
            </TabsTrigger>
            <TabsTrigger value="segments" className="px-2.5 text-xs sm:px-3 sm:text-sm">
              <span className="sm:hidden">Segments</span>
              <span className="hidden sm:inline">By payment status</span>
            </TabsTrigger>
          </TabsList>
        </div>

        {section !== "traffic" && (
          <div className="mt-5 space-y-4">
            {!periodHasData && (
              <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
                No tracked product activity in this date range yet. Numbers below are real counts — mostly zero until
                users sign up, generate content, leave feedback, or view curated articles.
              </div>
            )}

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-1.5 text-base">
                  Date range
                  <MetricHelp text={METRIC_HELP.dateRange} />
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
                <div className="w-full overflow-x-auto sm:w-auto">
                  <Tabs value={preset} onValueChange={(v) => setPreset(v as Preset)}>
                    <TabsList className="inline-flex h-auto w-max min-w-full flex-nowrap sm:min-w-0">
                      <TabsTrigger value="7d" className="px-2.5 text-xs sm:px-3 sm:text-sm">7 Days</TabsTrigger>
                      <TabsTrigger value="30d" className="px-2.5 text-xs sm:px-3 sm:text-sm">30 Days</TabsTrigger>
                      <TabsTrigger value="90d" className="px-2.5 text-xs sm:px-3 sm:text-sm">90 Days</TabsTrigger>
                      <TabsTrigger value="year" className="px-2.5 text-xs sm:px-3 sm:text-sm">Year</TabsTrigger>
                      <TabsTrigger value="custom" className="px-2.5 text-xs sm:px-3 sm:text-sm">Custom</TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>
                {preset === "custom" && (
                  <>
                    <Input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="w-full sm:w-auto" />
                    <Input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="w-full sm:w-auto" />
                  </>
                )}
                <Button onClick={() => void load()} disabled={loading} className="w-full sm:w-auto">
                  {loading ? "Loading…" : "Apply"}
                </Button>
              </CardContent>
            </Card>
          </div>
        )}

        <TabsContent value="traffic" className="mt-6">
          <SiteTrafficPanel />
        </TabsContent>

        {!pc && section !== "traffic" ? (
          <div className="mt-6 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            {loading ? "Loading metrics…" : error || "Failed to load metrics."}
          </div>
        ) : pc ? (
        <>
        <TabsContent value="overview" className="mt-6 space-y-6">
          {data?.outcomes ? (
            <MetricsDecisions
              outcomes={data.outcomes}
              segments={paymentSegments}
              library={content?.totals ?? { views: 0, copies: 0, downloads: 0 }}
            />
          ) : null}
          <SummaryCards
            items={[
              { label: "Total Agencies", value: pc.summary.totalAgencies, help: METRIC_HELP.totalAgencies },
              { label: "New Signups", value: pc.summary.newSignups, help: METRIC_HELP.newSignups },
              { label: "Press Release Sessions", value: pc.summary.newPressReleaseSessions, help: METRIC_HELP.pressReleaseSessions },
              { label: "Video Request Sessions", value: pc.summary.videoRequestSessions, help: METRIC_HELP.videoRequestSessions },
              { label: "Downloads", value: pc.summary.pressReleaseDownloads + pc.summary.talkingPointDownloads, help: METRIC_HELP.downloads },
              { label: "Copies", value: pc.summary.totalCopyActions, help: METRIC_HELP.copies },
              { label: "Positive Feedback", value: `${pc.feedback.positivePercent}%`, help: METRIC_HELP.positiveFeedback },
              { label: "Curated Views", value: content?.totals.views ?? 0, help: METRIC_HELP.curatedViews },
            ]}
          />

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <ChartTitle
                    title="Generation sessions"
                    help={METRIC_HELP.generationSessionsChart}
                    description="Press releases vs video requests over time"
                  />
                </div>
                {groupByTabs}
              </CardHeader>
              <CardContent className="h-[220px] sm:h-[280px]">
                {usageChart.length === 0 ? (
                  <ChartEmpty message="No generation sessions in this period." />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={usageChart} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={40} />
                      <RechartsTooltip />
                      <Legend />
                      <Line type="monotone" dataKey="newPressReleaseSessions" name="Press Release" stroke="#1470AF" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="videoRequestSessions" name="Video Request" stroke="#7c3aed" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <ChartTitle
                    title="New signups"
                    help={METRIC_HELP.signupsChart}
                    description="Member registrations over time"
                  />
                </div>
                {groupByTabs}
              </CardHeader>
              <CardContent className="h-[220px] sm:h-[280px]">
                {signupsChart.length === 0 ? (
                  <ChartEmpty message="No signups in this period." />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={signupsChart} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={40} />
                      <RechartsTooltip />
                      <Bar dataKey="count" name="Signups" fill="#059669" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <ChartTitle title="Signups by department type" help={METRIC_HELP.signupsByDepartment} />
              </CardHeader>
              <CardContent>
                <HorizontalBarChart data={pc.departmentSignups} dataKey="count" categoryKey="type" color="#059669" />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <ChartTitle title="Incident types generated" help={METRIC_HELP.incidentTypes} />
              </CardHeader>
              <CardContent>
                <HorizontalBarChart data={pc.incidentTypes.slice(0, 12)} dataKey="count" categoryKey="type" />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <ChartTitle
                title="Output utilization (%)"
                help={METRIC_HELP.outputUtilization}
                description="Share of drafts where that piece was used at least once. 100% means every draft was used."
              />
            </CardHeader>
            <CardContent>
              <HorizontalBarChart data={assetUtilChart} dataKey="rate" categoryKey="name" color="#7c3aed" height={300} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="agencies" className="mt-6 space-y-6">
          <SummaryCards
            items={[
              { label: "New Signups", value: pc.summary.newSignups, help: METRIC_HELP.newSignups },
              { label: "Total Agencies", value: pc.summary.totalAgencies, help: METRIC_HELP.totalAgencies },
              { label: "Paid", value: pc.summary.paidAgencies, help: METRIC_HELP.paidAgencies },
              { label: "Trial", value: pc.summary.trialAgencies ?? 0, help: METRIC_HELP.trialAgencies },
              { label: "Free", value: pc.summary.freeAgencies, help: METRIC_HELP.freeAgencies },
            ]}
          />

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <ChartTitle title="Signups over time" help={METRIC_HELP.signupsChart} />
                </div>
                {groupByTabs}
              </CardHeader>
              <CardContent className="h-[240px] sm:h-[300px]">
                {signupsChart.length === 0 ? (
                  <ChartEmpty message="No signups in this period." />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={signupsChart} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} width={40} />
                      <RechartsTooltip />
                      <Bar dataKey="count" name="Signups" fill="#059669" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <ChartTitle
                  title="Signups by department"
                  help={METRIC_HELP.signupsByDepartment}
                  description="Police, Fire, EMS, Sheriff, etc."
                />
              </CardHeader>
              <CardContent>
                <HorizontalBarChart data={pc.departmentSignups} dataKey="count" categoryKey="type" color="#059669" height={300} />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <ChartTitle
                title="Department type breakdown"
                help={METRIC_HELP.departmentBreakdown}
                description="Signups, registered agencies, and generation activity by type"
              />
            </CardHeader>
            <CardContent className="overflow-x-auto px-2 sm:px-4">
              <table className="min-w-[720px] w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-gray-500">
                    <th className="px-4 py-3 font-medium">Department Type</th>
                    <th className="px-4 py-3 font-medium">New Signups</th>
                    <th className="px-4 py-3 font-medium">Registered</th>
                    <th className="px-4 py-3 font-medium">Active</th>
                    <th className="px-4 py-3 font-medium">Sessions</th>
                    <th className="px-4 py-3 font-medium">Downloads</th>
                    <th className="px-4 py-3 font-medium">Copies</th>
                    <th className="px-4 py-3 font-medium">👍</th>
                    <th className="px-4 py-3 font-medium">👎</th>
                  </tr>
                </thead>
                <tbody>
                  {pc.agencyTypeBreakdown.length === 0 ? (
                    <tr><td colSpan={9} className="py-6 text-gray-500">No signup or activity data yet.</td></tr>
                  ) : (
                    pc.agencyTypeBreakdown.map((row) => (
                      <tr key={row.type} className="border-b border-gray-100">
                        <td className="px-4 py-3 font-medium">{row.type}</td>
                        <td className="px-4 py-3">{row.signups}</td>
                        <td className="px-4 py-3">{row.agencies}</td>
                        <td className="px-4 py-3">{row.activeAgencies}</td>
                        <td className="px-4 py-3">{row.totalSessions}</td>
                        <td className="px-4 py-3">{row.downloads}</td>
                        <td className="px-4 py-3">{row.copies}</td>
                        <td className="px-4 py-3 text-green-700">{row.positiveFeedback}</td>
                        <td className="px-4 py-3 text-amber-800">{row.negativeFeedback}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <ChartTitle title="Signups vs sessions by type" help={METRIC_HELP.signupsVsSessions} />
            </CardHeader>
            <CardContent>
              <VerticalBarChart
                data={agencyTypeChart}
                categoryKey="type"
                bars={[
                  { dataKey: "signups", name: "Signups", color: "#059669" },
                  { dataKey: "sessions", name: "Sessions", color: "#1470AF" },
                ]}
                height={320}
              />
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <ChartTitle title="Top agencies by sessions" help={METRIC_HELP.topAgencies} />
              </CardHeader>
              <CardContent>
                <HorizontalBarChart data={topAgenciesChart} dataKey="sessions" categoryKey="name" height={320} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <ChartTitle title="Active agencies by type" help={METRIC_HELP.activeByType} />
              </CardHeader>
              <CardContent>
                <HorizontalBarChart
                  data={agencyTypeChart.map((r) => ({ type: r.type, active: r.active }))}
                  dataKey="active"
                  categoryKey="type"
                  color="#0891b2"
                  height={320}
                />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <ChartTitle
                title="All agency activity"
                help={METRIC_HELP.agencyTable}
                description="Click column headers to sort"
              />
            </CardHeader>
            <CardContent className="overflow-x-auto px-2 sm:px-4">
              <table className="min-w-[720px] w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-gray-500">
                    <th className="px-4 py-3 font-medium">Agency</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">Plan</th>
                    <th className="px-4 py-3 font-medium cursor-pointer" onClick={() => toggleSort("lastActive")}>Last Active</th>
                    <th className="px-4 py-3 font-medium">PR</th>
                    <th className="px-4 py-3 font-medium">Video</th>
                    <th className="px-4 py-3 font-medium cursor-pointer" onClick={() => toggleSort("totalSessions")}>Total</th>
                    <th className="px-4 py-3 font-medium cursor-pointer" onClick={() => toggleSort("downloads")}>Downloads</th>
                    <th className="px-4 py-3 font-medium">Copies</th>
                    <th className="px-4 py-3 font-medium">Spanish</th>
                    <th className="px-4 py-3 font-medium cursor-pointer" onClick={() => toggleSort("feedbackScore")}>Feedback</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedAgencies.length === 0 ? (
                    <tr><td colSpan={11} className="py-6 text-gray-500">No agency activity yet.</td></tr>
                  ) : (
                    sortedAgencies.map((a) => (
                      <tr key={`${a.agencyName}-${a.lastActive}`} className="border-b border-gray-100">
                        <td className="px-4 py-3 font-medium text-gray-900">{a.agencyName}</td>
                        <td className="px-4 py-3">{a.agencyType}</td>
                        <td className="px-4 py-3">{a.plan}</td>
                        <td className="px-4 py-3">{formatDate(a.lastActive)}</td>
                        <td className="px-4 py-3">{a.newPressReleaseSessions}</td>
                        <td className="px-4 py-3">{a.videoRequestSessions}</td>
                        <td className="px-4 py-3">{a.totalSessions}</td>
                        <td className="px-4 py-3">{a.downloads}</td>
                        <td className="px-4 py-3">{a.copies}</td>
                        <td className="px-4 py-3">{a.spanishTranslations}</td>
                        <td className="px-4 py-3">{a.feedbackScore != null ? `${a.feedbackScore}%` : "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="feedback" className="mt-6 space-y-6">
          <SummaryCards
            items={[
              { label: "Positive", value: pc.feedback.positiveCount, help: METRIC_HELP.positiveCount },
              { label: "Negative", value: pc.feedback.negativeCount, help: METRIC_HELP.negativeCount },
              { label: "Positive Rate", value: `${pc.feedback.positivePercent}%`, help: METRIC_HELP.positiveRate },
              { label: "Top Complaint", value: pc.feedback.mostCommonComplaint ?? "—", help: METRIC_HELP.topComplaint },
            ]}
          />

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <ChartTitle title="Helpful vs not helpful" help={METRIC_HELP.feedbackSummary} />
              </CardHeader>
              <CardContent className="h-[220px] sm:h-[260px]">
                {feedbackSummaryChart.every((d) => d.count === 0) ? (
                  <ChartEmpty message="No feedback yet." />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={feedbackSummaryChart} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" />
                      <YAxis allowDecimals={false} width={40} />
                      <RechartsTooltip />
                      <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                        <Cell fill="#059669" />
                        <Cell fill="#d97706" />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <ChartTitle title="Negative feedback reasons" help={METRIC_HELP.feedbackReasons} />
              </CardHeader>
              <CardContent>
                <HorizontalBarChart data={pc.feedbackByReason} dataKey="count" categoryKey="reason" color="#d97706" height={260} />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <ChartTitle title="Feedback by department type" help={METRIC_HELP.feedbackByType} />
            </CardHeader>
            <CardContent>
              <VerticalBarChart
                data={agencyTypeFeedbackChart}
                categoryKey="type"
                bars={[
                  { dataKey: "positive", name: "Positive", color: "#059669" },
                  { dataKey: "negative", name: "Negative", color: "#d97706" },
                ]}
                height={300}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <ChartTitle title="Recent feedback" help={METRIC_HELP.recentFeedback} />
            </CardHeader>
            <CardContent className="space-y-3 max-h-96 overflow-y-auto">
              {pc.feedback.recent.length === 0 ? (
                <p className="text-sm text-gray-500">No feedback yet.</p>
              ) : (
                pc.feedback.recent.map((f) => (
                  <div key={f.id} className="rounded border p-3 text-sm">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium">{f.agencyName}</span>
                      <span className="text-gray-500">{formatDate(f.createdAt)}</span>
                    </div>
                    <p className={f.rating === "positive" ? "text-green-700" : "text-amber-800"}>
                      {f.rating === "positive" ? "Helpful" : "Not helpful"}
                      {f.reason ? ` — ${f.reason}` : ""}
                    </p>
                    {f.comment && <p className="text-gray-600 mt-1">{f.comment}</p>}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="content" className="mt-6 space-y-6">
          {content ? (
            <>
              <SummaryCards
                items={[
                  { label: "Article Views", value: content.totals.views, help: METRIC_HELP.curatedViews },
                  { label: "Copies", value: content.totals.copies, help: METRIC_HELP.curatedCopies },
                  { label: "Downloads", value: content.totals.downloads, help: METRIC_HELP.curatedDownloads },
                  { label: "Articles not viewed", value: content.unusedArticles.length, help: METRIC_HELP.unusedArticles },
                ]}
              />

              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <ChartTitle title="Top articles" help={METRIC_HELP.topArticles} />
                  </CardHeader>
                  <CardContent>
                    <VerticalBarChart
                      data={contentArticlesChart}
                      categoryKey="name"
                      bars={[
                        { dataKey: "views", name: "Views", color: "#1470AF" },
                        { dataKey: "copies", name: "Copies", color: "#059669" },
                        { dataKey: "downloads", name: "Downloads", color: "#7c3aed" },
                      ]}
                      height={340}
                    />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <ChartTitle title="Views by category" help={METRIC_HELP.viewsByCategory} />
                  </CardHeader>
                  <CardContent>
                    <VerticalBarChart
                      data={contentCategoriesChart}
                      categoryKey="category"
                      bars={[
                        { dataKey: "views", name: "Views", color: "#1470AF" },
                        { dataKey: "copies", name: "Copies", color: "#059669" },
                      ]}
                      height={340}
                    />
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Article detail</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-6 lg:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-medium mb-2">Top articles</h3>
                    <ul className="space-y-2 text-sm">
                      {content.topArticles.length === 0 ? (
                        <li className="text-gray-500">No activity in this period.</li>
                      ) : (
                        content.topArticles.map((a) => (
                          <li key={a.path} className="flex justify-between gap-2 border-b pb-1">
                            <span className="truncate">{a.title}</span>
                            <span className="shrink-0 text-gray-500">{a.views}v · {a.copies}c · {a.downloads}d</span>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                  <div>
                    <h3 className="text-sm font-medium mb-2">Not viewed this period</h3>
                    <ul className="space-y-1 text-sm text-gray-600 max-h-64 overflow-y-auto">
                      {content.totals.views === 0 ? (
                        <li>No article views recorded in this period.</li>
                      ) : content.unusedArticles.length === 0 ? (
                        <li>All tracked articles had at least one view in this period.</li>
                      ) : (
                        content.unusedArticles.map((a) => (
                          <li key={a.path}>{a.category}: {a.title}</li>
                        ))
                      )}
                    </ul>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg flex items-center gap-2">
                    User journeys
                    <MetricHelp text={METRIC_HELP.userJourneys} />
                  </CardTitle>
                  <CardDescription>
                    Where visitors went before copying text or downloading a graphic in this period.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-6 lg:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-medium mb-2">Paths before copy</h3>
                    <ul className="space-y-2 text-sm">
                      {content.journeys.pathsBeforeCopy.length === 0 ? (
                        <li className="text-gray-500">No copy actions with session data in this period.</li>
                      ) : (
                        content.journeys.pathsBeforeCopy.map((row) => (
                          <li key={row.path} className="flex justify-between gap-2 border-b pb-1">
                            <span className="truncate">{row.label}</span>
                            <span className="shrink-0 text-gray-500">{row.count}</span>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                  <div>
                    <h3 className="text-sm font-medium mb-2">Paths before download</h3>
                    <ul className="space-y-2 text-sm">
                      {content.journeys.pathsBeforeDownload.length === 0 ? (
                        <li className="text-gray-500">No downloads with session data in this period.</li>
                      ) : (
                        content.journeys.pathsBeforeDownload.map((row) => (
                          <li key={row.path} className="flex justify-between gap-2 border-b pb-1">
                            <span className="truncate">{row.label}</span>
                            <span className="shrink-0 text-gray-500">{row.count}</span>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                  <div>
                    <h3 className="text-sm font-medium mb-2">Common journeys to copy</h3>
                    <ul className="space-y-2 text-sm">
                      {content.journeys.topJourneysToCopy.length === 0 ? (
                        <li className="text-gray-500">No multi-step copy journeys yet.</li>
                      ) : (
                        content.journeys.topJourneysToCopy.map((row) => (
                          <li key={row.journey} className="flex justify-between gap-2 border-b pb-1">
                            <span className="truncate">{row.journey}</span>
                            <span className="shrink-0 text-gray-500">{row.count}</span>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                  <div>
                    <h3 className="text-sm font-medium mb-2">Common journeys to download</h3>
                    <ul className="space-y-2 text-sm">
                      {content.journeys.topJourneysToDownload.length === 0 ? (
                        <li className="text-gray-500">No multi-step download journeys yet.</li>
                      ) : (
                        content.journeys.topJourneysToDownload.map((row) => (
                          <li key={row.journey} className="flex justify-between gap-2 border-b pb-1">
                            <span className="truncate">{row.journey}</span>
                            <span className="shrink-0 text-gray-500">{row.count}</span>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                </CardContent>
              </Card>
            </>
          ) : (
            <ChartEmpty message="Curated content analytics unavailable." />
          )}
        </TabsContent>

        <TabsContent value="segments" className="mt-6 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                Activity by payment status
                <MetricHelp text={METRIC_HELP.paymentSegments} />
              </CardTitle>
              <CardDescription>
                What currently paying, past paying, never paid, and anonymous visitors do in this period.
                Signed-in activity is tied to member email; anonymous is logged-out browsing.
              </CardDescription>
            </CardHeader>
          </Card>

          {(paymentSegments?.segments ?? []).map((seg) => (
            <Card key={seg.id}>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{seg.label}</CardTitle>
                <CardDescription>
                  {seg.id === "anonymous"
                    ? `${seg.activeMembers} visitor sessions with activity`
                    : `${seg.registeredMembers} registered · ${seg.activeMembers} active in period`}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="text-sm font-medium mb-2">Content library</h3>
                  <p className="text-sm text-muted-foreground mb-2">
                    {seg.contentViews} views · {seg.contentCopies} copies · {seg.contentDownloads} downloads
                  </p>
                  <ul className="space-y-1 text-sm">
                    {seg.topPages.length === 0 ? (
                      <li className="text-gray-500">No page views in this period.</li>
                    ) : (
                      seg.topPages.map((p) => (
                        <li key={p.path} className="flex justify-between gap-2 border-b pb-1">
                          <span className="truncate">{p.label}</span>
                          <span className="shrink-0 text-gray-500">{p.count}</span>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
                <div>
                  <h3 className="text-sm font-medium mb-2">Press Center</h3>
                  <p className="text-sm text-muted-foreground mb-2">
                    {seg.pressReleaseSessions} press releases · {seg.videoRequestSessions} video requests ·{" "}
                    {seg.pressCenterCopies} copies · {seg.pressCenterDownloads} downloads
                  </p>
                  <ul className="space-y-1 text-sm">
                    {seg.topIncidentTypes.length === 0 ? (
                      <li className="text-gray-500">No generations in this period.</li>
                    ) : (
                      seg.topIncidentTypes.map((t) => (
                        <li key={t.type} className="flex justify-between gap-2 border-b pb-1">
                          <span className="truncate capitalize">{t.type.replace(/_/g, " ")}</span>
                          <span className="shrink-0 text-gray-500">{t.count}</span>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
                {seg.topJourneysToCopy.length > 0 && (
                  <div className="lg:col-span-2">
                    <h3 className="text-sm font-medium mb-2">Common paths before copy</h3>
                    <ul className="space-y-1 text-sm">
                      {seg.topJourneysToCopy.map((j) => (
                        <li key={j.journey} className="flex justify-between gap-2 border-b pb-1">
                          <span className="truncate">{j.journey}</span>
                          <span className="shrink-0 text-gray-500">{j.count}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </TabsContent>
        </>
        ) : null}
      </Tabs>
    </div>
    </TooltipProvider>
  )
}

/** @deprecated Use MetricsDashboardView */
export const PressCenterDashboardView = MetricsDashboardView
