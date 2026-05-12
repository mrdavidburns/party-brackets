import BracketView from "./BracketView";
import { resetBracket } from "@/app/actions/brackets";
import { BracketSection, BracketType } from "@/app/generated/prisma/enums";

interface EntrantLite {
  id: string;
  displayName: string;
  eliminatedAt: Date | null;
}

interface MatchLite {
  id: string;
  round: number;
  slot: number;
  bracketSection: BracketSection;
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
    bracketType: BracketType;
    matches: MatchLite[];
    entrants: { id: string }[];
  };
}

/**
 * Pick first/second/third placements from a completed game.
 *
 * Layout depends on whether a loser bracket exists:
 *  - LB + grand final (DOUBLE): 1st = GF winner, 2nd = GF loser, 3rd = LB final loser.
 *  - LB without grand final (SINGLE with consolation): 1st = WB final winner, 2nd = LB final winner, 3rd = LB final loser.
 *  - No LB (SINGLE plain): 1st = WB final winner, 2nd = WB final loser, no 3rd.
 */
function computePlacements(
  matches: MatchLite[],
): { first: EntrantLite | null; second: EntrantLite | null; third: EntrantLite | null } {
  const wbFinal =
    matches.find(
      (m) =>
        m.bracketSection === BracketSection.WINNERS &&
        m.winnerNextMatchId === null,
    ) ?? null;
  const lbMatches = matches.filter(
    (m) => m.bracketSection === BracketSection.LOSERS,
  );
  // LB final: in SINGLE-with-consolation it has winnerNextMatchId === null;
  // in DOUBLE it feeds the grand final (winnerNextMatchId set). Pick the
  // highest-round LB match either way.
  const lbFinal =
    lbMatches.reduce<MatchLite | null>(
      (best, m) => (best === null || m.round > best.round ? m : best),
      null,
    ) ?? null;
  const gf =
    matches.find((m) => m.bracketSection === BracketSection.GRAND_FINAL) ?? null;
  const hasFullLoserBracket = lbMatches.length > 1;
  const isThirdPlaceOnly = lbMatches.length === 1 && !gf;

  const otherOf = (match: MatchLite | null): EntrantLite | null => {
    if (!match || !match.winnerEntrantId) return null;
    if (match.winnerEntrantId === match.entrantA?.id) return match.entrantB;
    if (match.winnerEntrantId === match.entrantB?.id) return match.entrantA;
    return null;
  };

  if (gf) {
    // Double-elim: 1st = GF winner, 2nd = GF loser, 3rd = LB final loser.
    return {
      first: gf.winner ?? null,
      second: otherOf(gf),
      third: otherOf(lbFinal),
    };
  }
  if (hasFullLoserBracket) {
    // Full consolation LB: 1st = WB final winner, 2nd = LB final winner,
    // 3rd = LB final loser.
    return {
      first: wbFinal?.winner ?? null,
      second: lbFinal?.winner ?? null,
      third: otherOf(lbFinal),
    };
  }
  if (isThirdPlaceOnly) {
    // Minimal 3rd-place playoff: 1st = WB final winner, 2nd = WB final loser
    // (lost the championship), 3rd = 3rd-place match winner.
    return {
      first: wbFinal?.winner ?? null,
      second: otherOf(wbFinal),
      third: lbFinal?.winner ?? null,
    };
  }
  return {
    first: wbFinal?.winner ?? null,
    second: otherOf(wbFinal),
    third: null,
  };
}

export default function CompleteView({ game }: CompleteViewProps) {
  const { first, second, third } = computePlacements(game.matches);

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-yellow-50 to-amber-100 p-8 text-center shadow-md dark:border-amber-700/60 dark:from-amber-950/60 dark:via-yellow-950/40 dark:to-amber-900/40">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(251,191,36,0.25),transparent_60%)] pointer-events-none dark:bg-[radial-gradient(circle_at_top,rgba(251,191,36,0.18),transparent_60%)]" />
        <div className="relative space-y-3">
          <div className="text-6xl" aria-hidden>
            🏆
          </div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-700 dark:text-amber-300">
            Champion
          </p>
          <p className="text-4xl font-bold text-amber-900 dark:text-amber-100">
            {first?.displayName ?? "Unknown"}
          </p>
          {(second || third) && (
            <div className="mt-4 flex justify-center gap-6 text-sm">
              {second && (
                <div className="space-y-0.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    2nd
                  </p>
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    🥈 {second.displayName}
                  </p>
                </div>
              )}
              {third && (
                <div className="space-y-0.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    3rd
                  </p>
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    🥉 {third.displayName}
                  </p>
                </div>
              )}
            </div>
          )}
          {game.bracketType === BracketType.DOUBLE && (
            <p className="mt-3 text-[10px] uppercase tracking-wider text-amber-700/70 dark:text-amber-300/70">
              Double elimination
            </p>
          )}
        </div>
      </div>

      <BracketView
        game={game}
        showResetWithoutForce={false}
        scheduledActiveMatchIds={null}
        scheduledUpNextMatchIds={new Set()}
      />

      <details className="text-sm text-slate-500 dark:text-slate-400">
        <summary className="cursor-pointer hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-400 rounded inline-block dark:hover:text-slate-200">
          Reset bracket
        </summary>
        <form action={resetBracket} className="mt-2 space-y-1">
          <input type="hidden" name="gameId" value={game.id} />
          <input type="hidden" name="force" value="true" />
          <button
            type="submit"
            className="text-sm font-medium text-red-700 hover:text-red-900 focus:outline-none focus:ring-2 focus:ring-red-500 rounded dark:text-red-400 dark:hover:text-red-300"
          >
            Confirm reset (deletes all results)
          </button>
        </form>
      </details>
    </div>
  );
}
