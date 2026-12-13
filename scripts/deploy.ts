/**
 * Deploys the Worker to a named target and checks it is live.
 *
 *   node scripts/deploy.ts --target staging [--no-conformance]
 *
 * Needs in the environment:
 *   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID  read by wrangler
 *   ADMIN_TOKEN                                  the Worker's admin token (at least 32 characters)
 *
 * Steps: build for the target's Cloudflare environment, apply D1 migrations
 * remotely, deploy with ADMIN_TOKEN uploaded alongside, wait for /health,
 * check the home page renders, run the conformance suite against the live URL.
 */
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DeployPipeline, DeployStepFailed } from './lib/deploy/deploy-pipeline.ts';
import { deployTargets } from './lib/deploy/deploy-target.ts';
import { consoleLogger, FetchHttpProbe, SpawnCommandRunner, systemClock, TempSecretsFiles } from './lib/deploy/node-adapters.ts';

const { values } = parseArgs({ options: { target: { type: 'string' }, 'no-conformance': { type: 'boolean', default: false } } });
if (!values.target) {
  console.error(`usage: node scripts/deploy.ts --target <${deployTargets.names.join('|')}> [--no-conformance]`);
  process.exit(2);
}
const missing = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'ADMIN_TOKEN'].filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`missing environment variables: ${missing.join(', ')}`);
  process.exit(2);
}

const target = deployTargets.get(values.target);
try {
  const result = await DeployPipeline.standard({ conformance: !values['no-conformance'] }).run({
    target,
    projectDir: fileURLToPath(new URL('../', import.meta.url)),
    adminToken: process.env['ADMIN_TOKEN'] ?? '',
    runner: new SpawnCommandRunner(),
    probe: new FetchHttpProbe(),
    secrets: new TempSecretsFiles(),
    clock: systemClock,
    logger: consoleLogger,
  });
  console.log(`deployed ${target.workerName} to ${target.baseUrl.href}`);
  console.log(`deploy timings (ms): ${JSON.stringify(result.timings)}`);
} catch (error) {
  console.error(error instanceof DeployStepFailed ? error.message : error);
  process.exit(1);
}
