/** Admin alert when this many campaign graphics fail in a row with no usable image. */
export const CONSECUTIVE_GRAPHIC_FAILURE_LIMIT = 3

export const CONSECUTIVE_GRAPHIC_FAILURE_WARNING =
  "Warning: 3 graphics failed in a row and did not come back. Check OpenAI / generation before retrying."

export function shouldWarnConsecutiveGraphicFailures(count: number): boolean {
  return Number.isFinite(count) && count >= CONSECUTIVE_GRAPHIC_FAILURE_LIMIT
}
