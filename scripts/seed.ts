/**
 * Writes seed/seed.sql from seed/resources.json, checking every body against
 * the contract schema first. Run `npm run db:seed:local` to load it into the
 * local D1 database.
 *
 *   node scripts/seed.ts           regenerate seed/seed.sql
 *   node scripts/seed.ts --check   exit 1 if seed/seed.sql is out of date
 */
import { readFile, writeFile } from 'node:fs/promises';
import { CfWorkerSchemaValidator } from '@queerglobal/hub-edge';
import { parseAggregateDescriptorYaml } from '@queerglobal/hub-edge/yaml';
import { SeedSqlWriter, type SeedEntry } from './lib/seed-sql-writer.ts';

const root = new URL('../', import.meta.url);
const read = async (path: string) => readFile(new URL(path, root), 'utf8');

const descriptor = parseAggregateDescriptorYaml(await read('aggregates/resource.aggregate.yaml'));
const schema = JSON.parse(await read('vendor/hub-framework/aggregates/resource/resource.schema.json')) as Record<string, unknown>;
const entries = JSON.parse(await read('seed/resources.json')) as SeedEntry[];

const validator = new CfWorkerSchemaValidator(schema);
entries.forEach((entry, index) => {
  const result = validator.validate(entry.body);
  if (!result.valid) throw new Error(`seed entry ${index} breaks the schema: ${result.issues.map((issue) => issue.message).join(' ')}`);
});

const target = descriptor.handlers[0]?.target.config['table'];
if (typeof target !== 'string') throw new Error('descriptor target has no table');
const sql = new SeedSqlWriter(descriptor, target).write(entries);

if (process.argv.includes('--check')) {
  const current = await read('seed/seed.sql').catch(() => '');
  if (current !== sql) {
    console.error('seed/seed.sql is out of date; run node scripts/seed.ts');
    process.exit(1);
  }
  console.log('seed/seed.sql is up to date');
} else {
  await writeFile(new URL('seed/seed.sql', root), sql);
  console.log(`wrote seed/seed.sql (${entries.length} resources)`);
}
