import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, it } from "node:test"
import {
  clearActiveStorageScope,
  discardLegacyUnscopedData,
  hasLegacyUnscopedData,
  importLegacyUnscopedData,
  listLegacyUnscopedKeys,
  readScopedArray,
  scopedStorageKey,
  setActiveStorageScope,
  writeScopedValue,
} from "./member-storage-scope"

const g = globalThis as unknown as { window?: unknown; localStorage?: unknown }

class MemoryStorage {
  data = new Map<string, string>()
  getItem(k: string) {
    return this.data.has(k) ? (this.data.get(k) as string) : null
  }
  setItem(k: string, v: string) {
    this.data.set(k, v)
  }
  removeItem(k: string) {
    this.data.delete(k)
  }
}

let store: MemoryStorage

beforeEach(() => {
  store = new MemoryStorage()
  g.window = {}
  g.localStorage = store
  clearActiveStorageScope()
})
afterEach(() => {
  clearActiveStorageScope()
  delete g.window
  delete g.localStorage
})

describe("scopedStorageKey", () => {
  it("is null without a member and distinct per member", () => {
    assert.equal(scopedStorageKey("pio_events"), null)
    setActiveStorageScope("m1")
    assert.equal(scopedStorageKey("pio_events"), "pio_events:m:m1")
    assert.notEqual(scopedStorageKey("pio_events", "m2"), scopedStorageKey("pio_events", "m1"))
  })

  it("never collides with the legacy unscoped key and encodes unusual ids", () => {
    assert.notEqual(scopedStorageKey("pio_events", "x"), "pio_events")
    assert.equal(scopedStorageKey("pio_events", "a:m:b"), "pio_events:m:a%3Am%3Ab")
  })
})

describe("scoped reads/writes", () => {
  it("isolates arrays between members", () => {
    setActiveStorageScope("a")
    assert.equal(writeScopedValue("pio_events", [{ id: "1" }]), true)
    setActiveStorageScope("b")
    assert.deepEqual(readScopedArray("pio_events"), [])
    setActiveStorageScope("a")
    assert.deepEqual(readScopedArray("pio_events"), [{ id: "1" }])
  })

  it("refuses to write and returns [] when signed out", () => {
    assert.equal(writeScopedValue("pio_events", [1]), false)
    assert.deepEqual(readScopedArray("pio_events"), [])
    assert.equal(store.data.size, 0)
  })

  it("returns [] for non-array or corrupt data", () => {
    setActiveStorageScope("a")
    store.setItem("pio_events:m:a", '{"x":1}')
    assert.deepEqual(readScopedArray("pio_events"), [])
    store.setItem("pio_events:m:a", "{nope")
    assert.deepEqual(readScopedArray("pio_events"), [])
  })
})

describe("legacy unscoped data", () => {
  it("is never read by scoped readers", () => {
    store.setItem("pio_events", JSON.stringify([{ id: "legacy" }]))
    setActiveStorageScope("a")
    assert.deepEqual(readScopedArray("pio_events"), [])
  })

  it("is detected, ignoring empty containers", () => {
    store.setItem("pio_history", "[]")
    store.setItem("pio_agency_settings", "{}")
    assert.equal(hasLegacyUnscopedData(), false)
    store.setItem("pio_events", JSON.stringify([{ id: "e" }]))
    assert.deepEqual(listLegacyUnscopedKeys(), ["pio_events"])
  })

  it("import requires a signed-in member and leaves data alone otherwise", () => {
    store.setItem("pio_events", JSON.stringify([{ id: "e" }]))
    assert.equal(importLegacyUnscopedData(), 0)
    assert.equal(store.getItem("pio_events"), JSON.stringify([{ id: "e" }]))
  })

  it("import moves data into the importing member only and removes the legacy key", () => {
    store.setItem("pio_events", JSON.stringify([{ id: "e" }]))
    store.setItem("pio_custom_event_highlights", JSON.stringify(["Bike rodeo"]))
    setActiveStorageScope("a")
    assert.equal(importLegacyUnscopedData(), 2)
    assert.deepEqual(readScopedArray("pio_events"), [{ id: "e" }])
    assert.equal(store.getItem("pio_events"), null)
    assert.equal(hasLegacyUnscopedData(), false)
    setActiveStorageScope("b")
    assert.deepEqual(readScopedArray("pio_events"), [])
    assert.deepEqual(readScopedArray("pio_custom_event_highlights"), [])
  })

  it("import merges with existing scoped data without duplicates; scoped data wins", () => {
    setActiveStorageScope("a")
    writeScopedValue("pio_events", [{ id: "keep", n: "scoped" }])
    store.setItem(
      "pio_events",
      JSON.stringify([{ id: "keep", n: "legacy" }, { id: "new", n: "legacy" }])
    )
    store.setItem("pio_custom_event_highlights", JSON.stringify(["Bike", "bike", "Helmets"]))
    writeScopedValue("pio_custom_event_highlights", ["BIKE"])
    importLegacyUnscopedData()
    assert.deepEqual(readScopedArray("pio_events"), [
      { id: "keep", n: "scoped" },
      { id: "new", n: "legacy" },
    ])
    assert.deepEqual(readScopedArray("pio_custom_event_highlights"), ["BIKE", "Helmets"])
  })

  it("does not import corrupt legacy JSON", () => {
    store.setItem("pio_events", "{broken")
    setActiveStorageScope("a")
    assert.equal(importLegacyUnscopedData(), 0)
    assert.deepEqual(readScopedArray("pio_events"), [])
  })

  it("discard deletes every legacy key but not scoped data", () => {
    setActiveStorageScope("a")
    writeScopedValue("pio_events", [{ id: "mine" }])
    store.setItem("pio_history", JSON.stringify([{ id: "h" }]))
    store.setItem("pio_agency_settings", JSON.stringify({ agencyName: "X" }))
    discardLegacyUnscopedData()
    assert.equal(hasLegacyUnscopedData(), false)
    assert.deepEqual(readScopedArray("pio_events"), [{ id: "mine" }])
  })
})
