import { MemoryAggregateRepository, MemoryLogger, RepositoryRegistry } from '@queerglobal/hub-edge';
import { Application } from '../../app/server/application.server';
import { FixedClock, SequentialIds } from './fakes';
import { TEST_ORIGIN } from './requests';

export const UNIT_ADMIN_TOKEN = 'unit-admin-token-0123456789';

/** An Application exactly as the Worker builds it, but on the hub's in-memory repository. */
export function memoryApplication(options: { adminToken?: string | undefined; clock?: FixedClock; logger?: MemoryLogger } = {}) {
  const repository = new MemoryAggregateRepository();
  const clock = options.clock ?? new FixedClock();
  const logger = options.logger ?? new MemoryLogger();
  const adminToken = 'adminToken' in options ? options.adminToken : UNIT_ADMIN_TOKEN;
  const ids = new SequentialIds();
  const build = (request: Request = new Request(`${TEST_ORIGIN}/`)) =>
    Application.create({ DB: undefined as unknown as D1Database, ...(adminToken === undefined ? {} : { ADMIN_TOKEN: adminToken }) }, undefined, request, {
      repositories: new RepositoryRegistry().register('D1', () => repository),
      clock,
      ids,
      logger,
    });
  return { build, repository, clock, logger };
}
