import { readFile } from 'node:fs/promises';
import { parseAggregateDescriptorYaml } from '@queerglobal/hub-edge/yaml';
import { describe, expect, it } from 'vitest';
import { SeedSqlWriter, type SeedEntry } from '../../scripts/lib/seed-sql-writer.ts';

const root = new URL('../../', import.meta.url);
const descriptor = parseAggregateDescriptorYaml(await readFile(new URL('aggregates/resource.aggregate.yaml', root), 'utf8'));

describe('SeedSqlWriter', () => {
  it('writes rows the way the hub stores them: id, status, body, lower-cased search text, version 1', () => {
    const sql = new SeedSqlWriter(descriptor, 'resource').write([{ status: 'approved', body: { title: 'Clinic', kind: 'medical', description: "O'Brien Care" } }]);
    expect(sql).toContain("VALUES ('5eed0000-0000-4000-8000-000000000001', 'approved', '{\"title\":\"Clinic\",\"kind\":\"medical\",\"description\":\"O''Brien Care\"}', 'clinic\no''brien care', 'v1.0.0', 1, '2026-11-01T12:00:00.000Z', '2026-11-01T12:00:00.000Z');");
  });

  it('spaces entries an hour apart so later entries list first', () => {
    const entries: SeedEntry[] = [
      { status: 'approved', body: { title: 'First', kind: 'event' } },
      { status: 'pending', body: { title: 'Second', kind: 'event' } },
    ];
    const sql = new SeedSqlWriter(descriptor, 'resource').write(entries);
    expect(sql).toContain("'2026-11-01T13:00:00.000Z'");
    expect(sql.match(/INSERT OR IGNORE/gu)).toHaveLength(2);
  });

  it('refuses states the lifecycle does not have', () => {
    expect(() => new SeedSqlWriter(descriptor, 'resource').write([{ status: 'archived', body: { title: 'x', kind: 'event' } }])).toThrow(/unknown status/u);
  });

  it('quotes SQL strings', () => {
    expect(SeedSqlWriter.quote("it's")).toBe("'it''s'");
  });

  it('matches the committed seed/seed.sql', async () => {
    const entries = JSON.parse(await readFile(new URL('seed/resources.json', root), 'utf8')) as SeedEntry[];
    expect(new SeedSqlWriter(descriptor, 'resource').write(entries)).toBe(await readFile(new URL('seed/seed.sql', root), 'utf8'));
  });
});
