import { afterEach, describe, expect, test } from "vitest";

import { prisma } from "@/lib/prisma";
import { generateBracket } from "@/app/actions/brackets";
import {
  reportMatchResult,
  undoMatchResult,
} from "@/app/actions/results";
import { BracketSection, GameStatus } from "@/app/generated/prisma/enums";

/**
 * Integration tests for the result-entry flow.
 *
 * Uses 4 entrants which triggers LB generation (4 is a power of two >= 4).
 * The game is therefore only complete when BOTH the WB final AND the LB
 * final have been reported.
 */

function makeReportFormData(matchId: string, winnerEntrantId: string): FormData {
  const fd = new FormData();
  fd.set("matchId", matchId);
  fd.set("winnerEntrantId", winnerEntrantId);
  return fd;
}

function makeIdFormData(name: string, id: string): FormData {
  const fd = new FormData();
  fd.set(name, id);
  return fd;
}

let eventCounter = 0;

async function seedFourEntrantBracket() {
  eventCounter += 1;
  const event = await prisma.event.create({
    data: {
      name: `Test Event ${eventCounter}`,
      slug: `test-event-${eventCounter}-${Date.now()}`,
    },
  });
  const game = await prisma.game.create({
    data: {
      eventId: event.id,
      slug: "g",
      name: "Test Game",
      format: "SOLO",
    },
  });
  const entrantNames = ["Alice", "Bob", "Carol", "Dave"];
  const entrants = await Promise.all(
    entrantNames.map((displayName) =>
      prisma.entrant.create({
        data: { gameId: game.id, displayName },
      }),
    ),
  );

  await generateBracket(makeIdFormData("gameId", game.id));

  const matches = await prisma.match.findMany({
    where: { gameId: game.id },
    orderBy: [{ bracketSection: "asc" }, { round: "asc" }, { slot: "asc" }],
  });
  const wb = matches.filter((m) => m.bracketSection === BracketSection.WINNERS);
  const lb = matches.filter((m) => m.bracketSection === BracketSection.LOSERS);
  const wbR1 = wb.filter((m) => m.round === 1);
  const wbFinal = wb.find((m) => m.round === 2)!;
  const lbR1 = lb.filter((m) => m.round === 1);
  const lbFinal = lb.find((m) => m.round === 2)!;

  return { event, game, entrants, matches, wb, lb, wbR1, wbFinal, lbR1, lbFinal };
}

afterEach(async () => {
  await prisma.match.deleteMany({});
  await prisma.entrantMember.deleteMany({});
  await prisma.entrant.deleteMany({});
  await prisma.game.deleteMany({});
  await prisma.event.deleteMany({});
});

