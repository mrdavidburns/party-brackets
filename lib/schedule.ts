/**
 * Pure scheduler for "what's playing now / up next" across an event.
 *
 * Rules:
 *  - Each game has `playAreas` (1–2 typically) physical stations.
 *  - Only games marked `isActive` participate in scheduling.
 *  - A match is "ready" if both entrants are known and no winner is reported.
 *    Auto-bye round-1 matches are pre-resolved at generation so they are
 *    never ready.
 *  - Rounds gate progression PER SECTION: a section's next round can't start
 *    until that section's current round is fully reported. WB and LB
 *    progress in parallel — finishing all of WB R1 unblocks both WB R2 and
 *    LB R1 (the latter being populated by WB R1's losers).
 *  - The grand final (DOUBLE only) becomes eligible once both the WB final
 *    and the LB final are reported.
 *  - Across all active games, a player can only be busy in one match at a
 *    time. The scheduler assigns active matches greedily in
 *    game-createdAt order, marking entrants as busy. Conflicting matches
 *    fall to "up next" until the busy entrants free up.
 */

export type SectionPlan = "WINNERS" | "LOSERS" | "GRAND_FINAL";

export type ScheduleEntrant = {
  id: string;
  displayName: string;
};

export type ScheduleMatch = {
  id: string;
  gameId: string;
  bracketSection: SectionPlan;
  round: number;
  slot: number;
  entrantA: ScheduleEntrant | null;
  entrantB: ScheduleEntrant | null;
  winnerEntrantId: string | null;
  reportedAt: Date | null;
};

export type ScheduleGame = {
  id: string;
  slug: string;
  name: string;
  status: "SIGNUPS_OPEN" | "BRACKET_GENERATED" | "COMPLETE";
  playAreas: number;
  isActive: boolean;
  createdAt: Date;
};

export type GameSchedule = {
  gameId: string;
  /** WB current round, for display. Null when WB is fully reported. */
  currentRound: number | null;
  activeMatches: ScheduleMatch[];
  upNextMatches: ScheduleMatch[];
  blocked: boolean;
};

export type EventSchedule = Record<string, GameSchedule>;

/** Smallest round in `section` that still has an unreported match. */
function currentRoundFor(
  matches: ScheduleMatch[],
  section: SectionPlan,
): number | null {
  let min: number | null = null;
  for (const m of matches) {
    if (m.bracketSection !== section) continue;
    if (m.winnerEntrantId !== null) continue;
    if (min === null || m.round < min) min = m.round;
  }
  return min;
}

