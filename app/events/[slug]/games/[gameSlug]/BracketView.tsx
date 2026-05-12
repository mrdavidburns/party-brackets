import { reportMatchResult, undoMatchResult } from "@/app/actions/results";
import { resetBracket } from "@/app/actions/brackets";
import {
  BracketSection,
  BracketType,
} from "@/app/generated/prisma/enums";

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

interface BracketViewProps {
  game: {
    id: string;
    bracketType: BracketType;
    matches: MatchLite[];
    entrants: { id: string }[];
  };
  showResetWithoutForce: boolean;
  scheduledActiveMatchIds: Set<string> | null;
  scheduledUpNextMatchIds: Set<string>;
}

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
  schedulerState,
}: {
  match: MatchLite;
  isUndoable: boolean;
  schedulerState: "active" | "up-next" | "queued" | "ungated";
}) {
  const isReported = !!match.winnerEntrantId;
  const bothKnown = !!match.entrantA && !!match.entrantB;
  const isReady = bothKnown && !isReported;
  const isPlayable =
    isReady && (schedulerState === "ungated" || schedulerState === "active");

  const cardClass = [
    "relative w-full rounded-lg border p-3 shadow-sm transition",
    isReported
      ? "border-emerald-200 bg-white dark:border-emerald-900 dark:bg-slate-900"
      : isPlayable
        ? "border-indigo-300 bg-white shadow-indigo-100 ring-1 ring-indigo-100 dark:border-indigo-700 dark:bg-slate-900 dark:shadow-none dark:ring-indigo-900/50"
        : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900",
  ].join(" ");

  return (
    <div className={cardClass}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          R{match.round} · #{match.slot + 1}
        </span>
        {isPlayable && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse" />
            Live
          </span>
        )}
        {isReady && !isPlayable && schedulerState === "up-next" && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            Up next
          </span>
        )}
        {isReady && !isPlayable && schedulerState === "queued" && (
          <span
            className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500"
            title="Player(s) are busy in another active game"
          >
            Queued
          </span>
        )}
      </div>

      {isPlayable ? (
        <div className="space-y-1.5">
          <PickWinnerButton match={match} side="A" />
          <PickWinnerButton match={match} side="B" />
        </div>
      ) : (
        <div className="space-y-1.5">
          <EntrantSlot match={match} side="A" isReported={isReported} />
          <EntrantSlot match={match} side="B" isReported={isReported} />
        </div>
      )}

      {isReported && match.reportedAt && (
        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <time
            dateTime={match.reportedAt.toISOString()}
            suppressHydrationWarning
          >
            {match.reportedAt.toLocaleTimeString()}
          </time>
          {isUndoable && (
            <form action={undoMatchResult}>
              <input type="hidden" name="matchId" value={match.id} />
              <button
                type="submit"
                className="text-red-600 hover:text-red-800 hover:underline focus:outline-none focus:ring-2 focus:ring-red-500 rounded dark:text-red-400 dark:hover:text-red-300"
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
      <div className="rounded-md border border-dashed border-slate-300 px-3 py-2 text-center text-xs text-slate-400 dark:border-slate-700 dark:text-slate-500">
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
        className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-medium text-slate-900 hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-200"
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
      <div className="rounded-md border border-dashed border-slate-300 px-3 py-2 text-center text-xs text-slate-400 dark:border-slate-700 dark:text-slate-500">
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
        "flex items-center gap-2 rounded-md border px-3 py-2 text-sm",
        isWinner
          ? "border-emerald-300 bg-emerald-50 font-semibold text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
          : "border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200",
        dim ? "opacity-50 line-through" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {isWinner && <span aria-hidden>✓</span>}
      <span className="truncate">{entrant.displayName}</span>
    </div>
  );
}

/**
 * WB-style funnel: round-r matches span 2^r rows so each round-(r+1) match
 * is vertically centered between its two feeder matches.
 */
function WinnersFunnel({
  matches,
  undoable,
  schedulerStateFor,
}: {
  matches: MatchLite[];
  undoable: Record<string, boolean>;
  schedulerStateFor: (
    matchId: string,
  ) => "active" | "up-next" | "queued" | "ungated";
}) {
  // Hide round-1 auto-bye matches.
  const visible = matches.filter((m) => {
    const isAutoBye =
      m.round === 1 &&
      (!m.entrantA || !m.entrantB) &&
      m.winnerEntrantId !== null;
    return !isAutoBye;
  });

  const rounds = new Map<number, MatchLite[]>();
  for (const m of visible) {
    const arr = rounds.get(m.round) ?? [];
    arr.push(m);
    rounds.set(m.round, arr);
  }
  const roundNumbers = Array.from(rounds.keys()).sort((a, b) => a - b);
  const maxRound =
    roundNumbers.length > 0 ? roundNumbers[roundNumbers.length - 1] : 1;
  const bracketSize = 2 ** maxRound;

  const gridStyle = {
    gridTemplateColumns: `repeat(${maxRound}, minmax(14rem, 15rem))`,
    gridTemplateRows: `repeat(${bracketSize}, minmax(2.5rem, auto))`,
  } as const;
  const headerGridStyle = {
    gridTemplateColumns: `repeat(${maxRound}, minmax(14rem, 15rem))`,
  } as const;

  const roundLabel = (round: number) =>
    round === maxRound
      ? "Final"
      : round === maxRound - 1
        ? "Semifinals"
        : round === maxRound - 2
          ? "Quarterfinals"
          : `Round ${round}`;

  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid gap-x-8" style={headerGridStyle}>
        {roundNumbers.map((round) => (
          <h4
            key={round}
            className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-4 dark:text-slate-400"
          >
            {roundLabel(round)}
          </h4>
        ))}
      </div>
      <div className="grid gap-x-8" style={gridStyle}>
        {visible.map((m) => {
          const span = 2 ** m.round;
          const rowStart = m.slot * span + 1;
          return (
            <div
              key={m.id}
              className="flex items-center"
              style={{
                gridColumn: m.round,
                gridRow: `${rowStart} / span ${span}`,
              }}
            >
              <MatchCard
                match={m}
                isUndoable={undoable[m.id] ?? false}
                schedulerState={schedulerStateFor(m.id)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Losers-bracket layout. LB rounds 1..(2k-2). Match span doubles every two
 * rounds: round r spans 2^ceil(r/2) rows. Total rows = 2 * (LB R1 count).
 */
function LosersFunnel({
  matches,
  undoable,
  schedulerStateFor,
}: {
  matches: MatchLite[];
  undoable: Record<string, boolean>;
  schedulerStateFor: (
    matchId: string,
  ) => "active" | "up-next" | "queued" | "ungated";
}) {
  if (matches.length === 0) return null;
  const rounds = new Map<number, MatchLite[]>();
  for (const m of matches) {
    const arr = rounds.get(m.round) ?? [];
    arr.push(m);
    rounds.set(m.round, arr);
  }
  const roundNumbers = Array.from(rounds.keys()).sort((a, b) => a - b);
  const maxRound =
    roundNumbers.length > 0 ? roundNumbers[roundNumbers.length - 1] : 1;
  const lbR1Count = rounds.get(1)?.length ?? 1;
  const totalRows = lbR1Count * 2;

  const gridStyle = {
    gridTemplateColumns: `repeat(${maxRound}, minmax(13rem, 14rem))`,
    gridTemplateRows: `repeat(${totalRows}, minmax(2.5rem, auto))`,
  } as const;
  const headerGridStyle = {
    gridTemplateColumns: `repeat(${maxRound}, minmax(13rem, 14rem))`,
  } as const;

  const roundLabel = (round: number) => {
    if (round === maxRound) return "Losers Final";
    return `LB R${round}`;
  };

  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid gap-x-8" style={headerGridStyle}>
        {roundNumbers.map((round) => (
          <h4
            key={round}
            className="text-xs font-bold uppercase tracking-wider text-rose-600 mb-4 dark:text-rose-400"
          >
            {roundLabel(round)}
          </h4>
        ))}
      </div>
      <div className="grid gap-x-8" style={gridStyle}>
        {matches.map((m) => {
          const span = 2 ** Math.ceil(m.round / 2);
          const rowStart = m.slot * span + 1;
          return (
            <div
              key={m.id}
              className="flex items-center"
              style={{
                gridColumn: m.round,
                gridRow: `${rowStart} / span ${span}`,
              }}
            >
              <MatchCard
                match={m}
                isUndoable={undoable[m.id] ?? false}
                schedulerState={schedulerStateFor(m.id)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function BracketView({
  game,
  showResetWithoutForce,
  scheduledActiveMatchIds,
  scheduledUpNextMatchIds,
}: BracketViewProps) {
  const undoable = buildUndoableMap(game.matches);

  function schedulerStateFor(
    matchId: string,
  ): "active" | "up-next" | "queued" | "ungated" {
    if (scheduledActiveMatchIds === null) return "ungated";
    if (scheduledActiveMatchIds.has(matchId)) return "active";
    if (scheduledUpNextMatchIds.has(matchId)) return "up-next";
    return "queued";
  }

  const wbMatches = game.matches.filter(
    (m) => m.bracketSection === BracketSection.WINNERS,
  );
  const lbMatches = game.matches.filter(
    (m) => m.bracketSection === BracketSection.LOSERS,
  );
  const gfMatch = game.matches.find(
    (m) => m.bracketSection === BracketSection.GRAND_FINAL,
  );
  const entrantCount = game.entrants.length;
  const isPow2 = entrantCount >= 4 && (entrantCount & (entrantCount - 1)) === 0;
  const wantedFullLB =
    game.bracketType === BracketType.DOUBLE && !isPow2 && lbMatches.length <= 1;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-6 dark:border-slate-800 dark:bg-slate-900">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-400">
          Winners bracket
        </p>
        <WinnersFunnel
          matches={wbMatches}
          undoable={undoable}
          schedulerStateFor={schedulerStateFor}
        />
      </div>

      {wantedFullLB && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-5 text-sm dark:border-rose-900/60 dark:bg-rose-950/20">
          <p className="mb-1 text-xs font-bold uppercase tracking-[0.2em] text-rose-700 dark:text-rose-300">
            Losers bracket not built
          </p>
          <p className="text-slate-700 dark:text-slate-300">
            Full double-elimination losers bracket auto-builds only for{" "}
            <strong>4, 8, 16, or 32</strong> entrants. This game has{" "}
            <strong>{entrantCount}</strong>. Reset the bracket and add or remove
            entrants to hit one of those counts, or keep the single-elim run
            with a 3rd-place playoff shown below.
          </p>
        </div>
      )}

      {lbMatches.length > 0 && (
        <div className="rounded-2xl border border-rose-200 bg-white shadow-sm p-6 dark:border-rose-900/60 dark:bg-slate-900">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-rose-600 dark:text-rose-400">
            {lbMatches.length === 1
              ? "3rd-place playoff"
              : "Losers bracket · 2nd & 3rd place"}
          </p>
          {lbMatches.length === 1 ? (
            <div className="max-w-sm">
              <MatchCard
                match={lbMatches[0]}
                isUndoable={undoable[lbMatches[0].id] ?? false}
                schedulerState={schedulerStateFor(lbMatches[0].id)}
              />
            </div>
          ) : (
            <LosersFunnel
              matches={lbMatches}
              undoable={undoable}
              schedulerStateFor={schedulerStateFor}
            />
          )}
        </div>
      )}

      {gfMatch && (
        <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-amber-100/60 p-6 shadow-sm dark:border-amber-800 dark:from-amber-950/40 dark:to-amber-900/30">
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-amber-700 dark:text-amber-300">
            Grand Final
          </p>
          <div className="max-w-sm">
            <MatchCard
              match={gfMatch}
              isUndoable={undoable[gfMatch.id] ?? false}
              schedulerState={schedulerStateFor(gfMatch.id)}
            />
          </div>
        </div>
      )}

      {showResetWithoutForce && (
        <details className="text-sm text-slate-500 dark:text-slate-400">
          <summary className="cursor-pointer hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-400 rounded inline-block dark:hover:text-slate-200">
            Reset bracket
          </summary>
          <form action={resetBracket} className="mt-2">
            <input type="hidden" name="gameId" value={game.id} />
            <button
              type="submit"
              className="text-sm font-medium text-red-700 hover:text-red-900 focus:outline-none focus:ring-2 focus:ring-red-500 rounded dark:text-red-400 dark:hover:text-red-300"
            >
              Confirm reset (clears matches, keeps entrants)
            </button>
          </form>
        </details>
      )}
    </div>
  );
}
