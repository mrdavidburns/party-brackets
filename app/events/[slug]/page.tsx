import Link from "next/link";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { deleteEvent, editEvent } from "@/app/actions/events";
import {
  deleteGame,
  editGame,
  setGameActive,
} from "@/app/actions/games";
import {
  BracketType,
  GameFormat,
  GameStatus,
} from "@/app/generated/prisma/enums";
import { scheduleEvent, type ScheduleMatch } from "@/lib/schedule";
import AddGameDialog from "./AddGameDialog";

const STATUS_PILL: Record<GameStatus, string> = {
  SIGNUPS_OPEN:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  BRACKET_GENERATED:
    "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800",
  COMPLETE:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
};

const STATUS_DOT: Record<GameStatus, string> = {
  SIGNUPS_OPEN: "bg-slate-400 dark:bg-slate-500",
  BRACKET_GENERATED: "bg-indigo-500",
  COMPLETE: "bg-emerald-500",
};

const STATUS_LABEL: Record<GameStatus, string> = {
  SIGNUPS_OPEN: "Signups open",
  BRACKET_GENERATED: "In progress",
  COMPLETE: "Complete",
};

const FORMAT_BADGE: Record<GameFormat, string> = {
  SOLO:
    "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800",
  PAIR:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
};

function MatchPair({ match }: { match: ScheduleMatch }) {
  return (
    <span className="font-medium text-slate-900 dark:text-slate-100">
      {match.entrantA?.displayName ?? "—"}{" "}
      <span className="text-slate-400 dark:text-slate-500">vs</span>{" "}
      {match.entrantB?.displayName ?? "—"}
    </span>
  );
}

type PlacementMatch = {
  bracketSection: "WINNERS" | "LOSERS" | "GRAND_FINAL";
  round: number;
  winnerEntrantId: string | null;
  winnerNextMatchId: string | null;
  entrantA: { id: string; displayName: string } | null;
  entrantB: { id: string; displayName: string } | null;
};

function computePlacements(matches: PlacementMatch[]): {
  first: string | null;
  second: string | null;
  third: string | null;
} {
  const winnerOf = (m: PlacementMatch | null): string | null => {
    if (!m || !m.winnerEntrantId) return null;
    if (m.winnerEntrantId === m.entrantA?.id) return m.entrantA.displayName;
    if (m.winnerEntrantId === m.entrantB?.id) return m.entrantB.displayName;
    return null;
  };
  const loserOf = (m: PlacementMatch | null): string | null => {
    if (!m || !m.winnerEntrantId) return null;
    if (m.winnerEntrantId === m.entrantA?.id)
      return m.entrantB?.displayName ?? null;
    if (m.winnerEntrantId === m.entrantB?.id)
      return m.entrantA?.displayName ?? null;
    return null;
  };

  const wbFinal =
    matches.find(
      (m) => m.bracketSection === "WINNERS" && m.winnerNextMatchId === null,
    ) ?? null;
  const lbMatches = matches.filter((m) => m.bracketSection === "LOSERS");
  const lbFinal =
    lbMatches.reduce<PlacementMatch | null>(
      (best, m) => (best === null || m.round > best.round ? m : best),
      null,
    ) ?? null;
  const gf = matches.find((m) => m.bracketSection === "GRAND_FINAL") ?? null;
  const hasFullLB = lbMatches.length > 1;
  const isThirdPlaceOnly = lbMatches.length === 1 && !gf;

  if (gf) {
    return { first: winnerOf(gf), second: loserOf(gf), third: loserOf(lbFinal) };
  }
  if (hasFullLB) {
    return {
      first: winnerOf(wbFinal),
      second: winnerOf(lbFinal),
      third: loserOf(lbFinal),
    };
  }
  if (isThirdPlaceOnly) {
    return {
      first: winnerOf(wbFinal),
      second: loserOf(wbFinal),
      third: winnerOf(lbFinal),
    };
  }
  return {
    first: winnerOf(wbFinal),
    second: loserOf(wbFinal),
    third: null,
  };
}

