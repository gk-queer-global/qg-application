import { ListQuery, Principal, QueryParser, type AggregateService, type Page } from '@queerglobal/hub-edge';
import { Resource, type ResourceStatus } from '../domain/resource';
import type { Decision } from './decision.server';

/** One page of resources plus how many match in total. */
export interface ResourcePage {
  readonly items: readonly Resource[];
  readonly total: number;
}

/**
 * The resource directory's use cases for server-rendered pages. A thin,
 * typed facade over the hub's {@link AggregateService}: the API and the pages
 * share one service, so validation, visibility and lifecycle rules are
 * enforced in exactly one place. Errors are the hub's typed errors.
 */
export class ResourceDirectory {
  readonly #parser: QueryParser;

  constructor(private readonly service: AggregateService) {
    this.#parser = new QueryParser(service.definition);
  }

  /**
   * Approved resources matching the page's search parameters (`q`, `kind`,
   * `limit`, `offset`). A `status` parameter is ignored: the public
   * directory only ever lists approved resources.
   * @throws ValidationError when a parameter is out of range.
   */
  async search(params: URLSearchParams): Promise<ResourcePage> {
    const publicParams = new URLSearchParams(params);
    publicParams.delete('status');
    return this.#page(await this.service.list(this.#parser.parse(publicParams), Principal.anonymous()));
  }

  /**
   * One resource, if the principal may see it.
   * @throws NotFoundError when it does not exist or is hidden from the principal.
   */
  async find(id: string, principal: Principal): Promise<Resource> {
    return Resource.fromRecord(await this.service.get(id, principal));
  }

  /**
   * Stores a submission as pending.
   * @throws ValidationError when it breaks the schema.
   */
  async submit(body: unknown): Promise<Resource> {
    return Resource.fromRecord(await this.service.submit(body));
  }

  /**
   * Resources in one state, newest first, for the admin queue.
   * @throws UnauthorizedError unless the principal is an admin.
   */
  async queue(status: ResourceStatus, principal: Principal, limit = ListQuery.MAX_LIMIT): Promise<ResourcePage> {
    return this.#page(await this.service.list(new ListQuery({ status, limit }), principal));
  }

  /**
   * Approves or rejects a pending resource.
   * @throws UnauthorizedError unless the principal is an admin.
   * @throws NotFoundError when the resource does not exist.
   * @throws InvalidTransitionError when it is no longer pending.
   */
  async decide(id: string, decision: Decision, principal: Principal): Promise<Resource> {
    return Resource.fromRecord(await this.service.transition(id, decision.action, principal));
  }

  #page(page: Page): ResourcePage {
    return { items: page.items.map((record) => Resource.fromRecord(record)), total: page.total };
  }
}
