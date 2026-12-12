"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts"
import {
  BarChart3,
  Calendar,
  Eye,
  FileText,
  Globe,
  RefreshCw,
  Search,
  TrendingUp,
  Users,
  X,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { useIsMobile } from "@/hooks/use-mobile"
import {
  pageLabel,
  type TrafficGrain,
  type TrafficPageRow,
  type TrafficPoint,
} from "@/lib/site-traffic"

type Report = {
  grain: TrafficGrain
  startMs: number
  endMs: number
  rangeLabel: string
  views: number
  uniqueIps: number
  viewsWithoutIp: number
  priorYearViews: number
  yoyPercent: number | null
  series: TrafficPoint[]
  pages: TrafficPageRow[]
  visitors: {
    ip: string
    views: number
    lastSeen: number
    pages: { path: string; views: number }[]
  }[]
  olderContentViews?: number
  trackingStartedAt?: number | null
  comparisonReady?: boolean
}

type VisitorDetail = {
  locationLabel: string
  visits: { path: string; createdAt: number }[]
  truncated: boolean
}

const GRAINS: { id: TrafficGrain; label: string; defaultHint: string }[] = [
  { id: "hour", label: "Hour", defaultHint: "Last 24 hours" },
  { id: "day", label: "Day", defaultHint: "Last 30 days" },
  { id: "week", label: "Week", defaultHint: "Last 12 weeks" },
  { id: "month", label: "Month", defaultHint: "Last 12 months" },
  { id: "quarter", label: "Quarter", defaultHint: "Last 8 quarters" },
  { id: "year", label: "Year", defaultHint: "Last 5 years" },
]

function easternStamp(ms: number): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms))
}

function easternDay(ms: number): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(ms))
}

