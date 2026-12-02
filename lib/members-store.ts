/**
 * Free member accounts. Uses Neon Postgres in production (POSTGRES_URL / DATABASE_URL).
 * Falls back to data/free-members.json when no database is configured (local dev).
 * Passwords are stored hashed only; never expose passwordHash in admin or exports.
 */

import { readFile, writeFile, mkdir } from "fs/promises"
import path from "path"
import { hashPassword } from "@/lib/password"
import { purgeAllMemberData } from "@/lib/purge-member-data"
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db"
import type { DepartmentType } from "@/lib/department-types"

const DATA_DIR = path.join(process.cwd(), "data")
const FILE_PATH = path.join(DATA_DIR, "free-members.json")

export interface FreeMember {
  id: string
  email: string
  name: string
  agency?: string
  departmentType?: DepartmentType
  departmentOther?: string
  createdAt: number // Unix seconds
  /** Unix seconds when email ownership was verified; unset = unverified */
  emailVerifiedAt?: number
  /** Hashed password; never send to client or include in exports */
  passwordHash?: string
}

interface Store {
  members: FreeMember[]
}

interface MemberRow {
  id: string
  email: string
  name: string
  agency: string | null
  department_type: string | null
  department_other: string | null
  password_hash: string | null
  created_at: string | number
  email_verified_at?: string | number | null
}

function rowToMember(row: MemberRow): FreeMember {
  const verifiedRaw = row.email_verified_at
  const emailVerifiedAt =
    verifiedRaw === null || verifiedRaw === undefined || verifiedRaw === ""
      ? undefined
      : Number(verifiedRaw)
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    agency: row.agency ?? undefined,
    departmentType: row.department_type ? (row.department_type as DepartmentType) : undefined,
    departmentOther: row.department_other ?? undefined,
    passwordHash: row.password_hash ?? undefined,
    createdAt: Number(row.created_at),
    ...(emailVerifiedAt && emailVerifiedAt > 0 ? { emailVerifiedAt } : {}),
  }
}

async function ensureFile(): Promise<Store> {
  try {
    const raw = await readFile(FILE_PATH, "utf-8")
    const data = JSON.parse(raw) as Store
    return Array.isArray(data.members) ? data : { members: [] }
  } catch {
    return { members: [] }
  }
}

async function writeStore(store: Store): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true })
  await writeFile(FILE_PATH, JSON.stringify(store, null, 2), "utf-8")
}

export async function getFreeMembers(): Promise<FreeMember[]> {
  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      SELECT id, email, name, agency, department_type, department_other, password_hash, created_at, email_verified_at
      FROM free_members
      ORDER BY created_at DESC
    `
    return (rows as MemberRow[]).map(rowToMember)
  }

  const store = await ensureFile()
  return store.members
}

export async function getFreeMemberByEmail(email: string): Promise<FreeMember | null> {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return null

  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      SELECT id, email, name, agency, department_type, department_other, password_hash, created_at, email_verified_at
      FROM free_members
      WHERE email = ${normalized}
      LIMIT 1
    `
    const row = (rows as MemberRow[])[0]
    return row ? rowToMember(row) : null
  }

  const store = await ensureFile()
  return store.members.find((m) => m.email.toLowerCase() === normalized) ?? null
}

