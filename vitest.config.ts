import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { hubDescriptors } from '@queerglobal/hub-edge/vite';
import { defineConfig } from 'vitest/config';

/**
 * Three layers of the test pyramid:
 * - `unit`: Node. Domain classes, admin sessions, error policy and the whole
 *   Application wired to the hub's in-memory repository.
 * - `integration`: inside workerd (Miniflare) with a local D1 database that
 *   has this repository's migrations applied: the real D1 adapter, real
 *   Web Crypto cookie signing, the real composition root.
 * - `e2e`: Node, against a running Worker (`E2E_BASE_URL`; Vite reserves BASE_URL); started and torn
 *   down by scripts/e2e.ts, which also runs the conformance suite.
 */
export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    test: {
      projects: [
        {
          plugins: [hubDescriptors()],
          test: { name: 'unit', include: ['test/unit/**/*.test.ts'], environment: 'node' },
        },
        {
          plugins: [
            hubDescriptors(),
            cloudflareTest({
              miniflare: {
                compatibilityDate: '2026-12-01',
                compatibilityFlags: ['nodejs_compat'],
                d1Databases: ['DB'],
                bindings: { TEST_MIGRATIONS: migrations, ADMIN_TOKEN: 'integration-admin-token-0123456789' },
              },
            }),
          ],
          test: { name: 'integration', include: ['test/integration/**/*.test.ts'], setupFiles: ['test/integration/apply-migrations.ts'] },
        },
        {
          test: { name: 'e2e', include: ['test/e2e/**/*.test.ts'], environment: 'node', testTimeout: 30_000, fileParallelism: false },
        },
      ],
    },
  };
});
