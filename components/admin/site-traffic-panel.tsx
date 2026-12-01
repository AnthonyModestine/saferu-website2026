"use client"

import { useCallback, useEffect, useState } from "react"
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { TrafficGrain, TrafficPoint } from "@/lib/site-traffic"

type Report = {
  views: number
  uniqueIps: number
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
}

const GRAINS: { id: TrafficGrain; label: string }[] = [
  { id: "hour", label: "Hour" },
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "quarter", label: "Quarter" },
  { id: "year", label: "Year" },
]

function yoyLabel(value: number | null): string {
  if (value === null) return "New"
  if (value > 0) return `+${value}% vs last year`
  return `${value}% vs last year`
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Website traffic</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Public page views on SaferU, with the IP address and the pages that address opened.
            Admin pages are not counted. Hourly view shows the latest 14 days of the selected range.
            Counts begin with this update.
          </p>
        </div>
        <Tabs value={grain} onValueChange={(value) => setGrain(value as TrafficGrain)}>
          <TabsList className="inline-flex h-auto w-max flex-nowrap">
            {GRAINS.map((item) => (
              <TabsTrigger key={item.id} value={item.id} className="px-2.5 text-xs sm:text-sm">
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {loading && !report ? <p className="text-sm text-slate-500">Loading traffic…</p> : null}

      {report ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-slate-500">Views</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-semibold">{report.views.toLocaleString()}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-slate-500">IP addresses</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-semibold">{report.uniqueIps.toLocaleString()}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-slate-500">Year over year</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold">{yoyLabel(report.yoyPercent)}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {report.priorYearViews.toLocaleString()} views in the same periods last year
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Views compared with last year</CardTitle>
            </CardHeader>
            <CardContent className="h-[280px]">
              {report.series.every((point) => point.views === 0 && point.priorYearViews === 0) ? (
                <p className="text-sm text-slate-500">No page views in this range yet.</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={report.series}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={36} />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="views" name="This year" stroke="#1470AF" strokeWidth={2} dot={false} />
                    <Line
                      type="monotone"
                      dataKey="priorYearViews"
                      name="Last year"
                      stroke="#94a3b8"
                      strokeWidth={2}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Pages</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-slate-500">
                      <th className="py-2 pr-3 font-medium">Page</th>
                      <th className="py-2 font-medium">Views</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.pages.length === 0 ? (
                      <tr>
                        <td className="py-3 text-slate-500" colSpan={2}>
                          No pages yet.
                        </td>
                      </tr>
                    ) : (
                      report.pages.map((page) => (
                        <tr key={page.path} className="border-b border-slate-100">
                          <td className="py-2 pr-3">{page.path}</td>
                          <td className="py-2">{page.views.toLocaleString()}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">IP addresses</CardTitle>
              </CardHeader>
              <CardContent className="max-h-[520px] space-y-4 overflow-y-auto">
                {report.visitors.length === 0 ? (
                  <p className="text-sm text-slate-500">No visitors yet.</p>
                ) : (
                  report.visitors.map((visitor) => (
                    <div key={visitor.ip} className="border-b border-slate-100 pb-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="font-medium text-slate-900">{visitor.ip}</p>
                        <p className="text-xs text-slate-500">
                          {visitor.views.toLocaleString()} views ·{" "}
                          {new Date(visitor.lastSeen).toLocaleString()}
                        </p>
                      </div>
                      <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
                        {visitor.pages.map((page) => (
                          <li key={page.path}>
                            {page.path} · {page.views}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  )
}
