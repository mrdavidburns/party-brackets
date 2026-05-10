import { afterEach, describe, expect, test } from "vitest";

import { prisma } from "@/lib/prisma";
import { generateBracket } from "@/app/actions/brackets";
import {
  reportMatchResult,
  undoMatchResult,
} from "@/app/actions/results";
import { GameStatus } from "@/app/generated/prisma/enums";

/**
 * Integration tests for the result-entry flow.
 *
 * The interesting behaviour — race-safe `updateMany`, transactional
 * advancement, COMPLETE flip on the final, undo guard against downstream
 * reports — only manifests against a real DB. Mocking Prisma here would test
 * the mock, not the code, so each test seeds rows through the actual client
 * (driven by `lib/prisma.ts` against the per-process temp SQLite DB set up in
 * `tests/setup.ts`).
 *
 * The server actions take `FormData`. We wrap the boilerplate in tiny helpers
 * so test bodies stay readable.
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

/**
 * Seed a fresh event + game + 4 entrants, generate a bracket. Returns the
 * created records plus a `r1Matches` / `final` shortcut for convenience.
 */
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
    orderBy: [{ round: "asc" }, { slot: "asc" }],
  });
  const r1Matches = matches.filter((m) => m.round === 1);
  const final = matches.find((m) => m.round === 2)!;

  return { event, game, entrants, matches, r1Matches, final };
}

afterEach(async () => {
  // Cascade order matters; clear children first to be explicit.
  await prisma.match.deleteMany({});
  await prisma.entrantMember.deleteMany({});
  await prisma.entrant.deleteMany({});
  await prisma.game.deleteMany({});
  await prisma.event.deleteMany({});
});

describe("reportMatchResult", () => {
  test("happy path: round-1 winner advances into round 2 and loser is eliminated", async () => {
    const { game, r1Matches, final } = await seedFourEntrantBracket();
    expect(r1Matches).toHaveLength(2);
    const m = r1Matches[0];
    // Both slots must be populated (4 entrants, no byes).
    expect(m.entrantAId).not.toBeNull();
    expect(m.entrantBId).not.toBeNull();

    const winnerId = m.entrantAId!;
    const loserId = m.entrantBId!;

    await reportMatchResult(makeReportFormData(m.id, winnerId));

    const updated = await prisma.match.findUniqueOrThrow({
      where: { id: m.id },
    });
    expect(updated.winnerEntrantId).toBe(winnerId);
    expect(updated.reportedAt).not.toBeNull();

    // Winner is now in the final's correct slot.
    const updatedFinal = await prisma.match.findUniqueOrThrow({
      where: { id: final.id },
    });
    const expectedSlotField =
      m.winnerNextSlot === 0 ? "entrantAId" : "entrantBId";
    expect(updatedFinal[expectedSlotField as "entrantAId" | "entrantBId"]).toBe(
      winnerId,
    );

    // Loser flagged eliminated.
    const loser = await prisma.entrant.findUniqueOrThrow({
      where: { id: loserId },
    });
    expect(loser.eliminatedAt).not.toBeNull();

    // Game still in progress.
    const g = await prisma.game.findUniqueOrThrow({ where: { id: game.id } });
    expect(g.status).toBe(GameStatus.BRACKET_GENERATED);
  });

  test("race condition: two parallel reports on the same match — exactly one fulfils", async () => {
    const { r1Matches } = await seedFourEntrantBracket();
    const m = r1Matches[0];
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

    // Whichever entrant won, exactly that one ended up in the DB.
    const updated = await prisma.match.findUniqueOrThrow({
      where: { id: m.id },
    });
    expect(updated.winnerEntrantId).not.toBeNull();
    expect([aliceId, bobId]).toContain(updated.winnerEntrantId);
  });

  test("reporting the final flips Game.status to COMPLETE", async () => {
    const { game, r1Matches, final } = await seedFourEntrantBracket();

    // Resolve both round-1 matches first so the final has both slots filled.
    for (const m of r1Matches) {
      await reportMatchResult(makeReportFormData(m.id, m.entrantAId!));
    }

    const finalLoaded = await prisma.match.findUniqueOrThrow({
      where: { id: final.id },
    });
    expect(finalLoaded.entrantAId).not.toBeNull();
    expect(finalLoaded.entrantBId).not.toBeNull();

    // Pick whichever slot is actually populated to declare winner.
    const championId = finalLoaded.entrantAId!;
    await reportMatchResult(makeReportFormData(final.id, championId));

    const g = await prisma.game.findUniqueOrThrow({ where: { id: game.id } });
    expect(g.status).toBe(GameStatus.COMPLETE);

    const finalAfter = await prisma.match.findUniqueOrThrow({
      where: { id: final.id },
    });
    expect(finalAfter.winnerEntrantId).toBe(championId);
  });
});

describe("undoMatchResult", () => {
  test("allowed when downstream match has not yet been reported", async () => {
    const { r1Matches, final } = await seedFourEntrantBracket();
    const m = r1Matches[0];
    const winnerId = m.entrantAId!;
    const loserId = m.entrantBId!;

    await reportMatchResult(makeReportFormData(m.id, winnerId));

    // Downstream final still unreported — undo is permitted.
    await undoMatchResult(makeIdFormData("matchId", m.id));

    const undone = await prisma.match.findUniqueOrThrow({
      where: { id: m.id },
    });
    expect(undone.winnerEntrantId).toBeNull();
    expect(undone.reportedAt).toBeNull();

    // The slot in the final that the winner had been placed in is now clear.
    const finalAfter = await prisma.match.findUniqueOrThrow({
      where: { id: final.id },
    });
    const slotField = m.winnerNextSlot === 0 ? "entrantAId" : "entrantBId";
    expect(finalAfter[slotField as "entrantAId" | "entrantBId"]).toBeNull();

    // Loser un-eliminated.
    const loser = await prisma.entrant.findUniqueOrThrow({
      where: { id: loserId },
    });
    expect(loser.eliminatedAt).toBeNull();
  });

  test("blocked when downstream match has already been reported", async () => {
    const { r1Matches, final } = await seedFourEntrantBracket();
    // Resolve both round-1 matches to populate the final.
    for (const m of r1Matches) {
      await reportMatchResult(makeReportFormData(m.id, m.entrantAId!));
    }

    // Then resolve the final.
    const finalLoaded = await prisma.match.findUniqueOrThrow({
      where: { id: final.id },
    });
    await reportMatchResult(
      makeReportFormData(final.id, finalLoaded.entrantAId!),
    );

    // Now undoing a round-1 match must fail because the final is reported.
    const targetR1 = r1Matches[0];
    await expect(
      undoMatchResult(makeIdFormData("matchId", targetR1.id)),
    ).rejects.toThrow(/later match has already been reported/i);

    // Round-1 winner is still in place.
    const stillWon = await prisma.match.findUniqueOrThrow({
      where: { id: targetR1.id },
    });
    expect(stillWon.winnerEntrantId).not.toBeNull();
  });
});
