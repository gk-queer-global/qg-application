/**
 * Deploys the Worker to a named target and checks it is live.
 *
 *   node scripts/deploy.ts --target staging
 *
 * Needs in the environment:
 *   CLOUDFLARE_API_TOKEN  read by wrangler (the account id is in wrangler.jsonc)
 *   ADMIN_TOKEN           the Worker's admin token (at least 32 characters)
 *   STAGING_PASSWORD      independent HTTP Basic password for the reviewer
 *
 * Steps: build for the target's Cloudflare environment, apply D1 migrations
 * remotely, deploy with both Worker secrets uploaded alongside, wait for /health,
 * check the signed-out challenge and authenticated home page.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DeployPipeline, DeployStepFailed } from './lib/deploy/deploy-pipeline.ts';
import { deployTargets } from './lib/deploy/deploy-target.ts';
import { consoleLogger, FetchHttpProbe, SpawnCommandRunner, systemClock, TempSecretsFiles } from './lib/deploy/node-adapters.ts';

// Continue accepting the previous read-only flag for existing callers.
const { values } = parseArgs({ options: { target: { type: 'string' }, 'no-conformance': { type: 'boolean', default: false } } });
if (!values.target) {
  console.error(`usage: node scripts/deploy.ts --target <${deployTargets.names.join('|')}>`);
  process.exit(2);
}
const missing = ['CLOUDFLARE_API_TOKEN', 'ADMIN_TOKEN', 'STAGING_PASSWORD'].filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`missing environment variables: ${missing.join(', ')}`);
  process.exit(2);
}

const target = deployTargets.get(values.target);
try {
  const projectDir = fileURLToPath(new URL('../', import.meta.url));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: projectDir, encoding: 'utf8' }).trim();
  const revision = git('rev-parse', '--verify', 'HEAD');
  if (git('status', '--porcelain') || (process.env.GITHUB_SHA && process.env.GITHUB_SHA !== revision)) {
    throw new Error('Release requires a clean checkout at the intended commit');
  }
  const result = await DeployPipeline.standard({ conformance: false }).run({
    target,
    projectDir,
    revision,
    adminToken: process.env['ADMIN_TOKEN'] ?? '',
    runner: new SpawnCommandRunner(),
    stagingPassword: process.env.STAGING_PASSWORD!,
    probe: new FetchHttpProbe(target.origin, process.env.STAGING_PASSWORD!, revision),
    secrets: new TempSecretsFiles(),
    clock: systemClock,
    logger: consoleLogger,
  });
  console.log(`verified ${target.workerName} revision ${revision} at ${target.baseUrl.href}`);
  console.log(`deploy timings (ms): ${JSON.stringify(result.timings)}`);
} catch (error) {
  console.error(error instanceof DeployStepFailed ? error.message : error);
  process.exit(1);
}
