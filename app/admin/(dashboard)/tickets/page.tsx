import { getTickets } from "@/lib/tickets-store"
import { TicketsListClient } from "./tickets-list-client"

export default async function AdminTicketsPage() {
  const tickets = await getTickets()

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900">Contact tickets</h1>
        <p className="mt-1 text-gray-500">
          Text messages from the Contact page. Hover a ticket for about 3 seconds to read it before you open it. Tickets cannot include a file, and opening one does not download or run anything.
        </p>
      </div>

      <TicketsListClient tickets={tickets} />
    </div>
  )
}
