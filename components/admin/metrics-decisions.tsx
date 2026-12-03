import { Card, CardContent } from "@/components/ui/card"
import type { MetricsOutcomes } from "@/lib/metrics-outcomes-types"
import type { PaymentSegmentAnalytics } from "@/lib/payment-segment-analytics"

function countFor(segments: PaymentSegmentAnalytics | undefined, id: string): number {
  return segments?.segments.find((segment) => segment.id === id)?.registeredMembers ?? 0
}

function rate(percent: number | null): string {
  return percent == null ? "No drafts yet" : `${percent}%`
}

export function MetricsDecisions({
  outcomes,
  segments,
  library,
}: {
  outcomes: MetricsOutcomes
  segments?: PaymentSegmentAnalytics
  library: { views: number; copies: number; downloads: number }
}) {
  const paying = countFor(segments, "active")
  const trial = countFor(segments, "trial")
  const past = countFor(segments, "past")
  const never = countFor(segments, "never")
  const ideas =
    outcomes.recommendations.useful +
    outcomes.recommendations.setAside +
    outcomes.recommendations.posted

  return (
    <section className="space-y-4">
      <div className="max-w-3xl px-1">
        <h2 className="text-xl font-semibold text-slate-900">What to decide from</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          A higher number of drafts is not the goal. These counts show whether agencies kept the
          work, came back, and which tools they actually used in the dates you picked.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardContent className="space-y-2 px-6 py-5">
            <p className="text-sm font-medium text-slate-500">Drafts kept</p>
            <p className="text-3xl font-semibold tracking-tight text-slate-900">
              {rate(outcomes.draftsKept.percent)}
            </p>
            <p className="text-sm leading-6 text-slate-600">
              {outcomes.draftsKept.total === 0
                ? "No press release or video request was generated in this period."
                : `${outcomes.draftsKept.kept.toLocaleString()} of ${outcomes.draftsKept.total.toLocaleString()} drafts were copied or downloaded at least once.`}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 px-6 py-5">
            <p className="text-sm font-medium text-slate-500">Agencies that came back</p>
            <p className="text-3xl font-semibold tracking-tight text-slate-900">
              {outcomes.repeatAgencies.toLocaleString()}
            </p>
            <p className="text-sm leading-6 text-slate-600">
              {outcomes.repeatAgencies === 0
                ? "No agency generated more than one press release or video request in this period."
                : `${outcomes.repeatAgencies.toLocaleString()} generated more than once. ${outcomes.agenciesWithBothDraftTools.toLocaleString()} used both a press release and a video request. ${outcomes.agenciesUsingMultipleTokenTools.toLocaleString()} spent tokens in two or more tools.`}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 px-6 py-5">
            <p className="text-sm font-medium text-slate-500">Who is paying</p>
            <p className="text-3xl font-semibold tracking-tight text-slate-900">
              {paying.toLocaleString()} paying
            </p>
            <p className="text-sm leading-6 text-slate-600">
              {trial.toLocaleString()} on a trial, {past.toLocaleString()} paid before,{" "}
              {never.toLocaleString()} never paid. A trial is a current Stripe trial, not a past
              payment.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 px-6 py-5">
            <p className="text-sm font-medium text-slate-500">Member confidence</p>
            <p className="text-3xl font-semibold tracking-tight text-slate-900">
              {outcomes.survey.responses === 0 || outcomes.survey.average == null
                ? "No survey yet"
                : `${outcomes.survey.average} / 5`}
            </p>
            <p className="text-sm leading-6 text-slate-600">
              {outcomes.survey.responses === 0
                ? "No department rated SaferU in this period. Generation feedback is on the Feedback tab."
                : `${outcomes.survey.responses.toLocaleString()} departments rated how helpful SaferU has been.`}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="space-y-5 px-6 py-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Everything recorded</h3>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
              Each row is a real record from this period. Zero means nobody did that yet.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="px-4 py-3 font-medium">What was tracked</th>
                  <th className="px-4 py-3 font-medium">Count</th>
                  <th className="px-4 py-3 font-medium">How to read it</th>
                </tr>
              </thead>
              <tbody>
                <TrackedRow
                  label="Website page opens"
                  value={outcomes.visits.pageOpens.toLocaleString()}
                  note={`${outcomes.visits.ipAddresses.toLocaleString()} IP addresses. Open Traffic for pages and cities.`}
                />
                <TrackedRow
                  label="Library views, copies, downloads"
                  value={`${library.views.toLocaleString()} / ${library.copies.toLocaleString()} / ${library.downloads.toLocaleString()}`}
                  note="Curated safety articles members opened, copied, or downloaded."
                />
                <TrackedRow
                  label="Post ideas"
                  value={ideas.toLocaleString()}
                  note={`${outcomes.recommendations.useful.toLocaleString()} useful, ${outcomes.recommendations.setAside.toLocaleString()} set aside, ${outcomes.recommendations.posted.toLocaleString()} marked posted.`}
                />
                <TrackedRow
                  label="Graphic Studio"
                  value={outcomes.graphics.created.toLocaleString()}
                  note={`${outcomes.graphics.created.toLocaleString()} pictures created, ${outcomes.graphics.edits.toLocaleString()} edits, ${outcomes.graphics.downloads.toLocaleString()} downloads, ${outcomes.graphics.failed.toLocaleString()} failed.`}
                />
                <TrackedRow
                  label="Tokens used by agencies"
                  value={outcomes.tokens.total.toLocaleString()}
                  note="Admin adjustments are listed below and are not included in this total."
                />
              </tbody>
            </table>
          </div>

          {outcomes.tokens.byFeature.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="px-4 py-3 font-medium">Tool</th>
                    <th className="px-4 py-3 font-medium">Tokens</th>
                    <th className="px-4 py-3 font-medium">Agencies</th>
                  </tr>
                </thead>
                <tbody>
                  {outcomes.tokens.byFeature.map((row) => (
                    <tr key={row.feature} className="border-b border-slate-100">
                      <td className="px-4 py-3 font-medium text-slate-900">{row.label}</td>
                      <td className="px-4 py-3">{row.tokens.toLocaleString()}</td>
                      <td className="px-4 py-3">{row.agencies.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-4 text-sm text-slate-500">No tokens were used in this period.</p>
          )}

          {outcomes.survey.helped.length > 0 ? (
            <div className="px-4">
              <h3 className="text-sm font-semibold text-slate-900">What members said helped</h3>
              <ul className="mt-2 space-y-2 text-sm text-slate-700">
                {outcomes.survey.helped.map((row) => (
                  <li key={row.label} className="flex items-start justify-between gap-4">
                    <span>{row.label}</span>
                    <span className="shrink-0 text-slate-500">{row.count.toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  )
}

function TrackedRow({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <tr className="border-b border-slate-100 align-top">
      <td className="px-4 py-3 font-medium text-slate-900">{label}</td>
      <td className="px-4 py-3 whitespace-nowrap">{value}</td>
      <td className="px-4 py-3 leading-6 text-slate-600">{note}</td>
    </tr>
  )
}
