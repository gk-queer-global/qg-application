/**
 * End-to-end tests against the real Worker:
 *   1. production build (`react-router build`), unless --no-build
 *   2. fresh local D1 in a temp directory, migrations applied with wrangler
 *   3. `wrangler dev` on the build, with a random ADMIN_TOKEN
 *   4. hub-framework's conformance suite (fails on any failed case;
 *      report in conformance-report.json)
 *   5. HTML-level page tests (vitest project `e2e`): real GET/POST,
 *      redirects followed, content asserted
 *
 *   node scripts/e2e.ts [--no-build] [--port 8799]
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalWorker, run } from './lib/local-worker.ts';

const projectDir = fileURLToPath(new URL('../', import.meta.url));
const runnerDir = join(projectDir, 'vendor/hub-framework/conformance/runner');
const portFlag = process.argv.indexOf('--port');
const port = portFlag > 0 ? Number(process.argv[portFlag + 1]) : Number(process.env['E2E_PORT'] ?? 8799);
const adminToken = `e2e-${randomBytes(18).toString('hex')}`;
const persistTo = await mkdtemp(join(tmpdir(), 'qg-e2e-'));
const worker = new LocalWorker({ projectDir, port, persistTo, adminToken });
const timings: Record<string, number> = {};
const timed = async (name: string, work: () => Promise<void>) => {
  const started = performance.now();
  await work();
  timings[name] = Math.round(performance.now() - started);
};

let failed = false;
try {
  if (!process.argv.includes('--no-build')) await timed('build', () => run('npm', ['run', 'build'], { cwd: projectDir }));
  await timed('migrate', () => worker.migrate());
  await timed('start', () => worker.start());
  if (!existsSync(join(runnerDir, 'node_modules'))) await run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: runnerDir });
  await timed('conformance', () =>
    run('node', ['bin/conformance.ts', '--base-url', worker.baseUrl, '--cases', '../cases', '--report', join(projectDir, 'conformance-report.json')], {
      cwd: runnerDir,
      env: { ADMIN_TOKEN: adminToken },
    }),
  );
  await timed('pages', () => run(join(projectDir, 'node_modules/.bin/vitest'), ['run', '--project', 'e2e'], { cwd: projectDir, env: { E2E_BASE_URL: worker.baseUrl, ADMIN_TOKEN: adminToken } }));
} catch (error) {
  failed = true;
  console.error(error instanceof Error ? error.message : error);
  if (worker.output) console.error(`--- wrangler dev output ---\n${worker.output.slice(-4000)}`);
} finally {
  await worker.stop();
  await rm(persistTo, { recursive: true, force: true });
}
console.log(`e2e timings (ms): ${JSON.stringify(timings)}`);
process.exit(failed ? 1 : 0);
