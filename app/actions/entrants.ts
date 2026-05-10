"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { GameFormat, GameStatus } from "@/app/generated/prisma/enums";

const NameField = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => (typeof v === "string" ? v.trim() : ""));

const AddEntrantSchema = z.object({
  gameId: z.string().min(1, "gameId is required"),
  member1: NameField,
  member2: NameField.optional(),
});

const RemoveEntrantSchema = z.object({
  entrantId: z.string().min(1, "entrantId is required"),
});

export async function addEntrant(formData: FormData) {
  const parsed = AddEntrantSchema.safeParse({
    gameId: formData.get("gameId"),
    member1: formData.get("member1"),
    member2: formData.get("member2"),
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid entrant input");
  }

  const { gameId, member1, member2 } = parsed.data;

  const game = await prisma.game.findUnique({
    where: { id: gameId },
    select: {
      id: true,
      slug: true,
      format: true,
      status: true,
      event: { select: { slug: true } },
    },
  });
  if (!game) {
    throw new Error("Game not found");
  }
  if (game.status !== GameStatus.SIGNUPS_OPEN) {
    throw new Error("Signups are closed for this game");
  }

  const memberNames: string[] = [];
  if (game.format === GameFormat.SOLO) {
    if (!member1) {
      throw new Error("A name is required");
    }
    if (member2 && member2.length > 0) {
      throw new Error("Solo games take exactly one name");
    }
    memberNames.push(member1);
  } else {
    if (!member1 || !member2) {
      throw new Error("Pair games require two names");
    }
    memberNames.push(member1, member2);
  }

  const displayName =
    memberNames.length === 1 ? memberNames[0] : `${memberNames[0]} & ${memberNames[1]}`;

  await prisma.$transaction(async (tx) => {
    await tx.entrant.create({
      data: {
        gameId,
        displayName,
        members: {
          create: memberNames.map((name) => ({ name })),
        },
      },
    });
  });

  revalidatePath(`/events/${game.event.slug}/games/${game.slug}`);
}

export async function removeEntrant(formData: FormData) {
  const parsed = RemoveEntrantSchema.safeParse({
    entrantId: formData.get("entrantId"),
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid entrant input");
  }

  const { entrantId } = parsed.data;

  const entrant = await prisma.entrant.findUnique({
    where: { id: entrantId },
    select: {
      id: true,
      game: {
        select: {
          slug: true,
          status: true,
          event: { select: { slug: true } },
        },
      },
    },
  });
  if (!entrant) {
    throw new Error("Entrant not found");
  }
  if (entrant.game.status !== GameStatus.SIGNUPS_OPEN) {
    throw new Error("Signups are closed for this game");
  }

  await prisma.entrant.delete({ where: { id: entrantId } });

  revalidatePath(
    `/events/${entrant.game.event.slug}/games/${entrant.game.slug}`,
  );
}
