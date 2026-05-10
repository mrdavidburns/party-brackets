"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma/client";
import { GameFormat } from "@/app/generated/prisma/enums";
import { slugify } from "@/lib/slug";

const AddGameSchema = z.object({
  eventId: z.string().min(1, "eventId is required"),
  name: z.string().trim().min(1, "Game name is required").max(120),
  format: z.enum([GameFormat.SOLO, GameFormat.PAIR]),
});

export async function addGame(formData: FormData) {
  const parsed = AddGameSchema.safeParse({
    eventId: formData.get("eventId"),
    name: formData.get("name"),
    format: formData.get("format"),
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid game input");
  }

  const { eventId, name, format } = parsed.data;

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
