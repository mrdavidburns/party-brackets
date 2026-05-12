import Link from "next/link";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { GameFormat, GameStatus } from "@/app/generated/prisma/enums";
import AutoRefresh from "@/components/AutoRefresh";
import { setGameActive } from "@/app/actions/games";
import { scheduleEvent, type ScheduleMatch } from "@/lib/schedule";

import SignupView from "./SignupView";
import BracketView from "./BracketView";
import CompleteView from "./CompleteView";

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

export default async function GameBracketPage({
  params,
}: {
  params: Promise<{ slug: string; gameSlug: string }>;
}) {
  const { slug, gameSlug } = await params;

  const game = await prisma.game.findFirst({
    where: { slug: gameSlug, event: { slug } },
    include: {
      event: true,
      entrants: {
        include: { members: true },
        orderBy: { createdAt: "asc" },
      },
      matches: {
        include: {
          entrantA: { include: { members: true } },
          entrantB: { include: { members: true } },
          winner: true,
        },
        orderBy: [{ round: "asc" }, { slot: "asc" }],
      },
    },
  });

  if (!game) {
    notFound();
  }

  const otherMembers = await prisma.entrantMember.findMany({
    where: { entrant: { game: { eventId: game.eventId, NOT: { id: game.id } } } },
    select: { name: true },
  });
  const currentNames = new Set(
    game.entrants.flatMap((e) => e.members.map((m) => m.name.trim().toLowerCase())),
  );
  const knownNames = Array.from(
    new Map(
      otherMembers
        .map((m) => m.name.trim())
        .filter((n) => n.length > 0)
        .map((n) => [n.toLowerCase(), n]),
    ).values(),
  )
    .filter((n) => !currentNames.has(n.toLowerCase()))
    .sort((a, b) => a.localeCompare(b));

  // Quick-add pairs sourced from PAIR entrants in other games in this event.
  // Dedupe by order-insensitive member-name pair; exclude pairs already in
  // the current game.
  const currentPairKeys = new Set(
    game.entrants
      .filter((e) => e.members.length === 2)
      .map((e) =>
        e.members
          .map((m) => m.name.trim().toLowerCase())
          .sort()
          .join("||"),
      ),
  );
  const pairEntrants = await prisma.entrant.findMany({
    where: {
      game: {
        eventId: game.eventId,
        NOT: { id: game.id },
        format: GameFormat.PAIR,
      },
    },
    select: {
      members: { select: { name: true }, orderBy: { id: "asc" } },
    },
  });
  const pairMap = new Map<string, { member1: string; member2: string }>();
  for (const e of pairEntrants) {
    if (e.members.length !== 2) continue;
    const a = e.members[0].name.trim();
    const b = e.members[1].name.trim();
    if (!a || !b) continue;
    const key = [a.toLowerCase(), b.toLowerCase()].sort().join("||");
    if (currentPairKeys.has(key)) continue;
    if (!pairMap.has(key)) {
      pairMap.set(key, { member1: a, member2: b });
    }
  }
  const knownPairs = Array.from(pairMap.values()).sort((p, q) =>
    p.member1.localeCompare(q.member1),
  );

  // Schedule across the whole event so this game respects player conflicts
  // with other active games.
  const allGames = await prisma.game.findMany({
    where: { eventId: game.eventId },
    select: {
      id: true,
      slug: true,
      name: true,
      status: true,
      playAreas: true,
      isActive: true,
      createdAt: true,
      matches: {
        select: {
          id: true,
          gameId: true,
          bracketSection: true,
          round: true,
          slot: true,
          winnerEntrantId: true,
          reportedAt: true,
          entrantA: { select: { id: true, displayName: true } },
          entrantB: { select: { id: true, displayName: true } },
        },
      },
    },
  });
  const allMatches: ScheduleMatch[] = allGames.flatMap((g) =>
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
  const schedule = scheduleEvent(
    allGames.map((g) => ({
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
  const mySchedule = schedule[game.id];

  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-10 space-y-8">
      <header className="space-y-2">
        <Link
          href={`/events/${game.event.slug}`}
          className="inline-flex items-center text-sm text-indigo-700 hover:text-indigo-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 rounded dark:text-indigo-300 dark:hover:text-indigo-200"
        >
          ← {game.event.name}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {game.name}
          </h1>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${FORMAT_BADGE[game.format]}`}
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
              Live ({game.playAreas}{" "}
              {game.playAreas === 1 ? "play area" : "play areas"})
            </span>
          )}
          {game.status === GameStatus.BRACKET_GENERATED && (
            <form action={setGameActive} className="ml-auto">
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
                    ? "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    : "rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                }
              >
                {game.isActive ? "Stop playing" : "Start playing"}
              </button>
            </form>
          )}
        </div>
      </header>

      {game.isActive && mySchedule && game.status === GameStatus.BRACKET_GENERATED && (
        <section className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/60 to-violet-50/40 p-5 shadow-sm dark:border-indigo-800 dark:from-indigo-950/40 dark:to-violet-950/30">
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                On the table now
              </p>
              {mySchedule.activeMatches.length === 0 ? (
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {mySchedule.blocked
                    ? "Waiting on other active games to free up players…"
                    : "Round complete — waiting for next round to be ready."}
                </p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {mySchedule.activeMatches.map((m) => (
                    <li key={m.id} className="flex items-center gap-2 text-sm">
                      <span
                        aria-hidden
                        className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"
                      />
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {m.entrantA?.displayName}{" "}
                        <span className="text-slate-400 dark:text-slate-500">
                          vs
                        </span>{" "}
                        {m.entrantB?.displayName}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Up next
              </p>
              {mySchedule.upNextMatches.length === 0 ? (
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Nothing queued.
                </p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {mySchedule.upNextMatches.map((m) => (
                    <li
                      key={m.id}
                      className="text-sm text-slate-700 dark:text-slate-300"
                    >
                      <span className="font-medium">
                        {m.entrantA?.displayName}
                      </span>{" "}
                      <span className="text-slate-400 dark:text-slate-500">
                        vs
                      </span>{" "}
                      <span className="font-medium">
                        {m.entrantB?.displayName}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}

      {game.status === GameStatus.SIGNUPS_OPEN && (
        <SignupView
          game={game}
          knownNames={knownNames}
          knownPairs={knownPairs}
        />
      )}
      {game.status === GameStatus.BRACKET_GENERATED && (
        <BracketView
          game={game}
          showResetWithoutForce={true}
          scheduledActiveMatchIds={
            game.isActive && mySchedule
              ? new Set(mySchedule.activeMatches.map((m) => m.id))
              : null
          }
          scheduledUpNextMatchIds={
            mySchedule
              ? new Set(mySchedule.upNextMatches.map((m) => m.id))
              : new Set()
          }
        />
      )}
      {game.status === GameStatus.COMPLETE && <CompleteView game={game} />}

      <AutoRefresh intervalMs={4000} />
    </main>
  );
}
