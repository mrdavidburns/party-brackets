"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma/client";
import { BracketType, GameFormat, GameStatus } from "@/app/generated/prisma/enums";
import { slugify } from "@/lib/slug";

const AddGameSchema = z.object({
  eventId: z.string().min(1, "eventId is required"),
  name: z.string().trim().min(1, "Game name is required").max(120),
  format: z.enum([GameFormat.SOLO, GameFormat.PAIR]),
  bracketType: z
    .enum([BracketType.SINGLE, BracketType.DOUBLE])
    .default(BracketType.SINGLE),
  playAreas: z.coerce.number().int().min(1).max(8).default(1),
});

const EditGameSchema = z.object({
  gameId: z.string().min(1, "gameId is required"),
  name: z.string().trim().min(1, "Game name is required").max(120),
  format: z.enum([GameFormat.SOLO, GameFormat.PAIR]),
  playAreas: z.coerce.number().int().min(1).max(8).default(1),
  bracketType: z
    .enum([BracketType.SINGLE, BracketType.DOUBLE])
    .default(BracketType.SINGLE),
});

const DeleteGameSchema = z.object({
  gameId: z.string().min(1, "gameId is required"),
});

const SetGameActiveSchema = z.object({
  gameId: z.string().min(1, "gameId is required"),
  isActive: z.coerce.boolean(),
});

export async function addGame(formData: FormData) {
  const parsed = AddGameSchema.safeParse({
    eventId: formData.get("eventId"),
    name: formData.get("name"),
    format: formData.get("format"),
    bracketType: formData.get("bracketType") ?? BracketType.SINGLE,
    playAreas: formData.get("playAreas") ?? 1,
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid game input");
  }

  const { eventId, name, format, bracketType, playAreas } = parsed.data;

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { slug: true },
  });
  if (!event) {
    throw new Error("Event not found");
  }

  const baseSlug = slugify(name);

  let slug = baseSlug;
  let attempt = 1;
  const MAX_ATTEMPTS = 50;

  while (attempt <= MAX_ATTEMPTS) {
    try {
      await prisma.game.create({
        data: {
          eventId,
          name,
          slug,
          format,
          bracketType,
          playAreas,
        },
      });
      break;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        attempt += 1;
        slug = `${baseSlug}-${attempt}`;
        continue;
      }
      throw err;
    }
  }

  if (attempt > MAX_ATTEMPTS) {
    throw new Error("Could not generate a unique slug for this game");
  }

  revalidatePath(`/events/${event.slug}`);
}

export async function editGame(formData: FormData) {
  const parsed = EditGameSchema.safeParse({
    gameId: formData.get("gameId"),
    name: formData.get("name"),
    format: formData.get("format"),
    playAreas: formData.get("playAreas") ?? 1,
    bracketType: formData.get("bracketType") ?? BracketType.SINGLE,
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid game input");
  }

  const { gameId, name, format, playAreas, bracketType } = parsed.data;

  const game = await prisma.game.findUnique({
    where: { id: gameId },
    include: {
      event: { select: { slug: true } },
      _count: { select: { entrants: true } },
    },
  });
  void BracketType; // ensure import retained for the enum coercion above
  if (!game) {
    throw new Error("Game not found");
  }

  const formatChanged = format !== game.format;
  if (formatChanged) {
    if (game.status !== GameStatus.SIGNUPS_OPEN) {
      throw new Error(
        "Cannot change format after bracket has been generated. Reset the bracket first.",
      );
    }
    if (game._count.entrants > 0) {
      throw new Error(
        "Cannot change format while there are entrants. Remove all entrants first.",
      );
    }
  }
  if (bracketType !== game.bracketType && game.status !== GameStatus.SIGNUPS_OPEN) {
    throw new Error(
      "Cannot change bracket type after the bracket has been generated. Reset first.",
    );
  }

  const baseSlug = slugify(name);
  let slug = baseSlug;
  let attempt = 1;
  const MAX_ATTEMPTS = 50;

  while (attempt <= MAX_ATTEMPTS) {
    try {
      await prisma.game.update({
        where: { id: gameId },
        data: { name, format, slug, playAreas, bracketType },
      });
      break;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        attempt += 1;
        slug = `${baseSlug}-${attempt}`;
        continue;
      }
      throw err;
    }
  }

  if (attempt > MAX_ATTEMPTS) {
    throw new Error("Could not generate a unique slug for this game");
  }

  revalidatePath(`/events/${game.event.slug}`);
  revalidatePath(`/events/${game.event.slug}/games/${slug}`);
}

export async function deleteGame(formData: FormData) {
  const parsed = DeleteGameSchema.safeParse({
    gameId: formData.get("gameId"),
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid game input");
  }

  const game = await prisma.game.findUnique({
    where: { id: parsed.data.gameId },
    select: { event: { select: { slug: true } } },
  });
  if (!game) {
    throw new Error("Game not found");
  }

  await prisma.game.delete({ where: { id: parsed.data.gameId } });

  revalidatePath(`/events/${game.event.slug}`);
}

export async function setGameActive(formData: FormData) {
  // The hidden value "true"/"false" comes through as a string from the form.
  const rawIsActive = formData.get("isActive");
  const parsed = SetGameActiveSchema.safeParse({
    gameId: formData.get("gameId"),
    isActive:
      typeof rawIsActive === "string"
        ? rawIsActive === "true" || rawIsActive === "1" || rawIsActive === "on"
        : !!rawIsActive,
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }

  const game = await prisma.game.findUnique({
    where: { id: parsed.data.gameId },
    select: {
      status: true,
      slug: true,
      event: { select: { slug: true } },
    },
  });
  if (!game) {
    throw new Error("Game not found");
  }
  if (parsed.data.isActive && game.status !== GameStatus.BRACKET_GENERATED) {
    throw new Error(
      "Game can only be marked active after a bracket has been generated.",
    );
  }

  await prisma.game.update({
    where: { id: parsed.data.gameId },
    data: { isActive: parsed.data.isActive },
  });

  revalidatePath(`/events/${game.event.slug}`);
  revalidatePath(`/events/${game.event.slug}/games/${game.slug}`);
}
