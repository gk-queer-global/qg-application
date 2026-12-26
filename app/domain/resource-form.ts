import type { ValidationIssue } from '@queerglobal/hub-edge';
import { ResourceKind } from './resource-kind';
import { requiredFields, stringProperty } from './resource-schema';

/** How a field is drawn. */
export type FieldControl = 'text' | 'url' | 'select' | 'textarea';

/** One field of the submit form: its label, control and the schema's HTML constraints. */
export interface FormField {
  readonly name: string;
  readonly label: string;
  readonly hint?: string;
  readonly control: FieldControl;
  readonly required: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly options?: readonly { readonly value: string; readonly label: string }[];
}

/** What the form shows next to each field after a failed submission, plus the values to put back. */
export interface FormState {
  readonly values: Readonly<Record<string, string>>;
  readonly errors: Readonly<Record<string, string>>;
}

/** Turns a schema issue into a sentence about a labelled field. A registry, not a switch. */
type MessageBuilder = (field: FormField) => string;

const MESSAGES: Readonly<Record<string, MessageBuilder>> = {
  required: (field) => (field.control === 'select' ? `Choose a ${field.label.toLowerCase()}.` : `Enter a ${field.label.toLowerCase()}.`),
  minLength: (field) => `${field.label} must be at least ${field.minLength ?? 0} characters.`,
  maxLength: (field) => `${field.label} must be at most ${field.maxLength ?? 0} characters.`,
  enum: (field) => `Choose a ${field.label.toLowerCase()} from the list.`,
  pattern: (field) => (field.control === 'url' ? `${field.label} must start with https://.` : `${field.label} is not in the expected format.`),
  format: (field) => (field.control === 'url' ? `${field.label} must be a full web address, like https://example.org.` : `${field.label} is not valid.`),
  type: (field) => `${field.label} is not valid.`,
};

/**
 * The submit form for the Resource aggregate. Field constraints come from the
 * contract's JSON Schema, so the browser's checks (`required`, `maxlength`,
 * `pattern`) and the server's checks agree. The server always validates
 * again with the schema itself; the HTML constraints only save a round trip.
 */
export class ResourceForm {
  static readonly #fields: readonly FormField[] = ResourceForm.#buildFields();

  /** The fields, in display order. */
  static fields(): readonly FormField[] {
    return ResourceForm.#fields;
  }

  /** The field with this name, if the form has one. */
  static field(name: string): FormField | undefined {
    return ResourceForm.#fields.find((field) => field.name === name);
  }

  /**
   * The submission body for posted form data: trimmed values, blank optional
   * fields left out, unknown form fields ignored (so a crafted form cannot
   * smuggle `status` in; the schema would refuse it anyway).
   */
  static toSubmission(form: FormData): Record<string, string> {
    const body: Record<string, string> = {};
    for (const field of ResourceForm.#fields) {
      const raw = form.get(field.name);
      const value = typeof raw === 'string' ? raw.trim() : '';
      if (value.length > 0) body[field.name] = value;
    }
    return body;
  }

  /** The values to show again after a failed submission. */
  static valuesOf(form: FormData): Record<string, string> {
    const values: Record<string, string> = {};
    for (const field of ResourceForm.#fields) {
      const raw = form.get(field.name);
      values[field.name] = typeof raw === 'string' ? raw : '';
    }
    return values;
  }

  /**
   * One message per field from the schema issues (the first issue per field
   * wins), in the form's field order so the error summary reads top to
   * bottom. Issues about unknown fields go under `form`, last.
   */
  static errorsOf(issues: readonly ValidationIssue[]): Record<string, string> {
    const found: Record<string, string> = {};
    for (const issue of issues) {
      const name = issue.path.split('/')[1] ?? '';
      const field = ResourceForm.field(name);
      const key = field ? field.name : 'form';
      if (found[key] !== undefined) continue;
      const build = MESSAGES[issue.keyword];
      found[key] = field && build ? build(field) : issue.message;
    }
    const errors: Record<string, string> = {};
    for (const key of [...ResourceForm.#fields.map((field) => field.name), 'form']) {
      const message = found[key];
      if (message !== undefined) errors[key] = message;
    }
    return errors;
  }

  static #buildFields(): FormField[] {
    const required = requiredFields();
    const constraints = (name: string): Pick<FormField, 'minLength' | 'maxLength' | 'required'> => {
      const property = stringProperty(name);
      return {
        required: required.has(name),
        ...(property.minLength === undefined ? {} : { minLength: property.minLength }),
        ...(property.maxLength === undefined ? {} : { maxLength: property.maxLength }),
      };
    };
    return [
      { name: 'title', label: 'Title', control: 'text', ...constraints('title') },
      {
        name: 'kind',
        label: 'Kind',
        control: 'select',
        ...constraints('kind'),
        options: ResourceKind.all().map((kind) => ({ value: kind.code, label: kind.label })),
      },
      { name: 'location', label: 'Location', hint: 'City, region or "Online".', control: 'text', ...constraints('location') },
      {
        name: 'link',
        label: 'Link',
        hint: 'A web address starting with https://',
        control: 'url',
        ...constraints('link'),
        ...(stringProperty('link').pattern === undefined ? {} : { pattern: `${(stringProperty('link').pattern ?? '').replace(/^\^/u, '')}.*` }),
      },
      { name: 'description', label: 'Description', control: 'textarea', ...constraints('description') },
    ];
  }
}
