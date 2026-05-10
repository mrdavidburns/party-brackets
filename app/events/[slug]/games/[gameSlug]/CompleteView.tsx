import BracketView from "./BracketView";
import { resetBracket } from "@/app/actions/brackets";

interface EntrantLite {
  id: string;
  displayName: string;
  eliminatedAt: Date | null;
}

interface MatchLite {
  id: string;
  round: number;
  slot: number;
  entrantA: EntrantLite | null;
  entrantB: EntrantLite | null;
  winnerEntrantId: string | null;
  winner: EntrantLite | null;
  reportedAt: Date | null;
  winnerNextMatchId: string | null;
}

interface CompleteViewProps {
  game: {
    id: string;
    matches: MatchLite[];
  };
}

/**
 * Complete state of the bracket page.
 *
 * Shows a champion banner naming the winner of the final (the match with no
 * downstream successor). The bracket itself stays visible read-only via
 * BracketView. Reset is gated behind a `<details>` toggle so the destructive
 * action requires an extra deliberate click.
 */
export default function CompleteView({ game }: CompleteViewProps) {
  const finalMatch = game.matches.find((m) => m.winnerNextMatchId === null);
  const champion = finalMatch?.winner ?? null;

  return (
    <div className="space-y-6">
      <div className="rounded-lg border-2 border-green-500 bg-green-50 p-6 text-center">
        <p className="text-sm font-semibold uppercase tracking-wide text-green-700">
          Champion
        </p>
        <p className="mt-2 text-3xl font-bold text-green-900">
          {champion?.displayName ?? "Unknown"}
        </p>
      </div>

      <BracketView game={game} showResetWithoutForce={false} />

      <details className="mt-6 text-sm text-gray-600">
        <summary className="cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 rounded">
          Reset bracket
        </summary>
        <form action={resetBracket} className="mt-2 space-y-1">
          <input type="hidden" name="gameId" value={game.id} />
          <input type="hidden" name="force" value="true" />
          <button
            type="submit"
            className="text-red-600 underline hover:text-red-800 focus:outline-none focus:ring-2 focus:ring-red-500 rounded"
          >
            Confirm reset (deletes all results)
          </button>
        </form>
      </details>
    </div>
  );
}
