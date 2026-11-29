/**
 * PIO Tool history: press releases and video requests.
 * Stored in localStorage, scoped per authenticated member (see lib/member-storage-scope.ts).
 * Client-only. With no signed-in member nothing is read or written.
 * Items older than 30 days are excluded and removed on load.
 */

import { readScopedArray, scopedStorageKey } from "@/lib/member-storage-scope"

/** Base key; the real key is `pio_history:m:<memberId>`. */
const STORAGE_KEY = "pio_history"
const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000

export type PioHistoryItem = {
  id: string
  title: string
  type: string
  format: "Press Release" | "Video Request"
  date: string
  lastModified: string
  content: string
}

function getStorage(): PioHistoryItem[] {
  return readScopedArray<PioHistoryItem>(STORAGE_KEY)
}

/**
 * Persists history for the active member. On quota errors, drops the oldest entries (never the
 * newest) and retries, so a just-generated draft is not silently lost. Returns whether the write
 * succeeded. Refuses to write when no member is signed in.
 */
function setStorage(items: PioHistoryItem[]): boolean {
  if (typeof window === "undefined") return false
  const key = scopedStorageKey(STORAGE_KEY)
  if (!key) return false
  let next = items
  while (true) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      return true
    } catch {
      if (next.length <= 1) return false
      next = next.slice(0, Math.max(1, Math.floor(next.length / 2)))
    }
  }
}

/** Agency-local calendar date (YYYY-MM-DD). `toISOString()` is UTC and is "tomorrow" every US evening. */
export function localDateString(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

function isWithin30Days(dateStr: string): boolean {
  const t = new Date(dateStr).getTime()
  return Number.isFinite(t) && Date.now() - t <= ONE_MONTH_MS
}

/** Returns the active member's items from the last 30 days and removes older ones from storage. */
export function getPioHistoryItems(): PioHistoryItem[] {
  const all = getStorage()
  const kept = all.filter((item) => isWithin30Days(item.date))
  if (kept.length !== all.length) {
    setStorage(kept)
  }
  return kept.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
}

/** Add an item to the active member's history. Automatically removes entries older than 30 days. */
export function addPioHistoryItem(params: {
  title: string
  type: string
  format: "Press Release" | "Video Request"
  content: string
}): PioHistoryItem {
  const now = new Date()
  const dateStr = localDateString(now)
  const lastModified = now.toLocaleString("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
  const item: PioHistoryItem = {
    id: crypto.randomUUID(),
    title: params.title,
    type: params.type,
    format: params.format,
    date: dateStr,
    lastModified,
    content: params.content,
  }
  const all = getStorage()
  const kept = all.filter((i) => isWithin30Days(i.date))
  kept.unshift(item)
  setStorage(kept)
  return item
}

/** Remove an item by id from the active member's history. */
export function deletePioHistoryItem(id: string): void {
  const all = getStorage()
  const filtered = all.filter((item) => item.id !== id)
  setStorage(filtered)
}
