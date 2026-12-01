import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  buildSiteTrafficReport,
  isPublicSitePath,
  priorYearPeriod,
} from "@/lib/site-traffic"

describe("site traffic", () => {
  it("counts public pages and skips admin", () => {
    assert.equal(isPublicSitePath("/"), true)
    assert.equal(isPublicSitePath("/crime-prevention"), true)
    assert.equal(isPublicSitePath("/admin/metrics"), false)
    assert.equal(isPublicSitePath("/api/track"), false)
  })

  it("compares a period with the same period last year", () => {
    assert.equal(priorYearPeriod("2026-12", "month"), "2025-12")
    assert.equal(priorYearPeriod("2026-Q4", "quarter"), "2025-Q4")
    assert.equal(priorYearPeriod("2024-02-29", "day"), "2023-02-28")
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
    assert.equal(report.pages[0]?.path, "/")
    assert.equal(report.pages[0]?.views, 2)
    assert.equal(report.visitors[0]?.ip, "1.1.1.1")
    assert.deepEqual(
      report.visitors[0]?.pages.map((page) => page.path),
      ["/", "/pricing"]
    )
  })
})
