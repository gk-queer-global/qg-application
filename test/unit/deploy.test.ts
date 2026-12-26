import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  ApplyRemoteMigrationsStep,
  BuildStep,
  DeployPipeline,
  DeployStepFailed,
  DeployWorkerStep,
  RemoteConformanceStep,
  SmokePagesStep,
  WaitForHealthStep,
  type DeployContext,
  type DeployStep,
} from '../../scripts/lib/deploy/deploy-pipeline.ts';
import { DeployTarget, DeployTargetRegistry, deployTargets } from '../../scripts/lib/deploy/deploy-target.ts';
import type { CommandOptions, CommandRunner, HttpProbe, ProbeResponse, SecretsFiles } from '../../scripts/lib/deploy/ports.ts';

const root = new URL('../../', import.meta.url);
const target = new DeployTarget({ name: 'staging', cloudflareEnv: 'staging', workerName: 'w-staging', databaseBinding: 'DB', baseUrl: 'https://app.staging.example.org/' });
const adminToken = 'a'.repeat(40);

interface Call {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: CommandOptions;
}

class RecordingRunner implements CommandRunner {
  readonly calls: Call[] = [];
  constructor(private readonly failOn?: (call: Call) => boolean) {}
  async run(command: string, args: readonly string[], options: CommandOptions = {}): Promise<void> {
    const call = { command, args, options };
    this.calls.push(call);
    if (this.failOn?.(call)) throw new Error(`${command} exited with 1`);
  }
}

class ScriptedProbe implements HttpProbe {
  readonly urls: string[] = [];
  constructor(private readonly answers: Array<ProbeResponse | Error>) {}
  async get(url: URL): Promise<ProbeResponse> {
    this.urls.push(url.href);
    const answer = this.answers.length > 1 ? this.answers.shift() : this.answers[0];
    if (!answer) throw new Error('no scripted answer');
    if (answer instanceof Error) throw answer;
    return answer;
  }
}

class FakeSecrets implements SecretsFiles {
  readonly written: Array<Readonly<Record<string, string>>> = [];
  open = false;
  async withSecretsFile<T>(secrets: Readonly<Record<string, string>>, work: (path: string) => Promise<T>): Promise<T> {
    this.written.push(secrets);
    this.open = true;
    try {
      return await work('/tmp/fake/secrets.json');
    } finally {
      this.open = false;
    }
  }
}

class FakeClock {
  time = 0;
  readonly sleeps: number[] = [];
  now = (): number => this.time;
  sleep = async (ms: number): Promise<void> => {
    this.sleeps.push(ms);
    this.time += ms;
  };
}

function context(overrides: Partial<DeployContext> = {}): DeployContext & { runner: RecordingRunner; secrets: FakeSecrets; clock: FakeClock } {
  return {
    target,
    projectDir: '/repo',
    adminToken,
    runner: new RecordingRunner(),
    probe: new ScriptedProbe([{ status: 200, body: '<!DOCTYPE html><html lang="en"></html>' }]),
    secrets: new FakeSecrets(),
    clock: new FakeClock(),
    logger: { info: () => undefined },
    ...overrides,
  } as DeployContext & { runner: RecordingRunner; secrets: FakeSecrets; clock: FakeClock };
}

describe('DeployTarget', () => {
  it('builds URLs on its origin', () => {
    expect(target.url('/health').href).toBe('https://app.staging.example.org/health');
    expect(target.origin).toBe('https://app.staging.example.org');
  });

  it.each([
    ['plain http', { baseUrl: 'http://app.example.org/' }, /https/u],
    ['a path', { baseUrl: 'https://app.example.org/x' }, /origin/u],
    ['an odd name', { name: 'Staging!' }, /lower-case/u],
    ['an odd environment', { cloudflareEnv: 'Prod' }, /lower-case/u],
  ])('refuses %s', (_label, change, message) => {
    expect(() => new DeployTarget({ name: 'staging', cloudflareEnv: 'staging', workerName: 'w', databaseBinding: 'DB', baseUrl: 'https://app.example.org/', ...change })).toThrow(message);
  });
});

describe('DeployTargetRegistry', () => {
  it('finds targets by name and names the known ones when it cannot', () => {
    const registry = new DeployTargetRegistry([target]);
    expect(registry.get('staging')).toBe(target);
    expect(() => registry.get('prod')).toThrow(/known targets: staging/u);
  });

  it('refuses the same name twice', () => {
    expect(() => new DeployTargetRegistry([target, target])).toThrow(/twice/u);
  });
});

