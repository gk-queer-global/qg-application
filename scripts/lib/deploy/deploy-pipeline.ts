import { join } from 'node:path';
import type { DeployTarget } from './deploy-target.ts';
import type { Clock, CommandRunner, HttpProbe, Logger, SecretsFiles } from './ports.ts';

/** Everything a step needs. Built once per deploy by scripts/deploy.ts (or a test). */
export interface DeployContext {
  readonly target: DeployTarget;
  readonly projectDir: string;
  /** Admin token for the Worker; uploaded as the ADMIN_TOKEN secret with the new version. */
  readonly adminToken: string;
  readonly runner: CommandRunner;
  readonly probe: HttpProbe;
  readonly secrets: SecretsFiles;
  readonly clock: Clock;
  readonly logger: Logger;
}

/** One stage of a deploy. Steps run in order; the first that throws stops the deploy. */
export interface DeployStep {
  readonly name: string;
  run(context: DeployContext): Promise<void>;
}

const quietEnv = { CI: 'true', WRANGLER_SEND_METRICS: 'false' } as const;
const wrangler = (context: DeployContext): string => join(context.projectDir, 'node_modules/.bin/wrangler');

/**
 * Production build for the target's Cloudflare environment. The Vite plugin
 * picks the environment at build time and writes a flattened deploy config
 * (build/server/wrangler.json) that `wrangler deploy` then uses.
 */
export class BuildStep implements DeployStep {
  readonly name = 'build';
  async run(context: DeployContext): Promise<void> {
    await context.runner.run('npm', ['run', 'build'], { cwd: context.projectDir, env: { ...quietEnv, CLOUDFLARE_ENV: context.target.cloudflareEnv } });
  }
}

/** Applies migrations/ to the target's remote D1 database. Already-applied migrations are skipped by wrangler. */
export class ApplyRemoteMigrationsStep implements DeployStep {
  readonly name = 'migrate';
  async run(context: DeployContext): Promise<void> {
    await context.runner.run(wrangler(context), ['d1', 'migrations', 'apply', context.target.databaseBinding, '--remote', '--env', context.target.cloudflareEnv], {
      cwd: context.projectDir,
      env: quietEnv,
    });
  }
}

/**
 * Uploads and deploys the build. ADMIN_TOKEN goes up with the same version
 * (`--secrets-file`), so there is no window where the new Worker runs without it.
 * The token only ever sits in a 0600 temp file that is deleted afterwards.
 */
export class DeployWorkerStep implements DeployStep {
  readonly name = 'deploy';
  async run(context: DeployContext): Promise<void> {
    await context.secrets.withSecretsFile({ ADMIN_TOKEN: context.adminToken }, (path) =>
      context.runner.run(wrangler(context), ['deploy', '--secrets-file', path], { cwd: context.projectDir, env: quietEnv }),
    );
  }
}

/**
 * Waits until /health answers 200. A first deploy to a Custom Domain needs a
 * little while for DNS and the certificate, so this retries until the deadline.
 */
export class WaitForHealthStep implements DeployStep {
  readonly name = 'health';
  readonly #timeoutMs: number;
  readonly #intervalMs: number;

  constructor(options: { timeoutMs?: number; intervalMs?: number } = {}) {
    this.#timeoutMs = options.timeoutMs ?? 300_000;
    this.#intervalMs = options.intervalMs ?? 5_000;
  }

