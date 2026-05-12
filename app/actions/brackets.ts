"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import {
  BracketSection,
  GameStatus,
  BracketType,
} from "@/app/generated/prisma/enums";
import {
  buildBracketPlan,
  shuffle,
  type BracketTypeOption,
  type PlannedMatch,
} from "@/lib/bracket";

const GenerateSchema = z.object({
  gameId: z.string().min(1, "gameId is required"),
});

const ResetSchema = z.object({
  gameId: z.string().min(1, "gameId is required"),
  force: z.boolean().optional().default(false),
});

function sectionToPrisma(section: PlannedMatch["section"]): BracketSection {
  switch (section) {
    case "WINNERS":
      return BracketSection.WINNERS;
    case "LOSERS":
      return BracketSection.LOSERS;
    case "GRAND_FINAL":
      return BracketSection.GRAND_FINAL;
  }
}

/**
 * Build the random bracket for a game.
 *
 * Always writes a winners-bracket single-elim tree. Also writes a losers
 * bracket (and, for `BracketType.DOUBLE`, a grand final) when the entrant
 * count is a power of two and >= 4. For other counts the loser bracket is
 * omitted (plain single-elim) to avoid bye-chain complexity.
 *
 * Matches are inserted in topological order so that every match's
 * `winnerNextMatchId` / `loserNextMatchId` already references an existing
 * row: grand final first, then LB high → low, then WB high → low.
 */
export async function generateBracket(formData: FormData) {
  const parsed = GenerateSchema.safeParse({ gameId: formData.get("gameId") });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const { gameId } = parsed.data;

  const slugs = await prisma.$transaction(async (tx) => {
    const game = await tx.game.findUnique({
      where: { id: gameId },
      select: {
        id: true,
        status: true,
        slug: true,
        bracketType: true,
        event: { select: { slug: true } },
        entrants: { select: { id: true } },
      },
    });

    if (!game) throw new Error("Game not found");
    if (game.status !== GameStatus.SIGNUPS_OPEN) {
      throw new Error(
        "Bracket can only be generated while signups are open. Reset first if you want to redo it.",
      );
    }
    if (game.entrants.length < 2) {
      throw new Error("At least 2 entrants are required to generate a bracket");
    }

    const shuffled = shuffle(game.entrants);
    const seedToEntrantId: (string | undefined)[] = new Array(
      shuffled.length + 1,
    );
    for (let i = 0; i < shuffled.length; i++) {
      const seed = i + 1;
      const entrant = shuffled[i];
      seedToEntrantId[seed] = entrant.id;
      await tx.entrant.update({
        where: { id: entrant.id },
        data: { seed, eliminatedAt: null },
      });
    }

    const bracketType: BracketTypeOption =
      game.bracketType === BracketType.DOUBLE ? "DOUBLE" : "SINGLE";
    const plan = buildBracketPlan(shuffled.length, bracketType);

    const generatedAt = new Date();
    const idByPlanIndex = new Map<number, string>();

    const createOne = async (pm: PlannedMatch) => {
      const winnerNextMatchId =
        pm.winnerNextIndex == null
          ? null
          : (idByPlanIndex.get(pm.winnerNextIndex) ?? null);
      const loserNextMatchId =
        pm.loserNextIndex == null
          ? null
          : (idByPlanIndex.get(pm.loserNextIndex) ?? null);

      const entrantAId =
        pm.entrantSeedA == null
          ? null
          : (seedToEntrantId[pm.entrantSeedA] ?? null);
      const entrantBId =
        pm.entrantSeedB == null
          ? null
          : (seedToEntrantId[pm.entrantSeedB] ?? null);

      const isResolvedBye =
        pm.isBye && pm.section === "WINNERS" && pm.round === 1;

      const created = await tx.match.create({
        data: {
          gameId,
          round: pm.round,
          slot: pm.slot,
          bracketSection: sectionToPrisma(pm.section),
          entrantAId,
          entrantBId,
          winnerEntrantId: isResolvedBye ? entrantAId : null,
          reportedAt: isResolvedBye ? generatedAt : null,
          winnerNextMatchId,
          winnerNextSlot: pm.winnerNextSlot,
          // Byes have no real loser, so clear the loser-routing fields.
          loserNextMatchId: isResolvedBye ? null : loserNextMatchId,
          loserNextSlot: isResolvedBye ? null : pm.loserNextSlot,
        },
        select: { id: true },
      });

      idByPlanIndex.set(pm.index, created.id);
    };

    // Group plan matches by section + round.
    const wbByRound = new Map<number, PlannedMatch[]>();
    const lbByRound = new Map<number, PlannedMatch[]>();
    let gf: PlannedMatch | null = null;
    for (const pm of plan.matches) {
      if (pm.section === "WINNERS") {
        const arr = wbByRound.get(pm.round) ?? [];
        arr.push(pm);
        wbByRound.set(pm.round, arr);
      } else if (pm.section === "LOSERS") {
        const arr = lbByRound.get(pm.round) ?? [];
        arr.push(pm);
        lbByRound.set(pm.round, arr);
      } else {
        gf = pm;
      }
    }

    // 1. Grand final (no successors).
    if (gf) await createOne(gf);

    // 2. LB rounds, highest first.
    const lbRoundsDesc = [...lbByRound.keys()].sort((a, b) => b - a);
    for (const r of lbRoundsDesc) {
      for (const pm of lbByRound.get(r)!) await createOne(pm);
    }

    // 3. WB rounds, highest first.
    const wbRoundsDesc = [...wbByRound.keys()].sort((a, b) => b - a);
    for (const r of wbRoundsDesc) {
      for (const pm of wbByRound.get(r)!) await createOne(pm);
    }

    await tx.game.update({
      where: { id: gameId },
      data: { status: GameStatus.BRACKET_GENERATED },
    });

    return { eventSlug: game.event.slug, gameSlug: game.slug };
  });

  revalidatePath(`/events/${slugs.eventSlug}/games/${slugs.gameSlug}`);
  revalidatePath(`/events/${slugs.eventSlug}`);
}

export async function resetBracket(formData: FormData) {
  const forceRaw = formData.get("force");
  const force = forceRaw === "true" || forceRaw === "1" || forceRaw === "on";

  const parsed = ResetSchema.safeParse({
    gameId: formData.get("gameId"),
    force,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const { gameId, force: confirmedForce } = parsed.data;

  const slugs = await prisma.$transaction(async (tx) => {
    const game = await tx.game.findUnique({
      where: { id: gameId },
      select: {
        id: true,
        status: true,
        slug: true,
        event: { select: { slug: true } },
      },
    });

    if (!game) throw new Error("Game not found");
    if (game.status === GameStatus.COMPLETE && !confirmedForce) {
      throw new Error(
        "This bracket is already complete. Pass force=true to reset and discard the result.",
      );
    }

    await tx.match.deleteMany({ where: { gameId } });
    await tx.entrant.updateMany({
      where: { gameId },
      data: { seed: null, eliminatedAt: null },
    });
    await tx.game.update({
      where: { id: gameId },
      data: { status: GameStatus.SIGNUPS_OPEN, isActive: false },
    });

    return { eventSlug: game.event.slug, gameSlug: game.slug };
  });

  revalidatePath(`/events/${slugs.eventSlug}/games/${slugs.gameSlug}`);
  revalidatePath(`/events/${slugs.eventSlug}`);
}
