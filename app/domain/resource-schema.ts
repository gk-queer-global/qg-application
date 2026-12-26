import schema from '../../vendor/hub-framework/aggregates/resource/resource.schema.json' with { type: 'json' };

/**
 * The contract's Resource JSON Schema, read from hub-framework's single copy
 * (`aggregates/resource/resource.schema.json`). The API, the submit form's
 * server-side validation and the form's HTML constraints all come from it.
 */
export const RESOURCE_SCHEMA: Readonly<Record<string, unknown>> = schema;

/** Name and version the descriptor (`aggregates/resource.aggregate.yaml`) refers to. */
export const RESOURCE_SCHEMA_NAME = 'Resource';
export const RESOURCE_SCHEMA_VERSION = 'v1.0.0';

interface StringProperty {
  readonly type: 'string';
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly enum?: readonly string[];
  readonly pattern?: string;
  readonly format?: string;
}

/** The schema's constraints for one string field, for building form controls. */
export function stringProperty(name: string): StringProperty {
  const properties = (schema as { properties: Record<string, StringProperty> }).properties;
  const property = properties[name];
  if (!property) throw new Error(`Resource schema has no property "${name}"`);
  return property;
}

/** Fields the schema requires. */
export function requiredFields(): ReadonlySet<string> {
  return new Set((schema as { required: string[] }).required);
}
