import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  dropOrphanedLineReferences,
  ensureTipLineInSocialPost,
  fitXPost,
  isNonInvestigativeIncidentType,
  preferTipContactInPublicCopy,
  primaryTipRoute,
  stripInventedGender,
  stripInventedInvestigation,
  stripInventedCircumstances,
  stripInventedResolution,
  suppliedTextMentionsGender,
} from "./pio-copy-guards"
import { deterministicChecks } from "./multi-output-ai"
import { inferTipLineFromSummary, normalizePressReleasePayload } from "./pio-normalized-facts"
import {
  groundingFactsFromPayload,
  isBrokenSentenceFragment,
  neutralizeUnauthorizedClaims,
} from "./pio-claim-grounding"
import { buildFallbackCommunityRequest, finalizeCommunityRequest } from "./community-request-ai"
import { assistanceRequestIsSubstantive } from "./community-request-ai"
import { formatReleaseDateDisplay } from "./press-release-dates"
import { renderStructuredPressRelease } from "./press-release-ai"

const MISSING_SUMMARY =
  "Need help locating adult Alex Morgan last seen Tuesday evening near City Park red jacket dark jeans. Family reported missing Wed morning. Call 909-555-0199."
const SHOOTING_SUMMARY =
  "At about 9:40 p.m. Friday, Riverside officers responded to gunfire near Oak Avenue and 4th Street. An adult male victim was found with a gunshot wound to the leg. Detectives ask anyone with video to call 909-555-0199."
const PREVENTION_SUMMARY =
  "Reminder: lock vehicles, remove valuables from sight, report thefts to non-emergency line 909-555-0100."

function payload(extra: Record<string, unknown> = {}) {
  return normalizePressReleasePayload({
    agencyName: "Riverside Police Department",
    city: "Riverside",
    state: "CA",
    incidentType: "missing_person",
    incidentSummary: MISSING_SUMMARY,
    investigationOngoing: true,
    contactName: "Public Information Office",
    contactPhone: "909-555-0100",
    contactEmail: "pio@riverside.example.gov",
    ...extra,
  })
}

function pkg(overrides: Record<string, unknown> = {}) {
  return {
    dateline: { city: "Riverside", state: "CA", releaseDate: "November 28, 2026" },
    bodyParagraphs: ["Riverside police are seeking help."],
    mediaContact: {
      name: "Public Information Office",
      agency: "Riverside Police Department",
      phone: "909-555-0100",
      secondaryPhone: "",
      email: "pio@riverside.example.gov",
    },
    facebook: "",
    x: "",
    talkingPoints: [] as string[],
    assistanceRequest: "",
    ...overrides,
  }
}

const ALL = { pressRelease: true, facebook: true, twitter: true, talkingPoints: false, videoRequest: true }
const NOW = new Date("2026-11-28T20:00:00Z")

