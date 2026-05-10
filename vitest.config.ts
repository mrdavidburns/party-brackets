import { defineConfig } from "vitest/config";

/**
 * Vitest config for party-brackets.
 *
 * - `environment: 'node'` because we test pure logic and a real Prisma client
 *   driven by the better-sqlite3 adapter. No DOM, no React rendering.
 * - `fileParallelism: false` + `maxWorkers: 1` so SQLite (process-local and
 *   serial under the better-sqlite3 driver) sees one writer at a time.
 *   Vitest 4 lifted these out of `poolOptions` to top-level `test`.
 * - `setupFiles` boots a per-process temp DB and runs `prisma migrate deploy`
 *   against it before any test imports `@/lib/prisma`.
 * - `resolve.tsconfigPaths` mirrors the `@/*` alias from tsconfig.json so test
 *   sources can import `@/lib/...` exactly the way app code does. (Vitest 4
 *   handles tsconfig paths natively; no plugin needed.)
 */
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    fileParallelism: false,
    maxWorkers: 1,
  },
});
