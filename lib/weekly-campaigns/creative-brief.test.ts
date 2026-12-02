import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  buildCampaignVisualNotes,
  campaignPictureLean,
  CAMPAIGN_THIRD_PARTY_BRAND_AVOID,
  defaultCreativeBrief,
  mergeCampaignAvoidList,
  normalizeCampaignCreativeBrief,
  CONCISE_MESSAGING_TARGETS,
} from "@/lib/weekly-campaigns/creative-brief"

describe("weekly-campaigns creative brief", () => {
  it("defaults holiday seasonal context from whyThisWeek for holiday themes", () => {
    const brief = defaultCreativeBrief({
      theme: "holiday",
      title: "Christmas Fire Safety",
      whyThisWeek: "Christmas week — tree lights and candles",
      weekLabel: "Week of Dec 15, 2026",
      now: new Date("2026-11-30T12:00:00-05:00"),
    })
    assert.match(brief.holidaySeasonalContext, /Christmas/i)
    assert.match(brief.holidaySeasonalContext, /2027/)
    assert.doesNotMatch(brief.holidaySeasonalContext, /\b2025\b/)
    assert.ok(brief.motifs.some((m) => /seasonal/i.test(m)))
    assert.match(brief.brandingRequirements, /logo/i)
    assert.ok(brief.avoid.some((a) => /Amazon|UPS|FedEx/i.test(a)))
  })

  it("always merges third-party brand avoid rules", () => {
    const merged = mergeCampaignAvoidList(["walls of text"])
    for (const rule of CAMPAIGN_THIRD_PARTY_BRAND_AVOID) {
      assert.ok(merged.includes(rule), `missing avoid rule: ${rule}`)
    }
  })

  it("normalizes partial saved briefs without dropping required fields", () => {
    const normalized = normalizeCampaignCreativeBrief({
      theme: "weather",
      title: "Winter Storm Prep",
      whyThisWeek: "Freeze warning this week",
      summary: "Ice and power outages",
      creativeBrief: {
        theme: "weather",
        holidaySeasonalContext: "",
        visualIdentity: "Storm-ready community look",
        palette: "",
        setting: "Neighborhood streets in winter",
        motifs: [],
        photoIllustrationDirection: "",
        typography: "",
        tone: "",
        include: [],
        avoid: [],
        brandingRequirements: "",
      },
    })
    assert.equal(normalized.visualIdentity, "Storm-ready community look")
    assert.ok(normalized.holidaySeasonalContext.length > 0)
    assert.ok(normalized.palette.length > 0)
    assert.ok(normalized.brandingRequirements.length > 0)
  })

  it("injects campaign creative brief and logo corner into visual notes", () => {
    const brief = defaultCreativeBrief({
      theme: "holiday",
      title: "Holiday Travel Safety",
      whyThisWeek: "Thanksgiving travel weekend",
      weekLabel: "Week of Nov 30, 2026",
    })
    const notes = buildCampaignVisualNotes({
      brief,
      campaignTitle: "Holiday Travel Safety",
      whyThisWeek: "Thanksgiving travel weekend",
      logoPlacement: "bottom-left",
      revisionInstructions: "More festive roadside cues",
      weekLabel: "Week of Nov 30, 2026",
    })
    assert.match(notes, /CAMPAIGN CREATIVE BRIEF/)
    assert.match(notes, /Thanksgiving/i)
    assert.match(notes, /BOTTOM-LEFT/)
    assert.match(notes, /official SaferU logo/i)
    assert.match(notes, /preserve proportions/i)
    assert.match(notes, /BRANDING \(REQUIRED\)/i)
    assert.match(notes, /incorporate THAT exact logo/i)
    assert.match(notes, /NEVER add a white box, colored square/i)
    assert.match(notes, /recolor/i)
    assert.doesNotMatch(notes, /programmatic composite/i)
    assert.match(notes, /More festive roadside cues/)
    assert.match(notes, /2027/)
    assert.match(notes, /Amazon|UPS|FedEx/i)
    assert.match(notes, /third-party commercial/i)
    assert.match(notes, /LAYOUT VARIETY/i)
    assert.match(notes, /YEAR ACCURACY/i)
  })

  it("leaves the graphic design to the image model", () => {
    const brief = defaultCreativeBrief({
      theme: "community_safety",
      title: "Package safety",
      whyThisWeek: "Holiday deliveries",
    })
    assert.match(brief.layoutVarietyNotes || "", /image model chooses/i)
    assert.match(brief.layoutVarietyNotes || "", /elf getting pulled over/i)
    assert.doesNotMatch(brief.layoutVarietyNotes || "", /in order/i)
    const leans = ["post_a", "post_b", "post_c", "post_d", "post_e", "post_f"].map((id) =>
      campaignPictureLean(id)
    )
    assert.ok(leans.some((lean) => /elf getting pulled over/i.test(lean)))
    assert.ok(leans.some((lean) => /real scene/i.test(lean)))
  })

  it("exposes flexible educational messaging targets for planners", () => {
    assert.match(CONCISE_MESSAGING_TARGETS.guidance, /this article/i)
    assert.match(CONCISE_MESSAGING_TARGETS.guidance, /holiday cooking/i)
    assert.ok(CONCISE_MESSAGING_TARGETS.hardMaxMessageWords >= 40)
    assert.match(CONCISE_MESSAGING_TARGETS.guidance, /layout/i)
    assert.match(CONCISE_MESSAGING_TARGETS.guidance, /\[agency name\]/)
  })
})
