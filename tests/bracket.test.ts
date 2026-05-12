import { describe, expect, test } from "vitest";

import { buildBracketPlan, nextPow2, standardSeedOrder } from "@/lib/bracket";

/**
 * Pure tests for the bracket planner.
 *
 * Coverage:
 *  - 2 entrants: minimal bracket, single match.
 *  - 3 entrants: bracket-of-4 with 1 bye (non-power-of-two → no LB).
 *  - 5 entrants: bracket-of-8 with 3 byes (non-power-of-two → no LB).
 *  - 8 entrants: power-of-two; full WB + LB.
 *
 * Loser bracket is built only for power-of-two entrant counts >= 4.
 */

describe("buildBracketPlan", () => {
  test("2 entrants: 1 WB match, no LB", () => {
    const plan = buildBracketPlan(2);

    expect(plan.size).toBe(2);
    expect(plan.rounds).toBe(1);
    expect(plan.byes).toBe(0);
    expect(plan.hasLoserBracket).toBe(false);
    expect(plan.matches).toHaveLength(1);

    const final = plan.matches[0];
    expect(final.section).toBe("WINNERS");
    expect(final.entrantSeedA).toBe(1);
    expect(final.entrantSeedB).toBe(2);
    expect(final.winnerNextIndex).toBeNull();
  });

  test("3 entrants: bracket-of-4, 1 bye, no LB (non-power-of-2)", () => {
    const plan = buildBracketPlan(3);

    expect(plan.size).toBe(4);
    expect(plan.rounds).toBe(2);
    expect(plan.byes).toBe(1);
    expect(plan.hasLoserBracket).toBe(false);
    // 2 round-1 + 1 final = 3 WB matches.
    expect(plan.matches).toHaveLength(3);

    const wb = plan.matches.filter((m) => m.section === "WINNERS");
    expect(wb).toHaveLength(3);
    const round1 = wb.filter((m) => m.round === 1);
    expect(round1.filter((m) => m.isBye)).toHaveLength(1);
  });

  test("5 entrants: bracket-of-8, 3 byes, no full LB, 3rd-place match", () => {
    const plan = buildBracketPlan(5);

    expect(plan.size).toBe(8);
    expect(plan.rounds).toBe(3);
    expect(plan.byes).toBe(3);
    expect(plan.hasLoserBracket).toBe(false);
    expect(plan.hasThirdPlaceMatch).toBe(true);
    // 7 WB + 1 3rd-place playoff (LOSERS section).
    expect(plan.matches).toHaveLength(8);

    const wb = plan.matches.filter((m) => m.section === "WINNERS");
    const lb = plan.matches.filter((m) => m.section === "LOSERS");
    expect(wb).toHaveLength(7);
    expect(lb).toHaveLength(1);

    const round1 = wb.filter((m) => m.round === 1);
    expect(round1.filter((m) => m.isBye)).toHaveLength(3);

    // Both semifinal (R2) matches route their losers to the 3rd-place playoff.
    const semis = wb.filter((m) => m.round === 2);
    expect(semis).toHaveLength(2);
    const playoff = lb[0];
    for (const semi of semis) {
      expect(semi.loserNextIndex).toBe(playoff.index);
    }
    // Final (R3) has no loser path.
    const wbFinal = wb.find((m) => m.round === 3)!;
    expect(wbFinal.loserNextIndex).toBeNull();
  });

  test("8 entrants (power of 2): WB + LB", () => {
    const plan = buildBracketPlan(8);

    expect(plan.size).toBe(8);
    expect(plan.rounds).toBe(3);
    expect(plan.hasLoserBracket).toBe(true);
    expect(plan.hasGrandFinal).toBe(false);

    const wb = plan.matches.filter((m) => m.section === "WINNERS");
    const lb = plan.matches.filter((m) => m.section === "LOSERS");
    expect(wb).toHaveLength(7);
    // LB for k=3 → 2 + 2 + 1 + 1 = 6 matches.
    expect(lb).toHaveLength(6);

    // Every WB non-final match has loser-next wiring; WB final has no LB target
    // in SINGLE mode (its loser DOES go to LB final in the LB plan we built —
    // verify by counting WB matches with loserNextIndex set).
    const wbWithLoserNext = wb.filter((m) => m.loserNextIndex !== null);
    expect(wbWithLoserNext).toHaveLength(7);

    // WB final has no winner-next (no grand final in SINGLE mode).
    const wbFinal = wb.find((m) => m.round === 3)!;
    expect(wbFinal.winnerNextIndex).toBeNull();

    // LB rounds 1..4. Match counts 2,2,1,1.
    const lbCountsByRound = [1, 2, 3, 4].map(
      (r) => lb.filter((m) => m.round === r).length,
    );
    expect(lbCountsByRound).toEqual([2, 2, 1, 1]);

    // LB final has no winnerNext (no grand final).
    const lbFinal = lb.find((m) => m.round === 4)!;
    expect(lbFinal.winnerNextIndex).toBeNull();
  });

  test("8 entrants DOUBLE: WB + LB + GF", () => {
    const plan = buildBracketPlan(8, "DOUBLE");

    expect(plan.hasLoserBracket).toBe(true);
    expect(plan.hasGrandFinal).toBe(true);
    expect(plan.matches.filter((m) => m.section === "GRAND_FINAL")).toHaveLength(1);

    // WB final winner → GF slot 0; LB final winner → GF slot 1.
    const wbFinal = plan.matches.find(
      (m) => m.section === "WINNERS" && m.round === 3,
    )!;
    const lbFinal = plan.matches.find(
      (m) => m.section === "LOSERS" && m.round === 4,
    )!;
    const gf = plan.matches.find((m) => m.section === "GRAND_FINAL")!;
    expect(wbFinal.winnerNextIndex).toBe(gf.index);
    expect(wbFinal.winnerNextSlot).toBe(0);
    expect(lbFinal.winnerNextIndex).toBe(gf.index);
    expect(lbFinal.winnerNextSlot).toBe(1);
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
    expect(standardSeedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
});
