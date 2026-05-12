/**
 * Pure bracket-planning helpers for single-elimination + consolation losers
 * bracket + optional grand final (double elimination).
 *
 * No Prisma imports here on purpose: this module returns a JSON-serialisable
 * plan that the server-action layer translates into database writes. Keeping
 * it pure makes the algorithm trivially unit-testable.
 *
 * Sections produced:
 *   - WINNERS: single-elim WB. Round 1..k (k = log2(size)).
 *   - LOSERS:  consolation LB. Round 1..(2k-2). Built only when entrantCount
 *              is a power of two >= 4. LB final winner = 2nd place
 *              (in SINGLE mode) or feeds GF slot 1 (in DOUBLE mode); LB
 *              final loser = 3rd place.
 *   - GRAND_FINAL: 1 match. Only built when bracketType === 'DOUBLE' AND
 *              size >= 4. WB final winnerNext = GF slot 0, LB final
 *              winnerNext = GF slot 1. GF winner = 1st place.
 *
 * Bye handling:
 *   - WB round-1 byes are pre-resolved (winner = entrantA) at the action layer.
 *   - LB structure is only built for power-of-two entrant counts to avoid
 *     bye-chain pre-resolution complexity in LB. For non-power-of-two, the
 *     plan returns WB only and the game falls back to plain single-elim.
 */

export type BracketTypeOption = "SINGLE" | "DOUBLE";
export type SectionPlan = "WINNERS" | "LOSERS" | "GRAND_FINAL";

