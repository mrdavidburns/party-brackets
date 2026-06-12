import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { createEvent } from "@/app/actions/events";

// The event list must reflect the live database on every request; without
// this the page is prerendered at build time (when no database exists).
export const dynamic = "force-dynamic";

export default async function Home() {
  const events = await prisma.event.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { games: true } } },
  });

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10 space-y-10">
      <section className="space-y-3">
        <h1 className="text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Run a party bracket in seconds.
        </h1>
        <p className="text-lg text-slate-600 dark:text-slate-400">
          Create an event, add games, let everyone sign up, then crown a
          champion. No accounts, no setup.
        </p>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm p-6 space-y-4 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-semibold dark:text-slate-100">Create event</h2>
        <form action={createEvent} className="flex flex-col gap-3 sm:flex-row">
          <label htmlFor="event-name" className="sr-only">
            Event name
          </label>
          <input
            id="event-name"
            name="name"
            required
            maxLength={120}
            placeholder="e.g. Beer Olympics 2026"
            className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <button
            type="submit"
            className="rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 px-5 py-2.5 font-medium text-white shadow-sm hover:from-indigo-500 hover:to-violet-500 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition"
          >
            Create event
          </button>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-700 dark:text-slate-300">
          Your events
        </h2>
        {events.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white/50 p-8 text-center dark:border-slate-800 dark:bg-slate-900/40">
            <p className="text-slate-500 dark:text-slate-400">
              No events yet — create one above to get started.
            </p>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {events.map((event) => (
              <li key={event.id}>
                <Link
                  href={`/events/${event.slug}`}
                  className="group block rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-lg font-semibold text-slate-900 group-hover:text-indigo-700 dark:text-slate-100 dark:group-hover:text-indigo-300">
                        {event.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        <time
                          dateTime={event.createdAt.toISOString()}
                          suppressHydrationWarning
                        >
                          {event.createdAt.toLocaleDateString()}
                        </time>
                      </p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {event._count.games}{" "}
                      {event._count.games === 1 ? "game" : "games"}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
