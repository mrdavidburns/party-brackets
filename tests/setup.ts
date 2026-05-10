import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, vi } from "vitest";

/**
 * Per-process integration test bootstrap.
 *
 * Runs once before any test imports a module that touches Prisma. The order is
 * critical: we must set `process.env.DATABASE_URL` BEFORE the singleton in
 * `lib/prisma.ts` instantiates a `PrismaClient`, otherwise it'll latch onto
 * `prisma/dev.db` and we'd be writing test rows into the dev database.
 *
 * Vitest evaluates `setupFiles` top-level code before the test file's imports
 * are resolved, so doing the work here (NOT inside `beforeAll`) is what makes
 * the singleton see the right URL.
 *
 * `prisma migrate deploy` is run against the temp DB to materialise the schema.
 * We use the CLI rather than a programmatic API because Prisma 7 doesn't ship
 * a stable JS export for migrate deploy, and the CLI is the documented path.
 *
 * `next/cache` is stubbed because the server actions call `revalidatePath`,
 * which throws "only available in a Server Component" outside of the Next
 * runtime. The tests don't care about cache invalidation; they only care about
 * the DB transitions.
 */

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T>(fn: T) => fn,
  unstable_noStore: () => {},
}));

const tmpRoot = mkdtempSync(join(tmpdir(), "pb-test-"));
const dbPath = join(tmpRoot, "test.db");
process.env.DATABASE_URL = `file:${dbPath}`;

// Migrate the freshly created DB. `prisma.config.ts` calls `dotenv/config`
// which does not override an already-set env var, so our DATABASE_URL wins.
execSync("npx prisma migrate deploy", {
  stdio: "pipe",
  env: process.env,
});

afterAll(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
});
