import Link from "next/link";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { addGame } from "@/app/actions/games";
import { GameFormat, GameStatus } from "@/app/generated/prisma/enums";

const STATUS_PILL: Record<GameStatus, string> = {
  SIGNUPS_OPEN: "bg-gray-100 text-gray-800 border-gray-300",
  BRACKET_GENERATED: "bg-blue-100 text-blue-800 border-blue-300",
  COMPLETE: "bg-green-100 text-green-800 border-green-300",
};

const STATUS_LABEL: Record<GameStatus, string> = {
  SIGNUPS_OPEN: "Signups open",
  BRACKET_GENERATED: "Bracket generated",
  COMPLETE: "Complete",
};

const FORMAT_BADGE: Record<GameFormat, string> = {
  SOLO: "bg-purple-100 text-purple-800 border-purple-300",
  PAIR: "bg-amber-100 text-amber-800 border-amber-300",
};

export default async function EventDashboardPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const event = await prisma.event.findUnique({
    where: { slug },
    include: {
      games: { orderBy: { createdAt: "asc" } },
    },
  });

  if (!event) {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-2xl p-6 space-y-8">
      <header className="space-y-1">
        <Link
          href="/"
          className="text-sm text-blue-700 underline focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
        >
          ← All events
        </Link>
        <h1 className="text-3xl font-bold">{event.name}</h1>
      </header>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Add game</h2>
        <form
          action={addGame}
          className="grid gap-2 sm:grid-cols-[1fr_auto_auto]"
        >
          <input type="hidden" name="eventId" value={event.id} />
          <div className="flex flex-col">
            <label htmlFor="game-name" className="sr-only">
              Game name
            </label>
            <input
              id="game-name"
              name="name"
              required
              maxLength={120}
              placeholder="Darts"
              className="rounded border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
          <div className="flex flex-col">
            <label htmlFor="game-format" className="sr-only">
              Format
            </label>
            <select
              id="game-format"
              name="format"
              defaultValue={GameFormat.SOLO}
              className="rounded border border-gray-300 px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            >
              <option value={GameFormat.SOLO}>Solo</option>
              <option value={GameFormat.PAIR}>Pair</option>
            </select>
          </div>
          <button
            type="submit"
            className="rounded bg-black px-4 py-2 text-white hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
          >
            Add
          </button>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Games</h2>
        {event.games.length === 0 ? (
          <p className="text-gray-500">No games yet — add one above.</p>
        ) : (
          <ul className="space-y-2">
            {event.games.map((game) => (
              <li
                key={game.id}
                className="rounded border border-gray-200 bg-white p-4 hover:border-gray-400"
              >
                <Link
                  href={`/events/${event.slug}/games/${game.slug}`}
                  className="block focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-medium text-blue-700 underline">
                      {game.name}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs font-medium ${FORMAT_BADGE[game.format]}`}
                    >
                      {game.format}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_PILL[game.status]}`}
                    >
                      {STATUS_LABEL[game.status]}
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
