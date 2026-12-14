import { describe, expect, it } from 'vitest';
import { CfWorkerSchemaValidator } from '@queerglobal/hub-edge';
import { ResourceForm } from '../../app/domain/resource-form';
import { RESOURCE_SCHEMA } from '../../app/domain/resource-schema';

const formOf = (fields: Record<string, string>): FormData => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
};

const issuesFor = (body: unknown) => {
  const result = new CfWorkerSchemaValidator(RESOURCE_SCHEMA).validate(body);
  return result.valid ? [] : result.issues;
};

describe('ResourceForm fields', () => {
  it('has one field per schema property, required and limits from the schema', () => {
    const fields = ResourceForm.fields();
    expect(fields.map((field) => field.name)).toEqual(['title', 'kind', 'location', 'link', 'description']);
    expect(ResourceForm.field('title')).toMatchObject({ required: true, minLength: 3, maxLength: 200, control: 'text' });
    expect(ResourceForm.field('kind')).toMatchObject({ required: true, control: 'select' });
    expect(ResourceForm.field('kind')?.options?.map((option) => option.value)).toContain('housing');
    expect(ResourceForm.field('link')).toMatchObject({ required: false, control: 'url', maxLength: 2048, pattern: 'https://.*' });
    expect(ResourceForm.field('description')).toMatchObject({ required: false, control: 'textarea', maxLength: 5000 });
    expect(ResourceForm.field('status')).toBeUndefined();
  });
});

describe('ResourceForm.toSubmission', () => {
  it('trims values and leaves out blank optional fields', () => {
    expect(ResourceForm.toSubmission(formOf({ title: '  Clinic  ', kind: 'medical', location: '   ', link: '', description: 'Care\n' }))).toEqual({
      title: 'Clinic',
      kind: 'medical',
      description: 'Care',
    });
  });

  it('ignores form fields the form does not have', () => {
    const body = ResourceForm.toSubmission(formOf({ title: 'Clinic', kind: 'medical', status: 'approved', id: 'x' }));
    expect(body).toEqual({ title: 'Clinic', kind: 'medical' });
  });

  it('produces bodies the contract schema accepts', () => {
    expect(issuesFor(ResourceForm.toSubmission(formOf({ title: 'Clinic', kind: 'medical', link: 'https://example.org/a' })))).toEqual([]);
  });
});

describe('ResourceForm.valuesOf', () => {
  it('returns every field, untrimmed, empty when missing', () => {
    expect(ResourceForm.valuesOf(formOf({ title: ' ab ' }))).toEqual({ title: ' ab ', kind: '', location: '', link: '', description: '' });
  });
});

describe('ResourceForm.errorsOf', () => {
  it('turns schema issues into one message per field, in form order', () => {
    const errors = ResourceForm.errorsOf(issuesFor({ title: 'ab', link: 'http://example.org' }));
    expect(Object.keys(errors)).toEqual(['title', 'kind', 'link']);
    expect(errors).toEqual({
      title: 'Title must be at least 3 characters.',
      kind: 'Choose a kind.',
      link: 'Link must start with https://.',
    });
  });

  it('explains missing required text fields, unknown kinds and long text', () => {
    expect(ResourceForm.errorsOf(issuesFor({ kind: 'spaceship' }))).toEqual({ title: 'Enter a title.', kind: 'Choose a kind from the list.' });
    expect(ResourceForm.errorsOf(issuesFor({ title: 'x'.repeat(201), kind: 'event' }))).toEqual({ title: 'Title must be at most 200 characters.' });
  });

  it('puts issues about unknown fields under form, using the hub message', () => {
    const errors = ResourceForm.errorsOf([{ path: '/status', keyword: 'additionalProperties', message: '"status" is not an allowed field.' }]);
    expect(errors).toEqual({ form: '"status" is not an allowed field.' });
  });

  it('falls back to the hub message for keywords it has no sentence for', () => {
    expect(ResourceForm.errorsOf([{ path: '/title', keyword: 'const', message: 'must be X' }])).toEqual({ title: 'must be X' });
  });
});
