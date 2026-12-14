import { stringProperty } from './resource-schema';

/**
 * One category of resource (`medical`, `housing`, ...). A value object: the
 * set of kinds comes from the schema's enum, and each kind carries the label
 * people see. Unknown codes are rejected by {@link ResourceKind.parse}.
 */
export class ResourceKind {
  static readonly #labels: Readonly<Record<string, string>> = {
    medical: 'Medical',
    financial: 'Financial',
    business: 'Business',
    event: 'Event',
    legal: 'Legal',
    housing: 'Housing',
    community: 'Community',
  };

  static readonly #all: readonly ResourceKind[] = Object.freeze(
    (stringProperty('kind').enum ?? []).map((code) => new ResourceKind(code, ResourceKind.#labels[code] ?? ResourceKind.#titleCase(code))),
  );

  private constructor(
    readonly code: string,
    readonly label: string,
  ) {
    Object.freeze(this);
  }

  /** Every kind, in schema order. */
  static all(): readonly ResourceKind[] {
    return ResourceKind.#all;
  }

  /** The kind with this code, or `undefined` when the schema has no such kind. */
  static parse(code: string | null | undefined): ResourceKind | undefined {
    if (!code) return undefined;
    return ResourceKind.#all.find((kind) => kind.code === code);
  }

  /** The label for a code, falling back to the code itself for data written by an older schema. */
  static labelOf(code: string): string {
    return ResourceKind.parse(code)?.label ?? code;
  }

  static #titleCase(code: string): string {
    return code.charAt(0).toUpperCase() + code.slice(1);
  }
}