function TrafficBarTooltip({
  active,
  payload,
  comparisonReady,
}: {
  active?: boolean
  payload?: Array<{ payload?: TrafficPoint }>
  comparisonReady?: boolean
}) {
  if (!active || !payload?.length || !payload[0]?.payload) return null
  const point = payload[0].payload
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-lg">
      <p className="font-semibold text-slate-900">{point.label}</p>
      <div className="mt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="inline-block h-2 w-2 rounded-sm bg-[#1470AF]" />
            Page views
          </span>
          <span className="font-semibold tabular-nums text-slate-900">
            {point.views.toLocaleString()}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="inline-block h-2 w-2 rounded-sm bg-[#0ea5e9]" />
            Unique visitors
          </span>
          <span className="font-semibold tabular-nums text-slate-900">
            {point.uniqueIps.toLocaleString()}
          </span>
        </div>
        {comparisonReady && (
          <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1 text-slate-500">
            <span>Last year</span>
            <span className="tabular-nums">
              {point.priorYearViews.toLocaleString()}
              {point.yoyPercent !== null
                ? ` (${point.yoyPercent > 0 ? "+" : ""}${point.yoyPercent}%)`
                : ""}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

export function SiteTrafficPanel() {
  const isMobile = useIsMobile()
  const [grain, setGrain] = useState<TrafficGrain>("day")
  const [showCustomDates, setShowCustomDates] = useState(false)
  const [customStart, setCustomStart] = useState("")
  const [customEnd, setCustomEnd] = useState("")
  const [appliedStart, setAppliedStart] = useState("")
  const [appliedEnd, setAppliedEnd] = useState("")
  const [showVisitorsBar, setShowVisitorsBar] = useState(true)
  const [pageSearch, setPageSearch] = useState("")
  const [showAllVisitors, setShowAllVisitors] = useState(false)

  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [selectedIp, setSelectedIp] = useState<string | null>(null)
  const [detail, setDetail] = useState<VisitorDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const params = new URLSearchParams({ grain })
    if (appliedStart) params.set("start", appliedStart)
    if (appliedEnd) params.set("end", appliedEnd)

    try {
      const res = await fetch(`/api/admin/site-traffic?${params}`, { credentials: "same-origin" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not load website analytics")
      setReport(data as Report)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load website analytics")
    } finally {
      setLoading(false)
    }
  }, [grain, appliedStart, appliedEnd])

  useEffect(() => {
    void load()
  }, [load])

  const openVisitor = useCallback(
    async (ip: string) => {
      setSelectedIp(ip)
      setDetail(null)
      setDetailError(null)
      setDetailLoading(true)
      const params = new URLSearchParams({ ip })
      if (report?.startMs && report?.endMs) {
        params.set("startMs", String(report.startMs))
        params.set("endMs", String(report.endMs))
      }
      try {
        const res = await fetch(`/api/admin/site-traffic/visitor?${params}`, {
          credentials: "same-origin",
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || "Could not load visitor details")
        setDetail(data as VisitorDetail)
      } catch (err) {
        setDetailError(err instanceof Error ? err.message : "Could not load visitor details")
      } finally {
        setDetailLoading(false)
      }
    },
    [report?.startMs, report?.endMs]
  )

  const handleGrainChange = (next: TrafficGrain) => {
    setGrain(next)
    // Clear custom dates when switching granularity so each timeframe shows its natural window
    if (appliedStart || appliedEnd) {
      setAppliedStart("")
      setAppliedEnd("")
      setCustomStart("")
      setCustomEnd("")
      setShowCustomDates(false)
    }
  }

  const handleApplyCustom = () => {
    setAppliedStart(customStart)
    setAppliedEnd(customEnd)
  }

  const handleClearCustom = () => {
    setCustomStart("")
    setCustomEnd("")
    setAppliedStart("")
    setAppliedEnd("")
    setShowCustomDates(false)
  }

  const activeGrainMeta = GRAINS.find((g) => g.id === grain) ?? GRAINS[1]
  const series = report?.series ?? []
  const hasViews = (report?.views ?? 0) > 0

  const peakPoint = useMemo(() => {
    if (!series.length) return null
    return series.reduce<TrafficPoint | null>(
      (best, point) => (!best || point.views > best.views ? point : best),
      null
    )
  }, [series])

  const avgViewsPerPeriod = useMemo(() => {
    if (!series.length || !report) return 0
    return Math.round((report.views / series.length) * 10) / 10
  }, [series.length, report])

  const pagesPerVisitor = useMemo(() => {
    if (!report || report.uniqueIps <= 0) return null
    return Math.round((report.views / report.uniqueIps) * 10) / 10
  }, [report])

  const filteredPages = useMemo(() => {
    const list = report?.pages ?? []
    const q = pageSearch.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (p) => p.path.toLowerCase().includes(q) || pageLabel(p.path).toLowerCase().includes(q)
    )
  }, [report?.pages, pageSearch])

  const maxPageViews = useMemo(() => {
    const list = report?.pages ?? []
    return list.length > 0 ? Math.max(...list.map((p) => p.views), 1) : 1
  }, [report?.pages])

  const xAxisInterval = useMemo(() => {
    const len = series.length
    if (len <= 12) return 0
    if (len <= 24) return isMobile ? 3 : 1
    if (len <= 35) return isMobile ? 5 : 2
    return Math.max(1, Math.floor(len / (isMobile ? 6 : 12)))
  }, [series.length, isMobile])

  const visibleVisitors = showAllVisitors
    ? (report?.visitors ?? [])
    : (report?.visitors ?? []).slice(0, 10)

  const hasCustomActive = Boolean(appliedStart || appliedEnd)

  return (
    <div className="space-y-6">
      {/* Clean Top Control Bar: Hour | Day | Week | Month | Quarter | Year */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-slate-900">Website Traffic</h2>
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {report?.rangeLabel ?? activeGrainMeta.defaultHint} · ET
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Public page views and unique visitors (admin pages excluded).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 6 Timeframe Buttons */}
            <div
              role="tablist"
              aria-label="Traffic timeframe"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1"
            >
              {GRAINS.map((item) => {
                const active = grain === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleGrainChange(item.id)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-medium transition-all sm:text-sm",
                      active
                        ? "bg-[#1470AF] text-white shadow-xs"
                        : "text-slate-600 hover:bg-white hover:text-slate-900"
                    )}
                  >
                    {item.label}
                  </button>
                )
              })}
            </div>

            <Button
              type="button"
              variant={showCustomDates || hasCustomActive ? "secondary" : "outline"}
              size="sm"
              onClick={() => setShowCustomDates((v) => !v)}
              className="gap-1.5"
            >
              <Calendar className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Custom dates</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void load()}
              disabled={loading}
              aria-label="Refresh traffic data"
              className="gap-1.5"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            </Button>
          </div>
        </div>

        {showCustomDates && (
          <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
            <div className="space-y-1">
              <label htmlFor="traffic-start" className="block text-xs font-medium text-slate-600">
                Start date
              </label>
              <Input
                id="traffic-start"
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-9 w-40"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="traffic-end" className="block text-xs font-medium text-slate-600">
                End date
              </label>
              <Input
                id="traffic-end"
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-9 w-40"
              />
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleApplyCustom}
              disabled={loading || (!customStart && !customEnd)}
              className="h-9 bg-[#1470AF] text-white hover:bg-[#1470AF]/90"
            >
              Apply range
            </Button>
            {hasCustomActive && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={handleClearCustom}
                className="h-9 gap-1 text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
                Reset
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Error State */}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>{error}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      )}

      {/* Initial Loading Skeleton */}
      {loading && !report ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
            ))}
          </div>
          <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
        </div>
      ) : null}

      {report ? (
        <>
          {/* 4 Concise KPI Summary Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-slate-500">Total Page Views</p>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1470AF]/10 text-[#1470AF]">
                    <Eye className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {report.views.toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {peakPoint && peakPoint.views > 0
                    ? `Peak: ${peakPoint.views.toLocaleString()} (${peakPoint.shortLabel}) · Avg ${avgViewsPerPeriod}/${grain}`
                    : `0 views in ${report.rangeLabel.toLowerCase()}`}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-slate-500">Unique Visitors</p>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600">
                    <Users className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {report.uniqueIps.toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {pagesPerVisitor != null
                    ? `${pagesPerVisitor} page views per visitor (by IP)`
                    : "Distinct visitor IP addresses"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-slate-500">Pages Viewed</p>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
                    <FileText className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {report.pages.length.toLocaleString()}
                </p>
                <p className="mt-1 truncate text-xs text-slate-500">
                  {report.pages[0]
                    ? `Top: ${pageLabel(report.pages[0].path)} (${report.pages[0].views.toLocaleString()})`
                    : "No pages visited yet"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-slate-500">
                    {report.comparisonReady ? "vs. Last Year" : "Tracking Since"}
                  </p>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600">
                    <TrendingUp className="h-4 w-4" />
                  </div>
                </div>
                {report.comparisonReady ? (
                  <>
                    <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                      {report.yoyPercent === null
                        ? "New"
                        : `${report.yoyPercent > 0 ? "+" : ""}${report.yoyPercent}%`}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {report.priorYearViews.toLocaleString()} views in same stretch last year
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-2 text-xl font-bold tracking-tight text-slate-900">
                      {report.trackingStartedAt ? easternDay(report.trackingStartedAt) : "Not started"}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      YoY comparison unlocks after 12 months
                    </p>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Primary Bar Graph: Website Views Over Time */}
          <Card className={cn("transition-opacity", loading && "opacity-60")}>
            <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base font-semibold text-slate-900 sm:text-lg">
                  <BarChart3 className="h-5 w-5 text-[#1470AF]" />
                  Website Views by {activeGrainMeta.label}
                </CardTitle>
                <CardDescription className="mt-0.5">
                  {report.rangeLabel} · {series.length}{" "}
                  {series.length === 1 ? grain : `${grain}s`}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowVisitorsBar((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                    showVisitorsBar
                      ? "border-sky-200 bg-sky-50 text-sky-800"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  )}
                >
                  <span
                    className={cn(
                      "inline-block h-2.5 w-2.5 rounded-xs",
                      showVisitorsBar ? "bg-[#0ea5e9]" : "bg-slate-300"
                    )}
                  />
                  Show Unique Visitors
                </button>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              {!hasViews ? (
                <div className="flex h-[280px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-6 text-center">
                  <BarChart3 className="h-8 w-8 text-slate-300" />
                  <p className="mt-2 text-sm font-medium text-slate-700">
                    No page views recorded in {report.rangeLabel.toLowerCase()}
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-500">
                    Try switching to a broader timeframe (Week, Month, or Year) or browse a public
                    page on your site to verify live tracking.
                  </p>
                </div>
              ) : (
                <>
                  <div className="h-[300px] w-full sm:h-[340px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={series}
                        margin={{ top: 8, right: 12, left: 0, bottom: 8 }}
                        barGap={2}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#e2e8f0"
                        />
                        <XAxis
                          dataKey="shortLabel"
                          interval={xAxisInterval}
                          tick={{ fontSize: isMobile ? 10 : 11, fill: "#64748b" }}
                          tickLine={false}
                          axisLine={{ stroke: "#e2e8f0" }}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: "#64748b" }}
                          tickLine={false}
                          axisLine={false}
                          width={42}
                        />
                        <RechartsTooltip
                          cursor={{ fill: "#f1f5f9" }}
                          content={
                            <TrafficBarTooltip comparisonReady={report.comparisonReady} />
                          }
                        />
                        <Bar
                          dataKey="views"
                          name="Page views"
                          fill="#1470AF"
                          radius={[5, 5, 0, 0]}
                          maxBarSize={44}
                        />
                        {showVisitorsBar && (
                          <Bar
                            dataKey="uniqueIps"
                            name="Unique visitors"
                            fill="#0ea5e9"
                            radius={[5, 5, 0, 0]}
                            maxBarSize={44}
                          />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-5 text-xs text-slate-600">
                    <span className="flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#1470AF]" />
                      Page views
                    </span>
                    {showVisitorsBar && (
                      <span className="flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#0ea5e9]" />
                        Unique visitors (IPs)
                      </span>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Pages Viewed Breakdown */}
          <Card>
            <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base font-semibold text-slate-900 sm:text-lg">
                  Pages Viewed
                </CardTitle>
                <CardDescription className="mt-0.5">
                  Most visited pages in {report.rangeLabel.toLowerCase()}
                </CardDescription>
              </div>
              {(report.pages.length > 5 || pageSearch) && (
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    value={pageSearch}
                    onChange={(e) => setPageSearch(e.target.value)}
                    placeholder="Filter pages..."
                    className="h-9 pl-8 text-sm"
                  />
                </div>
              )}
            </CardHeader>
            <CardContent className="p-0">
              {filteredPages.length === 0 ? (
                <p className="px-6 py-8 text-center text-sm text-slate-500">
                  {pageSearch
                    ? `No pages matching "${pageSearch}".`
                    : `No pages viewed in ${report.rangeLabel.toLowerCase()}.`}
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  <div className="hidden grid-cols-12 gap-4 bg-slate-50/70 px-6 py-2.5 text-xs font-medium text-slate-500 sm:grid">
                    <div className="col-span-6">Page</div>
                    <div className="col-span-3">Traffic share</div>
                    <div className="col-span-1 text-right">Visitors</div>
                    <div className="col-span-2 text-right">Views</div>
                  </div>
                  {filteredPages.map((page) => {
                    const barWidth = Math.max(4, Math.round((page.views / maxPageViews) * 100))
                    return (
                      <div
                        key={page.path}
                        className="grid grid-cols-1 gap-2 px-6 py-3.5 transition-colors hover:bg-slate-50/60 sm:grid-cols-12 sm:items-center sm:gap-4"
                      >
                        <div className="min-w-0 sm:col-span-6">
                          <p className="truncate font-medium text-slate-900">
                            {pageLabel(page.path)}
                          </p>
                          <p className="truncate text-xs text-slate-500">{page.path}</p>
                        </div>
                        <div className="flex items-center gap-2.5 sm:col-span-3">
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-[#1470AF]"
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                          <span className="w-11 text-right text-xs tabular-nums text-slate-500">
                            {page.sharePercent}%
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-500 sm:col-span-1 sm:justify-end sm:text-sm">
                          <span className="sm:hidden">Visitors</span>
                          <span className="tabular-nums">{page.uniqueIps.toLocaleString()}</span>
                        </div>
                        <div className="flex items-center justify-between text-sm font-semibold text-slate-900 sm:col-span-2 sm:justify-end">
                          <span className="text-xs font-normal text-slate-500 sm:hidden">Views</span>
                          <span className="tabular-nums">{page.views.toLocaleString()}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Recent Visitors by IP */}
          <Card>
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Globe className="h-4 w-4 text-slate-500" />
                Visitor Activity by IP
              </CardTitle>
              <CardDescription>
                Click any IP address to see its city/country and exact page history for{" "}
                {report.rangeLabel.toLowerCase()}.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {visibleVisitors.length === 0 ? (
                <p className="px-6 py-8 text-center text-sm text-slate-500">
                  No visitor IP addresses recorded in {report.rangeLabel.toLowerCase()}.
                </p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50/70 text-xs text-slate-500">
                        <tr>
                          <th className="px-6 py-3 font-medium">IP address</th>
                          <th className="px-6 py-3 font-medium">Top page</th>
                          <th className="px-6 py-3 text-right font-medium">Views</th>
                          <th className="px-6 py-3 text-right font-medium">Last visit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleVisitors.map((visitor) => (
                          <tr key={visitor.ip} className="hover:bg-slate-50/60">
                            <td className="px-6 py-3">
                              <button
                                type="button"
                                className="font-mono text-xs font-medium text-[#1470AF] underline decoration-[#1470AF]/30 underline-offset-2 hover:decoration-[#1470AF] sm:text-sm"
                                onClick={() => void openVisitor(visitor.ip)}
                              >
                                {visitor.ip}
                              </button>
                            </td>
                            <td className="max-w-[260px] truncate px-6 py-3 text-slate-600">
                              {visitor.pages[0] ? pageLabel(visitor.pages[0].path) : "—"}
                            </td>
                            <td className="px-6 py-3 text-right font-medium tabular-nums text-slate-900">
                              {visitor.views.toLocaleString()}
                            </td>
                            <td className="whitespace-nowrap px-6 py-3 text-right text-xs text-slate-500">
                              {easternStamp(visitor.lastSeen)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {(report.visitors.length > 10) && (
                    <div className="border-t border-slate-100 px-6 py-3 text-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowAllVisitors((v) => !v)}
                        className="text-xs text-slate-600"
                      >
                        {showAllVisitors
                          ? "Show top 10 visitors"
                          : `Show all ${report.visitors.length} visitors`}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {(report.viewsWithoutIp > 0 || (report.olderContentViews || 0) > 0) && (
            <p className="text-xs leading-5 text-slate-500">
              {report.viewsWithoutIp > 0
                ? `${report.viewsWithoutIp.toLocaleString()} page views did not include an IP address, so they are counted in totals but omitted from the IP list. `
                : ""}
              {(report.olderContentViews || 0) > 0
                ? `Content pages also had ${report.olderContentViews?.toLocaleString()} recorded views before full-site tracking started.`
                : ""}
            </p>
          )}

          {/* Visitor Detail Dialog */}
          <Dialog
            open={selectedIp !== null}
            onOpenChange={(open) => {
              if (!open) setSelectedIp(null)
            }}
          >
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
              <DialogHeader>
                <DialogTitle className="font-mono text-base">{selectedIp}</DialogTitle>
                <DialogDescription>
                  {detailLoading
                    ? "Looking up pages and location…"
                    : detailError || detail?.locationLabel || "Location not available"}
                </DialogDescription>
              </DialogHeader>
              {detail && !detailLoading ? (
                <div>
                  <p className="text-sm text-slate-600">
                    {detail.truncated
                      ? "Latest 200 page views"
                      : `${detail.visits.length.toLocaleString()} page ${
                          detail.visits.length === 1 ? "view" : "views"
                        }`}{" "}
                    in {report.rangeLabel.toLowerCase()}.
                  </p>
                  <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {detail.visits.length === 0 ? (
                      <li className="px-3 py-3 text-sm text-slate-500">
                        No pages in {report.rangeLabel.toLowerCase()}.
                      </li>
                    ) : (
                      detail.visits.map((visit, index) => (
                        <li
                          key={`${visit.createdAt}-${visit.path}-${index}`}
                          className="flex items-start justify-between gap-4 px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <span className="block truncate font-medium text-slate-900">
                              {pageLabel(visit.path)}
                            </span>
                            <span className="block truncate text-xs text-slate-500">
                              {visit.path}
                            </span>
                          </div>
                          <span className="shrink-0 whitespace-nowrap text-xs text-slate-500">
                            {easternStamp(visit.createdAt)}
                          </span>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              ) : null}
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  )
}
