declare namespace Cloudflare {
  interface Env {
    /** Local D1 database created by Miniflare, with migrations/ applied by apply-migrations.ts. */
    DB: D1Database;
    ADMIN_TOKEN: string;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