  async run(context: DeployContext): Promise<void> {
    const url = context.target.url('/health');
    const deadline = context.clock.now() + this.#timeoutMs;
    let last = 'no answer yet';
    for (;;) {
      try {
        const response = await context.probe.get(url);
        if (response.status === 200) return;
        last = `HTTP ${response.status}`;
      } catch (error) {
        last = error instanceof Error ? error.message : String(error);
      }
      if (context.clock.now() >= deadline) throw new Error(`${url.href} did not answer 200 within ${this.#timeoutMs / 1000}s (last: ${last})`);
      context.logger.info(`waiting for ${url.href} (${last})`);
      await context.clock.sleep(this.#intervalMs);
    }
  }
}

/** The server-rendered directory page comes back as HTML. */
export class SmokePagesStep implements DeployStep {
  readonly name = 'pages';
  async run(context: DeployContext): Promise<void> {
    const url = context.target.url('/');
    const response = await context.probe.get(url);
    if (response.status !== 200) throw new Error(`${url.href} answered HTTP ${response.status}`);
    if (!/<html[\s>]/iu.test(response.body)) throw new Error(`${url.href} did not return an HTML page`);
  }
}

function assertWriteConformanceAllowed(target: DeployTarget): void {
  if (!target.allowWriteConformance) {
    throw new Error(
      `refusing to run write-capable conformance suite against "${target.name}" (${target.origin}): target does not allow write conformance; use an isolated D1 test target`,
    );
  }
}

/**
 * hub-framework's write-capable conformance suite against an isolated test
 * Worker. Creates and approves synthetic directory rows, so it only runs when
 * the target explicitly enables `allowWriteConformance`.
 */
export class RemoteConformanceStep implements DeployStep {
  readonly name = 'conformance';
  async run(context: DeployContext): Promise<void> {
    assertWriteConformanceAllowed(context.target);
    const runnerDir = join(context.projectDir, 'vendor/hub-framework/conformance/runner');
    await context.runner.run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: runnerDir });
    await context.runner.run(
      'node',
      ['bin/conformance.ts', '--base-url', context.target.origin, '--cases', '../cases', '--report', join(context.projectDir, `conformance-report.${context.target.name}.json`)],
      { cwd: runnerDir, env: { ADMIN_TOKEN: context.adminToken } },
    );
  }
}

/** A step failed; carries which one, so CI output says where the deploy stopped. */
export class DeployStepFailed extends Error {
  readonly step: string;
  constructor(step: string, cause: unknown) {
    super(`deploy step "${step}" failed: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'DeployStepFailed';
    this.step = step;
  }
}

export interface DeployResult {
  /** Milliseconds per completed step, in order. */
  readonly timings: Readonly<Record<string, number>>;
}

/** Runs steps in order, timing each, and stops at the first failure. */
export class DeployPipeline {
  readonly steps: readonly DeployStep[];

  constructor(steps: readonly DeployStep[]) {
    const names = new Set<string>();
    for (const step of steps) {
      if (names.has(step.name)) throw new Error(`deploy step "${step.name}" appears twice`);
      names.add(step.name);
    }
    this.steps = steps;
  }

  /**
   * The standard order: build, migrate, deploy, then read-only live checks
   * (/health and /). Write-capable conformance tests are off by default and
   * only permitted on targets with `allowWriteConformance: true`.
   */
  static standard(options: { conformance?: boolean } = {}): DeployPipeline {
    const steps: DeployStep[] = [new BuildStep(), new ApplyRemoteMigrationsStep(), new DeployWorkerStep(), new WaitForHealthStep(), new SmokePagesStep()];
    if (options.conformance === true) steps.push(new RemoteConformanceStep());
    return new DeployPipeline(steps);
  }

  async run(context: DeployContext): Promise<DeployResult> {
    if (context.adminToken.length < 32) throw new Error('ADMIN_TOKEN must be at least 32 characters');
    if (this.steps.some((step) => step instanceof RemoteConformanceStep || step.name === 'conformance')) {
      assertWriteConformanceAllowed(context.target);
    }
    const timings: Record<string, number> = {};
    for (const step of this.steps) {
      context.logger.info(`[${context.target.name}] ${step.name}`);
      const started = context.clock.now();
      try {
        await step.run(context);
      } catch (error) {
        throw new DeployStepFailed(step.name, error);
      }
      timings[step.name] = Math.round(context.clock.now() - started);
    }
    return { timings };
  }
}
