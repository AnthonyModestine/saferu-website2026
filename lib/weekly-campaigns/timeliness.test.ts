import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { assessCampaignTimeliness } from "@/lib/weekly-campaigns/timeliness"
import type { WeeklyCampaign, WeeklyCampaignBatch } from "@/lib/weekly-campaigns/types"

function makeCampaign(partial: Partial<WeeklyCampaign> = {}): WeeklyCampaign {
  return {
    id: "camp_1",
    title: partial.title || "Holiday Package Safety",
    summary: partial.summary || "Seasonal tips",
    theme: partial.theme || "holiday",
    whyThisWeek: partial.whyThisWeek || "Christmas delivery season",
    posts: partial.posts || [
      {
        id: "p1",
        topic: "Packages",
        headline: "Bring Packages Inside",
        message: "Porch pirates spike around Christmas.",
        messageFormat: "paragraph",
        visualConcept: "Porch",
        importantVisualDetails: [],
        caption: "Bring packages in",
        imageUrl: null,
        status: "planned",
      },
    ],
    status: partial.status || "saved",
    ...partial,
  }
}

describe("campaign timeliness", () => {
  it("flags Christmas language in mid-year as holiday_past", () => {
    const batch: Pick<WeeklyCampaignBatch, "weekLabel" | "createdAt"> = {
      weekLabel: "Week of Dec 20, 2025",
      createdAt: "2025-12-20T12:00:00.000Z",
    }
    const report = assessCampaignTimeliness({
      campaign: makeCampaign(),
      batch,
      now: new Date("2026-06-15T12:00:00-04:00"),
    })
    assert.ok(report.issues.some((i) => i.code === "holiday_past"))
  })

  it("flags stale year numerals", () => {
    const report = assessCampaignTimeliness({
      campaign: makeCampaign({
        title: "New Year 2024 Safety",
        whyThisWeek: "Celebrate 2024 safely",
        posts: [
          {
            id: "p1",
            topic: "NYE",
            headline: "Ring in 2024 Safely",
            message: "Plan a ride for New Year 2024.",
            messageFormat: "paragraph",
            visualConcept: "Clock",
            importantVisualDetails: [],
            caption: "Happy 2024",
            imageUrl: null,
            status: "planned",
          },
        ],
      }),
      batch: {
        weekLabel: "Week of Dec 28, 2023",
        createdAt: "2023-12-28T12:00:00.000Z",
      },
      now: new Date("2026-11-30T12:00:00-05:00"),
    })
    assert.ok(report.issues.some((i) => i.code === "wrong_year"))
  })

  it("does not auto-delete — returns notify-only issues", () => {
    const report = assessCampaignTimeliness({
      campaign: makeCampaign({ intendedPublishAt: "2025-01-01T00:00:00.000Z" }),
      batch: { weekLabel: "Week of Dec 20, 2024", createdAt: "2024-12-20T12:00:00.000Z" },
      now: new Date("2026-11-30T12:00:00-05:00"),
    })
    assert.ok(report.issues.some((i) => i.code === "intended_date_past"))
    assert.ok(report.issues.every((i) => i.message.length > 0))
  })
})
