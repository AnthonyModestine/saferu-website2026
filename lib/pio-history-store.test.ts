import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, it } from "node:test"
import {
  clearActiveStorageScope,
  scopedStorageKey,
  setActiveStorageScope,
} from "./member-storage-scope"

const g = globalThis as unknown as { window?: unknown; localStorage?: unknown }

class MemoryStorage {
  data = new Map<string, string>()
  /** Max serialized characters allowed for any single item (simulates quota). */
  limit = Infinity
  getItem(k: string) {
    return this.data.has(k) ? (this.data.get(k) as string) : null
  }
  setItem(k: string, v: string) {
    if (v.length > this.limit) throw new Error("QuotaExceededError")
    this.data.set(k, v)
  }
  removeItem(k: string) {
    this.data.delete(k)
  }
}

let store: MemoryStorage
const KEY = () => scopedStorageKey("pio_history", "member-a") as string

beforeEach(() => {
  store = new MemoryStorage()
  g.window = {}
  g.localStorage = store
  setActiveStorageScope("member-a")
})
afterEach(() => {
  clearActiveStorageScope()
  delete g.window
  delete g.localStorage
})

async function load() {
  return import("./pio-history-store")
}

describe("pio-history-store", () => {
  it("adds, lists newest first, and deletes", async () => {
    const h = await load()
    const a = h.addPioHistoryItem({ title: "A", type: "Burglary", format: "Press Release", content: "a" })
    const b = h.addPioHistoryItem({ title: "B", type: "Theft", format: "Video Request", content: "b" })
    const items = h.getPioHistoryItems()
    assert.deepEqual(items.map((i) => i.title), ["B", "A"])
    h.deletePioHistoryItem(a.id)
    assert.deepEqual(h.getPioHistoryItems().map((i) => i.id), [b.id])
  })

  it("stores the agency-local calendar date, not the UTC date", async () => {
    const h = await load()
    // 9:30 PM local on Nov 28 — UTC would already be Nov 29 for any US timezone.
    const evening = new Date(2026, 10, 28, 21, 30, 0)
    assert.equal(h.localDateString(evening), "2026-11-28")
    assert.equal(h.localDateString(new Date(2027, 0, 1, 0, 5)), "2027-01-01")
  })

  it("drops items older than 30 days on load and rewrites storage", async () => {
    const h = await load()
    const old = {
      id: "old",
      title: "Old",
      type: "x",
      format: "Press Release",
      date: "2020-01-01",
      lastModified: "",
      content: "",
    }
    store.setItem(KEY(), JSON.stringify([old]))
    assert.deepEqual(h.getPioHistoryItems(), [])
    assert.equal(store.getItem(KEY()), "[]")
  })

  it("survives corrupt JSON", async () => {
    const h = await load()
    store.setItem(KEY(), "{not json")
    assert.deepEqual(h.getPioHistoryItems(), [])
    const item = h.addPioHistoryItem({ title: "Fresh", type: "t", format: "Press Release", content: "c" })
    assert.equal(h.getPioHistoryItems()[0].id, item.id)
  })

  it("keeps the newest item when storage quota is exceeded (drops oldest first)", async () => {
    const h = await load()
    for (let i = 0; i < 6; i++) {
      h.addPioHistoryItem({ title: `T${i}`, type: "t", format: "Press Release", content: "x".repeat(200) })
    }
    store.limit = 1200 // can no longer fit all items
    const newest = h.addPioHistoryItem({ title: "NEWEST", type: "t", format: "Press Release", content: "y".repeat(200) })
    const items = h.getPioHistoryItems()
    assert.ok(items.length >= 1)
    assert.equal(items[0].id, newest.id, "newest draft must survive quota trimming")
  })
})

describe("pio-history-store member scoping (O-1)", () => {
  it("never shows member A's drafts to member B on the same browser", async () => {
    const h = await load()
    h.addPioHistoryItem({ title: "A secret", type: "t", format: "Press Release", content: "A only" })
    assert.equal(h.getPioHistoryItems().length, 1)

    setActiveStorageScope("member-b")
    assert.deepEqual(h.getPioHistoryItems(), [], "member B must start with an empty history")
    h.addPioHistoryItem({ title: "B draft", type: "t", format: "Press Release", content: "B only" })
    assert.deepEqual(h.getPioHistoryItems().map((i) => i.title), ["B draft"])

    // Switching back restores A's own data and nothing from B.
    setActiveStorageScope("member-a")
    assert.deepEqual(h.getPioHistoryItems().map((i) => i.title), ["A secret"])
  })

  it("member B deleting an item id cannot affect member A", async () => {
    const h = await load()
    const a = h.addPioHistoryItem({ title: "A", type: "t", format: "Press Release", content: "a" })
    setActiveStorageScope("member-b")
    h.deletePioHistoryItem(a.id)
    setActiveStorageScope("member-a")
    assert.equal(h.getPioHistoryItems().length, 1)
  })

  it("reads nothing and writes nothing after sign-out (no active member)", async () => {
    const h = await load()
    h.addPioHistoryItem({ title: "A", type: "t", format: "Press Release", content: "a" })
    clearActiveStorageScope()
    assert.deepEqual(h.getPioHistoryItems(), [])
    const keysBefore = [...store.data.keys()].sort()
    h.addPioHistoryItem({ title: "ghost", type: "t", format: "Press Release", content: "x" })
    assert.deepEqual([...store.data.keys()].sort(), keysBefore, "no write without a member")
    assert.equal(store.getItem("pio_history"), null)
    // The signed-out data is not exposed to a guest, and is intact for its owner.
    setActiveStorageScope("member-a")
    assert.deepEqual(h.getPioHistoryItems().map((i) => i.title), ["A"])
  })

  it("ignores legacy unscoped pio_history and never copies it into a member scope", async () => {
    const h = await load()
    const legacy = [
      {
        id: "legacy-1",
        title: "Legacy draft of someone else",
        type: "t",
        format: "Press Release",
        date: h.localDateString(),
        lastModified: "",
        content: "private",
      },
    ]
    store.setItem("pio_history", JSON.stringify(legacy))
    assert.deepEqual(h.getPioHistoryItems(), [])
    h.addPioHistoryItem({ title: "Mine", type: "t", format: "Press Release", content: "m" })
    assert.deepEqual(h.getPioHistoryItems().map((i) => i.title), ["Mine"])
    assert.equal(store.getItem("pio_history"), JSON.stringify(legacy), "legacy key untouched")
  })

  it("treats whitespace/empty member ids as signed out", async () => {
    const h = await load()
    setActiveStorageScope("   ")
    h.addPioHistoryItem({ title: "x", type: "t", format: "Press Release", content: "x" })
    assert.equal(store.data.size, 0)
  })
})
