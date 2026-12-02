import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  isLookupIp,
  locationFromVercelHeaders,
  parseIpLocationPayload,
  visitorLocationLabel,
} from "@/lib/ip-location"

describe("visitor location", () => {
  it("reads the city and country sent with the request", () => {
    const place = locationFromVercelHeaders(
      new Headers({
        "x-vercel-ip-city": "New%20York",
        "x-vercel-ip-country": "US",
      })
    )
    assert.deepEqual(place, { city: "New York", country: "United States" })
  })

  it("reads a location lookup", () => {
    assert.deepEqual(parseIpLocationPayload({ success: true, city: "Brisbane", country: "Australia" }), {
      city: "Brisbane",
      country: "Australia",
    })
    assert.equal(parseIpLocationPayload({ success: false, city: "Brisbane" }), null)
  })

  it("does not look up a local or missing address", () => {
    assert.equal(isLookupIp("1.1.1.1"), true)
    assert.equal(isLookupIp("192.168.1.20"), false)
    assert.equal(isLookupIp("127.0.0.1"), false)
    assert.equal(isLookupIp("unknown"), false)
    assert.equal(visitorLocationLabel({ ip: "192.168.1.20" }), "Local network")
    assert.equal(
      visitorLocationLabel({ ip: "1.1.1.1", city: "Brisbane", country: "Australia" }),
      "Brisbane, Australia"
    )
    assert.equal(visitorLocationLabel({ ip: "1.1.1.1" }), "Location not available")
  })
})
