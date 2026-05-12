"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma/client";
import { slugify } from "@/lib/slug";

const CreateEventSchema = z.object({
  name: z.string().trim().min(1, "Event name is required").max(120),
});

const EditEventSchema = z.object({
  eventId: z.string().min(1, "eventId is required"),
  name: z.string().trim().min(1, "Event name is required").max(120),
});

const DeleteEventSchema = z.object({
  eventId: z.string().min(1, "eventId is required"),
});

export async function createEvent(formData: FormData) {
  const parsed = CreateEventSchema.safeParse({
    name: formData.get("name"),
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid event input");
  }

  const { name } = parsed.data;
  const baseSlug = slugify(name);

  let slug = baseSlug;
  let attempt = 1;
  const MAX_ATTEMPTS = 50;

  while (attempt <= MAX_ATTEMPTS) {
    try {
      await prisma.event.create({
        data: { name, slug },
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
    throw new Error("Could not generate a unique slug for this event");
  }

  revalidatePath("/");
  redirect(`/events/${slug}`);
}

export async function editEvent(formData: FormData) {
  const parsed = EditEventSchema.safeParse({
    eventId: formData.get("eventId"),
    name: formData.get("name"),
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid event input");
  }

  const { eventId, name } = parsed.data;

  const existing = await prisma.event.findUnique({
    where: { id: eventId },
    select: { slug: true },
  });
  if (!existing) {
    throw new Error("Event not found");
  }

  const baseSlug = slugify(name);
  let slug = baseSlug;
  let attempt = 1;
  const MAX_ATTEMPTS = 50;

  while (attempt <= MAX_ATTEMPTS) {
    try {
      await prisma.event.update({
        where: { id: eventId },
        data: { name, slug },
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
    throw new Error("Could not generate a unique slug for this event");
  }

  revalidatePath("/");
  revalidatePath(`/events/${existing.slug}`);
  if (slug !== existing.slug) {
    redirect(`/events/${slug}`);
  }
}

export async function deleteEvent(formData: FormData) {
  const parsed = DeleteEventSchema.safeParse({
    eventId: formData.get("eventId"),
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid event input");
  }

  await prisma.event.delete({ where: { id: parsed.data.eventId } });

  revalidatePath("/");
  redirect("/");
}
