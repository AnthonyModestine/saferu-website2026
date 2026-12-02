"use client"

import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Download, Loader2, ChevronDown, ChevronUp } from "lucide-react"
import type { TokenLedgerEntry, TokenLedgerSummary } from "@/lib/pio-token-ledger-types"

type LegacyRow = {
  id: string
  createdAt: number
  amount: number
  status: string
  feature: string | null
  action: string | null
  description: string | null
}

function fmt(n: number) {
  return n.toLocaleString()
}

function fmtWhen(ts: number) {
  return new Date(ts * 1000).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

export function MemberTokenUsagePanel({
  email,
  open,
  onToggle,
  embedded = false,
}: {
  email: string
  open: boolean
  onToggle: () => void
  embedded?: boolean
}) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [summary, setSummary] = useState<TokenLedgerSummary | null>(null)
  const [rows, setRows] = useState<TokenLedgerEntry[]>([])
  const [legacy, setLegacy] = useState<LegacyRow[]>([])
  const [note, setNote] = useState<string | null>(null)
  const [feature, setFeature] = useState<string>("all")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")

  const load = useCallback(async () => {
    if (!email) return
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ email, limit: "200" })
      if (feature !== "all") params.set("feature", feature)
      if (fromDate) params.set("from", String(Math.floor(new Date(fromDate).getTime() / 1000)))
      if (toDate) {
        const end = new Date(toDate)
        end.setHours(23, 59, 59, 999)
        params.set("to", String(Math.floor(end.getTime() / 1000)))
      }
      const res = await fetch(`/api/admin/members/token-usage?${params.toString()}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || "Failed to load token usage")
        return
      }
      setSummary(data.summary)
      setRows(Array.isArray(data.transactions) ? data.transactions : [])
      setLegacy(Array.isArray(data.legacyReservations) ? data.legacyReservations : [])
      setNote(data.note || null)
    } catch {
      setError("Failed to load token usage")
    } finally {
      setLoading(false)
    }
  }, [email, feature, fromDate, toDate])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  const exportCsv = () => {
    const params = new URLSearchParams({ email, format: "csv", limit: "500" })
    if (feature !== "all") params.set("feature", feature)
    window.open(`/api/admin/members/token-usage?${params.toString()}`, "_blank")
  }

  const history = (
        <div className="space-y-3 border-t border-border px-3 py-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">Feature</label>
              <Select value={feature} onValueChange={setFeature}>
                <SelectTrigger className="h-8 w-[160px] bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All features</SelectItem>
                  <SelectItem value="graphic_studio">Graphic Studio</SelectItem>
                  <SelectItem value="press_center">Press Center</SelectItem>
                  <SelectItem value="post_generator">AI Post Generator</SelectItem>
                  <SelectItem value="events">Events</SelectItem>
                  <SelectItem value="billing">Billing / packs</SelectItem>
                  <SelectItem value="admin">Admin adjustments</SelectItem>
                  <SelectItem value="unknown">Unknown / legacy</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">From</label>
              <Input type="date" className="h-8 w-[150px] bg-white" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">To</label>
              <Input type="date" className="h-8 w-[150px] bg-white" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Apply"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={exportCsv}>
              <Download className="mr-1 h-3.5 w-3.5" />
              CSV
            </Button>
          </div>

          {error && <p className="text-sm text-red-700">{error}</p>}
          {note && <p className="text-xs text-amber-800 bg-amber-50 rounded p-2">{note}</p>}

          {summary && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div className="rounded border bg-white p-2">
                <p className="text-muted-foreground">Current period used</p>
                <p className="font-semibold">{fmt(summary.periodConsumed)}</p>
              </div>
              <div className="rounded border bg-white p-2">
                <p className="text-muted-foreground">Lifetime consumed (ledger)</p>
                <p className="font-semibold">{fmt(summary.lifetimeConsumed)}</p>
              </div>
              <div className="rounded border bg-white p-2">
                <p className="text-muted-foreground">Pack purchases credited</p>
                <p className="font-semibold">{fmt(summary.packPurchases)}</p>
              </div>
              <div className="rounded border bg-white p-2">
                <p className="text-muted-foreground">Available now</p>
                <p className="font-semibold">
                  {fmt(summary.current.remaining)}{" "}
                  <span className="font-normal text-muted-foreground">
                    (monthly {fmt(summary.current.monthlyRemaining)} + packs {fmt(summary.current.packs)})
                  </span>
                </p>
              </div>
            </div>
          )}

          {summary && Object.keys(summary.byFeature).length > 0 && (
            <div className="text-xs">
              <p className="mb-1 font-medium text-[#1a365d]">Breakdown by feature</p>
              <ul className="flex flex-wrap gap-2">
                {Object.entries(summary.byFeature).map(([k, v]) => (
                  <li key={k} className="rounded-full bg-white border px-2 py-0.5">
                    {k}: {fmt(v)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="overflow-x-auto rounded border bg-white">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-100 text-[11px] uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-2 py-1.5">When</th>
                  <th className="px-2 py-1.5">Feature / action</th>
                  <th className="px-2 py-1.5">Description</th>
                  <th className="px-2 py-1.5">Delta</th>
                  <th className="px-2 py-1.5">Monthly / packs</th>
                  <th className="px-2 py-1.5">Balance</th>
                  <th className="px-2 py-1.5">Status</th>
                  <th className="px-2 py-1.5">ID</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-2 py-3 text-muted-foreground">
                      No detailed ledger rows yet for this filter.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id} className="border-t">
                      <td className="px-2 py-1.5 whitespace-nowrap">{fmtWhen(r.createdAt)}</td>
                      <td className="px-2 py-1.5">
                        <div className="font-medium">{r.feature}</div>
                        <div className="text-muted-foreground">{r.action}</div>
                      </td>
                      <td className="px-2 py-1.5 max-w-[220px]">
                        {r.description || r.projectTitle || "—"}
                      </td>
                      <td className="px-2 py-1.5 font-mono">{r.tokensDelta > 0 ? `+${fmt(r.tokensDelta)}` : fmt(r.tokensDelta)}</td>
                      <td className="px-2 py-1.5">
                        {fmt(r.monthlyConsumed)} / {fmt(r.packsConsumed)}
                      </td>
                      <td className="px-2 py-1.5">
                        {fmt(r.balanceBefore)} → {fmt(r.balanceAfter)}
                      </td>
                      <td className="px-2 py-1.5">{r.status}</td>
                      <td className="px-2 py-1.5 font-mono text-[10px]">{r.reservationId || r.id}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {legacy.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#1a365d]">
                Legacy reservations (pre-ledger / factual only)
              </p>
              <div className="overflow-x-auto rounded border bg-white">
                <table className="min-w-full text-left text-xs">
                  <thead className="bg-slate-100 text-[11px] uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-2 py-1.5">When</th>
                      <th className="px-2 py-1.5">Amount</th>
                      <th className="px-2 py-1.5">Status</th>
                      <th className="px-2 py-1.5">Feature</th>
                      <th className="px-2 py-1.5">Action</th>
                      <th className="px-2 py-1.5">ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {legacy.map((r) => (
                      <tr key={r.id} className="border-t">
                        <td className="px-2 py-1.5 whitespace-nowrap">{fmtWhen(r.createdAt)}</td>
                        <td className="px-2 py-1.5 font-mono">{fmt(r.amount)}</td>
                        <td className="px-2 py-1.5">{r.status}</td>
                        <td className="px-2 py-1.5">{r.feature || "—"}</td>
                        <td className="px-2 py-1.5">{r.action || "—"}</td>
                        <td className="px-2 py-1.5 font-mono text-[10px]">{r.id}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
  )

  if (embedded) {
    return open ? <div className="rounded-lg border border-border bg-white">{history}</div> : null
  }

  return (
    <div className="rounded-lg border border-border bg-slate-50/60">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium text-[#1a365d]"
      >
        <span>Token Usage History</span>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>
      {open ? history : null}
    </div>
  )
}