export default async function EventDashboardPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const event = await prisma.event.findUnique({
    where: { slug },
    include: {
      games: {
        orderBy: { createdAt: "asc" },
        include: {
          _count: { select: { entrants: true } },
          matches: {
            select: {
              id: true,
              gameId: true,
              bracketSection: true,
              round: true,
              slot: true,
              winnerEntrantId: true,
              winnerNextMatchId: true,
              reportedAt: true,
              entrantA: { select: { id: true, displayName: true } },
              entrantB: { select: { id: true, displayName: true } },
            },
          },
        },
      },
    },
  });

  if (!event) {
    notFound();
  }

  const allMatches: ScheduleMatch[] = event.games.flatMap((g) =>
    g.matches.map((m) => ({
      id: m.id,
      gameId: m.gameId,
      bracketSection: m.bracketSection,
      round: m.round,
      slot: m.slot,
      entrantA: m.entrantA
        ? { id: m.entrantA.id, displayName: m.entrantA.displayName }
        : null,
      entrantB: m.entrantB
        ? { id: m.entrantB.id, displayName: m.entrantB.displayName }
        : null,
      winnerEntrantId: m.winnerEntrantId,
      reportedAt: m.reportedAt,
    })),
  );

  const eventSchedule = scheduleEvent(
    event.games.map((g) => ({
      id: g.id,
      slug: g.slug,
      name: g.name,
      status: g.status,
      playAreas: g.playAreas,
      isActive: g.isActive,
      createdAt: g.createdAt,
    })),
    allMatches,
  );

  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-10 space-y-8">
      <header className="space-y-2">
        <Link
          href="/"
          className="inline-flex items-center text-sm text-indigo-700 hover:text-indigo-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 rounded dark:text-indigo-300 dark:hover:text-indigo-200"
        >
          ← All events
        </Link>
        <h1 className="text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          {event.name}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {event.games.length} {event.games.length === 1 ? "game" : "games"} ·
          Created{" "}
          <time
            dateTime={event.createdAt.toISOString()}
            suppressHydrationWarning
          >
            {event.createdAt.toLocaleDateString()}
          </time>
        </p>
        <details className="pt-1 text-sm text-slate-700 dark:text-slate-300">
          <summary className="cursor-pointer select-none text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200">
            Edit event
          </summary>
          <div className="mt-3 space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <form action={editEvent} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="eventId" value={event.id} />
              <input
                name="name"
                defaultValue={event.name}
                required
                maxLength={120}
                aria-label="Event name"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-slate-500 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                Save
              </button>
            </form>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Renaming updates the URL slug. Deleting removes all games,
              entrants, and matches.
            </p>
            <form action={deleteEvent}>
              <input type="hidden" name="eventId" value={event.id} />
              <button
                type="submit"
                className="text-left text-sm font-medium text-red-700 hover:text-red-900 focus:outline-none focus:ring-2 focus:ring-red-500 rounded dark:text-red-400 dark:hover:text-red-300"
              >
                Delete event
              </button>
            </form>
          </div>
        </details>
      </header>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-700 dark:text-slate-300">
            Games
          </h2>
          <AddGameDialog eventId={event.id} />
        </div>
        {event.games.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white/50 p-8 text-center text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
            No games yet — add one above.
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {event.games.map((game) => {
              const formatLocked =
                game.status !== GameStatus.SIGNUPS_OPEN ||
                game._count.entrants > 0;
              const canActivate = game.status === GameStatus.BRACKET_GENERATED;
              const s = eventSchedule[game.id];
              const showSchedule =
                game.isActive &&
                game.status === GameStatus.BRACKET_GENERATED &&
                !!s;
              const placements =
                game.status === GameStatus.COMPLETE
                  ? computePlacements(game.matches)
                  : null;
              return (
                <li
                  key={game.id}
                  className={
                    game.isActive
                      ? "rounded-xl border border-indigo-300 bg-gradient-to-br from-indigo-50/50 to-violet-50/40 shadow-sm transition hover:shadow-md dark:border-indigo-700 dark:from-indigo-950/40 dark:to-violet-950/30"
                      : "rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-indigo-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500"
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 p-5 min-w-0">
                    <Link
                      href={`/events/${event.slug}/games/${game.slug}`}
                      className="flex min-w-0 flex-wrap items-center gap-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 rounded"
                    >
                      <span className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                        {game.name}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-medium ${FORMAT_BADGE[game.format]}`}
                      >
                        {game.format}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_PILL[game.status]}`}
                      >
                        <span
                          className={`inline-block h-1.5 w-1.5 rounded-full ${STATUS_DOT[game.status]}`}
                        />
                        {STATUS_LABEL[game.status]}
                      </span>
                      {game.isActive && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                          <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          Live
                        </span>
                      )}
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {game._count.entrants}{" "}
                        {game._count.entrants === 1 ? "entrant" : "entrants"}
                      </span>
                    </Link>

                    {canActivate && (
                      <form action={setGameActive}>
                        <input type="hidden" name="gameId" value={game.id} />
                        <input
                          type="hidden"
                          name="isActive"
                          value={(!game.isActive).toString()}
                        />
                        <button
                          type="submit"
                          className={
                            game.isActive
                              ? "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                              : "rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          }
                        >
                          {game.isActive ? "Stop" : "Start playing"}
                        </button>
                      </form>
                    )}
                  </div>

                  {placements && (
                    <div className="border-t border-amber-200 bg-gradient-to-br from-amber-50/70 to-yellow-50/40 px-5 py-3 text-sm dark:border-amber-800/60 dark:from-amber-950/30 dark:to-amber-900/20">
                      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                        Final standings
                      </p>
                      <ul className="space-y-0.5">
                        {placements.first && (
                          <li className="flex items-baseline gap-1.5">
                            <span aria-hidden>🥇</span>
                            <span className="font-semibold text-amber-900 dark:text-amber-100">
                              {placements.first}
                            </span>
                          </li>
                        )}
                        {placements.second && (
                          <li className="flex items-baseline gap-1.5">
                            <span aria-hidden>🥈</span>
                            <span className="text-slate-800 dark:text-slate-200">
                              {placements.second}
                            </span>
                          </li>
                        )}
                        {placements.third && (
                          <li className="flex items-baseline gap-1.5">
                            <span aria-hidden>🥉</span>
                            <span className="text-slate-800 dark:text-slate-200">
                              {placements.third}
                            </span>
                          </li>
                        )}
                      </ul>
                    </div>
                  )}

                  {showSchedule && (
                    <div className="border-t border-indigo-100 px-5 py-3 text-sm dark:border-indigo-900/60">
                      <div className="mb-1 flex items-baseline justify-between">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                          On the table
                        </p>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          {s.currentRound !== null
                            ? `R${s.currentRound}`
                            : "Done"}
                          {" · "}
                          {game.playAreas} area
                          {game.playAreas === 1 ? "" : "s"}
                        </span>
                      </div>
                      {s.activeMatches.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {s.blocked
                            ? "Waiting on other games to free up players…"
                            : "Round complete — next round filling."}
                        </p>
                      ) : (
                        <ul className="space-y-0.5">
                          {s.activeMatches.map((m) => (
                            <li key={m.id} className="flex items-center gap-2">
                              <span
                                aria-hidden
                                className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"
                              />
                              <MatchPair match={m} />
                            </li>
                          ))}
                        </ul>
                      )}

                      {s.upNextMatches.length > 0 && (
                        <div className="mt-2">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Up next
                          </p>
                          <ul className="space-y-0.5">
                            {s.upNextMatches.map((m) => (
                              <li
                                key={m.id}
                                className="text-slate-700 dark:text-slate-300"
                              >
                                <MatchPair match={m} />
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  <details className="border-t border-slate-100 text-sm text-slate-700 dark:border-slate-800 dark:text-slate-300">
                    <summary className="cursor-pointer select-none px-5 py-2.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200">
                      Edit / Delete
                    </summary>
                    <div className="space-y-4 border-t border-slate-100 bg-slate-50/60 p-5 dark:border-slate-800 dark:bg-slate-950/40">
                      <form action={editGame} className="space-y-2">
                        <input type="hidden" name="gameId" value={game.id} />
                        <input
                          name="name"
                          defaultValue={game.name}
                          required
                          maxLength={120}
                          aria-label="Game name"
                          className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            name="format"
                            defaultValue={game.format}
                            aria-label="Format"
                            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value={GameFormat.SOLO}>Solo</option>
                            <option value={GameFormat.PAIR}>Pair</option>
                          </select>
                          <select
                            name="bracketType"
                            defaultValue={game.bracketType}
                            aria-label="Bracket type"
                            className="min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value={BracketType.SINGLE}>
                              Single elim
                            </option>
                            <option value={BracketType.DOUBLE}>
                              Double elim
                            </option>
                          </select>
                          <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span>Areas</span>
                            <input
                              type="number"
                              name="playAreas"
                              defaultValue={game.playAreas}
                              min={1}
                              max={8}
                              aria-label="Play areas"
                              className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </label>
                          <button
                            type="submit"
                            className="ml-auto rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-slate-500 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                          >
                            Save
                          </button>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Loser bracket auto-builds for 4, 8, 16, or 32
                          entrants. Other counts run plain single-elim.
                        </p>
                      </form>
                      {formatLocked ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Format change locked: remove all entrants and reset
                          the bracket first. Renames and play-area changes are
                          still allowed.
                        </p>
                      ) : null}

                      <form action={deleteGame}>
                        <input type="hidden" name="gameId" value={game.id} />
                        <button
                          type="submit"
                          className="text-left text-sm font-medium text-red-700 hover:text-red-900 focus:outline-none focus:ring-2 focus:ring-red-500 rounded dark:text-red-400 dark:hover:text-red-300"
                        >
                          Delete game
                        </button>
                      </form>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
