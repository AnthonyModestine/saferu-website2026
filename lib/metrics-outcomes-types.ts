export type MetricsOutcomes = {
  draftsKept: { kept: number; total: number; percent: number | null }
  repeatAgencies: number
  agenciesWithBothDraftTools: number
  agenciesUsingMultipleTokenTools: number
  recommendations: { useful: number; setAside: number; posted: number }
  graphics: { created: number; failed: number; edits: number; downloads: number }
  survey: {
    responses: number
    average: number | null
    helped: { label: string; count: number }[]
  }
  tokens: { total: number; byFeature: { feature: string; label: string; tokens: number; agencies: number }[] }
  visits: { pageOpens: number; ipAddresses: number }
}