/** Smallest power of two greater than or equal to n. nextPow2(0) === 1, nextPow2(1) === 1. */
export function nextPow2(n: number): number {
  if (!Number.isFinite(n) || n < 1) return 1;
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** True iff n is a power of two and n >= 2. */
export function isPow2(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
}

export function standardSeedOrder(size: number): number[] {
  if (!Number.isInteger(size) || size < 2 || (size & (size - 1)) !== 0) {
    throw new Error(`standardSeedOrder: size must be a power of two >= 2, got ${size}`);
  }
  if (size === 2) return [1, 2];
  const half = standardSeedOrder(size / 2);
  const out: number[] = new Array(size);
  for (let i = 0; i < half.length; i++) {
    out[2 * i] = half[i];
    out[2 * i + 1] = size + 1 - half[i];
  }
  return out;
}

/** Fisher–Yates shuffle. Returns a new array; does not mutate the input. */
export function shuffle<T>(arr: readonly T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface PlannedMatch {
  /** Flat index in the plan's `matches` array. */
  index: number;
  section: SectionPlan;
  /** 1-based round within section. */
  round: number;
  /** 0-based slot within (section, round). */
  slot: number;
  /** Seed (1..entrantCount) sitting in slot A, or null. */
  entrantSeedA: number | null;
  /** Seed (1..entrantCount) sitting in slot B, or null. */
  entrantSeedB: number | null;
  /** Plan-index this match's winner advances into; null for terminal matches. */
  winnerNextIndex: number | null;
  /** 0 or 1 — which slot of winnerNextIndex the winner fills. */
  winnerNextSlot: 0 | 1 | null;
  /** Plan-index this match's loser drops into (LB target). WB matches only. */
  loserNextIndex: number | null;
  /** 0 or 1 — slot of loserNextIndex the loser fills. */
  loserNextSlot: 0 | 1 | null;
  /** True for round-1 WB byes (pre-resolved at the action layer). */
  isBye: boolean;
}

export interface BracketPlan {
  /** WB bracket size (= nextPow2(entrantCount)). 0 if entrantCount < 2. */
  size: number;
  /** Number of WB rounds (= log2(size)). 0 if entrantCount < 2. */
  rounds: number;
  /** Number of round-1 WB byes (= size - entrantCount). */
  byes: number;
  /** True iff the plan includes a full consolation loser bracket (multi-round). */
  hasLoserBracket: boolean;
  /**
   * True iff the plan includes a single 3rd-place playoff match (the two
   * semifinal losers play for 3rd). Mutually exclusive with hasLoserBracket
   * (a full LB already determines 2nd/3rd).
   */
  hasThirdPlaceMatch: boolean;
  /** Whether the plan includes a grand final match. */
  hasGrandFinal: boolean;
  /** All matches, ordered by section (WINNERS, LOSERS, GRAND_FINAL) then by round/slot. */
  matches: PlannedMatch[];
}

/**
 * Build the full plan for an `entrantCount`-entrant bracket.
 *
 * - WB single-elim is always built when entrantCount >= 2.
 * - LB consolation is built when entrantCount is a power of two and >= 4.
 * - GF is built when LB is built and bracketType === 'DOUBLE'.
 *
 * For non-power-of-two entrantCount, LB and GF are omitted (the game runs as
 * plain single-elim). Tournaments that need LB should pad to 4/8/16/32 entrants.
 */
export function buildBracketPlan(
  entrantCount: number,
  bracketType: BracketTypeOption = "SINGLE",
): BracketPlan {
  if (!Number.isInteger(entrantCount) || entrantCount < 2) {
    return {
      size: 0,
      rounds: 0,
      byes: 0,
      hasLoserBracket: false,
      hasThirdPlaceMatch: false,
      hasGrandFinal: false,
      matches: [],
    };
  }

  const size = nextPow2(entrantCount);
  const rounds = Math.log2(size);
  const byes = size - entrantCount;
  const seedOrder = standardSeedOrder(size);
  const hasLoserBracket = isPow2(entrantCount) && entrantCount >= 4;
  const hasGrandFinal = hasLoserBracket && bracketType === "DOUBLE";
  // 3rd-place playoff: only when there's no full LB AND the bracket has at
  // least 3 rounds (so the semifinals are R(k-1), a round that never holds
  // byes — byes are only in R1). For rounds < 3 the "semifinals" coincide
  // with R1 which may have byes, so a 3rd-place match isn't well-defined.
  const hasThirdPlaceMatch = !hasLoserBracket && rounds >= 3;

  // --- WB allocation ---
  const wbRoundOffsets: number[] = [];
  const wbRoundSizes: number[] = [];
  let offset = 0;
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    wbRoundOffsets.push(offset);
    wbRoundSizes.push(count);
    offset += count;
  }
  const wbTotal = offset;

  // --- LB allocation (only when hasLoserBracket) ---
  const k = rounds;
  const lbRoundCount = hasLoserBracket ? 2 * (k - 1) : 0;
  const lbRoundOffsets: number[] = [];
  const lbRoundSizes: number[] = [];
  if (hasLoserBracket) {
    for (let r = 1; r <= lbRoundCount; r++) {
      // matches[r] = 2^(k - 1 - ceil(r/2))
      const exp = k - 1 - Math.ceil(r / 2);
      const count = Math.max(1, 2 ** exp);
      lbRoundOffsets.push(offset);
      lbRoundSizes.push(count);
      offset += count;
    }
  }
  const lbTotal = offset - wbTotal;

  // --- 3rd-place match (only when hasThirdPlaceMatch) ---
  // Implemented as a single LOSERS-section match so the existing result-action
  // completion / elimination logic treats it uniformly with full LB matches.
  const thirdPlaceIndex = hasThirdPlaceMatch ? offset : -1;
  if (hasThirdPlaceMatch) offset += 1;

  // --- GF allocation ---
  const gfIndex = hasGrandFinal ? offset : -1;
  if (hasGrandFinal) offset += 1;

  const total = offset;
  const matches: PlannedMatch[] = new Array(total);

  // === WB matches ===
  for (let r = 1; r <= rounds; r++) {
    const roundIdx = r - 1;
    const base = wbRoundOffsets[roundIdx];
    const count = wbRoundSizes[roundIdx];
    for (let slot = 0; slot < count; slot++) {
      const index = base + slot;
      let winnerNextIndex: number | null = null;
      let winnerNextSlot: 0 | 1 | null = null;
      if (r < rounds) {
        const nextBase = wbRoundOffsets[roundIdx + 1];
        winnerNextIndex = nextBase + Math.floor(slot / 2);
        winnerNextSlot = (slot % 2) as 0 | 1;
      } else if (hasGrandFinal) {
        // WB final winner → GF slot 0.
        winnerNextIndex = gfIndex;
        winnerNextSlot = 0;
      }

      let loserNextIndex: number | null = null;
      let loserNextSlot: 0 | 1 | null = null;
      if (hasLoserBracket) {
        if (r === 1) {
          // WB R1 match m's loser → LB R1 match floor(m/2) slot (m%2).
          const lbBase = lbRoundOffsets[0];
          loserNextIndex = lbBase + Math.floor(slot / 2);
          loserNextSlot = (slot % 2) as 0 | 1;
        } else {
          // WB Rr (r >= 2) match m's loser → LB R(2r-2) match m slot 1.
          const lbRound = 2 * r - 2;
          const lbBase = lbRoundOffsets[lbRound - 1];
          loserNextIndex = lbBase + slot;
          loserNextSlot = 1;
        }
      } else if (hasThirdPlaceMatch && r === rounds - 1) {
        // No full LB: WB semifinal (round k-1) losers feed the 3rd-place
        // playoff. Match 0's loser → slot 0; match 1's loser → slot 1.
        loserNextIndex = thirdPlaceIndex;
        loserNextSlot = (slot % 2) as 0 | 1;
      }

      matches[index] = {
        index,
        section: "WINNERS",
        round: r,
        slot,
        entrantSeedA: null,
        entrantSeedB: null,
        winnerNextIndex,
        winnerNextSlot,
        loserNextIndex,
        loserNextSlot,
        isBye: false,
      };
    }
  }

  // Place WB R1 seeds + normalise byes (existing logic).
  const r1Base = wbRoundOffsets[0];
  for (let m = 0; m < wbRoundSizes[0]; m++) {
    const seedA = seedOrder[2 * m];
    const seedB = seedOrder[2 * m + 1];
    const isSeedAReal = seedA <= entrantCount;
    const isSeedBReal = seedB <= entrantCount;
    const match = matches[r1Base + m];
    match.entrantSeedA = isSeedAReal ? seedA : null;
    match.entrantSeedB = isSeedBReal ? seedB : null;
    if (isSeedAReal && !isSeedBReal) {
      match.isBye = true;
    } else if (!isSeedAReal && isSeedBReal) {
      match.entrantSeedA = seedB;
      match.entrantSeedB = null;
      match.isBye = true;
    }
  }

  // Propagate WB bye winners into round-2 (existing logic).
  if (rounds >= 2) {
    for (let m = 0; m < wbRoundSizes[0]; m++) {
      const match = matches[r1Base + m];
      if (!match.isBye) continue;
      const nextIndex = match.winnerNextIndex;
      const nextSlot = match.winnerNextSlot;
      if (nextIndex == null || nextSlot == null) continue;
      const next = matches[nextIndex];
      if (nextSlot === 0) next.entrantSeedA = match.entrantSeedA;
      else next.entrantSeedB = match.entrantSeedA;
    }
  }

  // === LB matches ===
  if (hasLoserBracket) {
    for (let r = 1; r <= lbRoundCount; r++) {
      const roundIdx = r - 1;
      const base = lbRoundOffsets[roundIdx];
      const count = lbRoundSizes[roundIdx];
      for (let slot = 0; slot < count; slot++) {
        const index = base + slot;
        let winnerNextIndex: number | null = null;
        let winnerNextSlot: 0 | 1 | null = null;
        if (r < lbRoundCount) {
          if (r % 2 === 1) {
            // odd LB round (R1, R3, R5, ...): winner → next round same slot, slot 0.
            const nextBase = lbRoundOffsets[roundIdx + 1];
            winnerNextIndex = nextBase + slot;
            winnerNextSlot = 0;
          } else {
            // even LB round (R2, R4, ...): winner → R(r+1) floor(slot/2) slot (slot%2).
            const nextBase = lbRoundOffsets[roundIdx + 1];
            winnerNextIndex = nextBase + Math.floor(slot / 2);
            winnerNextSlot = (slot % 2) as 0 | 1;
          }
        } else if (hasGrandFinal) {
          // LB final winner → GF slot 1.
          winnerNextIndex = gfIndex;
          winnerNextSlot = 1;
        }

        matches[index] = {
          index,
          section: "LOSERS",
          round: r,
          slot,
          entrantSeedA: null,
          entrantSeedB: null,
          winnerNextIndex,
          winnerNextSlot,
          loserNextIndex: null,
          loserNextSlot: null,
          isBye: false,
        };
      }
    }
  }

  // === 3rd-place playoff (single match, LOSERS section) ===
  if (hasThirdPlaceMatch) {
    matches[thirdPlaceIndex] = {
      index: thirdPlaceIndex,
      section: "LOSERS",
      round: 1,
      slot: 0,
      entrantSeedA: null,
      entrantSeedB: null,
      winnerNextIndex: null,
      winnerNextSlot: null,
      loserNextIndex: null,
      loserNextSlot: null,
      isBye: false,
    };
  }

  // === GF match ===
  if (hasGrandFinal) {
    matches[gfIndex] = {
      index: gfIndex,
      section: "GRAND_FINAL",
      round: 1,
      slot: 0,
      entrantSeedA: null,
      entrantSeedB: null,
      winnerNextIndex: null,
      winnerNextSlot: null,
      loserNextIndex: null,
      loserNextSlot: null,
      isBye: false,
    };
  }

  // Suppress unused-variable warnings for plan-side counters (they're useful
  // future state but otherwise unread).
  void lbTotal;

  return {
    size,
    rounds,
    byes,
    hasLoserBracket,
    hasThirdPlaceMatch,
    hasGrandFinal,
    matches,
  };
}
