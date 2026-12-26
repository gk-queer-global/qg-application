import { spawn, type ChildProcess } from 'node:child_process';

/** Runs a command to completion, streaming its output; rejects on a non-zero exit. */
export async function run(command: string, args: readonly string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: { ...process.env, ...options.env }, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(' ')} exited with ${code}`))));
  });
}

/** Where and how to start the Worker. */
export interface LocalWorkerOptions {
  readonly projectDir: string;
  readonly port: number;
  /** Directory for the local D1 database (Miniflare state). */
  readonly persistTo: string;
  readonly adminToken: string;
}

/**
 * The production build of the Worker running under `wrangler dev` (workerd)
 * with its own local D1 state: migrations applied, an admin token set,
 * started and stopped by the e2e script.
 */
export class LocalWorker {
  readonly #options: LocalWorkerOptions;
  #process: ChildProcess | undefined;
  #output = '';

  constructor(options: LocalWorkerOptions) {
    this.#options = options;
  }

  get baseUrl(): string {
    return `http://localhost:${this.#options.port}`;
  }

  #wrangler(): string {
    return `${this.#options.projectDir}/node_modules/.bin/wrangler`;
  }

  /** Applies migrations/ to the local database, as `npm run db:migrate:local` does. */
  async migrate(): Promise<void> {
    await run(this.#wrangler(), ['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', this.#options.persistTo], {
      cwd: this.#options.projectDir,
      env: { CI: 'true', WRANGLER_SEND_METRICS: 'false' },
    });
  }

  /** Starts `wrangler dev` and waits until `/health` answers. */
  async start(timeoutMs = 60_000): Promise<void> {
    const child = spawn(
      this.#wrangler(),
      ['dev', '--port', String(this.#options.port), '--persist-to', this.#options.persistTo, '--var', `ADMIN_TOKEN:${this.#options.adminToken}`, '--show-interactive-dev-session=false'],
      { cwd: this.#options.projectDir, env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    this.#process = child;
    child.stdout?.on('data', (chunk: Buffer) => (this.#output += chunk.toString()));
    child.stderr?.on('data', (chunk: Buffer) => (this.#output += chunk.toString()));
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`wrangler dev exited early:\n${this.#output}`);
      try {
        const response = await fetch(`${this.baseUrl}/health`);
        if (response.ok) return;
      } catch {
        // not listening yet
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`wrangler dev did not answer /health within ${timeoutMs} ms:\n${this.#output}`);
  }

  /** Everything wrangler printed (for failure reports). */
  get output(): string {
    return this.#output;
  }

  /** Stops wrangler and its workerd children. */
  async stop(): Promise<void> {
    const child = this.#process;
    if (!child || child.exitCode !== null || child.pid === undefined) return;
    const exited = new Promise((resolve) => child.once('exit', resolve));
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
    if (child.exitCode === null) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
  }
}