describe("tip line recovery and routing", () => {
  it("recovers the tip number typed into the notes, but never the media number", () => {
    assert.equal(inferTipLineFromSummary(MISSING_SUMMARY, ["909-555-0100"]), "909-555-0199")
    assert.equal(inferTipLineFromSummary(PREVENTION_SUMMARY, ["909-555-0100"]), null)
    assert.equal(inferTipLineFromSummary("Call (909) 555-0100.", ["909-555-0100"]), null)
  })

  it("recovers a 7-digit local tip number from rough notes (pd-rough-notes)", () => {
    assert.equal(
      inferTipLineFromSummary("window smash. nobody inside. no sus desc. tip line 555-0199", ["909-555-0100"]),
      "555-0199"
    )
    assert.equal(inferTipLineFromSummary("case 123-4567 filed", []), null)
  })

  it("normalizePressReleasePayload sets tipLine from the summary only when none supplied", () => {
    assert.equal(payload().tipLine, "909-555-0199")
    assert.equal(payload({ tipLine: "909-555-0111" }).tipLine, "909-555-0111")
    assert.equal(payload({ detectiveContact: "Det. Lee 909-555-0122" }).tipLine, "")
  })

  it("prefers the tip line over the media contact in public asks (press release)", () => {
    const route = primaryTipRoute({ tipLine: "909-555-0199" })
    const out = preferTipContactInPublicCopy(
      "Anyone with relevant information or video is encouraged to contact the Public Information Office at 909-555-0100.",
      { route, mediaPhones: ["909-555-0100"], mediaNames: ["Public Information Office"] }
    )
    assert.equal(out.changed, true)
    assert.match(out.text, /909-555-0199/)
    assert.doesNotMatch(out.text, /909-555-0100/)
  })

  it("leaves media-inquiry sentences and already-correct sentences alone", () => {
    const route = primaryTipRoute({ tipLine: "909-555-0199" })
    const media = "Media inquiries: call the Public Information Office at 909-555-0100."
    assert.equal(preferTipContactInPublicCopy(media, { route, mediaPhones: ["909-555-0100"] }).changed, false)
    const ok = "Please call 909-555-0199 with information."
    assert.equal(preferTipContactInPublicCopy(ok, { route, mediaPhones: ["909-555-0100"] }).changed, false)
  })

  it("falls back to the detective contact when there is no tip line", () => {
    assert.deepEqual(primaryTipRoute({ detectiveContact: "Det. Lee 909-555-0122" }), {
      value: "Det. Lee 909-555-0122",
      kind: "detective",
    })
    assert.equal(primaryTipRoute({}), null)
  })

  it("adds the tip line to social posts that ask for information", () => {
    const fb = ensureTipLineInSocialPost("Police are seeking video footage from the public.", {
      tipLine: "909-555-0199",
    })
    assert.equal(fb.changed, true)
    assert.match(fb.text, /Tip line: 909-555-0199/)
    assert.doesNotMatch(fb.text, /anonymous/i)
    const noAsk = ensureTipLineInSocialPost("Road reopened.", { tipLine: "909-555-0199" })
    assert.equal(noAsk.changed, false)
    const long = ensureTipLineInSocialPost("x".repeat(270) + " video", { tipLine: "909-555-0199", maxLength: 280 })
    assert.equal(long.changed, false)
  })

  it("deterministicChecks routes tips to the recovered tip line across outputs", () => {
    const out = deterministicChecks(
      payload({ incidentType: "shooting", incidentSummary: SHOOTING_SUMMARY }),
      pkg({
        bodyParagraphs: [
          "Anyone with video is encouraged to contact the Public Information Office at 909-555-0100.",
        ],
        facebook: "Police are seeking any video footage from the public.",
        x: "Anyone with video is urged to contact 909-555-0100.",
        assistanceRequest: "Please send video to the Public Information Office at 909-555-0100.",
      }),
      ALL,
      { now: NOW }
    )
    for (const text of [out.package.bodyParagraphs[0], out.package.facebook, out.package.x, out.package.assistanceRequest]) {
      assert.match(text, /909-555-0199/)
      assert.doesNotMatch(text, /909-555-0100/)
    }
  })
})

describe("orphaned line references", () => {
  it("drops 'This line is available…' when no line was named earlier", () => {
    const out = dropOrphanedLineReferences([
      "The department reminds residents to lock vehicles.",
      "This line is available for residents to share information that may assist in maintaining public safety.",
      "Thank you.",
    ])
    assert.equal(out.changed, true)
    assert.equal(out.blocks[1], "")
    assert.equal(out.blocks[0], "The department reminds residents to lock vehicles.")
  })

  it("keeps the reference when the line was named earlier", () => {
    const blocks = [
      "Report thefts to the non-emergency line at 909-555-0100.",
      "This line is available around the clock.",
    ]
    assert.deepEqual(dropOrphanedLineReferences(blocks), { blocks, changed: false })
  })
})

