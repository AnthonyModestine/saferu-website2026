import { loadCmsAdditions } from "@/lib/cms-additions-persist"
import { loadContentMeta } from "@/lib/content-meta-persist"
import { loadVisibility } from "@/lib/content-visibility-persist"

/**
 * Load CMS additions, order/overrides, and publish state before reading merged content.
 *
 * IMPORTANT: This must NOT mutate the database. Content migrations (Squarespace seed,
 * slug repair, hierarchy reorg) run only via the explicit admin migration endpoint
 * or the controlled Preview migration script — never on ordinary public page visits.
 */
export async function ensureContentLoaded(): Promise<void> {
  await Promise.all([loadCmsAdditions(), loadContentMeta(), loadVisibility()])
}
