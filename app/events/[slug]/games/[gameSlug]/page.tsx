import Link from "next/link";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { GameFormat, GameStatus } from "@/app/generated/prisma/enums";
import AutoRefresh from "@/components/AutoRefresh";

import SignupView from "./SignupView";
import BracketView from "./BracketView";
import CompleteView from "./CompleteView";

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

/**
 * Per-game bracket page. Three states keyed off `Game.status`:
 *   SIGNUPS_OPEN      → SignupView (form + roster + generate button)
 *   BRACKET_GENERATED → BracketView (rounds × matches with click-to-pick)
 *   COMPLETE          → CompleteView (champion banner + read-only bracket)
 *
 * The page is a Server Component; only `<AutoRefresh>` is client-side and is
 * mounted in every state so a non-active viewer's tab still refreshes when a
 * host opens signups.
 */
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

  return (
    <main className="mx-auto w-full max-w-5xl p-6 space-y-6">
      <header className="space-y-1">
        <Link
          href={`/events/${game.event.slug}`}
          className="text-sm text-blue-700 underline focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
        >
          ← {game.event.name}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-3xl font-bold">{game.name}</h1>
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
      </header>

      {game.status === GameStatus.SIGNUPS_OPEN && <SignupView game={game} />}
      {game.status === GameStatus.BRACKET_GENERATED && (
        <BracketView game={game} showResetWithoutForce={true} />
      )}
      {game.status === GameStatus.COMPLETE && <CompleteView game={game} />}

      <AutoRefresh intervalMs={4000} />
    </main>
  );
}
