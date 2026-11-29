/**
 * User-saved custom event highlights (client localStorage, scoped per member).
 */

import { readScopedArray, writeScopedValue } from "@/lib/member-storage-scope"

const STORAGE_KEY = "pio_custom_event_highlights"

function getStorage(): string[] {
  return readScopedArray<unknown>(STORAGE_KEY).filter(
    (s): s is string => typeof s === "string" && s.trim() !== ""
  )
}

function setStorage(items: string[]): void {
  writeScopedValue(STORAGE_KEY, items)
}

export function getCustomEventHighlights(): string[] {
  return getStorage().sort((a, b) => a.localeCompare(b))
}

export function saveCustomEventHighlight(label: string): string[] {
  const tag = label.trim()
  if (!tag) return getCustomEventHighlights()
  const all = getStorage()
  if (!all.some((h) => h.toLowerCase() === tag.toLowerCase())) {
    all.push(tag)
    setStorage(all)
  }
  return getCustomEventHighlights()
}

export function deleteCustomEventHighlight(label: string): string[] {
  setStorage(getStorage().filter((h) => h !== label))
  return getCustomEventHighlights()
}