export async function addFreeMember(params: {
  email: string
  name: string
  agency?: string
  departmentType: DepartmentType
  departmentOther?: string
  password?: string
  /** Public signups alert the admin sidebar. Admin-created accounts do not. */
  notifyAdmin?: boolean
}): Promise<{ id: string } | { error: string }> {
  const email = params.email.trim().toLowerCase()
  if (!email) return { error: "Email is required" }

  const id = crypto.randomUUID()
  const name = params.name.trim() || email
  const agency = params.agency?.trim() || null
  const departmentOther =
    params.departmentType === "other" ? params.departmentOther?.trim() || null : null
  const createdAt = Math.floor(Date.now() / 1000)
  let passwordHash: string | null = null
  if (params.password?.trim()) {
    passwordHash = await hashPassword(params.password.trim())
  }

  if (isDatabaseConfigured()) {
    try {
      await ensureSchema()
      await getSql()`
        INSERT INTO free_members (
          id, email, name, agency, department_type, department_other, password_hash, created_at
        )
        VALUES (
          ${id}, ${email}, ${name}, ${agency}, ${params.departmentType}, ${departmentOther},
          ${passwordHash}, ${createdAt}
        )
      `
      if (params.notifyAdmin !== false) await noteSignup(id)
      return { id }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message.includes("unique") || message.includes("duplicate")) {
        return { error: "This email is already registered" }
      }
      throw err
    }
  }

  const store = await ensureFile()
  if (store.members.some((m) => m.email.toLowerCase() === email)) {
    return { error: "This email is already registered" }
  }

  const member: FreeMember = {
    id,
    email,
    name,
    agency: agency ?? undefined,
    departmentType: params.departmentType,
    departmentOther: departmentOther ?? undefined,
    createdAt,
    ...(passwordHash && { passwordHash }),
  }
  store.members.push(member)
  await writeStore(store)
  if (params.notifyAdmin !== false) await noteSignup(id)
  return { id }
}

async function noteSignup(id: string): Promise<void> {
  try {
    const { noteNewMember } = await import("@/lib/admin-member-alerts")
    await noteNewMember(`free_${id}`)
  } catch {
    /* The account is already saved. The sidebar mark is optional. */
  }
}

export async function updateMemberPassword(memberId: string, newPassword: string): Promise<boolean> {
  const plain = newPassword.trim()
  if (!plain) return false
  const passwordHash = await hashPassword(plain)

  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      UPDATE free_members
      SET password_hash = ${passwordHash}
      WHERE id = ${memberId}
      RETURNING id
    `
    return (rows as { id: string }[]).length > 0
  }

  const store = await ensureFile()
  const member = store.members.find((m) => m.id === memberId)
  if (!member) return false
  member.passwordHash = passwordHash
  await writeStore(store)
  return true
}

export async function getFreeMemberById(id: string): Promise<FreeMember | null> {
  if (!id?.trim()) return null

  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      SELECT id, email, name, agency, department_type, department_other, password_hash, created_at, email_verified_at
      FROM free_members
      WHERE id = ${id}
      LIMIT 1
    `
    const row = (rows as MemberRow[])[0]
    return row ? rowToMember(row) : null
  }

  const store = await ensureFile()
  return store.members.find((m) => m.id === id) ?? null
}

/** Mark member email as verified (idempotent). Returns false if member missing. */
export async function markMemberEmailVerified(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return false
  const now = Math.floor(Date.now() / 1000)

  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      UPDATE free_members
      SET email_verified_at = COALESCE(email_verified_at, ${now})
      WHERE email = ${normalized}
      RETURNING id
    `
    return (rows as { id: string }[]).length > 0
  }

  const store = await ensureFile()
  const member = store.members.find((m) => m.email.toLowerCase() === normalized)
  if (!member) return false
  if (!member.emailVerifiedAt) member.emailVerifiedAt = now
  await writeStore(store)
  return true
}

export async function deleteFreeMember(id: string): Promise<boolean> {
  const member = await getFreeMemberById(id)
  if (!member) return false

  await purgeAllMemberData({
    email: member.email,
    memberId: member.id,
    // Keep Stripe customer/invoices for financial records; user manages cancel via portal.
    removeStripe: false,
  })

  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      DELETE FROM free_members
      WHERE id = ${id}
      RETURNING id
    `
    return (rows as { id: string }[]).length > 0
  }

  const store = await ensureFile()
  const before = store.members.length
  store.members = store.members.filter((m) => m.id !== id)
  if (store.members.length === before) return false
  await writeStore(store)
  return true
}
