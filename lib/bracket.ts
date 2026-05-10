/**
 * Pure bracket-planning helpers for single-elimination tournaments with auto-byes.
 *
 * No Prisma imports here on purpose: this module returns a JSON-serialisable plan
 * that the server-action layer translates into database writes. Keeping it pure
 * makes the algorithm trivially unit-testable.
 */

/** Smallest power of two greater than or equal to n. nextPow2(0) === 1, nextPow2(1) === 1. */
export function nextPow2(n: number): number {
  if (!Number.isFinite(n) || n < 1) return 1;
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/**
 * Standard single-elimination seed pairing order for a bracket of `size` slots.
 *
 * Recursive definition:
 *   order(2)   = [1, 2]
 *   order(2N)  = interleave(order(N), order(N).map(s => 2N + 1 - s))
 *
 * E.g. size 8 -> [1, 8, 5, 4, 3, 6, 7, 2].
 *
 * The first two entries are the seeds of round-1 match 0, the next two are
 * round-1 match 1, etc. Top seeds are paired against the bottom seeds, which
 * is what causes top seeds to receive byes when entrant count < size.
 */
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

/**
 * One match in the planned bracket. Indices reference other entries in the same
 * `matches` array (round-major: all round-1 matches first, then round-2, etc.).
 *
 * Seeds are 1-based. `entrantSeedA` / `entrantSeedB` are non-null only for round-1
 * (where they come from the standard seed order) or for round-2 slots that were
 * pre-populated by a round-1 bye.
 */
export interface PlannedMatch {
  /** Flat index in the plan's `matches` array. */
  index: number;
  /** 1-based round number. Round 1 is the first round of play. */
  round: number;
  /** 0-based slot within the round. */
  slot: number;
  /** Seed (1..entrantCount) sitting in slot A, or null if unknown / bye-vacant. */
  entrantSeedA: number | null;
  /** Seed (1..entrantCount) sitting in slot B, or null if unknown / bye-vacant. */
  entrantSeedB: number | null;
  /** Index of the match this match's winner advances into; null for the final. */
  winnerNextIndex: number | null;
  /** 0 or 1 — which slot of `winnerNextIndex` the winner fills. */
  winnerNextSlot: 0 | 1 | null;
  /**
   * True iff this is a round-1 match where slot B is a bye (no entrant). The
   * action layer pre-resolves these: winnerEntrantId = entrantA, reportedAt = now,
   * and the corresponding round-2 slot is populated by `entrantSeedA`/`entrantSeedB`
   * already being filled in for that round-2 match.
   */
  isBye: boolean;
}

export interface BracketPlan {
  /** Bracket size (= nextPow2(entrantCount)). 0 if entrantCount < 2. */
  size: number;
  /** Number of rounds (= log2(size)). 0 if entrantCount < 2. */
  rounds: number;
  /** Number of round-1 byes (= size - entrantCount). */
  byes: number;
  /** All matches, round-major order. Empty if entrantCount < 2. */
  matches: PlannedMatch[];
}

/**
 * Build the full plan for an `entrantCount`-entrant single-elimination bracket.
 *
 * The plan is deterministic given `entrantCount` (it does NOT shuffle — callers
 * shuffle their entrants, then map shuffled-position -> seed externally). Seeds
 * are 1-based positions within the standard bracket order.
 *
 * Returns an empty plan for entrantCount < 2; callers should reject before reaching here.
 */
export function buildBracketPlan(entrantCount: number): BracketPlan {
  if (!Number.isInteger(entrantCount) || entrantCount < 2) {
    return { size: 0, rounds: 0, byes: 0, matches: [] };
  }

  const size = nextPow2(entrantCount);
  const rounds = Math.log2(size);
  const byes = size - entrantCount;
  const seedOrder = standardSeedOrder(size);

  // Per-round counts and offsets (cumulative starts) into the flat matches array.
  const roundOffsets: number[] = [];
  const roundSizes: number[] = [];
  let offset = 0;
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    roundOffsets.push(offset);
    roundSizes.push(count);
    offset += count;
  }
  const total = offset;

  const matches: PlannedMatch[] = new Array(total);

  // Pass 1: allocate all matches with empty entrants and wire winnerNext pointers.
  for (let r = 1; r <= rounds; r++) {
    const roundIdx = r - 1;
    const base = roundOffsets[roundIdx];
    const count = roundSizes[roundIdx];
    for (let slot = 0; slot < count; slot++) {
      const index = base + slot;
      let winnerNextIndex: number | null = null;
      let winnerNextSlot: 0 | 1 | null = null;
      if (r < rounds) {
        const nextBase = roundOffsets[roundIdx + 1];
        winnerNextIndex = nextBase + Math.floor(slot / 2);
        winnerNextSlot = (slot % 2) as 0 | 1;
      }
      matches[index] = {
        index,
        round: r,
        slot,
        entrantSeedA: null,
        entrantSeedB: null,
        winnerNextIndex,
        winnerNextSlot,
        isBye: false,
      };
    }
  }

  // Pass 2: place seeds into round-1 from standardSeedOrder. Seeds > entrantCount
  // are byes — they stay null. Mark byes so the action layer pre-resolves them.
  const r1Base = roundOffsets[0];
  for (let m = 0; m < roundSizes[0]; m++) {
    const seedA = seedOrder[2 * m];
    const seedB = seedOrder[2 * m + 1];
    const isSeedAReal = seedA <= entrantCount;
    const isSeedBReal = seedB <= entrantCount;
    const match = matches[r1Base + m];
    match.entrantSeedA = isSeedAReal ? seedA : null;
    match.entrantSeedB = isSeedBReal ? seedB : null;
    // Standard seeding always pairs lowest with highest, so the bye (if any)
    // is always in slot B with slot A being the real (top) seed. Defend
    // anyway in case both fall on the same side somehow.
    if (isSeedAReal && !isSeedBReal) {
      match.isBye = true;
    } else if (!isSeedAReal && isSeedBReal) {
      // Normalise: swap so the real entrant is always entrantA for byes.
      match.entrantSeedA = seedB;
      match.entrantSeedB = null;
      match.isBye = true;
    }
    // If both are byes (entrantCount === 0/1, already filtered) nothing to do.
  }

  // Pass 3: propagate bye winners into their round-2 slot. The seed of the bye
  // winner is whatever ends up in entrantSeedA on the bye match.
  if (rounds >= 2) {
    for (let m = 0; m < roundSizes[0]; m++) {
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

  return { size, rounds, byes, matches };
}
