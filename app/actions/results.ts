"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import {
  BracketSection,
  BracketType,
  GameStatus,
} from "@/app/generated/prisma/enums";

const ReportSchema = z.object({
  matchId: z.string().min(1, "matchId is required"),
  winnerEntrantId: z.string().min(1, "winnerEntrantId is required"),
});

const UndoSchema = z.object({
  matchId: z.string().min(1, "matchId is required"),
});

/**
 * Decide whether the loser of a freshly-reported match should be marked
 * `eliminatedAt` now. With a loser bracket present, WB losers drop to LB and
 * are only eliminated after they lose IN the LB. GF losers are 2nd place but
 * still finished, so we treat them as eliminated.
 */
function loserIsEliminated(args: {
  section: BracketSection;
  bracketType: BracketType;
  loserDropsToLB: boolean;
}): boolean {
  if (args.section === BracketSection.LOSERS) return true;
  if (args.section === BracketSection.GRAND_FINAL) return true;
  // WINNERS: eliminate only if the loser has no downstream LB landing.
  return !args.loserDropsToLB;
}

/**
 * Whether reporting this match should flip `Game.status` to COMPLETE.
 *
 * Rules:
 *  - DOUBLE bracketType: complete when the grand final is reported.
 *  - SINGLE bracketType WITH a loser bracket: complete when BOTH the WB
 *    final and the LB final are reported.
 *  - SINGLE bracketType WITHOUT a loser bracket: complete when the WB
 *    final is reported.
 */
async function computeIsGameComplete(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  gameId: string,
): Promise<boolean> {
  const game = await tx.game.findUnique({
    where: { id: gameId },
    select: { bracketType: true },
  });
  if (!game) return false;

  if (game.bracketType === BracketType.DOUBLE) {
    const gf = await tx.match.findFirst({
      where: { gameId, bracketSection: BracketSection.GRAND_FINAL },
      select: { winnerEntrantId: true },
    });
    // If a GF exists, completion = GF reported.
    if (gf) return gf.winnerEntrantId != null;
    // No GF (entrant count not in {4,8,16,32}): fall through to single-elim
    // completion (WB final + any LB final, e.g. 3rd-place playoff).
  }

  // WB final = WB match with winnerNextMatchId IS NULL.
  const wbFinal = await tx.match.findFirst({
    where: {
      gameId,
      bracketSection: BracketSection.WINNERS,
      winnerNextMatchId: null,
    },
    select: { winnerEntrantId: true },
  });
  if (!wbFinal || wbFinal.winnerEntrantId == null) return false;

  // If no LB exists for this game, WB final alone completes it.
  const lbCount = await tx.match.count({
    where: { gameId, bracketSection: BracketSection.LOSERS },
  });
  if (lbCount === 0) return true;

  const lbFinal = await tx.match.findFirst({
    where: {
      gameId,
      bracketSection: BracketSection.LOSERS,
      winnerNextMatchId: null,
    },
    select: { winnerEntrantId: true },
  });
  return !!lbFinal && lbFinal.winnerEntrantId != null;
}

