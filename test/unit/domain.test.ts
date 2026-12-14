import { describe, expect, it } from 'vitest';
import { AggregateRecord } from '@queerglobal/hub-edge';
import { DateLabel } from '../../app/domain/date-label';
import { LocalPath } from '../../app/domain/local-path';
import { isResourceStatus, Resource, RESOURCE_STATUSES } from '../../app/domain/resource';
import { ResourceKind } from '../../app/domain/resource-kind';
import { RESOURCE_SCHEMA } from '../../app/domain/resource-schema';

const record = (body: Record<string, unknown>, status = 'approved') =>
  AggregateRecord.create({ id: '00000000-0000-4000-8000-000000000001', aggregate: 'resource', status, body, schemaVersion: 'v1.0.0', now: new Date('2026-12-01T12:00:00.000Z') });

describe('ResourceKind', () => {
  it('lists every kind of the contract schema, in schema order, with labels', () => {
    const schemaKinds = (RESOURCE_SCHEMA as { properties: { kind: { enum: string[] } } }).properties.kind.enum;
    expect(ResourceKind.all().map((kind) => kind.code)).toEqual(schemaKinds);
    expect(ResourceKind.parse('housing')?.label).toBe('Housing');
  });

  it('rejects unknown and empty codes', () => {
    expect(ResourceKind.parse('spaceship')).toBeUndefined();
    expect(ResourceKind.parse('')).toBeUndefined();
    expect(ResourceKind.parse(null)).toBeUndefined();
  });

  it('falls back to the code for labels of unknown kinds', () => {
    expect(ResourceKind.labelOf('retired')).toBe('retired');
    expect(ResourceKind.labelOf('legal')).toBe('Legal');
  });

  it('is immutable and shared', () => {
    const kind = ResourceKind.parse('event');
    expect(kind).toBe(ResourceKind.parse('event'));
    expect(Object.isFrozen(kind)).toBe(true);
  });
});

describe('Resource', () => {
  it('reads a hub record into a serializable view', () => {
    const view = Resource.fromRecord(record({ title: 'Clinic', kind: 'medical', location: 'Albany, NY', link: 'https://example.org', description: 'Walk-in' })).toView();
    expect(view).toEqual({
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Clinic',
      kind: 'medical',
      kindLabel: 'Medical',
      location: 'Albany, NY',
      link: 'https://example.org',
      description: 'Walk-in',
      status: 'approved',
      createdAt: '2026-12-01T12:00:00.000Z',
      updatedAt: '2026-12-01T12:00:00.000Z',
    });
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });

  it('leaves out empty optional fields', () => {
    const view = Resource.fromRecord(record({ title: 'Picnic', kind: 'event', location: '' })).toView();
    expect(view).not.toHaveProperty('location');
    expect(view).not.toHaveProperty('link');
    expect(view).not.toHaveProperty('description');
  });

  it('knows whether it is still pending', () => {
    expect(Resource.fromRecord(record({ title: 'x', kind: 'event' }, 'pending')).isPending).toBe(true);
    expect(Resource.fromRecord(record({ title: 'x', kind: 'event' }, 'rejected')).isPending).toBe(false);
  });

  it('recognises lifecycle states', () => {
    expect(RESOURCE_STATUSES).toEqual(['pending', 'approved', 'rejected']);
    expect(isResourceStatus('approved')).toBe(true);
    expect(isResourceStatus('deleted')).toBe(false);
    expect(isResourceStatus(undefined)).toBe(false);
  });
});

describe('DateLabel', () => {
  it('formats in UTC so server and client render the same text', () => {
    expect(DateLabel.of('2026-12-31T23:30:00.000Z')).toBe('Dec 31, 2026');
  });

  it('returns non-dates unchanged', () => {
    expect(DateLabel.of('not a date')).toBe('not a date');
  });
});

describe('LocalPath', () => {
  it.each([
    ['/admin?status=rejected', '/admin?status=rejected'],
    ['/resources/abc', '/resources/abc'],
    ['https://evil.example/', '/admin'],
    ['//evil.example', '/admin'],
    ['/\\evil.example', '/admin'],
    ['/admin\nSet-Cookie: x', '/admin'],
    ['admin', '/admin'],
    [undefined, '/admin'],
  ])('%s becomes %s', (candidate, expected) => {
    expect(LocalPath.parse(candidate, '/admin').value).toBe(expected);
  });
});
