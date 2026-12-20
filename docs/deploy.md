# Deploying to Cloudflare

## Staging

Staging is `https://qg-application.staging.grandkru.com`, the Worker
`qg-application-staging` with its own D1 database `qg-application-staging`
(both in `wrangler.jsonc` → `env.staging`).

The staging workflow runs local tests, builds for the staging environment, applies
the staging D1 migrations, and uploads the Worker and its secrets together.
It checks that signed-out requests to the homepage and health endpoint receive
a Basic challenge and that signed-in requests succeed. Run write-capable
conformance tests against the isolated local D1 used in CI.

### Staging access

Use HTTP Basic username `reviewer` and the staging review password over HTTPS.
This protects pages, static assets, health, and the API. The admin login still
requires its separate token. API clients that need bearer authorization can
send the staging Basic credential in `X-Staging-Authorization` on that origin.

Use Skeleton Key to sync the verified staging credentials from Doppler into
the repository's `staging` environment. Missing credentials fail the deploy.
Before syncing credentials, the release owner records the approved protected
deployment branch and restricts the GitHub staging environment to it. Confirm
the Cloudflare token scope and expiry, account, custom domain, D1 database ID
and the independent sources of both application credentials.

Keep three separate records for a release:

- Migration: retain the staging D1 ID, applied migration names and result.
- Worker release: retain the reviewed commit, Worker version ID and deployment result.
- Hosted checks: record the anonymous Basic challenges and authenticated results
  for `/health` and `/`. Both successful responses must carry `X-QG-Revision`
  matching the reviewed commit. A missing or older revision fails the check.

| GitHub environment secret | Purpose |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Scoped deployment access for the intended staging account and zone |
| `QG_STAGING_ADMIN_TOKEN` | Application administrator token, at least 32 characters |
| `QG_STAGING_HTTP_PASSWORD` | Independent random reviewer password, at least 16 printable non-space ASCII characters |

## Production

Not set up. To add it: create a D1 database, add `env.production` to
`wrangler.jsonc` (its own `name`, `routes`, `d1_databases` and `vars`; these
are not inherited), register a `DeployTarget` in
`scripts/lib/deploy/deploy-target.ts`, and keep write tests isolated. Before public launch:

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
