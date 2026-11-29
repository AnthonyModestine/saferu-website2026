import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildPressReleaseHtml, escapeHtml, safeImageUrl, splitPressRelease } from "./pdf-export"

const base = {
  agencyName: "Riverside Police Department",
  city: "Riverside",
  state: "CA",
  releaseDate: "November 28, 2026",
  content: "Line one.\n\nLine two.",
  contactName: "Sgt. Lee",
  contactPhone: "555-0100",
  contactEmail: "pio@example.gov",
}

describe("pdf-export escaping", () => {
  it("escapeHtml neutralizes markup and quotes", () => {
    assert.equal(escapeHtml(`<img src=x onerror="a()">&'`), "&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;")
    assert.equal(escapeHtml(undefined), "")
  })

  it("never injects markup from AI content, agency name, contact or boilerplate", () => {
    const html = buildPressReleaseHtml({
      ...base,
      agencyName: `<script>alert(1)</script>PD`,
      content: `Hello <img src=x onerror=alert(1)>\n<script>steal()</script>`,
      contactName: `<b>x</b>`,
      boilerplate: `<iframe src="//evil"></iframe>`,
      caseNumber: `"><script>1</script>`,
    })
    assert.doesNotMatch(html, /<script>/i)
    assert.doesNotMatch(html, /<iframe/i)
    assert.doesNotMatch(html, /<img src=x/i)
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;PD/)
  })

  it("safeImageUrl blocks javascript: and protocol-relative URLs", () => {
    assert.equal(safeImageUrl("javascript:alert(1)"), "")
    assert.equal(safeImageUrl("//evil.example/x.png"), "")
    assert.equal(safeImageUrl("data:text/html;base64,AAAA"), "")
    assert.equal(safeImageUrl("https://cdn.example/logo.png"), "https://cdn.example/logo.png")
    assert.equal(safeImageUrl("/logo.png"), "/logo.png")
    assert.match(safeImageUrl("data:image/png;base64,AAAA"), /^data:image\/png/)
    const html = buildPressReleaseHtml({ ...base, logoUrl: "javascript:alert(1)" })
    assert.doesNotMatch(html, /javascript:/i)
    assert.doesNotMatch(html, /<img/i)
  })
})

describe("pdf-export content", () => {
  it("renders dateline, paragraphs, contact and label", () => {
    const html = buildPressReleaseHtml({ ...base, caseNumber: "26-0042" })
    assert.match(html, /RIVERSIDE, CA â€” November 28, 2026/)
    assert.match(html, /<p>Line one\.<\/p><p>Line two\.<\/p>/)
    assert.match(html, /Phone: 555-0100/)
    assert.match(html, /Case #: 26-0042/)
    assert.match(html, /PRESS RELEASE/)
  })

  it("omits empty contact fields instead of printing placeholders", () => {
    const html = buildPressReleaseHtml({
      ...base,
      agencyName: "",
      city: "",
      state: "",
      contactName: "",
      contactPhone: "",
      contactEmail: "",
    })
    assert.doesNotMatch(html, /Media Contact/)
    assert.doesNotMatch(html, /Phone:|Email:/)
    assert.doesNotMatch(html, /Agency Name|email@agency\.gov|Phone Number/)
    assert.match(html, /<div class="dateline">November 28, 2026<\/div>/)
  })

  it("honors includeContactSection=false and custom document label (video request)", () => {
    const html = buildPressReleaseHtml({
      ...base,
      includeContactSection: false,
      documentLabel: "VIDEO REQUEST",
    })
    assert.doesNotMatch(html, /Media Contact/)
    assert.match(html, /VIDEO REQUEST/)
  })

  it("does not throw on missing optional strings", () => {
    assert.doesNotThrow(() =>
      buildPressReleaseHtml({
        agencyName: undefined as unknown as string,
        city: undefined as unknown as string,
        state: undefined as unknown as string,
        releaseDate: "",
        content: undefined as unknown as string,
        contactName: "",
        contactPhone: "",
        contactEmail: "",
      })
    )
  })
})

describe("splitPressRelease (PDF must not repeat dateline / contact)", () => {
  const release =
    "Riverside Police Investigate Vandalism\n\nRIVERSIDE, CA – November 28, 2026 – For Immediate Release\n\nOfficers responded to a window smash.\n\nNo suspects are known.\n\nMedia Contact:\nPublic Information Office\n909-555-0100"

  it("returns the headline and only the body", () => {
    const out = splitPressRelease(release)
    assert.equal(out.headline, "Riverside Police Investigate Vandalism")
    assert.equal(out.body, "Officers responded to a window smash.\n\nNo suspects are known.")
    assert.doesNotMatch(out.body, /For Immediate Release|Media Contact|909-555/)
  })

  it("handles markdown-bold contact label and CRLF", () => {
    const out = splitPressRelease(release.replace("Media Contact:", "**Media Contact:**").replace(/\n/g, "\r\n"))
    assert.equal(out.headline, "Riverside Police Investigate Vandalism")
    assert.doesNotMatch(out.body, /Media Contact/)
  })

  it("falls back to the whole text when there is no dateline", () => {
    const out = splitPressRelease("Just some text.\n\nMedia Contact:\nPIO")
    assert.equal(out.headline, "")
    assert.equal(out.body, "Just some text.")
  })

  it("renders the headline once and escapes it", () => {
    const html = buildPressReleaseHtml({ ...base, headline: "<b>Big</b> news" })
    assert.match(html, /<h2 class="headline">&lt;b&gt;Big&lt;\/b&gt; news<\/h2>/)
    assert.equal((html.match(/class="headline"/g) || []).length, 1)
  })
})