describe("X post repair", () => {
  const truncated =
    "Riverside Police are investigating a shooting that occurred around 9:40 p.m. on Friday near Oak Avenue and 4th Street. An adult male victim was found with a gunshot wound to the leg and is currently in stable condition. Witnesses described the suspect as a Hispanic male,"

  it("drops a sentence the 280-char schema cut off mid-way", () => {
    const out = fitXPost(truncated, { tipLine: "909-555-0199", maxLength: 280 })
    assert.equal(out.changed, true)
    assert.ok(out.text.length <= 280)
    assert.match(out.text, /stable condition\.$/)
    assert.doesNotMatch(out.text, /Hispanic male,/)
  })

  it("keeps the tip line when the post asks for information, trimming later sentences to fit", () => {
    const long =
      "Police seek video of a shooting near Oak Avenue and 4th Street at 9:40 p.m. Friday. An adult male victim is in stable condition. Anyone with video should come forward and help detectives in the investigation of this case today."
    const out = fitXPost(long, { tipLine: "909-555-0199", maxLength: 200 })
    assert.ok(out.text.length <= 200)
    assert.match(out.text, /Tip line: 909-555-0199$/)
    assert.match(out.text, /^Police seek video/)
  })

  it("leaves a complete post that already carries the tip line alone", () => {
    const ok = "Anyone with video is urged to call 909-555-0199."
    assert.deepEqual(fitXPost(ok, { tipLine: "909-555-0199" }), { text: ok, changed: false })
  })

  it("cuts a single over-long sentence at a word boundary", () => {
    const out = fitXPost("word ".repeat(80).trim() + ".", { maxLength: 100 })
    assert.ok(out.text.length <= 100)
    assert.match(out.text, /…$/)
  })

  const LONG_CLAUSES =
    "Police are asking residents who live near Oak Avenue, 4th Street, and the surrounding neighborhoods to review any home security camera footage from Friday night, particularly between nine and eleven o'clock, because detectives believe a vehicle of interest passed through the area, and they need every available recording to build a timeline."

  it("closes an over-long lead sentence at its last clause instead of a dangling cut", () => {
    assert.ok(LONG_CLAUSES.length > 280)
    const out = fitXPost(LONG_CLAUSES, { maxLength: 280 })
    assert.ok(out.text.length <= 280)
    assert.match(out.text, /[.!?]$/)
    assert.doesNotMatch(out.text, /[,;]$/)
    assert.equal(out.degraded, true)
  })

  it("never cuts the tip line when shortening a single long sentence", () => {
    const out = fitXPost(LONG_CLAUSES, { tipLine: "909-555-0199", maxLength: 280 })
    assert.ok(out.text.length <= 280)
    assert.ok(out.text.endsWith("Tip line: 909-555-0199"), out.text)
    assert.match(out.text, /[.!?] Tip line:/)
  })

  it("repairs a single sentence that the schema cap cut off mid-thought", () => {
    const cutOff =
      "Police are asking anyone who saw a gray sedan leave the lot, and the suspect is described as " +
      "a tall man wearing dark clothing ".repeat(5).trim() +
      ","
    assert.ok(cutOff.length >= 250 && cutOff.length <= 280, String(cutOff.length))
    const out = fitXPost(cutOff, { maxLength: 280 })
    assert.equal(out.changed, true)
    assert.match(out.text, /[.!?]$/)
    assert.doesNotMatch(out.text, /,$/)
  })

  it("deterministicChecks never ships an X post over 280 characters or mid-sentence", () => {
    const out = deterministicChecks(
      payload({ incidentType: "shooting", incidentSummary: SHOOTING_SUMMARY }),
      pkg({ x: LONG_CLAUSES }),
      ALL,
      { now: NOW }
    )
    assert.ok(out.package.x.length <= 280)
    assert.doesNotMatch(out.package.x, /[,;]$/)
    assert.ok(!out.package.x.includes("…"))
    assert.ok(out.softIssues.some((i) => /shortened to fit the 280-character limit/i.test(i)))
  })
})

describe("community request is never 911-only", () => {
  it("builds a substantive fallback that carries the tip line (not the media contact)", () => {
    const p = payload({ incidentType: "shooting", incidentSummary: SHOOTING_SUMMARY, requestFootage: true })
    const text = buildFallbackCommunityRequest(p)
    assert.equal(assistanceRequestIsSubstantive(text), true)
    assert.match(text, /Tip line: 909-555-0199/)
    assert.doesNotMatch(text, /909-555-0100/)
    assert.match(text, /911/)
  })

  it("finalizeCommunityRequest replaces a bare 911 line even when the draft is also empty", () => {
    const p = payload({ incidentType: "shooting", incidentSummary: SHOOTING_SUMMARY, requestFootage: true })
    const out = finalizeCommunityRequest("For emergencies, please call 911.", "For emergencies, please call 911.", p)
    assert.equal(out.usedFallback, true)
    assert.equal(assistanceRequestIsSubstantive(out.text), true)
    assert.match(out.text, /909-555-0199/)
  })

  it("keeps a real gate request and only restores the tip line", () => {
    const p = payload({ incidentType: "shooting", incidentSummary: SHOOTING_SUMMARY, requestFootage: true })
    const gate = "Riverside police ask anyone with doorbell or security video near Oak Avenue to come forward."
    const out = finalizeCommunityRequest(gate, "", p)
    assert.equal(out.usedFallback, false)
    assert.match(out.text, /^Riverside police ask/)
    assert.match(out.text, /Tip line: 909-555-0199/)
  })

  it("uses detective contact, then media contact only as a last resort", () => {
    const detective = buildFallbackCommunityRequest(
      payload({ incidentSummary: "x", detectiveContact: "Det. Lee 909-555-0122", requestFootage: true })
    )
    assert.match(detective, /Detective contact: Det\. Lee 909-555-0122/)
    assert.doesNotMatch(detective, /909-555-0100/)
    const last = buildFallbackCommunityRequest(payload({ incidentSummary: "x" }))
    assert.match(last, /909-555-0100/)
  })
})

