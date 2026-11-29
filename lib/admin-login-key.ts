import { listAdminUsers } from "@/lib/admin-users-store"
import { loginKey, normalizeEmail } from "@/lib/login-lockout"

/**
 * Lockout key for an admin login attempt.
 * Username / email / email-local-part for the same admin share ONE counter (no bypass by
 * rotating identifiers). When no admin users exist (env bootstrap admin, password-only check),
 * all identifiers share one counter. Unknown identifiers get their own hashed key, so responses
 * are identical for known and unknown identifiers.
 */
export async function resolveAdminLockoutKey(identifier: string): Promise<string> {
  const lower = normalizeEmail(identifier)
  const admins = await listAdminUsers()
  if (admins.length === 0) return loginKey("admin", "__bootstrap__")

  for (const admin of admins) {
    const email = normalizeEmail(admin.email)
    const localPart = email.includes("@") ? email.split("@")[0]! : ""
    const userMatch = admin.username ? normalizeEmail(admin.username) === lower : false
    if (email === lower || userMatch || (localPart.length > 0 && localPart === lower)) {
      return loginKey("admin", `id:${admin.id}`)
    }
  }
  return loginKey("admin", lower)
}
