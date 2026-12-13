import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { run } from '../local-worker.ts';
import type { Clock, CommandOptions, CommandRunner, HttpProbe, Logger, ProbeResponse, SecretsFiles } from './ports.ts';

/** Real processes, streaming their output. */
export class SpawnCommandRunner implements CommandRunner {
  run(command: string, args: readonly string[], options: CommandOptions = {}): Promise<void> {
    return run(command, args, { cwd: options.cwd, env: options.env });
  }
}

/** Real HTTP via fetch, with a per-request timeout and no redirect following. */
export class FetchHttpProbe implements HttpProbe {
  readonly #timeoutMs: number;
  constructor(timeoutMs = 15_000) {
    this.#timeoutMs = timeoutMs;
  }
  async get(url: URL): Promise<ProbeResponse> {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(this.#timeoutMs) });
    return { status: response.status, body: await response.text() };
  }
}

/** A private temp directory per secrets file, removed even when the work fails. */
export class TempSecretsFiles implements SecretsFiles {
  async withSecretsFile<T>(secrets: Readonly<Record<string, string>>, work: (path: string) => Promise<T>): Promise<T> {
    const dir = await mkdtemp(join(tmpdir(), 'qg-secrets-'));
    const path = join(dir, 'secrets.json');
    try {
      await writeFile(path, JSON.stringify(secrets), { mode: 0o600 });
      return await work(path);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

export const systemClock: Clock = { now: () => performance.now(), sleep: (ms) => sleep(ms) };
export const consoleLogger: Logger = { info: (message) => console.log(message) };