describe('the registered targets match wrangler.jsonc', async () => {
  const text = await readFile(new URL('wrangler.jsonc', root), 'utf8');
  const config = JSON.parse(text.replace(/^\s*\/\/.*$/gmu, '')) as {
    env: Record<string, { name: string; routes: Array<{ pattern: string; custom_domain?: boolean }>; d1_databases: Array<{ binding: string; database_id: string; migrations_dir: string }> }>;
  };

  it.each(deployTargets.names)('%s', (name) => {
    const registered = deployTargets.get(name);
    const env = config.env[registered.cloudflareEnv];
    expect(env, `wrangler.jsonc has no env.${registered.cloudflareEnv}`).toBeDefined();
    expect(env?.name).toBe(registered.workerName);
    expect(env?.routes).toContainEqual({ pattern: registered.baseUrl.host, custom_domain: true });
    const database = env?.d1_databases.find((d) => d.binding === registered.databaseBinding);
    expect(database?.database_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u);
    expect(database?.database_id).not.toBe('00000000-0000-0000-0000-000000000000');
    expect(database?.migrations_dir).toBe('migrations');
  });
});

describe('deploy steps', () => {
  it('builds for the target Cloudflare environment', async () => {
    const ctx = context();
    await new BuildStep().run(ctx);
    expect(ctx.runner.calls).toEqual([{ command: 'npm', args: ['run', 'build'], options: { cwd: '/repo', env: { CI: 'true', WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_ENV: 'staging' } } }]);
  });

  it('applies migrations to the remote database of that environment', async () => {
    const ctx = context();
    await new ApplyRemoteMigrationsStep().run(ctx);
    expect(ctx.runner.calls[0]?.command).toBe('/repo/node_modules/.bin/wrangler');
    expect(ctx.runner.calls[0]?.args).toEqual(['d1', 'migrations', 'apply', 'DB', '--remote', '--env', 'staging']);
  });

  it('deploys the build with ADMIN_TOKEN in a secrets file that only exists during the deploy', async () => {
    const ctx = context();
    let openDuringDeploy = false;
    ctx.runner.run = async (command, args, options) => {
      openDuringDeploy = ctx.secrets.open;
      ctx.runner.calls.push({ command, args, options: options ?? {} });
    };
    await new DeployWorkerStep().run(ctx);
    expect(ctx.secrets.written).toEqual([{ ADMIN_TOKEN: adminToken }]);
    expect(openDuringDeploy).toBe(true);
    expect(ctx.secrets.open).toBe(false);
    expect(ctx.runner.calls[0]?.args).toEqual(['deploy', '--secrets-file', '/tmp/fake/secrets.json']);
    expect(ctx.runner.calls[0]?.args).not.toContain('--env');
    expect(JSON.stringify(ctx.runner.calls)).not.toContain(adminToken);
  });

  it('waits through DNS and certificate errors until /health answers 200', async () => {
    const probe = new ScriptedProbe([new Error('getaddrinfo ENOTFOUND'), { status: 526, body: '' }, { status: 200, body: '{}' }]);
    const ctx = context({ probe });
    await new WaitForHealthStep({ timeoutMs: 60_000, intervalMs: 5_000 }).run(ctx);
    expect(probe.urls).toEqual(Array(3).fill('https://app.staging.example.org/health'));
    expect(ctx.clock.sleeps).toEqual([5_000, 5_000]);
  });

  it('gives up at the deadline and says what it last saw', async () => {
    const ctx = context({ probe: new ScriptedProbe([{ status: 522, body: '' }]) });
    await expect(new WaitForHealthStep({ timeoutMs: 20_000, intervalMs: 5_000 }).run(ctx)).rejects.toThrow(/within 20s \(last: HTTP 522\)/u);
  });

  it('checks the home page is server-rendered HTML', async () => {
    await expect(new SmokePagesStep().run(context())).resolves.toBeUndefined();
    await expect(new SmokePagesStep().run(context({ probe: new ScriptedProbe([{ status: 200, body: '{"ok":true}' }]) }))).rejects.toThrow(/HTML/u);
    await expect(new SmokePagesStep().run(context({ probe: new ScriptedProbe([{ status: 500, body: '<html>' }]) }))).rejects.toThrow(/HTTP 500/u);
  });

  it('refuses to run the write-capable conformance suite against a shared target', async () => {
    const ctx = context();
    await expect(new RemoteConformanceStep().run(ctx)).rejects.toThrow(/isolated D1 test target/u);
    expect(ctx.runner.calls).toEqual([]);
  });

  it('runs the conformance suite against an isolated test target with allowWriteConformance', async () => {
    const isolatedTarget = new DeployTarget({
      name: 'conformance-isolated',
      cloudflareEnv: 'conformance-isolated',
      workerName: 'w-isolated',
      databaseBinding: 'DB',
      baseUrl: 'https://isolated.staging.example.org/',
      allowWriteConformance: true,
    });
    const ctx = context({ target: isolatedTarget });
    await new RemoteConformanceStep().run(ctx);
    const suite = ctx.runner.calls[1];
    expect(suite?.args).toEqual(['bin/conformance.ts', '--base-url', 'https://isolated.staging.example.org', '--cases', '../cases', '--report', '/repo/conformance-report.conformance-isolated.json']);
    expect(suite?.options).toEqual({ cwd: '/repo/vendor/hub-framework/conformance/runner', env: { ADMIN_TOKEN: adminToken } });
  });
});

