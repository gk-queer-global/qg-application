# Deploying to Cloudflare

## Staging

Staging is `https://qg-application.staging.grandkru.com`, the Worker
`qg-application-staging` with its own D1 database `qg-application-staging`
(both in `wrangler.jsonc` → `env.staging`).

It deploys automatically: `.github/workflows/deploy-staging.yml` runs the whole
test suite, then `node scripts/deploy.ts --target staging`, which

1. builds with `CLOUDFLARE_ENV=staging` (the Vite plugin picks the environment
   at build time and writes a flattened deploy config to `build/server/`),
2. applies `migrations/` to the remote staging database,
3. deploys, uploading `ADMIN_TOKEN` with the same version (`--secrets-file`),
   so the new Worker never runs without it,
4. waits for `/health` to answer 200 (a first deploy to a Custom Domain needs a
   minute or two for DNS and the certificate),
5. checks the home page renders as HTML,
6. runs hub-framework's conformance suite against the live URL. Every case
   tags its rows with a run id, so it is safe on the shared staging database,
   but it leaves those rows behind.

The steps are classes in `scripts/lib/deploy/` (one `DeployStep` each, run by
`DeployPipeline`), unit-tested in `test/unit/deploy.test.ts`. That test also
checks every registered target matches `wrangler.jsonc`.

### One-time setup

The workflow needs three secrets. Until they exist the deploy job reports
"skipped" and the tests still run.

| Secret | Value |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | API token with Account → Workers Scripts: Edit, Account → D1: Edit, Zone `grandkru.com` → Workers Routes: Edit |
| `CLOUDFLARE_ACCOUNT_ID` | the account that owns the `grandkru.com` zone |
| `QG_STAGING_ADMIN_TOKEN` | a random value of 32+ characters, for example `openssl rand -base64 36` |

The two Cloudflare secrets can be set once at the `gk-queer-global` org level
for every repo that deploys a Worker. The admin token is per app.

### Running it by hand

With the three values in the environment (for example through
`doppler run -- ...`):

```sh
npm run setup
node scripts/deploy.ts --target staging            # add --no-conformance to skip the suite
```

Do **not** load `seed/seed.sql` into a remote database. It is sample data.

Rotating `ADMIN_TOKEN` signs every admin out, because the session cookie's
signing key is derived from it.

## Production

Not set up. To add it: create a D1 database, add `env.production` to
`wrangler.jsonc` (its own `name`, `routes`, `d1_databases` and `vars`; these
are not inherited), register a `DeployTarget` in
`scripts/lib/deploy/deploy-target.ts`, and run the conformance step only on
staging. Before public launch:

- Add a rate-limiting rule (WAF → Rate limiting rules) for `POST /admin/login`
  and `POST /api/resource`, for example 10 requests per minute per IP.
- Optional: put `/admin*` behind Cloudflare Access as a second gate.
- Workers Logs are already on (`observability.enabled`).

The Worker needs the Workers Paid plan only if traffic goes beyond the free
limits. D1 has a free allowance too.

## Later: the Cloudflare Vite plugin 2.x

This app pins `@cloudflare/vite-plugin` to 1.x. Version 2 replaces
`wrangler.jsonc` with `cloudflare.config.ts` and deploys with the `cf` CLI,
and wrangler cannot deploy its builds. Moving to 2.x means porting the config
above, switching the scripts and `scripts/lib/local-worker.ts` to `cf`, and
checking that the integration tests' `@cloudflare/vitest-plugin` still reads
the bindings.
