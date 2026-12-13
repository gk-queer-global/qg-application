-- Resource aggregate table, in the layout @queerglobal/hub-edge's D1AggregateRepository expects.
-- Generated from aggregateTableSql('resource', { indexedFields: ['kind'] }); a test
-- (test/integration/migrations.test.ts) fails if this file and the library drift apart.
CREATE TABLE IF NOT EXISTS resource (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  body TEXT NOT NULL CHECK (json_valid(body)),
  search_text TEXT NOT NULL DEFAULT '',
  schema_version TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS resource_status_seq ON resource (status, seq DESC);

CREATE INDEX IF NOT EXISTS resource_status_kind_seq ON resource (status, json_extract(body, '$.kind'), seq DESC);
