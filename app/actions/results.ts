"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { GameStatus } from "@/app/generated/prisma/enums";

const ReportSchema = z.object({
  matchId: z.string().min(1, "matchId is required"),
  winnerEntrantId: z.string().min(1, "winnerEntrantId is required"),
});

const UndoSchema = z.object({
  matchId: z.string().min(1, "matchId is required"),
});

/**
 * Report a winner for a played match.
 *
 * Race-safe: the actual write is gated on `winnerEntrantId IS NULL`, so a
 * second concurrent click for the same match no-ops cleanly and surfaces a
 * "Match already reported" error. The full flow (eliminate loser, advance
 * winner into the next match's slot OR mark the game complete if this is the
 * final) runs inside a single `prisma.$transaction`.
 *
 * Bye matches are pre-resolved at generation time (one entrant null, winner
 * already set), so they should never reach this action — we reject them here
 * defensively.
 */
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
        entrantAId: true,
        entrantBId: true,
        winnerEntrantId: true,
        winnerNextMatchId: true,
        winnerNextSlot: true,
        game: {
          select: {
            slug: true,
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
      // Bye matches are pre-resolved at generation; they should never be
      // reportable through this action.
      throw new Error("Match is not playable yet");
    }
    if (
      winnerEntrantId !== match.entrantAId &&
      winnerEntrantId !== match.entrantBId
    ) {
      throw new Error("Winner is not a participant in this match");
    }

    // Race-safe write: only succeeds if no winner has been recorded yet.
    // `update` doesn't compile here because `winnerEntrantId` isn't part of
    // the unique-where input; `updateMany` accepts arbitrary filters and
    // returns a count we can use to detect "someone else got there first".
    const reportedAt = new Date();
    const { count } = await tx.match.updateMany({
      where: { id: matchId, winnerEntrantId: null },
      data: { winnerEntrantId, reportedAt },
    });
    if (count === 0) {
      throw new Error("Match already reported");
    }

    // Eliminate the loser.
    const loserId =
      winnerEntrantId === match.entrantAId
        ? match.entrantBId
        : match.entrantAId;
    await tx.entrant.update({
      where: { id: loserId },
      data: { eliminatedAt: reportedAt },
    });

    // Advance the winner OR complete the game.
    if (match.winnerNextMatchId && match.winnerNextSlot != null) {
      const slotData =
        match.winnerNextSlot === 0
          ? { entrantAId: winnerEntrantId }
          : { entrantBId: winnerEntrantId };
      await tx.match.update({
        where: { id: match.winnerNextMatchId },
        data: slotData,
      });
    } else {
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

/**
 * Undo a reported match result.
 *
 * Only safe while the downstream match (if any) has not yet been reported —
 * otherwise we'd have to unwind a chain of advancements. If this match was
 * the final, the game's status is reverted from `COMPLETE` back to
 * `BRACKET_GENERATED`. Loser's `eliminatedAt` is cleared. Whole flow is one
 * `prisma.$transaction`.
 */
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
        entrantAId: true,
        entrantBId: true,
        winnerEntrantId: true,
        winnerNextMatchId: true,
        winnerNextSlot: true,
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
      // Clear the slot this match's winner had populated.
      const slotData =
        match.winnerNextSlot === 0
          ? { entrantAId: null }
          : { entrantBId: null };
      await tx.match.update({
        where: { id: next.id },
        data: slotData,
      });
    } else {
      // No downstream → this was the final. Revert game status.
      await tx.game.update({
        where: { id: match.gameId },
        data: { status: GameStatus.BRACKET_GENERATED },
      });
    }

    // Clear the loser's elimination timestamp.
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

    // Clear the result on this match.
    await tx.match.update({
      where: { id: matchId },
      data: { winnerEntrantId: null, reportedAt: null },
    });

    return {
      eventSlug: match.game.event.slug,
      gameSlug: match.game.slug,
    };
  });

  revalidatePath(`/events/${slugs.eventSlug}/games/${slugs.gameSlug}`);
  revalidatePath(`/events/${slugs.eventSlug}`);
}
