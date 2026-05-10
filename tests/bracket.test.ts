import { describe, expect, test } from "vitest";

import { buildBracketPlan, nextPow2, standardSeedOrder } from "@/lib/bracket";

/**
 * These are the only tests in the suite that don't touch a database — the
 * planner is intentionally pure so the algorithm is trivially verifiable.
 *
 * Coverage plan (per task spec):
 *  - 2 entrants: minimal bracket, single match, no byes.
 *  - 3 entrants: smallest bracket with byes (1 bye, top seed pre-advanced).
 *  - 5 entrants: bracket of 8 with 3 byes and a non-trivial round-2 wiring.
 *  - 8 entrants: full bracket, every round-1 slot occupied, no byes.
 */

describe("buildBracketPlan", () => {
  test("2 entrants: 1 match, 1 round, 0 byes", () => {
    const plan = buildBracketPlan(2);

    expect(plan.size).toBe(2);
    expect(plan.rounds).toBe(1);
    expect(plan.byes).toBe(0);
    expect(plan.matches).toHaveLength(1);

    const final = plan.matches[0];
    expect(final.round).toBe(1);
    expect(final.slot).toBe(0);
    // Both slots are real entrants.
    expect(final.entrantSeedA).toBe(1);
    expect(final.entrantSeedB).toBe(2);
    expect(final.isBye).toBe(false);
    // The only match IS the final, so winnerNext pointers must be null.
    expect(final.winnerNextIndex).toBeNull();
    expect(final.winnerNextSlot).toBeNull();
  });

  test("3 entrants: bracket-of-4, 1 bye pre-advanced into round 2", () => {
    const plan = buildBracketPlan(3);

    expect(plan.size).toBe(4);
    expect(plan.rounds).toBe(2);
    expect(plan.byes).toBe(1);
    // Total matches = 2 (round 1) + 1 (round 2/final).
    expect(plan.matches).toHaveLength(3);

    const round1 = plan.matches.filter((m) => m.round === 1);
    const round2 = plan.matches.filter((m) => m.round === 2);
    expect(round1).toHaveLength(2);
    expect(round2).toHaveLength(1);

    // Exactly one of the round-1 matches is a bye.
    const byeMatches = round1.filter((m) => m.isBye);
    expect(byeMatches).toHaveLength(1);

    // Bye matches always have a real entrant in slot A and null in slot B
    // (the action layer relies on this normalisation).
    const bye = byeMatches[0];
    expect(bye.entrantSeedA).not.toBeNull();
    expect(bye.entrantSeedB).toBeNull();

    // The non-bye round-1 match has both slots filled.
    const playable = round1.find((m) => !m.isBye)!;
    expect(playable.entrantSeedA).not.toBeNull();
    expect(playable.entrantSeedB).not.toBeNull();

    // Bye's seed should already be propagated into its round-2 slot.
    const final = round2[0];
    const byeSlotInFinal =
      bye.winnerNextSlot === 0 ? final.entrantSeedA : final.entrantSeedB;
    expect(byeSlotInFinal).toBe(bye.entrantSeedA);

    // The OTHER round-2 slot is still empty (waiting on the playable match).
    const playableSlotInFinal =
      bye.winnerNextSlot === 0 ? final.entrantSeedB : final.entrantSeedA;
    expect(playableSlotInFinal).toBeNull();

    // Final has no winner-next pointer.
    expect(final.winnerNextIndex).toBeNull();
    expect(final.winnerNextSlot).toBeNull();

    // Every non-final match wires winnerNextIndex/Slot.
    for (const m of plan.matches) {
      const isFinal = m.round === plan.rounds;
      if (isFinal) continue;
      expect(m.winnerNextIndex).not.toBeNull();
      expect(m.winnerNextSlot).not.toBeNull();
    }
  });

  test("5 entrants: bracket-of-8, 3 byes, round-2 partially pre-populated", () => {
    const plan = buildBracketPlan(5);

    expect(plan.size).toBe(8);
    expect(plan.rounds).toBe(3);
    expect(plan.byes).toBe(3);
    // 4 (R1) + 2 (R2) + 1 (final) = 7.
    expect(plan.matches).toHaveLength(7);

    const round1 = plan.matches.filter((m) => m.round === 1);
    const round2 = plan.matches.filter((m) => m.round === 2);
    const round3 = plan.matches.filter((m) => m.round === 3);
    expect(round1).toHaveLength(4);
    expect(round2).toHaveLength(2);
    expect(round3).toHaveLength(1);

    // 3 of the 4 round-1 matches are byes.
    expect(round1.filter((m) => m.isBye)).toHaveLength(3);
    // 1 fully-playable round-1 match.
    const playable = round1.filter((m) => !m.isBye);
    expect(playable).toHaveLength(1);
    expect(playable[0].entrantSeedA).not.toBeNull();
    expect(playable[0].entrantSeedB).not.toBeNull();

    // Round 2: each match gets at most one bye seed pre-populated. There are 2
    // round-2 matches and 3 byes, so one round-2 match has both slots filled
    // (two byes converging) and one has just one (other slot waits on the
    // playable round-1 match's winner).
    const round2FilledSlots = round2.flatMap((m) => [
      m.entrantSeedA,
      m.entrantSeedB,
    ]);
    const filled = round2FilledSlots.filter((s) => s !== null);
    expect(filled).toHaveLength(3);

    // All non-final matches must have winnerNext wiring.
    for (const m of plan.matches) {
      if (m.round === plan.rounds) continue;
      expect(m.winnerNextIndex).not.toBeNull();
      expect(m.winnerNextSlot).not.toBeNull();
      // Pointer must reference an existing match in the next round.
      const nextIdx = m.winnerNextIndex!;
      expect(plan.matches[nextIdx]).toBeDefined();
      expect(plan.matches[nextIdx].round).toBe(m.round + 1);
    }

    // Final must NOT have winnerNext.
    expect(round3[0].winnerNextIndex).toBeNull();
    expect(round3[0].winnerNextSlot).toBeNull();
  });

  test("8 entrants: full bracket-of-8, no byes, every R1 slot filled", () => {
    const plan = buildBracketPlan(8);

    expect(plan.size).toBe(8);
    expect(plan.rounds).toBe(3);
    expect(plan.byes).toBe(0);
    expect(plan.matches).toHaveLength(7);

    const round1 = plan.matches.filter((m) => m.round === 1);
    expect(round1).toHaveLength(4);
    // No byes anywhere.
    expect(plan.matches.filter((m) => m.isBye)).toHaveLength(0);

    // Every round-1 match has both slots filled with a real seed in 1..8,
    // and all eight seeds appear exactly once.
    const r1Seeds: number[] = [];
    for (const m of round1) {
      expect(m.entrantSeedA).not.toBeNull();
      expect(m.entrantSeedB).not.toBeNull();
      r1Seeds.push(m.entrantSeedA!, m.entrantSeedB!);
    }
    expect(r1Seeds.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    // Round-2 and final start empty (no byes).
    for (const m of plan.matches) {
      if (m.round === 1) continue;
      expect(m.entrantSeedA).toBeNull();
      expect(m.entrantSeedB).toBeNull();
    }

    // Standard pairing: top seed faces bottom seed in R1 match 0.
    expect(round1[0].entrantSeedA).toBe(1);
    expect(round1[0].entrantSeedB).toBe(8);

    // All non-final matches wire winnerNext.
    for (const m of plan.matches) {
      if (m.round === plan.rounds) continue;
      expect(m.winnerNextIndex).not.toBeNull();
      expect(m.winnerNextSlot).not.toBeNull();
    }
    const final = plan.matches.find((m) => m.round === 3)!;
    expect(final.winnerNextIndex).toBeNull();
    expect(final.winnerNextSlot).toBeNull();
  });
});

describe("helpers (sanity checks)", () => {
  test("nextPow2 rounds up", () => {
    expect(nextPow2(1)).toBe(1);
    expect(nextPow2(2)).toBe(2);
    expect(nextPow2(3)).toBe(4);
    expect(nextPow2(5)).toBe(8);
    expect(nextPow2(8)).toBe(8);
    expect(nextPow2(9)).toBe(16);
  });

  test("standardSeedOrder produces canonical pairing for size 8", () => {
    // The recursive interleave produces the order [1,8,4,5,2,7,3,6] for size 8:
    // pairs (1v8), (4v5), (2v7), (3v6) — top vs. bottom-half mirror.
    expect(standardSeedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
});
