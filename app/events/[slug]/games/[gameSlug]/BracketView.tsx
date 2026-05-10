import { reportMatchResult, undoMatchResult } from "@/app/actions/results";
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

interface BracketViewProps {
  game: {
    id: string;
    matches: MatchLite[];
  };
  showResetWithoutForce: boolean;
}

/**
 * Server-side decision: can a reported match be undone right now?
 *
 * Either it's the final (no downstream successor) OR the downstream match
 * has not had a winner reported yet. Computing this server-side keeps the
 * UI a thin render of pre-baked booleans.
 */
function buildUndoableMap(matches: MatchLite[]): Record<string, boolean> {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const undoable: Record<string, boolean> = {};
  for (const match of matches) {
    if (!match.winnerEntrantId) {
      undoable[match.id] = false;
      continue;
    }
    if (!match.winnerNextMatchId) {
      undoable[match.id] = true;
      continue;
    }
    const next = byId.get(match.winnerNextMatchId);
    undoable[match.id] = !!next && next.winnerEntrantId === null;
  }
  return undoable;
}

function MatchCard({
  match,
  isUndoable,
}: {
  match: MatchLite;
  isUndoable: boolean;
}) {
  const isReported = !!match.winnerEntrantId;
  const bothKnown = !!match.entrantA && !!match.entrantB;
  const isPlayable = bothKnown && !isReported;

  return (
    <div className="rounded border border-gray-200 bg-white p-3 w-56 shrink-0">
      <div className="text-xs uppercase tracking-wide text-gray-400 mb-2">
        R{match.round} · #{match.slot + 1}
      </div>

      {isPlayable ? (
        <div className="space-y-2">
          <PickWinnerButton match={match} side="A" />
          <div className="text-center text-xs text-gray-400">vs</div>
          <PickWinnerButton match={match} side="B" />
        </div>
      ) : (
        <div className="space-y-2">
          <EntrantSlot match={match} side="A" isReported={isReported} />
          <div className="text-center text-xs text-gray-400">vs</div>
          <EntrantSlot match={match} side="B" isReported={isReported} />
        </div>
      )}

      {isReported && match.reportedAt && (
        <div className="mt-3 flex items-center justify-between gap-2 text-xs text-gray-500">
          <span>Reported {match.reportedAt.toLocaleTimeString()}</span>
          {isUndoable && (
            <form action={undoMatchResult}>
              <input type="hidden" name="matchId" value={match.id} />
              <button
                type="submit"
                className="text-red-600 underline hover:text-red-800 focus:outline-none focus:ring-2 focus:ring-red-500 rounded"
              >
                Undo
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function PickWinnerButton({
  match,
  side,
}: {
  match: MatchLite;
  side: "A" | "B";
}) {
  const entrant = side === "A" ? match.entrantA : match.entrantB;
  if (!entrant) {
    return (
      <div className="rounded border border-dashed border-gray-300 px-3 py-2 text-center text-sm text-gray-400">
        — waiting —
      </div>
    );
  }
  return (
    <form action={reportMatchResult}>
      <input type="hidden" name="matchId" value={match.id} />
      <input type="hidden" name="winnerEntrantId" value={entrant.id} />
      <button
        type="submit"
        className="w-full rounded border border-gray-300 px-3 py-2 text-left text-sm font-medium hover:border-blue-500 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        {entrant.displayName}
      </button>
    </form>
  );
}

function EntrantSlot({
  match,
  side,
  isReported,
}: {
  match: MatchLite;
  side: "A" | "B";
  isReported: boolean;
}) {
  const entrant = side === "A" ? match.entrantA : match.entrantB;
  if (!entrant) {
    return (
      <div className="rounded border border-dashed border-gray-300 px-3 py-2 text-center text-sm text-gray-400">
        — waiting —
      </div>
    );
  }
  const isWinner = isReported && match.winnerEntrantId === entrant.id;
  const isLoser = isReported && !isWinner;
  const isEliminated = !!entrant.eliminatedAt;
  const dim = isLoser || (!isReported && isEliminated);

  return (
    <div
      className={[
        "rounded border px-3 py-2 text-sm",
        isWinner
          ? "border-green-500 bg-green-50 font-semibold text-green-800"
          : "border-gray-200",
        dim ? "opacity-50 line-through" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {entrant.displayName}
    </div>
  );
}

/**
 * Bracket-generated state of the bracket page.
 *
 * Renders rounds as horizontal columns (overflow-x scroll on narrow screens)
 * with stacked match cards per round. Playable matches expose two clickable
 * winner buttons; reported matches highlight the winner and dim the loser.
 *
 * `showResetWithoutForce` distinguishes "reset while still in progress"
 * (no force needed) from the COMPLETE state (handled in CompleteView with a
 * `<details>` confirmation).
 */
export default function BracketView({
  game,
  showResetWithoutForce,
}: BracketViewProps) {
  const undoable = buildUndoableMap(game.matches);

  // Group matches by round.
  const rounds = new Map<number, MatchLite[]>();
  for (const match of game.matches) {
    const arr = rounds.get(match.round) ?? [];
    arr.push(match);
    rounds.set(match.round, arr);
  }
  const roundNumbers = Array.from(rounds.keys()).sort((a, b) => a - b);

  return (
    <div className="space-y-6">
      <div className="flex gap-4 overflow-x-auto pb-4">
        {roundNumbers.map((round) => {
          const matches = rounds.get(round) ?? [];
          return (
            <div key={round} className="flex flex-col gap-3 shrink-0">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-600">
                Round {round}
              </h3>
              {matches.map((match) => (
                <MatchCard
                  key={match.id}
                  match={match}
                  isUndoable={undoable[match.id] ?? false}
                />
              ))}
            </div>
          );
        })}
      </div>

      {showResetWithoutForce && (
        <form action={resetBracket}>
          <input type="hidden" name="gameId" value={game.id} />
          <button
            type="submit"
            className="text-sm text-red-600 underline hover:text-red-800 focus:outline-none focus:ring-2 focus:ring-red-500 rounded"
          >
            Reset bracket
          </button>
        </form>
      )}
    </div>
  );
}