describe("invented gender", () => {
  it("detects whether the agency supplied gender", () => {
    assert.equal(suppliedTextMentionsGender(MISSING_SUMMARY), false)
    assert.equal(suppliedTextMentionsGender(SHOOTING_SUMMARY), true)
  })

  it("strips the pd-missing-person community request gender", () => {
    const out = stripInventedGender(
      "The Riverside Police Department is seeking the public's assistance in locating an adult male named Alex Morgan, who was last seen on Tuesday evening. He was reportedly wearing a red jacket and dark jeans at the time of his disappearance. His family reported him missing on Wednesday morning."
    )
    assert.equal(out.changed, true)
    assert.doesNotMatch(out.text, /\b(male|female|man|woman|he|she|his|him|her)\b/i)
    assert.match(out.text, /an adult named Alex Morgan/)
    assert.match(out.text, /They were reportedly wearing/)
    assert.match(out.text, /their disappearance/)
    assert.match(out.text, /Their family reported them missing/)
  })

  it("handles nouns, objects and contractions", () => {
    assert.equal(
      stripInventedGender("The victim, a young man, said he's safe.").text,
      "The victim, a young adult, said they're safe."
    )
    assert.equal(stripInventedGender("Officers found the woman and helped her home.").text, "Officers found the individual and helped them home.")
    assert.equal(stripInventedGender("The male victim was treated.").text, "The victim was treated.")
  })

  it("leaves gender-free text untouched", () => {
    const text = "Alex Morgan was last seen near City Park."
    assert.deepEqual(stripInventedGender(text), { text, changed: false })
  })

  it("deterministicChecks strips invented gender only when none was supplied", () => {
    const stripped = deterministicChecks(
      payload(),
      pkg({
        facebook: "Police are looking for an adult male named Alex Morgan. He was last seen near City Park.",
        assistanceRequest: "Help find Alex Morgan. His family is worried.",
      }),
      ALL,
      { now: NOW }
    )
    assert.doesNotMatch(stripped.package.facebook, /\b(male|he)\b/i)
    assert.doesNotMatch(stripped.package.assistanceRequest, /\bhis\b/i)
    assert.ok(stripped.softIssues.some((s) => /gender/i.test(s)))

    const kept = deterministicChecks(
      payload({ incidentType: "shooting", incidentSummary: SHOOTING_SUMMARY }),
      pkg({ facebook: "An adult male was shot. He is in stable condition." }),
      ALL,
      { now: NOW }
    )
    assert.match(kept.package.facebook, /adult male/)
  })
})

