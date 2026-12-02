import React from "react"
import Link from "next/link"
import { ExternalLink } from "lucide-react"
import { Button } from "@/components/ui/button"
import { listUnseenMemberIds } from "@/lib/admin-member-alerts"
import { getMembersList, getRevenueSummary } from "@/lib/admin-members"
import { MembersListClient } from "./members-list-client"

export default async function AdminMembersPage() {
  const [membersResult, revenueResult, unseenIds] = await Promise.all([
    getMembersList(),
    getRevenueSummary(),
    listUnseenMemberIds(),
  ])
  const paying = membersResult.members.filter((member) => member.paymentStatus === "active").length
  const available =
    revenueResult.error ? null : revenueResult.availableCents / 100

  return (
    <div className="p-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Members</h1>
          <p className="mt-1 text-sm text-gray-500">
            {membersResult.total} members
            {!membersResult.error && ` · ${paying} paying`}
            {available != null &&
              ` · $${available.toLocaleString("en-US", { minimumFractionDigits: 2 })} available`}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="https://dashboard.stripe.com" target="_blank" rel="noopener noreferrer">
            Stripe
            <ExternalLink className="ml-2 h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>

      <MembersListClient
        initialMembers={membersResult.members}
        total={membersResult.total}
        error={membersResult.error}
        unseenIds={unseenIds}
      />
    </div>
  )
}
