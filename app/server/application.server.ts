import {
  BearerTokenAuthenticator,
  CfWorkerSchemaValidatorFactory,
  ConsoleJsonLogger,
  ExecutionContextScheduler,
  Hub,
  RandomUuidGenerator,
  RepositoryRegistry,
  SchemaRegistry,
  SystemClock,
  parseAggregateDescriptor,
  parseLogLevel,
  type AggregateDescriptor,
  type Clock,
  type IdGenerator,
  type Logger,
} from '@queerglobal/hub-edge';
import { d1RepositoryFactory, type D1DatabaseLike } from '@queerglobal/hub-edge/d1';
import resourceDescriptorDocument from '../../aggregates/resource.aggregate.yaml';
import { RESOURCE_SCHEMA, RESOURCE_SCHEMA_NAME, RESOURCE_SCHEMA_VERSION } from '../domain/resource-schema';
import { AdminGate, SignedCookieAdminSessionStore, type AdminSessionStore } from './admin-gate.server';
import { PageErrorTranslator } from './page-error-translator.server';
import { ResourceDirectory } from './resource-directory.server';
import { SameOriginGuard } from './same-origin-guard.server';

/** The bindings and variables this Worker reads (see wrangler.jsonc). */
export interface WorkerEnv {
  readonly STAGING_AUTH?: string;
  readonly STAGING_PASSWORD?: string;
  readonly ASSETS?: { fetch(request: Request): Promise<Response> };
  readonly DB: D1DatabaseLike;
  /** Secret. Without it nobody is admin (API and pages fail closed). */
  readonly ADMIN_TOKEN?: string;
  readonly LOG_LEVEL?: string;
}

/** Seams for tests: replace the clock, ids, logger, storage adapters or session store. */
export interface ApplicationOverrides {
  /** Repository adapters by target type. Default: `D1` backed by `env`. */
  readonly repositories?: RepositoryRegistry;
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly logger?: Logger;
  readonly sessions?: AdminSessionStore;
}

/** The aggregates this application serves, parsed and checked at build time by the Vite plugin. */
export const DESCRIPTORS: readonly AggregateDescriptor[] = [parseAggregateDescriptor(resourceDescriptorDocument)];

/**
 * Composition root: wires the hub, the resource directory, admin sign-in and
 * the page error policy for one request. It is the only place that knows
 * concrete adapters (D1, signed cookies, console logging); everything else
 * depends on the hub's ports. Built per request from `env` so nothing lives
 * in module-global state.
 */
export class Application {
  private constructor(
    readonly hub: Hub,
    readonly directory: ResourceDirectory,
    readonly admin: AdminGate,
    readonly errors: PageErrorTranslator,
    readonly origin: SameOriginGuard,
  ) {}

  static create(env: WorkerEnv, context: { waitUntil(promise: Promise<unknown>): void } | undefined, request: Request, overrides: ApplicationOverrides = {}): Application {
    const logger = overrides.logger ?? new ConsoleJsonLogger(parseLogLevel(env.LOG_LEVEL));
    const clock = overrides.clock ?? new SystemClock();
    const authenticator = new BearerTokenAuthenticator(env.ADMIN_TOKEN || undefined);
    const hub = Hub.create({
      descriptors: DESCRIPTORS,
      schemas: new SchemaRegistry(new CfWorkerSchemaValidatorFactory()).register(RESOURCE_SCHEMA_NAME, RESOURCE_SCHEMA_VERSION, RESOURCE_SCHEMA),
      repositories: overrides.repositories ?? new RepositoryRegistry().register('D1', d1RepositoryFactory(env as unknown as Readonly<Record<string, unknown>>)),
      authenticator,
      logger,
      clock,
      ids: overrides.ids ?? new RandomUuidGenerator(),
      scheduler: new ExecutionContextScheduler(context),
    });
    const sessions =
      overrides.sessions ?? new SignedCookieAdminSessionStore(env.ADMIN_TOKEN || undefined, clock, { secure: new URL(request.url).protocol === 'https:' });
    return new Application(
      hub,
      new ResourceDirectory(hub.service('api', 'resource')),
      new AdminGate(authenticator, sessions),
      new PageErrorTranslator(logger),
      new SameOriginGuard(),
    );
  }
}
