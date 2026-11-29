/**
 * Member-scoped browser storage for Press Center client-only stores.
 *
 * SECURITY / PRIVACY: Drafts, events, templates and agency settings are kept in the browser.
 * On a shared agency computer, a single unscoped key would show member A's data to member B.
 * Every store therefore keys its data by the authenticated member id:
 *
 *   pio_history            (legacy, unscoped: never read by the app)
 *   pio_history:m:<id>     (current)
 *
 * Rules:
 * - No active scope (guest, signed out, session expired) => reads return empty, writes are refused.
 * - The scope is set by the Press Center shell from the server-verified session and is cleared on sign-out.
 * - Legacy unscoped keys are NEVER read implicitly. The signed-in member may explicitly import or
 *   discard them (we cannot know who owned them, so we never auto-assign them to anyone).
 * - Data of other members is never touched by the active member.
 */

/** Storage keys that used to be shared by every member of the browser. */
export const LEGACY_UNSCOPED_KEYS = [
  "pio_history",
  "pio_events",
  "pio_event_templates",
  "pio_custom_event_highlights",
  "pio_agency_settings",
] as const

export type ScopedBaseKey = (typeof LEGACY_UNSCOPED_KEYS)[number]

const SCOPE_MARKER = ":m:"

let activeScope: string | null = null

function normalizeMemberId(memberId: string | null | undefined): string | null {
  if (typeof memberId !== "string") return null
  const trimmed = memberId.trim()
  return trimmed ? trimmed : null
}

/** Set (or clear with null/empty) the member whose data the stores may read and write. */
export function setActiveStorageScope(memberId: string | null | undefined): void {
  activeScope = normalizeMemberId(memberId)
}

export function getActiveStorageScope(): string | null {
  return activeScope
}

/** Call on sign-out and whenever the session is found to be gone. */
export function clearActiveStorageScope(): void {
  activeScope = null
}

/** Scoped key for the active member, or null when there is no authenticated member. */
export function scopedStorageKey(baseKey: string, memberId: string | null = activeScope): string | null {
  const id = normalizeMemberId(memberId)
  if (!id) return null
  return `${baseKey}${SCOPE_MARKER}${encodeURIComponent(id)}`
}

function hasStorage(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined"
}

/** Parse a scoped JSON array. Returns [] when there is no scope, no data, or the data is corrupt. */
export function readScopedArray<T>(baseKey: string): T[] {
  if (!hasStorage()) return []
  const key = scopedStorageKey(baseKey)
  if (!key) return []
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

/** Persist a scoped JSON value. Returns false when there is no scope or the write failed. */
export function writeScopedValue(baseKey: string, value: unknown): boolean {
  if (!hasStorage()) return false
  const key = scopedStorageKey(baseKey)
  if (!key) return false
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

/** Read a scoped raw string (used for object-shaped values such as agency settings). */
export function readScopedRaw(baseKey: string): string | null {
  if (!hasStorage()) return null
  const key = scopedStorageKey(baseKey)
  if (!key) return null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeScopedRaw(baseKey: string, raw: string): boolean {
  if (!hasStorage()) return false
  const key = scopedStorageKey(baseKey)
  if (!key) return false
  try {
    localStorage.setItem(key, raw)
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Legacy (unscoped) data: explicit import / discard only
// ---------------------------------------------------------------------------

/** Legacy keys that currently hold data in this browser. */
export function listLegacyUnscopedKeys(): ScopedBaseKey[] {
  if (!hasStorage()) return []
  const present: ScopedBaseKey[] = []
  for (const key of LEGACY_UNSCOPED_KEYS) {
    try {
      const raw = localStorage.getItem(key)
      if (!raw) continue
      if (raw === "[]" || raw === "{}") continue
      present.push(key)
    } catch {
      // ignore
    }
  }
  return present
}

export function hasLegacyUnscopedData(): boolean {
  return listLegacyUnscopedKeys().length > 0
}

function itemIdentity(item: unknown): string {
  if (typeof item === "string") return `s:${item.toLowerCase()}`
  if (item && typeof item === "object" && "id" in item) return `i:${String((item as { id: unknown }).id)}`
  return `j:${JSON.stringify(item)}`
}

function mergeArrays(scoped: unknown[], legacy: unknown[]): unknown[] {
  const seen = new Set(scoped.map(itemIdentity))
  const merged = [...scoped]
  for (const item of legacy) {
    const id = itemIdentity(item)
    if (seen.has(id)) continue
    seen.add(id)
    merged.push(item)
  }
  return merged
}

/**
 * Move legacy unscoped data into the active member's scope (explicit user action) and delete the
 * legacy keys. Existing scoped data always wins. Returns the number of legacy keys imported.
 * Does nothing when there is no active member.
 */
export function importLegacyUnscopedData(): number {
  if (!hasStorage() || !activeScope) return 0
  let imported = 0
  for (const base of LEGACY_UNSCOPED_KEYS) {
    let legacyRaw: string | null = null
    try {
      legacyRaw = localStorage.getItem(base)
    } catch {
      continue
    }
    if (!legacyRaw) continue
    const scopedKey = scopedStorageKey(base)
    if (!scopedKey) continue
    try {
      const existingRaw = localStorage.getItem(scopedKey)
      let next = legacyRaw
      if (existingRaw) {
        const existing = JSON.parse(existingRaw) as unknown
        const legacy = JSON.parse(legacyRaw) as unknown
        if (Array.isArray(existing) && Array.isArray(legacy)) {
          next = JSON.stringify(mergeArrays(existing, legacy))
        } else {
          next = existingRaw // objects: scoped wins
        }
      } else {
        JSON.parse(legacyRaw) // refuse to import corrupt JSON
      }
      localStorage.setItem(scopedKey, next)
      localStorage.removeItem(base)
      imported++
    } catch {
      // Corrupt or quota: leave the legacy key alone, never half-import.
    }
  }
  return imported
}

/** Permanently delete legacy unscoped data (explicit user action). */
export function discardLegacyUnscopedData(): void {
  if (!hasStorage()) return
  for (const base of LEGACY_UNSCOPED_KEYS) {
    try {
      localStorage.removeItem(base)
    } catch {
      // ignore
    }
  }
}
