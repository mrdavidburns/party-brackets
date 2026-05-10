import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { createEvent } from "@/app/actions/events";

export default async function Home() {
  const events = await prisma.event.findMany({
    orderBy: { createdAt: "desc" },
  });

  return (
    <main className="mx-auto w-full max-w-2xl p-6 space-y-8">
      <h1 className="text-3xl font-bold">Party Brackets</h1>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Create event</h2>
        <form action={createEvent} className="flex gap-2">
          <label htmlFor="event-name" className="sr-only">
            Event name
          </label>
          <input
            id="event-name"
            name="name"
            required
            maxLength={120}
            placeholder="Game Night"
            className="flex-1 rounded border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
          <button
            type="submit"
            className="rounded bg-black px-4 py-2 text-white hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
          >
            Create
          </button>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Events</h2>
        {events.length === 0 ? (
          <p className="text-gray-500">No events yet — create one above.</p>
        ) : (
          <ul className="space-y-2">
            {events.map((event) => (
              <li
                key={event.id}
                className="rounded border border-gray-200 bg-white p-4 hover:border-gray-400"
              >
                <Link
                  href={`/events/${event.slug}`}
                  className="block text-lg font-medium text-blue-700 underline focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
                >
                  {event.name}
                </Link>
                <p className="text-sm text-gray-500">
                  Created {event.createdAt.toLocaleString()}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