export function scheduleEvent(
  games: ScheduleGame[],
  matches: ScheduleMatch[],
): EventSchedule {
  const byGame = new Map<string, ScheduleMatch[]>();
  for (const m of matches) {
    const arr = byGame.get(m.gameId) ?? [];
    arr.push(m);
    byGame.set(m.gameId, arr);
  }

  const lastReportedAt = new Map<string, number>();
  for (const m of matches) {
    if (m.winnerEntrantId && m.reportedAt) {
      const t = m.reportedAt.getTime();
      const prev = lastReportedAt.get(m.winnerEntrantId);
      if (prev === undefined || t > prev) {
        lastReportedAt.set(m.winnerEntrantId, t);
      }
    }
  }
  function freshnessOf(m: ScheduleMatch): number {
    const a = m.entrantA
      ? (lastReportedAt.get(m.entrantA.id) ?? -Infinity)
      : -Infinity;
    const b = m.entrantB
      ? (lastReportedAt.get(m.entrantB.id) ?? -Infinity)
      : -Infinity;
    return Math.max(a, b);
  }

  const orderedGames = [...games].sort((a, b) => {
    const ta = a.createdAt.getTime();
    const tb = b.createdAt.getTime();
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });

  const busyEntrantIds = new Set<string>();
  const schedule: EventSchedule = {};

  for (const game of orderedGames) {
    const gameMatches = byGame.get(game.id) ?? [];

    if (game.status !== "BRACKET_GENERATED" || !game.isActive) {
      schedule[game.id] = {
        gameId: game.id,
        currentRound: null,
        activeMatches: [],
        upNextMatches: [],
        blocked: false,
      };
      continue;
    }

    const wbCurrent = currentRoundFor(gameMatches, "WINNERS");
    const lbCurrent = currentRoundFor(gameMatches, "LOSERS");
    const gfCurrent = currentRoundFor(gameMatches, "GRAND_FINAL");

    // Build the eligible set: matches in their section's current round that
    // are ready to play. GF is eligible only when both WB and LB are done.
    const isReady = (m: ScheduleMatch) =>
      m.entrantA !== null &&
      m.entrantB !== null &&
      m.winnerEntrantId === null;

    let eligible: ScheduleMatch[] = [];
    for (const m of gameMatches) {
      if (!isReady(m)) continue;
      if (m.bracketSection === "WINNERS" && m.round === wbCurrent) {
        eligible.push(m);
      } else if (m.bracketSection === "LOSERS" && m.round === lbCurrent) {
        eligible.push(m);
      } else if (
        m.bracketSection === "GRAND_FINAL" &&
        m.round === gfCurrent &&
        wbCurrent === null &&
        lbCurrent === null
      ) {
        eligible.push(m);
      }
    }

    // Sort by freshness asc (oldest-played first), section priority
    // (WINNERS → LOSERS → GRAND_FINAL) on ties, slot on remaining ties.
    const sectionRank = (s: SectionPlan) =>
      s === "WINNERS" ? 0 : s === "LOSERS" ? 1 : 2;
    eligible = eligible.sort((a, b) => {
      const fa = freshnessOf(a);
      const fb = freshnessOf(b);
      if (fa !== fb) return fa - fb;
      const sa = sectionRank(a.bracketSection);
      const sb = sectionRank(b.bracketSection);
      if (sa !== sb) return sa - sb;
      if (a.round !== b.round) return a.round - b.round;
      return a.slot - b.slot;
    });

    const active: ScheduleMatch[] = [];
    const overflow: ScheduleMatch[] = [];
    for (const m of eligible) {
      const aId = m.entrantA!.id;
      const bId = m.entrantB!.id;
      const conflict = busyEntrantIds.has(aId) || busyEntrantIds.has(bId);
      if (!conflict && active.length < Math.max(1, game.playAreas)) {
        active.push(m);
        busyEntrantIds.add(aId);
        busyEntrantIds.add(bId);
      } else {
        overflow.push(m);
      }
    }

    const upNext: ScheduleMatch[] = overflow.slice(0, 2);

    // If no overflow in the current rounds, peek into the next round per
    // section for matches whose entrants are already known (typically bye
    // pre-resolutions / WB-loser drops that already populated an LB slot).
    if (upNext.length < 2) {
      const previewCandidates: ScheduleMatch[] = [];
      for (const m of gameMatches) {
        if (!isReady(m)) continue;
        if (m.bracketSection === "WINNERS" && wbCurrent !== null && m.round === wbCurrent + 1) {
          previewCandidates.push(m);
        } else if (m.bracketSection === "LOSERS" && lbCurrent !== null && m.round === lbCurrent + 1) {
          previewCandidates.push(m);
        } else if (
          m.bracketSection === "GRAND_FINAL" &&
          (wbCurrent !== null || lbCurrent !== null)
        ) {
          // GF isn't eligible yet but show as preview once at least one of
          // its feeders has a winner.
          if (m.entrantA !== null && m.entrantB !== null) {
            previewCandidates.push(m);
          }
        }
      }
      previewCandidates.sort((a, b) => {
        const fa = freshnessOf(a);
        const fb = freshnessOf(b);
        if (fa !== fb) return fa - fb;
        return a.slot - b.slot;
      });
      for (const m of previewCandidates) {
        if (upNext.length >= 2) break;
        upNext.push(m);
      }
    }

    const blocked = active.length === 0 && eligible.length > 0;

    schedule[game.id] = {
      gameId: game.id,
      currentRound: wbCurrent ?? lbCurrent ?? gfCurrent,
      activeMatches: active,
      upNextMatches: upNext,
      blocked,
    };
  }

  return schedule;
}
