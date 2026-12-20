/** Ports the deploy pipeline talks through, so tests can stand in for wrangler and the network. */

export interface CommandOptions {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/** Runs a program to completion; rejects on a non-zero exit. */
export interface CommandRunner {
  run(command: string, args: readonly string[], options?: CommandOptions): Promise<void>;
}

/** The status and body of one HTTP GET. */
export interface ProbeResponse {
  readonly status: number;
  readonly body: string;
}

export interface HttpProbe {
  get(url: URL): Promise<ProbeResponse>;
}

/** Writes a short-lived secrets file and removes it afterwards. */
export interface SecretsFiles {
  /** Calls `work` with the path of a 0600 JSON file holding `secrets`, then deletes the file. */
  withSecretsFile<T>(secrets: Readonly<Record<string, string>>, work: (path: string) => Promise<T>): Promise<T>;
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface Logger {
  info(message: string): void;
}
