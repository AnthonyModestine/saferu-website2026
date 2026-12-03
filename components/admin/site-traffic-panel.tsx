"use client"

import { useCallback, useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { pageLabel, type TrafficGrain, type TrafficPoint } from "@/lib/site-traffic"

type Report = {
  views: number
  uniqueIps: number
  viewsWithoutIp: number
  priorYearViews: number
  yoyPercent: number | null
  series: TrafficPoint[]
  pages: { path: string; views: number }[]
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

const GRAINS: { id: TrafficGrain; label: string }[] = [
  { id: "hour", label: "Hour" },
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "quarter", label: "Quarter" },
  { id: "year", label: "Year" },
]

const RANGE_LABEL: Record<string, string> = {
  "7d": "the last 7 days",
  "30d": "the last 30 days",
  "90d": "the last 90 days",
  year: "this year",
  custom: "the dates you picked",
}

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
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(ms))
}

export function SiteTrafficPanel({
  preset,
  customStart,
  customEnd,
}: {
  preset: string
  customStart: string
  customEnd: string
}) {
  const [grain, setGrain] = useState<TrafficGrain>("day")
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
    const params = new URLSearchParams({ preset, grain })
    if (preset === "custom") {
      if (customStart) params.set("start", customStart)
      if (customEnd) params.set("end", customEnd)
    }
    try {
      const res = await fetch(`/api/admin/site-traffic?${params}`, { credentials: "same-origin" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not load traffic")
      setReport(data as Report)
    } catch (err) {
      setReport(null)
      setError(err instanceof Error ? err.message : "Could not load traffic")
    } finally {
      setLoading(false)
    }
  }, [preset, customStart, customEnd, grain])

  useEffect(() => {
    void load()
  }, [load])

  const openVisitor = useCallback(
    async (ip: string) => {
      setSelectedIp(ip)
      setDetail(null)
      setDetailError(null)
      setDetailLoading(true)
      const params = new URLSearchParams({ preset, ip })
      if (preset === "custom") {
        if (customStart) params.set("start", customStart)
        if (customEnd) params.set("end", customEnd)
      }
      try {
        const res = await fetch(`/api/admin/site-traffic/visitor?${params}`, { credentials: "same-origin" })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || "Could not load this visitor")
        setDetail(data as VisitorDetail)
      } catch (err) {
        setDetailError(err instanceof Error ? err.message : "Could not load this visitor")
      } finally {
        setDetailLoading(false)
      }
    },
    [preset, customStart, customEnd]
  )

  const visited = (report?.series || []).filter((point) => point.views > 0).slice(-20).reverse()
  const rangeLabel = RANGE_LABEL[preset] || "the selected dates"
  const grainLabel = GRAINS.find((item) => item.id === grain)?.label.toLowerCase() || "day"

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-3xl">
          <h2 className="text-xl font-semibold text-slate-900">Website visits</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Showing {rangeLabel}. A visit is one public page opened in a browser. Refreshing the
            same page counts again. One IP address is one network, not always one person. Admin
            pages are left out.
          </p>
        </div>
        <Tabs value={grain} onValueChange={(value) => setGrain(value as TrafficGrain)} className="max-w-full">
          <TabsList className="inline-flex h-auto max-w-full flex-nowrap overflow-x-auto">
            {GRAINS.map((item) => (
              <TabsTrigger key={item.id} value={item.id} className="px-3 text-sm">
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {loading && !report ? <p className="text-sm text-slate-500">Loading visits…</p> : null}

      {report ? (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <Card>
              <CardContent className="px-6 py-6">
                <p className="text-sm text-slate-500">Page opens</p>
                <p className="mt-1 text-4xl font-semibold tracking-tight">{report.views.toLocaleString()}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="px-6 py-6">
                <p className="text-sm text-slate-500">Different IP addresses</p>
                <p className="mt-1 text-4xl font-semibold tracking-tight">{report.uniqueIps.toLocaleString()}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="px-6 py-6">
                <p className="text-sm text-slate-500">Compared with last year</p>
                <p className="mt-1 text-2xl font-semibold leading-snug tracking-tight">
                  {report.comparisonReady
                    ? report.yoyPercent === null
                      ? "No visits last year"
                      : `${report.yoyPercent > 0 ? "+" : ""}${report.yoyPercent}%`
                    : "Not ready yet"}
                </p>
                <p className="mt-2 text-sm text-slate-500">
                  {report.comparisonReady
                    ? `${report.priorYearViews.toLocaleString()} page opens in the same stretch last year.`
                    : "A fair comparison needs a full year of this same tracker."}
                </p>
              </CardContent>
            </Card>
          </div>

          <p className="text-sm leading-6 text-slate-600">
            {report.trackingStartedAt
              ? `These numbers start ${easternDay(report.trackingStartedAt)}. Days before that show zero because this tracker was not on yet.`
              : "No full-site visits have been recorded yet."}
            {report.viewsWithoutIp > 0
              ? ` ${report.viewsWithoutIp.toLocaleString()} page opens did not include an IP address, so they are not in the IP list.`
              : ""}
            {(report.olderContentViews || 0) > 0
              ? ` Separately, content pages had ${report.olderContentViews?.toLocaleString()} recorded opens before this tracker. Those are not added to the numbers above.`
              : ""}
          </p>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-5 py-4">
              <h3 className="font-semibold text-slate-900">Visits by {grainLabel}</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">When</th>
                    <th className="px-5 py-3 font-medium">Page opens</th>
                    <th className="px-5 py-3 font-medium">IP addresses</th>
                  </tr>
                </thead>
                <tbody>
                  {visited.length === 0 ? (
                    <tr>
                      <td className="px-5 py-4 text-slate-500" colSpan={3}>
                        No visits in {rangeLabel}.
                      </td>
                    </tr>
                  ) : (
                    visited.map((point) => (
                      <tr key={point.period} className="border-t border-slate-100">
                        <td className="px-5 py-3">{point.label}</td>
                        <td className="px-5 py-3">{point.views.toLocaleString()}</td>
                        <td className="px-5 py-3">{point.uniqueIps.toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-5 py-4">
              <h3 className="font-semibold text-slate-900">Pages</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Page</th>
                    <th className="px-5 py-3 font-medium">Page opens</th>
                  </tr>
                </thead>
                <tbody>
                  {report.pages.length === 0 ? (
                    <tr>
                      <td className="px-5 py-4 text-slate-500" colSpan={2}>
                        No pages yet.
                      </td>
                    </tr>
                  ) : (
                    report.pages.map((page) => (
                      <tr key={page.path} className="border-t border-slate-100">
                        <td className="px-5 py-3">
                          <span className="font-medium text-slate-900">{pageLabel(page.path)}</span>
                          <span className="mt-0.5 block text-xs text-slate-500">{page.path}</span>
                        </td>
                        <td className="px-5 py-3">{page.views.toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-5 py-4">
              <h3 className="font-semibold text-slate-900">IP addresses</h3>
              <p className="mt-1 text-sm text-slate-500">
                Click an address to see the pages it opened and the city and country it came from.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">IP address</th>
                    <th className="px-5 py-3 font-medium">Page opens</th>
                    <th className="px-5 py-3 font-medium">Last visit</th>
                  </tr>
                </thead>
                <tbody>
                  {report.visitors.length === 0 ? (
                    <tr>
                      <td className="px-5 py-4 text-slate-500" colSpan={3}>
                        No IP addresses yet.
                      </td>
                    </tr>
                  ) : (
                    report.visitors.map((visitor) => (
                      <tr key={visitor.ip} className="border-t border-slate-100">
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            className="font-medium text-blue-800 underline decoration-blue-200 underline-offset-2 hover:decoration-blue-800"
                            onClick={() => void openVisitor(visitor.ip)}
                          >
                            {visitor.ip}
                          </button>
                        </td>
                        <td className="px-5 py-3">{visitor.views.toLocaleString()}</td>
                        <td className="whitespace-nowrap px-5 py-3">{easternStamp(visitor.lastSeen)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <Dialog open={selectedIp !== null} onOpenChange={(open) => { if (!open) setSelectedIp(null) }}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
              <DialogHeader>
                <DialogTitle>{selectedIp}</DialogTitle>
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
                      ? "Latest 200 page opens"
                      : `${detail.visits.length.toLocaleString()} page ${detail.visits.length === 1 ? "open" : "opens"}`}{" "}
                    in {rangeLabel}.
                  </p>
                  <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {detail.visits.length === 0 ? (
                      <li className="px-3 py-3 text-sm text-slate-500">No pages in {rangeLabel}.</li>
                    ) : (
                      detail.visits.map((visit, index) => (
                        <li key={`${visit.createdAt}-${visit.path}-${index}`} className="px-3 py-2.5">
                          <span className="font-medium text-slate-900">{pageLabel(visit.path)}</span>
                          <span className="mt-0.5 block text-xs text-slate-500">{visit.path}</span>
                          <span className="mt-0.5 block text-xs text-slate-500">{easternStamp(visit.createdAt)}</span>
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