export async function reportMatchResult(formData: FormData) {
  const parsed = ReportSchema.safeParse({
    matchId: formData.get("matchId"),
    winnerEntrantId: formData.get("winnerEntrantId"),
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const { matchId, winnerEntrantId } = parsed.data;

  const slugs = await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({
      where: { id: matchId },
      select: {
        id: true,
        gameId: true,
        bracketSection: true,
        entrantAId: true,
        entrantBId: true,
        winnerEntrantId: true,
        winnerNextMatchId: true,
        winnerNextSlot: true,
        loserNextMatchId: true,
        loserNextSlot: true,
        game: {
          select: {
            slug: true,
            bracketType: true,
            event: { select: { slug: true } },
          },
        },
      },
    });
    if (!match) throw new Error("Match not found");

    if (match.winnerEntrantId) {
      throw new Error("Match already reported");
    }
    if (!match.entrantAId || !match.entrantBId) {
      throw new Error("Match is not playable yet");
    }
    if (
      winnerEntrantId !== match.entrantAId &&
      winnerEntrantId !== match.entrantBId
    ) {
      throw new Error("Winner is not a participant in this match");
    }

    const reportedAt = new Date();
    const { count } = await tx.match.updateMany({
      where: { id: matchId, winnerEntrantId: null },
      data: { winnerEntrantId, reportedAt },
    });
    if (count === 0) {
      throw new Error("Match already reported");
    }

    const loserId =
      winnerEntrantId === match.entrantAId
        ? match.entrantBId
        : match.entrantAId;

    // Eliminate the loser only when they have nowhere else to play.
    const shouldEliminate = loserIsEliminated({
      section: match.bracketSection,
      bracketType: match.game.bracketType,
      loserDropsToLB: match.loserNextMatchId != null,
    });
    if (shouldEliminate) {
      await tx.entrant.update({
        where: { id: loserId },
        data: { eliminatedAt: reportedAt },
      });
    }

    // Advance the winner (if there is a winnerNext slot).
    if (match.winnerNextMatchId && match.winnerNextSlot != null) {
      const winnerSlotData =
        match.winnerNextSlot === 0
          ? { entrantAId: winnerEntrantId }
          : { entrantBId: winnerEntrantId };
      await tx.match.update({
        where: { id: match.winnerNextMatchId },
        data: winnerSlotData,
      });
    }

    // Drop the loser into LB (only present on WB matches with a loser path).
    if (match.loserNextMatchId && match.loserNextSlot != null) {
      const loserSlotData =
        match.loserNextSlot === 0
          ? { entrantAId: loserId }
          : { entrantBId: loserId };
      await tx.match.update({
        where: { id: match.loserNextMatchId },
        data: loserSlotData,
      });
    }

    // Check whether the game is now complete.
    const isComplete = await computeIsGameComplete(tx, match.gameId);
    if (isComplete) {
      await tx.game.update({
        where: { id: match.gameId },
        data: { status: GameStatus.COMPLETE },
      });
    }

    return {
      eventSlug: match.game.event.slug,
      gameSlug: match.game.slug,
    };
  });

  revalidatePath(`/events/${slugs.eventSlug}/games/${slugs.gameSlug}`);
  revalidatePath(`/events/${slugs.eventSlug}`);
}

export async function undoMatchResult(formData: FormData) {
  const parsed = UndoSchema.safeParse({
    matchId: formData.get("matchId"),
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const { matchId } = parsed.data;

  const slugs = await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({
      where: { id: matchId },
      select: {
        id: true,
        gameId: true,
        bracketSection: true,
        entrantAId: true,
        entrantBId: true,
        winnerEntrantId: true,
        winnerNextMatchId: true,
        winnerNextSlot: true,
        loserNextMatchId: true,
        loserNextSlot: true,
        game: {
          select: {
            slug: true,
            event: { select: { slug: true } },
          },
        },
      },
    });
    if (!match) throw new Error("Match not found");
    if (!match.winnerEntrantId) {
      throw new Error("Match has no result to undo");
    }

    // Refuse if the winner-next match has already been reported.
    if (match.winnerNextMatchId) {
      const next = await tx.match.findUnique({
        where: { id: match.winnerNextMatchId },
        select: { id: true, winnerEntrantId: true },
      });
      if (!next) throw new Error("Downstream match not found");
      if (next.winnerEntrantId) {
        throw new Error(
          "Cannot undo: a later match has already been reported",
        );
      }
      const slotData =
        match.winnerNextSlot === 0
          ? { entrantAId: null }
          : { entrantBId: null };
      await tx.match.update({ where: { id: next.id }, data: slotData });
    }

    // Refuse if the loser-next match has already been reported.
    if (match.loserNextMatchId) {
      const lbNext = await tx.match.findUnique({
        where: { id: match.loserNextMatchId },
        select: { id: true, winnerEntrantId: true },
      });
      if (lbNext?.winnerEntrantId) {
        throw new Error(
          "Cannot undo: a later loser-bracket match has already been reported",
        );
      }
      if (lbNext) {
        const lbSlotData =
          match.loserNextSlot === 0
            ? { entrantAId: null }
            : { entrantBId: null };
        await tx.match.update({ where: { id: lbNext.id }, data: lbSlotData });
      }
    }

    const loserId =
      match.winnerEntrantId === match.entrantAId
        ? match.entrantBId
        : match.entrantAId;
    if (loserId) {
      await tx.entrant.update({
        where: { id: loserId },
        data: { eliminatedAt: null },
      });
    }

    await tx.match.update({
      where: { id: matchId },
      data: { winnerEntrantId: null, reportedAt: null },
    });

    // Revert game completion if applicable.
    const stillComplete = await computeIsGameComplete(tx, match.gameId);
    if (!stillComplete) {
      await tx.game.update({
        where: { id: match.gameId },
        data: { status: GameStatus.BRACKET_GENERATED },
      });
    }

    return {
      eventSlug: match.game.event.slug,
      gameSlug: match.game.slug,
    };
  });

  revalidatePath(`/events/${slugs.eventSlug}/games/${slugs.gameSlug}`);
  revalidatePath(`/events/${slugs.eventSlug}`);
}
