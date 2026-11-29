import { randomBytes } from "crypto"
import { hashPassword, verifyPassword } from "@/lib/password"

/**
 * Stable dummy scrypt hash computed once at module load. Used to burn the same
 * CPU as a real password check when the account does not exist (anti-enumeration timing).
 */
const dummyHashPromise: Promise<string> = hashPassword(`saferu-dummy-${randomBytes(16).toString("hex")}`)

/** Always returns false; spends roughly the same time as verifying a real hash. */
export async function verifyDummyPassword(plain: string): Promise<false> {
  await verifyPassword(plain, await dummyHashPromise)
  return false
}
