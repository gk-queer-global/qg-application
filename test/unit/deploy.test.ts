import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FetchHttpProbe, SpawnCommandRunner } from '../../scripts/lib/deploy/node-adapters.ts';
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
    revision: 'a'.repeat(40),
    adminToken,
    stagingPassword: "fake-staging-password",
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

describe('FetchHttpProbe', () => {
  const url = target.url('/health');
  const password = 'fixture-review-password';
  const revision = 'a'.repeat(40);
  const probe = new FetchHttpProbe(target.origin, password, revision);
  const challenge = () => new Response(null, { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="staging"' } });
  afterEach(() => vi.unstubAllGlobals());

  it('checks the anonymous challenge first, then reads the authenticated revision', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(challenge()).mockResolvedValueOnce(
      new Response('healthy', { headers: { 'X-QG-Revision': revision } }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(probe.get(url)).resolves.toEqual({ status: 200, body: 'healthy' });
    const [firstUrl, first] = fetch.mock.calls[0]!;
    const [secondUrl, second] = fetch.mock.calls[1]!;
    expect([firstUrl, secondUrl]).toEqual([url, url]);
    expect(first).toMatchObject({ redirect: 'manual' });
    expect(first.headers).toBeUndefined();
    expect(second).toMatchObject({ redirect: 'manual', headers: { Authorization: 'Basic ' + btoa('reviewer:' + password) } });
  });

  it.each([200, 302, 401])('withholds credentials when the anonymous response lacks a Basic challenge (%i)', async status => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status, headers: { Location: 'https://other.example/' } }));
    vi.stubGlobal('fetch', fetch);
    await expect(probe.get(url)).rejects.toThrow(/Basic authentication/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('refuses another origin before either request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(probe.get(new URL('https://other.example/'))).rejects.toThrow(/origin mismatch/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([null, 'b'.repeat(40)])('rejects a successful response from a missing or stale revision', async observed => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(challenge()).mockResolvedValueOnce(
      new Response('healthy', { headers: observed ? { 'X-QG-Revision': observed } : {} }),
    ));
    await expect(probe.get(url)).rejects.toThrow(/expected release revision/);
  });

  it('returns an authenticated redirect without following it', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(challenge()).mockResolvedValueOnce(Response.redirect('https://other.example/'));
    vi.stubGlobal('fetch', fetch);
    await expect(probe.get(url)).resolves.toMatchObject({ status: 302 });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]![1].redirect).toBe('manual');
  });
});

describe('deploy steps', () => {
  it('builds in a real npm child with its revision and without staging credentials', async () => {
    const projectDir = await mkdtemp(join(tmpdir(), 'qg-build-test-'));
    try {
      for (const name of ['ADMIN_TOKEN', 'STAGING_PASSWORD', 'CLOUDFLARE_API_TOKEN']) vi.stubEnv(name, 'test-only');
      await writeFile(join(projectDir, 'package.json'), JSON.stringify({ scripts: { build: 'node check.cjs' } }));
      await writeFile(join(projectDir, 'check.cjs'), [
        "const assert = require('node:assert/strict');",
        "for (const name of ['ADMIN_TOKEN', 'STAGING_PASSWORD', 'CLOUDFLARE_API_TOKEN']) assert.equal(name in process.env, false);",
        "assert.equal(process.env.VITE_QG_RELEASE_SHA, 'a'.repeat(40));",
        "assert.equal(process.env.CLOUDFLARE_ENV, 'staging');",
      ].join('\n'));
      await new BuildStep().run({ ...context(), projectDir, runner: new SpawnCommandRunner() });
    } finally {
      vi.unstubAllEnvs();
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  it('builds for the target Cloudflare environment', async () => {
    const ctx = context();
    await new BuildStep().run(ctx);
    const env = { CI: 'true', VITE_QG_RELEASE_SHA: ctx.revision, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_ENV: 'staging', CLOUDFLARE_API_TOKEN: undefined, STAGING_PASSWORD: undefined, ADMIN_TOKEN: undefined };
    expect(ctx.runner.calls).toStrictEqual([{ command: 'npm', args: ['run', 'build'], options: { cwd: '/repo', env } }]);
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
    expect(ctx.secrets.written).toEqual([{ ADMIN_TOKEN: adminToken, STAGING_PASSWORD: ctx.stagingPassword }]);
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

  it('runs the conformance suite against the live origin with the admin token', async () => {
    const ctx = context();
    await new RemoteConformanceStep().run(ctx);
    const suite = ctx.runner.calls[1];
    expect(suite?.args).toEqual(['bin/conformance.ts', '--base-url', 'https://app.staging.example.org', '--cases', '../cases', '--report', '/repo/conformance-report.staging.json']);
    expect(suite?.options).toEqual({ cwd: '/repo/vendor/hub-framework/conformance/runner', env: { ADMIN_TOKEN: adminToken } });
  });
});

describe('DeployPipeline', () => {
  it('runs the standard steps in order: build, migrate, deploy, then the live checks', () => {
    expect(DeployPipeline.standard({ conformance: true }).steps.map((s) => s.name)).toEqual(['build', 'migrate', 'deploy', 'health', 'pages', 'conformance']);
    expect(DeployPipeline.standard({ conformance: false }).steps.map((s) => s.name)).toEqual(['build', 'migrate', 'deploy', 'health', 'pages']);
  });

  it('stops at the first failing step and names it', async () => {
    const ctx = context({ runner: new RecordingRunner((call) => call.args.includes('migrations')) });
    const run = DeployPipeline.standard({ conformance: true }).run(ctx);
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