describe("neutralization never leaves broken fragments (pd-crime-prevention)", () => {
  const prevention = payload({
    incidentType: "crime_prevention",
    incidentSummary: PREVENTION_SUMMARY,
    investigationOngoing: false,
  })
  const facts = groundingFactsFromPayload(prevention)

  it("rewrites 'report suspicious activity or thefts' into a whole sentence", () => {
    const out = neutralizeUnauthorizedClaims(
      "Lock your vehicles to prevent theft. Report suspicious activity or thefts to the non-emergency line at 909-555-0100. Stay safe!",
      facts
    )
    assert.ok(out.neutralized.includes("unauthorized_public_action"))
    assert.doesNotMatch(out.text, /theft\.\s+or\b/i)
    assert.match(out.text, /Report thefts to the non-emergency line at 909-555-0100\./)
    assert.doesNotMatch(out.text, /suspicious/i)
  })

  it("removes 'notice any suspicious activity or' without breaking the sentence", () => {
    const out = neutralizeUnauthorizedClaims(
      "If you notice any suspicious activity or experience a theft, please report it to the non-emergency line at 909-555-0100.",
      facts
    )
    assert.equal(out.text, "If you experience a theft, please report it to the non-emergency line at 909-555-0100.")
  })

  it("drops sentences that would otherwise become fragments", () => {
    const out = neutralizeUnauthorizedClaims("Lock your doors. Residents should remain vigilant. Thank you.", facts)
    assert.doesNotMatch(out.text, /vigilant/i)
    assert.ok(!isBrokenSentenceFragment("Residents should lock vehicles."))
    assert.ok(isBrokenSentenceFragment("or thefts to the line"))
    assert.ok(isBrokenSentenceFragment("Please"))
    assert.ok(!/\.\s+or\b/.test(out.text))
  })

  it("keeps the contact detail when only a leading conjunction is left over", () => {
    const out = neutralizeUnauthorizedClaims("Remain vigilant or call 909-555-0100 with concerns.", facts)
    assert.equal(out.text, "Call 909-555-0100 with concerns.")
  })

  it("removes the list form 'report any thefts or suspicious activity' (pd-crime-prevention)", () => {
    const out = neutralizeUnauthorizedClaims(
      "Residents are encouraged to report any thefts or suspicious activity to the non-emergency line at 909-555-0100.",
      facts
    )
    assert.ok(out.neutralized.includes("unauthorized_public_action"))
    assert.doesNotMatch(out.text, /suspicious/i)
    assert.equal(out.text, "Residents are encouraged to report any thefts to the non-emergency line at 909-555-0100.")
  })

  it("drops commitment filler instead of splicing it into a garbled sentence (pd-contradictory)", () => {
    const out = neutralizeUnauthorizedClaims(
      "Officers are reviewing the case. The department is committed to ensuring a thorough investigation and will provide updates. Thank you.",
      facts
    )
    assert.ok(out.neutralized.includes("agency_commitment"))
    assert.doesNotMatch(out.text, /the agency continues to|committed to ensuring/i)
    assert.match(out.text, /Officers are reviewing the case\./)
    assert.match(out.text, /Thank you\./)
  })

  it("does not split inside times or titles", () => {
    const out = neutralizeUnauthorizedClaims(
      "Officers responded at 9:40 p.m. on Friday. Dr. Lee said residents should remain vigilant. Thank you.",
      facts
    )
    assert.match(out.text, /9:40 p\.m\. on Friday\./)
    assert.match(out.text, /Thank you\./)
  })
})

describe("invented investigation on prevention reminders", () => {
  const corpus = JSON.stringify(payload({ incidentType: "crime_prevention", incidentSummary: PREVENTION_SUMMARY }))

  it("recognizes non-investigative release types", () => {
    assert.equal(isNonInvestigativeIncidentType("crime_prevention"), true)
    assert.equal(isNonInvestigativeIncidentType("weather"), true)
    assert.equal(isNonInvestigativeIncidentType("traffic"), true)
    assert.equal(isNonInvestigativeIncidentType("shooting"), false)
    assert.equal(isNonInvestigativeIncidentType("active_investigation"), false)
  })

  it("drops the invented investigation sentence only", () => {
    const out = stripInventedInvestigation(
      "Residents should lock vehicles. The investigation into recent vehicle thefts in the area is ongoing, and the department is committed to addressing these issues effectively. Report thefts to 909-555-0100.",
      { suppliedCorpus: corpus }
    )
    assert.equal(out.changed, true)
    assert.doesNotMatch(out.text, /investigat|recent vehicle/i)
    assert.match(out.text, /lock vehicles/)
    assert.match(out.text, /909-555-0100/)
  })

  it("keeps investigation language the agency supplied", () => {
    const supplied = JSON.stringify({ incidentSummary: "Detectives are investigating recent vehicle thefts." })
    const text = "Detectives are investigating recent vehicle thefts."
    assert.equal(stripInventedInvestigation(text, { suppliedCorpus: supplied }).changed, false)
  })

  it("deterministicChecks applies the guard for prevention releases only", () => {
    const prev = payload({ incidentType: "crime_prevention", incidentSummary: PREVENTION_SUMMARY, investigationOngoing: false })
    const out = deterministicChecks(
      prev,
      pkg({
        bodyParagraphs: [
          "Lock vehicles and remove valuables from sight.",
          "The investigation into recent vehicle thefts is ongoing.",
        ],
        facebook: "Lock your vehicles to prevent theft. Report thefts to 909-555-0100.",
      }),
      { ...ALL, videoRequest: false, twitter: false },
      { now: NOW }
    )
    assert.equal(out.package.bodyParagraphs.length, 1)
    assert.ok(out.softIssues.some((s) => /investigation language/i.test(s)))
    assert.doesNotMatch(out.package.facebook, /\.\s+or\b/i)
  })
})

