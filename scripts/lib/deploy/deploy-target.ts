/**
 * Where a deploy goes. A target is a value object: the Cloudflare environment
 * the build selects (wrangler.jsonc `env.<name>`), the Worker that environment
 * names, the D1 binding whose migrations run first, the public URL the
 * post-deploy checks call, and whether write-capable conformance tests are
 * allowed against its D1 database (false by default for shared databases).
 */
export class DeployTarget {
  readonly name: string;
  readonly cloudflareEnv: string;
  readonly workerName: string;
  readonly databaseBinding: string;
  readonly baseUrl: URL;
  readonly allowWriteConformance: boolean;

  constructor(props: {
    name: string;
    cloudflareEnv: string;
    workerName: string;
    databaseBinding: string;
    baseUrl: string;
    allowWriteConformance?: boolean;
  }) {
    if (!/^[a-z][a-z0-9-]*$/u.test(props.name)) throw new Error(`deploy target name "${props.name}" must be lower-case letters, digits and dashes`);
    if (!/^[a-z][a-z0-9-]*$/u.test(props.cloudflareEnv)) throw new Error(`Cloudflare environment "${props.cloudflareEnv}" must be lower-case letters, digits and dashes`);
    const baseUrl = new URL(props.baseUrl);
    if (baseUrl.protocol !== 'https:') throw new Error(`deploy target "${props.name}" must use https, got ${baseUrl.protocol}`);
    if (baseUrl.pathname !== '/' || baseUrl.search || baseUrl.hash) throw new Error(`deploy target "${props.name}" base URL must be an origin, got ${props.baseUrl}`);
    this.name = props.name;
    this.cloudflareEnv = props.cloudflareEnv;
    this.workerName = props.workerName;
    this.databaseBinding = props.databaseBinding;
    this.baseUrl = baseUrl;
    this.allowWriteConformance = props.allowWriteConformance ?? false;
  }

  /** A URL on the target, for example `url('/health')`. */
  url(path: string): URL {
    return new URL(path, this.baseUrl);
  }

  /** The base URL without the trailing slash, as the conformance runner wants it. */
  get origin(): string {
    return this.baseUrl.origin;
  }
}

/** The deploy targets this repository knows, by name. Add production here when it exists. */
export class DeployTargetRegistry {
  readonly #targets = new Map<string, DeployTarget>();

  constructor(targets: readonly DeployTarget[]) {
    for (const target of targets) {
      if (this.#targets.has(target.name)) throw new Error(`deploy target "${target.name}" is registered twice`);
      this.#targets.set(target.name, target);
    }
  }

  get names(): readonly string[] {
    return [...this.#targets.keys()];
  }

  get(name: string): DeployTarget {
    const target = this.#targets.get(name);
    if (!target) throw new Error(`unknown deploy target "${name}"; known targets: ${this.names.join(', ')}`);
    return target;
  }
}

/** Must match wrangler.jsonc `env.*`; test/unit/deploy.test.ts checks that it does. */
export const deployTargets = new DeployTargetRegistry([
  new DeployTarget({
    name: 'staging',
    cloudflareEnv: 'staging',
    workerName: 'qg-application-staging',
    databaseBinding: 'DB',
    baseUrl: 'https://qg-application.staging.grandkru.com/',
    // Shared staging D1: hosted deploy checks stay read-only (/health, /).
    // Write-capable conformance tests require an isolated D1 test database.
    allowWriteConformance: false,
  }),
]);
