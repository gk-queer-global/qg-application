import { aggregateTableSql } from '@queerglobal/hub-edge/d1';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { DESCRIPTORS } from '../../app/server/application.server';

const normalise = (sql: string): string => sql.replace(/--.*$/gmu, '').replace(/;\s*$/u, '').replace(/\s+/gu, ' ').replace(/ ?([(),;]) ?/gu, '$1').trim().toLowerCase();

describe('migrations/', () => {
  it('create exactly the table layout the hub D1 adapter expects', () => {
    const descriptor = DESCRIPTORS[0];
    const target = descriptor?.handlers[0]?.target;
    expect(target).toMatchObject({ type: 'D1', config: { binding: 'DB', table: 'resource' } });
    const expected = aggregateTableSql('resource', { indexedFields: [...(descriptor?.query.filters ?? [])] }).map((statement) => normalise(statement));
    const applied = env.TEST_MIGRATIONS.flatMap((migration) => migration.queries).map((query) => normalise(query));
    expect(applied).toEqual(expected);
  });

  it('were applied to the local D1 database', async () => {
    const { results } = await env.DB.prepare("SELECT name, type FROM sqlite_master WHERE name LIKE 'resource%' ORDER BY name").all<{ name: string; type: string }>();
    expect(results).toEqual([
      { name: 'resource', type: 'table' },
      { name: 'resource_status_kind_seq', type: 'index' },
      { name: 'resource_status_seq', type: 'index' },
    ]);
  });

  it('use the kind index for the directory query', async () => {
    const { results } = await env.DB.prepare("EXPLAIN QUERY PLAN SELECT id FROM resource WHERE status = ? AND json_extract(body, '$.kind') = ? ORDER BY seq DESC").bind('approved', 'medical').all<{ detail: string }>();
    expect(results.map((row) => row.detail).join(' ')).toContain('resource_status_kind_seq');
  });
});