describe('DeployPipeline', () => {
  it('defaults to read-only live checks and only adds conformance when opted in', () => {
    expect(DeployPipeline.standard().steps.map((s) => s.name)).toEqual(['build', 'migrate', 'deploy', 'health', 'pages']);
    expect(DeployPipeline.standard({ conformance: false }).steps.map((s) => s.name)).toEqual(['build', 'migrate', 'deploy', 'health', 'pages']);
    expect(DeployPipeline.standard({ conformance: true }).steps.map((s) => s.name)).toEqual(['build', 'migrate', 'deploy', 'health', 'pages', 'conformance']);
  });

  it('refuses write conformance on a shared target before running build or deploy', async () => {
    const ctx = context();
    await expect(DeployPipeline.standard({ conformance: true }).run(ctx)).rejects.toThrow(/isolated D1 test target/u);
    expect(ctx.runner.calls).toEqual([]);
  });

  it('stops at the first failing step and names it', async () => {
    const ctx = context({ runner: new RecordingRunner((call) => call.args.includes('migrations')) });
    const run = DeployPipeline.standard().run(ctx);
    await expect(run).rejects.toBeInstanceOf(DeployStepFailed);
    await expect(run).rejects.toMatchObject({ step: 'migrate' });
    expect(ctx.runner.calls.map((c) => c.args[0])).toEqual(['run', 'd1']);
  });

  it('refuses a short admin token before doing anything', async () => {
    const ctx = context({ adminToken: 'short' });
    await expect(DeployPipeline.standard({ conformance: false }).run(ctx)).rejects.toThrow(/32 characters/u);
    expect(ctx.runner.calls).toEqual([]);
  });

  it('times each completed step', async () => {
    const tick: DeployStep = { name: 'tick', run: async (c) => void (await c.clock.sleep(7)) };
    const result = await new DeployPipeline([tick]).run(context());
    expect(result.timings).toEqual({ tick: 7 });
  });

  it('refuses duplicate step names', () => {
    expect(() => new DeployPipeline([new BuildStep(), new BuildStep()])).toThrow(/twice/u);
  });
});

describe('TempSecretsFiles', async () => {
  const { stat, readFile: read, access } = await import('node:fs/promises');
  const { TempSecretsFiles } = await import('../../scripts/lib/deploy/node-adapters.ts');

  it('writes a private JSON file and deletes it afterwards', async () => {
    let seen = '';
    const path = await new TempSecretsFiles().withSecretsFile({ ADMIN_TOKEN: adminToken }, async (p) => {
      expect((await stat(p)).mode & 0o777).toBe(0o600);
      seen = await read(p, 'utf8');
      return p;
    });
    expect(JSON.parse(seen)).toEqual({ ADMIN_TOKEN: adminToken });
    await expect(access(path)).rejects.toThrow();
  });

  it('deletes the file when the work fails', async () => {
    let path = '';
    await expect(
      new TempSecretsFiles().withSecretsFile({ ADMIN_TOKEN: adminToken }, async (p) => {
        path = p;
        throw new Error('deploy failed');
      }),
    ).rejects.toThrow('deploy failed');
    await expect(access(path)).rejects.toThrow();
  });
});

describe('staging deploy workflow stays read-only', async () => {
  const workflow = await readFile(new URL('.github/workflows/deploy-staging.yml', root), 'utf8');
  const cli = await readFile(new URL('scripts/deploy.ts', root), 'utf8');

  it('keeps allowWriteConformance off on the registered staging target', () => {
    expect(deployTargets.get('staging').allowWriteConformance).toBe(false);
  });

  it('runs deploy.ts for staging without enabling write conformance', () => {
    expect(workflow).toContain('run: node scripts/deploy.ts --target staging');
    expect(workflow).not.toContain('--with-conformance');
    expect(workflow).not.toContain('conformance-report-staging');
    expect(workflow).not.toMatch(/^\s*conformance:\s*$/mu);
  });

  it('keeps write conformance opt-in in scripts/deploy.ts', () => {
    expect(cli).toContain("'with-conformance': { type: 'boolean', default: false }");
    expect(cli).not.toContain('no-conformance');
  });
});