describe("reportMatchResult", () => {
  test("happy path: WB R1 winner advances; loser drops to LB (not eliminated yet)", async () => {
    const { game, wbR1, wbFinal, lbR1 } = await seedFourEntrantBracket();
    expect(wbR1).toHaveLength(2);
    const m = wbR1[0];
    expect(m.entrantAId).not.toBeNull();
    expect(m.entrantBId).not.toBeNull();

    const winnerId = m.entrantAId!;
    const loserId = m.entrantBId!;

    await reportMatchResult(makeReportFormData(m.id, winnerId));

    const updated = await prisma.match.findUniqueOrThrow({ where: { id: m.id } });
    expect(updated.winnerEntrantId).toBe(winnerId);
    expect(updated.reportedAt).not.toBeNull();

    // Winner now in WB final slot.
    const updatedFinal = await prisma.match.findUniqueOrThrow({
      where: { id: wbFinal.id },
    });
    const wbSlotField = m.winnerNextSlot === 0 ? "entrantAId" : "entrantBId";
    expect(updatedFinal[wbSlotField as "entrantAId" | "entrantBId"]).toBe(winnerId);

    // Loser dropped into LB R1, NOT eliminated yet (still in the LB).
    expect(m.loserNextMatchId).not.toBeNull();
    const lbDrop = await prisma.match.findUniqueOrThrow({
      where: { id: m.loserNextMatchId! },
    });
    const lbSlotField = m.loserNextSlot === 0 ? "entrantAId" : "entrantBId";
    expect(lbDrop[lbSlotField as "entrantAId" | "entrantBId"]).toBe(loserId);

    const loser = await prisma.entrant.findUniqueOrThrow({
      where: { id: loserId },
    });
    expect(loser.eliminatedAt).toBeNull();

    // Verify LB R1 lookup is valid (loser landed in a real LB R1 row).
    expect(lbR1.some((x) => x.id === lbDrop.id)).toBe(true);

    // Game still in progress.
    const g = await prisma.game.findUniqueOrThrow({ where: { id: game.id } });
    expect(g.status).toBe(GameStatus.BRACKET_GENERATED);
  });

  test("race condition: two parallel reports on the same match — exactly one fulfils", async () => {
    const { wbR1 } = await seedFourEntrantBracket();
    const m = wbR1[0];
    const aliceId = m.entrantAId!;
    const bobId = m.entrantBId!;

    const results = await Promise.allSettled([
      reportMatchResult(makeReportFormData(m.id, aliceId)),
      reportMatchResult(makeReportFormData(m.id, bobId)),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const rej = rejected[0] as PromiseRejectedResult;
    const reasonMessage =
      rej.reason instanceof Error ? rej.reason.message : String(rej.reason);
    expect(reasonMessage).toMatch(/already reported/i);
  });

  test("game becomes COMPLETE only after both WB final and LB final are reported", async () => {
    const { game, wbR1, wbFinal, lbR1, lbFinal } = await seedFourEntrantBracket();

    // 1) Both WB R1 matches: entrantA wins each.
    for (const m of wbR1) {
      await reportMatchResult(makeReportFormData(m.id, m.entrantAId!));
    }
    // 2) WB final: pick whichever entrant lands in slot A.
    const wbFinalLoaded = await prisma.match.findUniqueOrThrow({
      where: { id: wbFinal.id },
    });
    await reportMatchResult(
      makeReportFormData(wbFinal.id, wbFinalLoaded.entrantAId!),
    );

    // Game NOT complete yet — LB final still pending.
    let g = await prisma.game.findUniqueOrThrow({ where: { id: game.id } });
    expect(g.status).toBe(GameStatus.BRACKET_GENERATED);

    // 3) Resolve LB R1: should be fully populated by WB R1 losers.
    const lbR1Loaded = await prisma.match.findMany({
      where: { id: { in: lbR1.map((x) => x.id) } },
    });
    for (const m of lbR1Loaded) {
      expect(m.entrantAId).not.toBeNull();
      expect(m.entrantBId).not.toBeNull();
      await reportMatchResult(makeReportFormData(m.id, m.entrantAId!));
    }

    // 4) LB final: now has LB R1 winner + WB final loser.
    const lbFinalLoaded = await prisma.match.findUniqueOrThrow({
      where: { id: lbFinal.id },
    });
    expect(lbFinalLoaded.entrantAId).not.toBeNull();
    expect(lbFinalLoaded.entrantBId).not.toBeNull();
    await reportMatchResult(
      makeReportFormData(lbFinal.id, lbFinalLoaded.entrantAId!),
    );

    // Now the game is complete.
    g = await prisma.game.findUniqueOrThrow({ where: { id: game.id } });
    expect(g.status).toBe(GameStatus.COMPLETE);
  });
});

describe("undoMatchResult", () => {
  test("allowed when downstream WB and LB matches are unreported", async () => {
    const { wbR1, wbFinal } = await seedFourEntrantBracket();
    const m = wbR1[0];
    const winnerId = m.entrantAId!;
    const loserId = m.entrantBId!;

    await reportMatchResult(makeReportFormData(m.id, winnerId));

    await undoMatchResult(makeIdFormData("matchId", m.id));

    const undone = await prisma.match.findUniqueOrThrow({ where: { id: m.id } });
    expect(undone.winnerEntrantId).toBeNull();
    expect(undone.reportedAt).toBeNull();

    // WB final slot cleared.
    const finalAfter = await prisma.match.findUniqueOrThrow({
      where: { id: wbFinal.id },
    });
    const slotField = m.winnerNextSlot === 0 ? "entrantAId" : "entrantBId";
    expect(finalAfter[slotField as "entrantAId" | "entrantBId"]).toBeNull();

    // LB drop slot cleared.
    const lbDrop = await prisma.match.findUniqueOrThrow({
      where: { id: m.loserNextMatchId! },
    });
    const lbSlotField = m.loserNextSlot === 0 ? "entrantAId" : "entrantBId";
    expect(lbDrop[lbSlotField as "entrantAId" | "entrantBId"]).toBeNull();

    // Loser un-eliminated (was never eliminated in this scenario, but verify).
    const loser = await prisma.entrant.findUniqueOrThrow({
      where: { id: loserId },
    });
    expect(loser.eliminatedAt).toBeNull();
  });

  test("blocked when downstream WB match has already been reported", async () => {
    const { wbR1, wbFinal } = await seedFourEntrantBracket();
    for (const m of wbR1) {
      await reportMatchResult(makeReportFormData(m.id, m.entrantAId!));
    }
    const wbFinalLoaded = await prisma.match.findUniqueOrThrow({
      where: { id: wbFinal.id },
    });
    await reportMatchResult(
      makeReportFormData(wbFinal.id, wbFinalLoaded.entrantAId!),
    );

    const targetR1 = wbR1[0];
    await expect(
      undoMatchResult(makeIdFormData("matchId", targetR1.id)),
    ).rejects.toThrow(/later match has already been reported/i);
  });
});
