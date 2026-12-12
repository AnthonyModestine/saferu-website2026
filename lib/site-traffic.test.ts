import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  buildSiteTrafficReport,
  buildVisitorDetail,
  defaultTrafficRange,
  isPublicSitePath,
  normalizeSitePath,
  pageLabel,
  parseCustomTrafficRange,
  periodKeysInRange,
  priorYearPeriod,
  trafficPeriodKey,
  type TrafficGrain,
} from "@/lib/site-traffic"

describe("site traffic", () => {
  it("counts public pages, normalizes trailing slashes, and skips admin", () => {
    assert.equal(isPublicSitePath("/"), true)
    assert.equal(isPublicSitePath("/crime-prevention"), true)
    assert.equal(isPublicSitePath("/crime-prevention/"), true)
    assert.equal(normalizeSitePath("/pricing/?ref=home"), "/pricing")
    assert.equal(normalizeSitePath("/"), "/")
    assert.equal(isPublicSitePath("/admin/metrics"), false)
    assert.equal(isPublicSitePath("/api/track"), false)
    assert.equal(isPublicSitePath("/_next/static/chunk.js"), false)
  })

  it("names pages in plain language and ignores a missing IP", () => {
    assert.equal(pageLabel("/"), "Home")
    assert.equal(pageLabel("/crime-prevention"), "Crime Prevention")
    const start = Date.parse("2026-12-01T15:00:00.000Z")
    const report = buildSiteTrafficReport({
      startMs: start,
      endMs: start + 1000,
      grain: "day",
      events: [{ path: "/", ip: "unknown", createdAt: start }],
    })
    assert.equal(report.views, 1)
    assert.equal(report.uniqueIps, 0)
    assert.equal(report.viewsWithoutIp, 1)
    assert.equal(report.visitors.length, 0)
    assert.equal(report.pages[0]?.sharePercent, 100)
    assert.equal(report.pages[0]?.uniqueIps, 0)
  })

  it("compares a period with the same period last year across all grains", () => {
    assert.equal(priorYearPeriod("2026-12", "month"), "2025-12")
    assert.equal(priorYearPeriod("2026-Q4", "quarter"), "2025-Q4")
    assert.equal(priorYearPeriod("2026", "year"), "2025")
    assert.equal(priorYearPeriod("2024-02-29", "day"), "2023-02-28")
    assert.equal(priorYearPeriod("2026-12-01 14", "hour"), "2025-12-01 14")
    // Week prior-year key must snap to a Monday (2025-12-01 is a Monday, matching trafficPeriodKey for Dec 7, 2025)
    const priorWeek = priorYearPeriod("2026-12-07", "week")
    assert.equal(priorWeek, "2025-12-01")
    assert.equal(trafficPeriodKey(Date.parse("2025-12-03T16:00:00.000Z"), "week"), priorWeek)
  })

  it("produces expected default ranges and bucket counts for hour, day, week, month, quarter, and year", () => {
    const now = Date.parse("2026-12-11T19:30:00.000Z") // Dec 11, 2026 2:30 PM ET
    const expectedCounts: Record<TrafficGrain, number> = {
      hour: 24,
      day: 30,
      week: 12,
      month: 12,
      quarter: 8,
      year: 5,
    }

    for (const grain of Object.keys(expectedCounts) as TrafficGrain[]) {
      const range = defaultTrafficRange(grain, now)
      assert.ok(range.startMs < range.endMs, `${grain} startMs should be before endMs`)
      const keys = periodKeysInRange(range.startMs, range.endMs, grain)
      assert.equal(
        keys.length,
        expectedCounts[grain],
        `expected ${expectedCounts[grain]} buckets for ${grain}, got ${keys.length} (${keys.join(", ")})`
      )
    }
  })

  it("does not leak out-of-range events into current period bars", () => {
    // Window is Dec 1 – Dec 11, 2026. Event in Nov 2026 is outside window even for 'year' and 'quarter' grains.
    const startMs = Date.parse("2026-12-01T05:00:00.000Z")
    const endMs = Date.parse("2026-12-11T23:59:59.000Z")
    const events = [
      { path: "/", ip: "1.1.1.1", createdAt: Date.parse("2026-11-15T15:00:00.000Z") }, // outside range, same Q4 & 2026
      { path: "/pricing", ip: "2.2.2.2", createdAt: Date.parse("2026-12-05T15:00:00.000Z") }, // inside range
      { path: "/pricing/", ip: "3.3.3.3", createdAt: Date.parse("2026-12-06T15:00:00.000Z") }, // inside range, trailing slash
    ]

    for (const grain of ["day", "week", "month", "quarter", "year"] as TrafficGrain[]) {
      const report = buildSiteTrafficReport({ events, startMs, endMs, grain })
      assert.equal(report.views, 2, `${grain}: total views should only count in-range events`)
      const seriesSum = report.series.reduce((sum, p) => sum + p.views, 0)
      assert.equal(seriesSum, report.views, `${grain}: sum of bar heights must match total views`)
      assert.equal(report.pages.length, 1, `${grain}: trailing slash paths should merge`)
      assert.equal(report.pages[0]?.path, "/pricing")
      assert.equal(report.pages[0]?.views, 2)
      assert.equal(report.pages[0]?.uniqueIps, 2)
      assert.equal(report.pages[0]?.sharePercent, 100)
    }
  })

  it("parses custom YYYY-MM-DD date ranges safely and falls back on invalid dates", () => {
    const now = Date.parse("2026-12-11T19:30:00.000Z")
    const custom = parseCustomTrafficRange("2026-12-01", "2026-12-05", "day", now)
    const keys = periodKeysInRange(custom.startMs, custom.endMs, "day")
    assert.deepEqual(keys, [
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ])

    // Reversed or invalid dates fall back cleanly to default range
    const reversed = parseCustomTrafficRange("2026-12-10", "2026-12-01", "day", now)
    assert.equal(reversed.label, "Last 30 days")
    const invalid = parseCustomTrafficRange("not-a-date", "also-bad", "month", now)
    assert.equal(invalid.label, "Last 12 months")
  })

  it("totals views, pages, and the IP that visited them", () => {
    const start = Date.parse("2026-12-01T15:00:00.000Z")
    const report = buildSiteTrafficReport({
      startMs: start,
      endMs: start + 2 * 60 * 60 * 1000,
      grain: "hour",
      events: [
        { path: "/", ip: "1.1.1.1", createdAt: start },
        { path: "/pricing", ip: "1.1.1.1", createdAt: start + 1000 },
        { path: "/", ip: "2.2.2.2", createdAt: start + 2000 },
        { path: "/", ip: "9.9.9.9", createdAt: Date.parse("2025-12-01T15:00:00.000Z") },
      ],
    })
    assert.equal(report.views, 3)
    assert.equal(report.uniqueIps, 2)
    assert.equal(report.priorYearViews, 1)
    assert.equal(report.yoyPercent, 200)
    assert.equal(report.pages[0]?.views, 2)
    assert.equal(report.pages[0]?.path, "/")
    assert.equal(report.pages[0]?.uniqueIps, 2)
    assert.equal(report.pages[0]?.sharePercent, 66.7)
    const activePoint = report.series.find((point) => point.views > 0)
    assert.match(activePoint?.label || "", /AM|PM/)
    assert.match(activePoint?.shortLabel || "", /AM|PM/)
    const detail = buildVisitorDetail({
      ip: "1.1.1.1",
      events: [
        { path: "/pricing", ip: "1.1.1.1", createdAt: start + 1000, city: "Austin", country: "United States" },
        { path: "/", ip: "1.1.1.1", createdAt: start },
      ],
    })
    assert.equal(detail.locationLabel, "Austin, United States")
    assert.deepEqual(
      detail.visits.map((visit) => visit.path),
      ["/pricing", "/"]
    )
    assert.equal(report.visitors[0]?.ip, "1.1.1.1")
    assert.deepEqual(
      report.visitors[0]?.pages.map((page) => page.path),
      ["/", "/pricing"]
    )
  })
})
