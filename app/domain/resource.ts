import type { AggregateRecord } from '@queerglobal/hub-edge';
import { ResourceKind } from './resource-kind';

/** Lifecycle states of a resource, as the descriptor declares them. */
export type ResourceStatus = 'pending' | 'approved' | 'rejected';

/** A plain, serializable resource for pages (loader data crosses the network as JSON). */
export interface ResourceView {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly kindLabel: string;
  readonly location?: string;
  readonly link?: string;
  readonly description?: string;
  readonly status: ResourceStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * The Resource aggregate as the UI sees it: a typed reading of a hub
 * {@link AggregateRecord}, whose body is schema-checked but untyped.
 */
export class Resource {
  private constructor(private readonly record: AggregateRecord) {}

  static fromRecord(record: AggregateRecord): Resource {
    return new Resource(record);
  }

  get id(): string {
    return this.record.id;
  }

  get status(): ResourceStatus {
    return this.record.status as ResourceStatus;
  }

  /** Whether an admin can still approve or reject it. */
  get isPending(): boolean {
    return this.status === 'pending';
  }

  /** The serializable view pages render. Optional fields are left out when empty. */
  toView(): ResourceView {
    const body = this.record.body;
    const text = (name: string): string | undefined => {
      const value = body[name];
      return typeof value === 'string' && value.length > 0 ? value : undefined;
    };
    const kind = text('kind') ?? '';
    const location = text('location');
    const link = text('link');
    const description = text('description');
    return {
      id: this.record.id,
      title: text('title') ?? '',
      kind,
      kindLabel: ResourceKind.labelOf(kind),
      ...(location === undefined ? {} : { location }),
      ...(link === undefined ? {} : { link }),
      ...(description === undefined ? {} : { description }),
      status: this.status,
      createdAt: this.record.createdAt.toISOString(),
      updatedAt: this.record.updatedAt.toISOString(),
    };
  }
}

/** Every lifecycle state, in the order the admin queue shows them. */
export const RESOURCE_STATUSES: readonly ResourceStatus[] = Object.freeze(['pending', 'approved', 'rejected']);

/** Whether a string names a lifecycle state. */
export function isResourceStatus(value: unknown): value is ResourceStatus {
  return typeof value === 'string' && (RESOURCE_STATUSES as readonly string[]).includes(value);
}
