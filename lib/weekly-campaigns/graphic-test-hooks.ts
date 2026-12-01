/**
 * Test-only campaign graphic failure injection.
 * Kept outside generate-graphic.ts so unit tests can import hooks without
 * pulling in `server-only` / Sharp / OpenAI.
 */

let testForceFailRemaining = 0

function inAutomatedTestRuntime(): boolean {
  return process.env.NODE_ENV === "test" || Boolean(process.env.NODE_TEST)
}

export function __campaignGraphicForceFailForTests(count = 1): void {
  if (!inAutomatedTestRuntime()) return
  testForceFailRemaining = Math.max(0, count)
}

export function __campaignGraphicResetTestHooks(): void {
  testForceFailRemaining = 0
}

/** Returns true once per requested failure when running under node:test. */
export function consumeCampaignGraphicTestForceFail(): boolean {
  if (!inAutomatedTestRuntime() || testForceFailRemaining <= 0) return false
  testForceFailRemaining -= 1
  return true
}