describe("dateline display", () => {
  it("formats ISO and abbreviated dates to the long form", () => {
    assert.equal(formatReleaseDateDisplay("2026-11-28"), "November 28, 2026")
    assert.equal(formatReleaseDateDisplay("Nov. 28, 2026"), "November 28, 2026")
    assert.equal(formatReleaseDateDisplay("November 28, 2026"), "November 28, 2026")
    assert.equal(formatReleaseDateDisplay("sometime soon"), "sometime soon")
    assert.equal(formatReleaseDateDisplay(""), "")
  })

  it("renderStructuredPressRelease never prints an ISO dateline", () => {
    const rendered = renderStructuredPressRelease({
      headline: "Headline",
      dateline: { city: "Riverside", state: "CA", releaseDate: "2026-11-28" },
      bodyParagraphs: ["Body."],
      boilerplate: "",
      mediaContact: { name: "PIO", agency: "RPD", phone: "909-555-0100", secondaryPhone: "", email: "" },
    })
    assert.match(rendered, /RIVERSIDE, CA – November 28, 2026 – For Immediate Release/)
    assert.doesNotMatch(rendered, /2026-11-28/)
  })

  it("deterministicChecks converts an ISO dateline that equals the release date", () => {
    const out = deterministicChecks(
      payload(),
      pkg({ dateline: { city: "Riverside", state: "CA", releaseDate: "2026-11-28" } }),
      { ...ALL, facebook: false, twitter: false, videoRequest: false },
      { now: NOW }
    )
    assert.equal(out.package.dateline.releaseDate, "November 28, 2026")
  })
})

describe("invented resolution (pd-traffic)", () => {
  const supplied = "2 car crash Main near City Hall morning commute. use alt routes while clearing."

  it("drops 'has since been resolved' / 'normal traffic flow has resumed' when not supplied", () => {
    const out = stripInventedResolution(
      "Two vehicles collided on Main Street. The situation has since been resolved, and normal traffic flow has resumed. Use alternate routes.",
      { suppliedCorpus: supplied }
    )
    assert.equal(out.changed, true)
    assert.doesNotMatch(out.text, /resolved|resumed/i)
    assert.match(out.text, /Two vehicles collided on Main Street\./)
  })

  it("keeps the claim when the agency supplied it", () => {
    const text = "The road has been reopened."
    assert.equal(stripInventedResolution(text, { suppliedCorpus: "Oak Ave reopened at 5pm" }).changed, false)
  })

  it("does not touch 'while clearing' language", () => {
    const text = "Use alternate routes while crews clear the scene."
    assert.equal(stripInventedResolution(text, { suppliedCorpus: supplied }).changed, false)
  })
})
describe("invented circumstances (pd-missing-person / pd-active-investigation)", () => {
  const supplied = "Need help locating adult Alex Morgan last seen Tuesday evening. Call 909-555-0199."

  it("drops 'concerned for well-being' and 'gathering evidence' when not supplied", () => {
    const out = stripInventedCircumstances(
      "Alex was last seen Tuesday. Authorities are concerned for Alex's well-being. Detectives are on the scene gathering evidence and following leads. Call 909-555-0199.",
      { suppliedCorpus: supplied }
    )
    assert.equal(out.changed, true)
    assert.doesNotMatch(out.text, /concerned|well-being|evidence|leads/i)
    assert.match(out.text, /Alex was last seen Tuesday\./)
    assert.match(out.text, /Call 909-555-0199\./)
  })

  it("keeps the language when the agency supplied it", () => {
    const text = "Family is concerned for her welfare."
    assert.equal(stripInventedCircumstances(text, { suppliedCorpus: "family is concerned about welfare" }).changed, false)
  })
})